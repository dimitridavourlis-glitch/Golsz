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
//   (c) every policy created on a table with a person column;
//   (d) every unique index, by name, on its table (a partial one is what an
//       ON CONFLICT ... WHERE infers against: without 144's, the carried
//       sync_athlete_actions() raised 42P10 on every call);
//   (e) every column a migration creates or adds, on its table (the probe's
//       profile guard reads every live profiles column; 127.2 had carried
//       ops_heartbeat with columns api/health-alert.js never writes).
// A later migration that drops an item (drop function/table/policy/index, drop
// column) removes it while reading. What a static read cannot see (a DO-block
// loop, a rename) goes in SUPERSEDED with the migration that changed it.
// Not yet applied migrations (PENDING) never count; 166 was withdrawn, and a
// file whose header says *** DO NOT APPLY (151) is a record, never applied.
// Then sync_athlete_actions() is run as an athlete, the way the app calls it.

const fs = require("fs");
const path = require("path");
const { openDb, createUser, splitStatements, migrationSections, SCHEMA_PATH } = require("./_pg.cjs");

const ROOT = path.join(__dirname, "..");
// Pending: the migrations supabase-schema.sql heads NOT YET APPLIED (162, 165
// and 168 on 2026-12-03), so applying one and updating its header is all it
// takes for this suite to start requiring it. 167 (applied 2026-12-02) is
// read like any applied file; its table-level revoke is none of the kinds
// below, and test_schema_in_postgres checks it in the live state. 166 has
// neither file nor section; it was withdrawn and must never run.
const PENDING = new Set(migrationSections(fs.readFileSync(SCHEMA_PATH, "utf8"))
  .filter((s) => /NOT YET APPLIED/.test(s.title)).map((s) => s.id.split(".")[0]));
const WITHDRAWN = new Set(["166"]);
// Never applied: a migration whose header (its leading comment block) says
// *** DO NOT APPLY. On 2026-11-18 that is 151 alone: it drops
// athlete_actions_legacy_idx, which would break sync_athlete_actions() with
// 42P10 for every athlete (test_migration_hygiene.cjs). Keyed by the file's
// full number ("151", "144b"), so a lettered file never takes its parent along.
const header = (text) => (/^(?:[ \t]*(?:--[^\n]*)?\n)*/.exec(text) || [""])[0];
const NEVER_APPLIED = new Set(migrationFiles()
  .filter((x) => /\*\*\* DO NOT APPLY/.test(header(fs.readFileSync(path.join(ROOT, x.name), "utf8"))))
  .map((x) => x.order));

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
  "column plan_config.price_usd": "120 renamed it to price_eur in a DO block (after an information_schema check); supabase-schema.sql creates price_eur.",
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
//   policies: Map "table policy" -> { table, name, from },
//   uniqueIndexes: Map name -> { table, from },
//   columns: Map "table.column" -> { from } }
function expectedFromMigrations(files) {
  const functions = new Map();
  const fks = new Map();
  const policies = new Map();
  const uniqueIndexes = new Map();
  const columns = new Map();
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
            if (col) columns.set(`${table}.${ident(col[1])}`, { from });
            if (col && r) fks.set(`${table}.${ident(col[1])}`, { action: deleteAction(r[2]), ref: r[1].toLowerCase(), from });
          }
        }
      } else if ((m = /^alter table (?:if exists )?(?:only )?([\w."]+) (.*)$/i.exec(s))) {
        const table = relName(m[1]);
        for (const act of topLevel(m[2])) {
          let a;
          if ((a = /^add (?:column )?(?:if not exists )?([\w"]+) (.*)$/i.exec(act)) && !/^add (?:constraint|primary|unique|check|foreign)\b/i.test(act)) {
            columns.set(`${table}.${ident(a[1])}`, { from });
            const r = PERSON_REF.exec(a[2]);
            if (r) fks.set(`${table}.${ident(a[1])}`, { action: deleteAction(r[2]), ref: r[1].toLowerCase(), from });
          } else if ((a = /^add (?:constraint [\w"]+ )?foreign key ?\( ?([\w"]+) ?\) (.*)$/i.exec(act))) {
            const r = PERSON_REF.exec(a[2]);
            if (r) fks.set(`${table}.${ident(a[1])}`, { action: deleteAction(r[2]), ref: r[1].toLowerCase(), from });
          } else if ((a = /^drop column (?:if exists )?([\w"]+)/i.exec(act))) {
            fks.delete(`${table}.${ident(a[1])}`);
            columns.delete(`${table}.${ident(a[1])}`);
          } else if ((a = /^rename (?:column )?([\w"]+) to ([\w"]+)$/i.exec(act))) {
            columns.delete(`${table}.${ident(a[1])}`);
            columns.set(`${table}.${ident(a[2])}`, { from });
          }
        }
      } else if ((m = /^drop table (?:if exists )?(.+?)(?: cascade| restrict)?$/i.exec(s))) {
        for (const t of topLevel(m[1]).map(relName)) {
          for (const k of [...fks.keys()]) if (k.startsWith(`${t}.`)) fks.delete(k);
          for (const k of [...columns.keys()]) if (k.startsWith(`${t}.`)) columns.delete(k);
          for (const [k, v] of [...policies]) if (v.table === t) policies.delete(k);
          for (const [k, v] of [...uniqueIndexes]) if (v.table === t) uniqueIndexes.delete(k);
        }
      } else if ((m = /^create unique index (?:concurrently )?(?:if not exists )?([\w."]+) on (?:only )?([\w."]+)/i.exec(s))) {
        uniqueIndexes.set(relName(m[1]), { table: relName(m[2]), from });
      } else if ((m = /^drop index (?:concurrently )?(?:if exists )?(.+?)(?: cascade| restrict)?$/i.exec(s))) {
        for (const name of topLevel(m[1]).map(relName)) uniqueIndexes.delete(name);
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
  return { functions, fks, policies, uniqueIndexes, columns };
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
  const indexes = await q(`
    select c.relname as name, i.indisunique as uniq,
           case when tn.nspname = 'public' then t.relname else tn.nspname || '.' || t.relname end as tbl
      from pg_index i
      join pg_class c on c.oid = i.indexrelid
      join pg_class t on t.oid = i.indrelid
      join pg_namespace tn on tn.oid = t.relnamespace
     where tn.nspname not in ('pg_catalog', 'information_schema', 'pg_toast')`);
  const columns = await q(`
    select (case when n.nspname = 'public' then c.relname else n.nspname || '.' || c.relname end) || '.' || a.attname as key
      from pg_attribute a
      join pg_class c on c.oid = a.attrelid
      join pg_namespace n on n.oid = c.relnamespace
     where a.attnum > 0 and not a.attisdropped and c.relkind in ('r', 'p')
       and n.nspname not in ('pg_catalog', 'information_schema', 'pg_toast')`);
  return { procs, fks, policies, indexes, owned: new Set(owned.map((r) => r.tbl)), columns: new Set(columns.map((r) => r.key)) };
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
  for (const [name, idx] of expected.uniqueIndexes) {
    const key = `unique index ${name}`;
    if (!cat.indexes.some((r) => r.name === name && r.tbl === idx.table && r.uniq)) {
      problems.push({ key, what: `missing, or not unique on ${idx.table} (created by ${idx.from})` });
    }
  }
  for (const [col, c] of expected.columns) {
    if (!cat.columns.has(col)) problems.push({ key: `column ${col}`, what: `missing (added by ${c.from})` });
  }
  return problems;
}

async function check(schemaSql) {
  const files = migrationFiles()
    .filter((x) => !PENDING.has(x.num) && !WITHDRAWN.has(x.num) && !NEVER_APPLIED.has(x.order));
  const expected = expectedFromMigrations(files);
  const pg = await openDb(schemaSql != null ? { schemaSql } : {});
  try {
    return { files, expected, problems: compare(expected, await catalog(pg)) };
  } finally {
    await pg.close();
  }
}

// Runs the carried sync_athlete_actions() (155) the way the app does after a
// plan save: sb.rpc("sync_athlete_actions"), no arguments, as the signed-in
// athlete. Three calls: the step is inserted, the same plan again changes
// nothing (still one row), then the ticked step is updated in place. Each call
// gives { ok, synced, dropped } or { ok: false, code } (42P10 when the partial
// unique index its ON CONFLICT names is missing). Also reads that index.
async function syncRuns(schemaSql) {
  const pg = await openDb(schemaSql != null ? { schemaSql } : {});
  try {
    const a = await createUser(pg, { email: "sync-a@example.test" });
    const plan = (done) => JSON.stringify([{ id: "step-1", label: "Run a 10 km time trial", done, due: "2026-12-01" }]);
    await pg.asUser(a, (tx) => tx.query(
      "insert into pathway_plan (user_id, pathway_type, milestones) values ($1, 'other', $2)", [a, plan(false)]));
    const sync = async () => {
      try {
        const r = await pg.asUser(a, (tx) => tx.query("select * from sync_athlete_actions()"));
        return { ok: true, synced: r.rows[0].synced, dropped: r.rows[0].dropped };
      } catch (e) {
        return { ok: false, code: e.code };
      }
    };
    const rowsOf = async () => (await pg.query(
      "select legacy_milestone_id, status, completed_at is not null as has_completed_at from athlete_actions where user_id = $1",
      [a])).rows;
    const first = await sync();
    const second = await sync();
    const afterTwo = await rowsOf();
    await pg.asUser(a, (tx) => tx.query("update pathway_plan set milestones = $2 where user_id = $1", [a, plan(true)]));
    const ticked = await sync();
    const afterTick = await rowsOf();
    const index = (await pg.query(`
      select i.indisunique as uniq, t.relname as tbl, pg_get_expr(i.indpred, i.indrelid) as pred,
             (select string_agg(a.attname, ', ' order by k.n)
                from unnest(i.indkey) with ordinality k(attnum, n)
                join pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.attnum) as cols
        from pg_index i join pg_class c on c.oid = i.indexrelid join pg_class t on t.oid = i.indrelid
       where c.relname = 'athlete_actions_legacy_idx'`)).rows;
    return { calls: [first, second, ticked], afterTwo, afterTick, index };
  } finally {
    await pg.close();
  }
}

module.exports = {
  expectedFromMigrations, migrationFiles, compare, catalog, check, syncRuns, SUPERSEDED, PENDING, NEVER_APPLIED,
};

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
    const r3 = read([tmp("001-a", "create table v (k text);\n" +
      "create unique index if not exists v_k_idx on public.v (k) where k is not null;\n" +
      "create unique index v_k2_idx on v (k); create index v_plain_idx on v (k);"),
    tmp("002-b", "drop index if exists public.v_k2_idx;")]);
    ck("reader: unique indexes (not plain ones), a later drop index removes one",
      [...r3.uniqueIndexes].map(([k, v]) => `${k}:${v.table}`), ["v_k_idx:v"]);
    const r4 = read([tmp("001-a", "create table w (id text primary key, n numeric(10,2) not null, constraint w_n check (n > 0));\n" +
      "alter table public.w add column if not exists a int, add column b text, add constraint w_b unique (b);\n" +
      "create table gone (k int);"),
    tmp("002-b", "alter table w drop column if exists a, rename column n to amount; drop table gone;")]);
    ck("reader: columns from create table and add column; drop column, rename and drop table remove them",
      [...r4.columns.keys()].sort(), ["w.amount", "w.b", "w.id"]);
    ck("reader: only the header's *** DO NOT APPLY counts",
      [header("-- 1\n--\n-- *** DO NOT APPLY. ***\n\ndrop index x;\n"), header("create table t (k int);\n-- *** DO NOT APPLY\n")]
        .map((h) => /\*\*\* DO NOT APPLY/.test(h)), [true, false]);

    // ---- The schema file against every applied migration ----
    const { files, expected, problems } = await check();
    ck("pending migrations are read from the schema file's NOT YET APPLIED headers", PENDING.size > 0, true);
    ck("151 is never applied (its header says *** DO NOT APPLY), and nothing else is",
      [...NEVER_APPLIED], ["151"]);
    ck("reads the applied migrations only (none pending, never 166, never 151)",
      files.some((x) => PENDING.has(x.num) || WITHDRAWN.has(x.num) || NEVER_APPLIED.has(x.order)), false);
    ck("found a real amount to check (functions, foreign keys, policies, unique indexes, columns)",
      [expected.functions.size > 50, expected.fks.size > 40, expected.policies.size > 80, expected.uniqueIndexes.size >= 2,
        expected.columns.size > 300],
      [true, true, true, true, true]);
    ck("144's partial unique index is expected (151's drop is not read)",
      expected.uniqueIndexes.has("athlete_actions_legacy_idx"), true);
    ck("every profiles column a migration added is expected (the probe's profile guard reads them all)",
      ["goal_source", "admin_role", "current_period_end"].map((c) => expected.columns.has(`profiles.${c}`)), [true, true, true]);
    const open = problems.filter((x) => !SUPERSEDED[x.key]);
    for (const x of open) console.log(`      ${x.key}: ${x.what}`);
    ck("every function, person foreign key, policy, unique index and column an applied migration leaves is in supabase-schema.sql",
      open.map((x) => x.key), []);
    const stale = Object.keys(SUPERSEDED).filter((k) => !problems.some((x) => x.key === k));
    ck("every SUPERSEDED entry still differs (else remove it)", stale, []);
    console.log(`  checked ${expected.functions.size} functions, ${expected.fks.size} person foreign keys, ` +
      `${expected.policies.size} policies, ${expected.uniqueIndexes.size} unique indexes, ${expected.columns.size} columns ` +
      `from ${files.length} applied migrations`);

    // ---- The carried sync runs, as the app calls it ----
    const run = await syncRuns();
    ck("athlete_actions_legacy_idx is unique on (user_id, legacy_milestone_id), partial on legacy_milestone_id IS NOT NULL",
      run.index, [{ uniq: true, tbl: "athlete_actions", pred: "(legacy_milestone_id IS NOT NULL)", cols: "user_id, legacy_milestone_id" }]);
    ck("sync_athlete_actions() as the athlete: inserts, then the same plan again, then the ticked step (no 42P10)",
      run.calls, [{ ok: true, synced: 1, dropped: 0 }, { ok: true, synced: 1, dropped: 0 }, { ok: true, synced: 1, dropped: 0 }]);
    ck("...two calls on one plan leave one row, with the step's id",
      run.afterTwo, [{ legacy_milestone_id: "step-1", status: "open", has_completed_at: false }]);
    ck("...and the tick updates that row in place",
      run.afterTick, [{ legacy_milestone_id: "step-1", status: "completed", has_completed_at: true }]);

    console.log(f ? `${p}/${p + f} passed, ${f} FAILED` : `${p}/${p} passed`);
    process.exit(f ? 1 : 0);
  })().catch((e) => {
    console.log(`FAIL  ${e.stack || e.message}`);
    console.log(`${p}/${p + f + 1} passed, ${f + 1} FAILED`);
    process.exit(1);
  });
}
