// supabase-schema.sql must carry what the APPLIED migration files did.
//
// The database suites (rls_athlete_isolation, no_self_promotion,
// account_erasure_in_postgres) and the live probe take their expectations
// from the test database, which is built from supabase-schema.sql. Twice the
// file was behind production (126, then 115, 133 and 155), so the probe would
// have FAILed rows on live that were only gaps in the file. This suite reads
// every applied supabase-migration-*.sql in order, works out what each one
// leaves behind, and checks the test database (full mode) has it:
//   (a) functions: each one created SECURITY DEFINER, or granted EXECUTE to
//       anon/authenticated: same prosecdef, and the last explicit grant or
//       revoke to anon/authenticated holds;
//   (b) foreign keys from a column to profiles(id) or auth.users(id), with
//       the ON DELETE action the last migration gave it;
//   (c) every policy created on a table with a person column.
// A later migration that drops an item (drop function/table/policy, drop
// column) removes it while reading. What a static read cannot see (a DO-block
// loop, a rename) goes in SUPERSEDED with the migration that changed it.
// Not yet applied migrations (PENDING) never count; 166 was withdrawn.

const fs = require("fs");
const path = require("path");
const { openDb, splitStatements, migrationSections, SCHEMA_PATH } = require("./_pg.cjs");

const ROOT = path.join(__dirname, "..");
// Pending: the migrations supabase-schema.sql heads NOT YET APPLIED (162, 165,
// 167 and 168 on 2026-11-18), so applying one and updating its header is all
// it takes for this suite to start requiring it. 166 has neither file nor
// section; it was withdrawn and must never run.
const PENDING = new Set(migrationSections(fs.readFileSync(SCHEMA_PATH, "utf8"))
  .filter((s) => /NOT YET APPLIED/.test(s.title)).map((s) => s.id.split(".")[0]));
const WITHDRAWN = new Set(["166"]);

// item key -> why the test database rightly differs from a plain reading.
const SUPERSEDED = {
  "foreign key post_reports.reporter_id": "126.11 re-created it ON DELETE SET NULL in a DO block (constraint looked up in pg_constraint); supabase-schema.sql carries 126.11.",
  "foreign key content_reports.reporter_id": "126.11, as post_reports.reporter_id.",
  "foreign key moderation_appeals.user_id": "126.11, as post_reports.reporter_id.",
  "function search_players": "143 revoked it from public, anon and authenticated in a DO-block loop over its overloads; supabase-schema.sql carries 143.",
  // NOT a later migration: the reader sees 130's revoke from authenticated,
  // the file carries it too, but PUBLIC still holds EXECUTE in the test
  // database. On live, 126.16's ACL loop (a DO block, NOT YET CARRIED in
  // supabase-schema.sql; AI_HANDOFF.md, Remaining Tasks) had taken PUBLIC
  // away first. Remove both entries once 126.16 is carried.
  "function ensure_message_request": "130 revoked it from authenticated; reachable here through PUBLIC until 126.16's ACL loop is carried.",
  "function respond_to_message_request": "130, as ensure_message_request.",
};

let p = 0, f = 0;
const ck = (l, a, e) => {
  const ok = JSON.stringify(a) === JSON.stringify(e);
  if (ok) p++; else { f++; console.log(`FAIL  ${l}\n      got:      ${JSON.stringify(a)}\n      expected: ${JSON.stringify(e)}`); }
};

// ---- Reading the migration files (pure) ----

function migrationFiles() {
  return fs.readdirSync(ROOT)
    .map((name) => ({ name, m: /^supabase-migration-(\d{3})([a-z]?)-.*\.sql$/.exec(name) }))
    .filter((x) => x.m)
    .map((x) => ({ name: x.name, num: x.m[1], order: x.m[1] + x.m[2] }))
    .sort((a, b) => (a.order < b.order ? -1 : a.order > b.order ? 1 : 0));
}

// Statement text with comments and dollar-quoted bodies removed, so a
// "security definer" or "references" inside a body or a comment never counts.
function bare(text) {
  return text
    .replace(/\$([A-Za-z_][A-Za-z0-9_]*)?\$[\s\S]*?\$\1\$/g, " $body$ ")
    .replace(/--[^\n]*/g, " ")
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const ident = (s) => {
  const t = s.trim();
  return t.startsWith('"') ? t.slice(1, -1) : t.toLowerCase();
};
// "public.foo" / "foo" -> "foo"; other schemas keep theirs ("storage.objects").
const relName = (s) => {
  const parts = s.trim().split(".").map(ident);
  return parts.length === 2 && parts[0] !== "public" ? parts.join(".") : parts[parts.length - 1];
};

// Splits a list at top-level commas (not inside parentheses).
function topLevel(list) {
  const out = [];
  let depth = 0, start = 0;
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    if (c === "(") depth++;
    else if (c === ")") depth--;
    else if (c === "," && depth === 0) { out.push(list.slice(start, i)); start = i + 1; }
  }
  out.push(list.slice(start));
  return out.map((s) => s.trim()).filter(Boolean);
}

const ON_DELETE = { cascade: "c", "set null": "n", "set default": "d", restrict: "r", "no action": "a" };
const PERSON_REF = /\breferences (?:public\.)?(profiles|auth\.users)\b(?: ?\( ?id ?\))?(.*)$/i;
function deleteAction(rest) {
  const m = /\bon delete (cascade|set null|set default|restrict|no action)\b/i.exec(rest || "");
  return m ? ON_DELETE[m[1].toLowerCase()] : "a";
}
// Function names in "name(args), other(args)" (grant/revoke/drop lists).
function funcNames(list) {
  return topLevel(list).map((x) => relName(x.replace(/\(.*$/, "")));
}

// Reads the migrations in order (each { name, num }, plus sql to read text
// instead of the file) and returns what they leave behind:
// { functions: Map name -> { secdef, grants: {anon, authenticated}, from },
//   fks: Map "table.column" -> { action, ref, from },
//   policies: Map "table policy" -> { table, name, from } }
function expectedFromMigrations(files) {
  const functions = new Map();
  const fks = new Map();
  const policies = new Map();
  const roleGrant = (fname, roles, value, from) => {
    const fn = functions.get(fname);
    for (const r of roles) {
      const role = r.toLowerCase();
      const targets = role === "public" ? (value ? ["anon", "authenticated"] : []) : [role];
      for (const t of targets) {
        if (t !== "anon" && t !== "authenticated") continue;
        if (!fn) functions.set(fname, { secdef: null, grants: { [t]: value }, from });
        else { fn.grants[t] = value; fn.from = from; }
      }
    }
  };
  for (const file of files) {
    const sql = file.sql != null ? file.sql : fs.readFileSync(path.join(ROOT, file.name), "utf8");
    for (const st of splitStatements(sql)) {
      const s = bare(st.text).replace(/;$/, "");
      const from = file.num;
      let m;
      if ((m = /^create (?:or replace )?function ([\w."]+) ?\(/i.exec(s))) {
        const name = relName(m[1]);
        const prev = functions.get(name);
        functions.set(name, {
          secdef: /\bsecurity definer\b/i.test(s),
          grants: prev ? prev.grants : {},
          from,
        });
      } else if ((m = /^alter function ([\w."]+) ?\(.*?\) .*\bsecurity (definer|invoker)\b/i.exec(s))) {
        const fn = functions.get(relName(m[1]));
        if (fn) { fn.secdef = m[2].toLowerCase() === "definer"; fn.from = from; }
      } else if ((m = /^drop function (?:if exists )?(.+?)(?: cascade| restrict)?$/i.exec(s))) {
        for (const name of funcNames(m[1])) functions.delete(name);
      } else if ((m = /^grant (?:execute|all(?: privileges)?) on function (.+) to (.+?)(?: with grant option)?$/i.exec(s))) {
        for (const name of funcNames(m[1])) roleGrant(name, topLevel(m[2]), true, from);
      } else if ((m = /^revoke (?:execute|all(?: privileges)?) on function (.+) from (.+?)(?: cascade| restrict)?$/i.exec(s))) {
        for (const name of funcNames(m[1])) roleGrant(name, topLevel(m[2]), false, from);
      } else if ((m = /^create table (?:if not exists )?([\w."]+) ?\((.*)\)(?: [^()]*)?$/i.exec(s))) {
        const table = relName(m[1]);
        for (const def of topLevel(m[2])) {
          let fk;
          if ((fk = /^(?:constraint [\w"]+ )?foreign key ?\( ?([\w"]+) ?\) (.*)$/i.exec(def))) {
            const r = PERSON_REF.exec(fk[2]);
            if (r) fks.set(`${table}.${ident(fk[1])}`, { action: deleteAction(r[2]), ref: r[1].toLowerCase(), from });
          } else if (!/^(?:constraint|primary key|unique|check|exclude)\b/i.test(def)) {
            const col = /^([\w"]+) /.exec(def);
            const r = PERSON_REF.exec(def);
            if (col && r) fks.set(`${table}.${ident(col[1])}`, { action: deleteAction(r[2]), ref: r[1].toLowerCase(), from });
          }
        }
      } else if ((m = /^alter table (?:if exists )?(?:only )?([\w."]+) (.*)$/i.exec(s))) {
        const table = relName(m[1]);
        for (const act of topLevel(m[2])) {
          let a;
          if ((a = /^add (?:column )?(?:if not exists )?([\w"]+) (.*)$/i.exec(act)) && !/^add (?:constraint|primary|unique|check|foreign)\b/i.test(act)) {
            const r = PERSON_REF.exec(a[2]);
            if (r) fks.set(`${table}.${ident(a[1])}`, { action: deleteAction(r[2]), ref: r[1].toLowerCase(), from });
          } else if ((a = /^add (?:constraint [\w"]+ )?foreign key ?\( ?([\w"]+) ?\) (.*)$/i.exec(act))) {
            const r = PERSON_REF.exec(a[2]);
            if (r) fks.set(`${table}.${ident(a[1])}`, { action: deleteAction(r[2]), ref: r[1].toLowerCase(), from });
          } else if ((a = /^drop column (?:if exists )?([\w"]+)/i.exec(act))) {
            fks.delete(`${table}.${ident(a[1])}`);
          }
        }
      } else if ((m = /^drop table (?:if exists )?(.+?)(?: cascade| restrict)?$/i.exec(s))) {
        for (const t of topLevel(m[1]).map(relName)) {
          for (const k of [...fks.keys()]) if (k.startsWith(`${t}.`)) fks.delete(k);
          for (const [k, v] of [...policies]) if (v.table === t) policies.delete(k);
        }
      } else if ((m = /^create policy ("[^"]+"|[\w]+) on ([\w."]+)/i.exec(s))) {
        const table = relName(m[2]);
        const name = ident(m[1]);
        policies.set(`${table} ${name}`, { table, name, from });
      } else if ((m = /^drop policy (?:if exists )?("[^"]+"|[\w]+) on ([\w."]+)/i.exec(s))) {
        policies.delete(`${relName(m[2])} ${ident(m[1])}`);
      } else if ((m = /^alter policy ("[^"]+"|[\w]+) on ([\w."]+) rename to ("[^"]+"|[\w]+)/i.exec(s))) {
        const table = relName(m[2]);
        const old = policies.get(`${table} ${ident(m[1])}`);
        policies.delete(`${table} ${ident(m[1])}`);
        if (old) policies.set(`${table} ${ident(m[3])}`, { table, name: ident(m[3]), from });
      }
    }
  }
  // Only functions that are SECURITY DEFINER or carry an explicit grant to a
  // client role are this suite's business (a).
  for (const [name, fn] of [...functions]) {
    const granted = Object.values(fn.grants).some((v) => v === true);
    if (!fn.secdef && !granted) functions.delete(name);
  }
  return { functions, fks, policies };
}

// ---- The test database's catalog ----

async function catalog(pg) {
  const q = async (sql) => (await pg.query(sql)).rows;
  const procs = await q(`
    select case when n.nspname = 'public' then p.proname else n.nspname || '.' || p.proname end as name,
           p.prosecdef as secdef,
           has_function_privilege('anon', p.oid, 'EXECUTE') as anon,
           has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname not in ('pg_catalog', 'information_schema')`);
  const fks = await q(`
    select c.conrelid::regclass::text as tbl, a.attname as col, c.confdeltype as action,
           c.confrelid::regclass::text as ref
      from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
     where c.contype = 'f' and c.confrelid in ('public.profiles'::regclass, 'auth.users'::regclass)`);
  const policies = await q(`
    select case when schemaname = 'public' then tablename else schemaname || '.' || tablename end as tbl,
           policyname as name from pg_policies`);
  // Tables with a person column: a foreign key to profiles/auth.users, or a
  // column named like t2's sweep (user_id, athlete_id, owner_id).
  const owned = await q(`
    select distinct case when n.nspname = 'public' then c.relname else n.nspname || '.' || c.relname end as tbl
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
     where c.relkind in ('r', 'p') and n.nspname in ('public', 'storage')
       and (a.attname in ('user_id', 'athlete_id', 'owner_id', 'owner')
            or exists (select 1 from pg_constraint k
                        where k.conrelid = c.oid and k.contype = 'f' and a.attnum = any (k.conkey)
                          and k.confrelid in ('public.profiles'::regclass, 'auth.users'::regclass)))`);
  return { procs, fks, policies, owned: new Set(owned.map((r) => r.tbl)) };
}

// Compares what the migrations leave behind with the catalog; returns the
// keys of every item missing or different, each with what differs.
function compare(expected, cat) {
  const problems = [];
  for (const [name, fn] of expected.functions) {
    const rows = cat.procs.filter((r) => r.name === name);
    const key = `function ${name}`;
    if (!rows.length) { problems.push({ key, what: `missing (last defined by ${fn.from})` }); continue; }
    if (fn.secdef !== null && !rows.some((r) => r.secdef === fn.secdef)) {
      problems.push({ key, what: `prosecdef ${rows[0].secdef}, ${fn.from} leaves ${fn.secdef}` });
    }
    for (const role of ["anon", "authenticated"]) {
      if (fn.grants[role] === undefined) continue;
      if (!rows.some((r) => r[role] === fn.grants[role])) {
        problems.push({ key, what: `EXECUTE for ${role} ${rows[0][role]}, ${fn.from} leaves ${fn.grants[role]}` });
      }
    }
  }
  for (const [col, fk] of expected.fks) {
    const [table, column] = [col.slice(0, col.lastIndexOf(".")), col.slice(col.lastIndexOf(".") + 1)];
    const key = `foreign key ${col}`;
    const rows = cat.fks.filter((r) => r.tbl === table && r.col === column);
    if (!rows.length) { problems.push({ key, what: `missing (references ${fk.ref}, from ${fk.from})` }); continue; }
    if (!rows.some((r) => r.action === fk.action)) {
      problems.push({ key, what: `on delete ${rows.map((r) => r.action).join("/")}, ${fk.from} leaves ${fk.action}` });
    }
  }
  for (const [k, pol] of expected.policies) {
    if (!cat.owned.has(pol.table)) continue;
    const key = `policy ${k}`;
    if (!cat.policies.some((r) => r.tbl === pol.table && r.name === pol.name)) {
      problems.push({ key, what: `missing (created by ${pol.from})` });
    }
  }
  return problems;
}

async function check(schemaSql) {
  const files = migrationFiles().filter((x) => !PENDING.has(x.num) && !WITHDRAWN.has(x.num));
  const expected = expectedFromMigrations(files);
  const pg = await openDb(schemaSql != null ? { schemaSql } : {});
  try {
    return { files, expected, problems: compare(expected, await catalog(pg)) };
  } finally {
    await pg.close();
  }
}

module.exports = { expectedFromMigrations, migrationFiles, compare, catalog, check, SUPERSEDED, PENDING };

if (require.main === module) {
  (async () => {
    // ---- The reader (pure) ----
    const tmp = (name, sql) => ({ name, sql, num: name.slice(0, 3) });
    const read = (list) => expectedFromMigrations(list);
    const r1 = read([
      tmp("001-a", "create function f() returns int language sql security definer as $$ select 1 $$;\n" +
        "grant execute on function f() to authenticated;\n" +
        "create function g() returns int language plpgsql as $$ begin -- security definer\n return 1; end $$;\n" +
        "create table t (id uuid primary key, user_id uuid references profiles(id) on delete cascade, n numeric(10,2));\n" +
        "alter table t add column reviewer uuid references public.profiles (id) on delete set null, add column x int;\n" +
        "create policy t_read on t for select using (user_id = auth.uid());"),
      tmp("002-b", "revoke execute on function f() from authenticated;\n" +
        "alter table t drop constraint t_user_id_fkey, add constraint t_user_id_fkey foreign key (user_id) references auth.users(id) on delete set null;\n" +
        "drop policy if exists t_read on t; create policy \"T Read\" on public.t for select using (true);"),
    ]);
    ck("reader: a security definer function", r1.functions.get("f") && r1.functions.get("f").secdef, true);
    ck("reader: a later revoke wins", r1.functions.get("f").grants, { authenticated: false });
    ck("reader: 'security definer' inside a body or comment does not count", r1.functions.has("g"), false);
    ck("reader: create-table and alter-table person columns, numeric(10,2) does not split",
      [...r1.fks].map(([k, v]) => `${k}:${v.action}`).sort(), ["t.reviewer:n", "t.user_id:n"]);
    ck("reader: a dropped then re-created policy keeps only the new name", [...r1.policies.keys()], ["t T Read"]);
    const r2 = read([tmp("001-a", "create function h() returns int language sql security definer as $$ select 1 $$;\n" +
      "create table u (owner uuid references auth.users(id));"),
    tmp("002-b", "drop function if exists h(); drop table if exists u;")]);
    ck("reader: drop function and drop table remove their items", [r2.functions.size, r2.fks.size], [0, 0]);

    // ---- The schema file against every applied migration ----
    const { files, expected, problems } = await check();
    ck("pending migrations are read from the schema file's NOT YET APPLIED headers", PENDING.size > 0, true);
    ck("reads the applied migrations only (none pending, never 166)",
      files.some((x) => PENDING.has(x.num) || WITHDRAWN.has(x.num)), false);
    ck("found a real amount to check (functions, foreign keys, policies)",
      [expected.functions.size > 50, expected.fks.size > 40, expected.policies.size > 80], [true, true, true]);
    const open = problems.filter((x) => !SUPERSEDED[x.key]);
    for (const x of open) console.log(`      ${x.key}: ${x.what}`);
    ck("every function, person foreign key and policy an applied migration leaves is in supabase-schema.sql",
      open.map((x) => x.key), []);
    const stale = Object.keys(SUPERSEDED).filter((k) => !problems.some((x) => x.key === k));
    ck("every SUPERSEDED entry still differs (else remove it)", stale, []);
    console.log(`  checked ${expected.functions.size} functions, ${expected.fks.size} person foreign keys, ` +
      `${expected.policies.size} policies from ${files.length} applied migrations`);

    console.log(f ? `${p}/${p + f} passed, ${f} FAILED` : `${p}/${p} passed`);
    process.exit(f ? 1 : 0);
  })().catch((e) => {
    console.log(`FAIL  ${e.stack || e.message}`);
    console.log(`${p}/${p + f + 1} passed, ${f + 1} FAILED`);
    process.exit(1);
  });
}
