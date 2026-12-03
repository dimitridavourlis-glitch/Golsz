// The live data-ownership probe is read-only, lists what the suites prove, and
// tells the truth in the test database (AVA job 250, t6).
//
// supabase-probe-data-ownership.sql is pasted into the Supabase SQL Editor by
// the owner. This suite:
//   1. reads it as text: one statement, a WITH ... SELECT, and no INSERT,
//      UPDATE, DELETE, DDL, GRANT or set_config anywhere outside comments and
//      string literals (a writable CTE would still be a write); the scanner is
//      shown to catch each of those in a mutant;
//   2. checks its lists against the suites they summarise: the table list is
//      t2's sweep (catalog() lifted from test_rls_athlete_isolation.cjs), the
//      self-editable and protected columns are t3's (SELF_EDITABLE lifted from
//      test_no_self_promotion.cjs), the reviewed definer functions are t3's
//      CALLABLE and SERVICE_ONLY, the foreign keys are the test database's;
//   3. runs it in the test database (tests/_pg.cjs) inside a READ ONLY
//      transaction: all PASS with every migration applied; in the live state
//      it FAILs exactly the rows of the migrations the suites list as pending
//      (PENDING_FIXES of t2, t3 and t4), and PASSes again once applyPending()
//      runs them;
//   4. breaks the test database on purpose (RLS off, the profile guard off, a
//      service-only function granted, an extra open policy, a withdrawn 166)
//      and shows the matching rows FAIL, so a PASS is not vacuous.

const fs = require("fs");
const path = require("path");
const { openDb, splitStatements } = require("./_pg.cjs");

const ROOT = path.join(__dirname, "..");
const PROBE = fs.readFileSync(path.join(ROOT, "supabase-probe-data-ownership.sql"), "utf8");
const started = Date.now();
let p = 0, f = 0;
const ck = (l, a, e) => {
  const ok = JSON.stringify(a) === JSON.stringify(e);
  if (ok) p++; else { f++; console.log(`FAIL  ${l}\n      got:      ${JSON.stringify(a)}\n      expected: ${JSON.stringify(e)}`); }
};
const sorted = (xs) => [...xs].sort();

// ---- 1. Read-only by construction ----
// The SQL with comments, string literals and quoted identifiers blanked, so
// a keyword inside evidence text ('SET NULL') or a comment does not count.
function code(sql) {
  let out = "";
  for (let i = 0; i < sql.length;) {
    const c = sql[i];
    if (c === "-" && sql[i + 1] === "-") { const e = sql.indexOf("\n", i); i = e < 0 ? sql.length : e; out += " "; continue; }
    if (c === "/" && sql[i + 1] === "*") { const e = sql.indexOf("*/", i + 2); i = e < 0 ? sql.length : e + 2; out += " "; continue; }
    if (c === "'") { let k = i + 1; while (k < sql.length) { if (sql[k] === "'" && sql[k + 1] === "'") { k += 2; continue; } if (sql[k] === "'") break; k++; } i = k + 1; out += " '' "; continue; }
    if (c === '"') { const e = sql.indexOf('"', i + 1); i = e < 0 ? sql.length : e + 1; out += " x "; continue; }
    if (c === "$" && /^\$[A-Za-z_]*\$/.test(sql.slice(i))) { out += " $DOLLAR$ "; i++; continue; }
    out += c; i++;
  }
  return out;
}
const FORBIDDEN = [
  "insert", "update", "delete", "merge", "truncate", "copy", "create", "alter", "drop", "grant", "revoke",
  "comment", "security", "set", "reset", "set_config", "call", "do", "execute", "prepare", "lock", "vacuum",
  "analyze", "cluster", "reindex", "refresh", "listen", "notify", "begin", "commit", "rollback", "savepoint",
  "discard", "import", "load", "into",
];
function writes(sql) {
  const text = code(sql).toLowerCase();
  const found = FORBIDDEN.filter((w) => new RegExp(`\\b${w}\\b`).test(text));
  if (text.includes("$dollar$")) found.push("dollar-quoted body");
  return found;
}
const statements = splitStatements(PROBE);
ck("the probe is one statement", statements.length, 1);
// The header promises the owner that only the 168 row FAILs on live (167 was
// applied on 2026-12-02). That holds only while the schema file carries the
// applied migrations, so it names the suite that fails when it does not.
const HEADER = PROBE.slice(0, PROBE.search(/^with\b/m));
const GUARD = "tests/test_schema_file_covers_migrations.cjs";
ck("the header names the suite that keeps its 'only 168 FAILs' promise",
  [HEADER.includes(GUARD), fs.existsSync(path.join(ROOT, GUARD)), /ONLY expected FAIL\b/.test(HEADER), /167 was applied on 2026-12-02/.test(HEADER)], [true, true, true, true]);
ck("it is a WITH ... SELECT", /^with\b/.test(code(statements[0].text).trim().toLowerCase()) && /\bselect\b[\s\S]*\bfrom checks\b[\s\S]*;\s*$/i.test(statements[0].text), true);
ck("it holds no write, DDL, GRANT or set_config outside comments and literals", writes(PROBE), []);
for (const [what, mutant, word] of [
  ["a writable CTE", PROBE.replace("with\n", "with gone as (delete from public.profiles returning 1),\n"), "delete"],
  ["an UPDATE in a CTE", PROBE.replace("with\n", "with x as (update public.profiles set plan = 'elite' returning 1),\n"), "update"],
  ["a set_config call", PROBE.replace("select area,", "select set_config('role', 'anon', true), area,"), "set_config"],
  ["a GRANT", `${PROBE}\ngrant all on public.profiles to anon;`, "grant"],
]) ck(`the scanner catches ${what} (positive control)`, writes(mutant).includes(word), true);

// ---- 2. Its lists ----
// Each VALUES list of a CTE, as arrays of its string fields.
function valuesOf(cte) {
  const at = PROBE.search(new RegExp(`^${cte}\\([a-z_, ]+\\) as \\(values`, "m"));
  if (at < 0) throw new Error(`probe: no VALUES list named ${cte}`);
  let i = PROBE.indexOf("(values", at) + 1, depth = 1;
  const rows = [];
  let row = null;
  while (depth > 0 && i < PROBE.length) {
    const c = PROBE[i];
    if (c === "-" && PROBE[i + 1] === "-") { i = PROBE.indexOf("\n", i); continue; }
    if (c === "'") {
      let k = i + 1, s = "";
      while (!(PROBE[k] === "'" && PROBE[k + 1] !== "'")) { s += PROBE[k]; k += PROBE[k] === "'" ? 2 : 1; }
      if (row && depth === 2) row.push(s);
      i = k + 1; continue;
    }
    if (c === "(") { depth++; if (depth === 2) row = []; }
    if (c === ")") { if (depth === 2) rows.push(row); depth--; }
    i++;
  }
  return rows;
}

// Code lifted from the suites the probe summarises (the suites' convention:
// test what the source says, not a copy).
function lift(file, from, to) {
  const src = fs.readFileSync(path.join(__dirname, file), "utf8");
  const a = src.indexOf(from), b = src.indexOf(to, a);
  if (a < 0 || b < 0) throw new Error(`${file}: anchor not found: ${a < 0 ? from : to}`);
  return src.slice(a, b + to.length);
}
const t2Catalog = new Function(`${lift("test_rls_athlete_isolation.cjs", "const ALLOWLIST = {", "\n};")}\n${lift("test_rls_athlete_isolation.cjs", "async function catalog(pg) {", "\n}")}\nreturn catalog;`)();
const t3 = new Function(`${lift("test_no_self_promotion.cjs", "const SELF_EDITABLE = [", "];")}\n${lift("test_no_self_promotion.cjs", "const OWN_ROW =", "\n};")}\n${lift("test_no_self_promotion.cjs", "const SERVICE_ONLY = [", "];")}\nreturn { SELF_EDITABLE, CALLABLE, SERVICE_ONLY };`)();
const pendingOf = (file) => new Function(`${lift(file, "const PENDING_FIXES = {", "};")}\nreturn PENDING_FIXES;`)();
const PENDING_MIGRATIONS = sorted(new Set(["test_rls_athlete_isolation.cjs", "test_no_self_promotion.cjs", "test_account_erasure_in_postgres.cjs"]
  .flatMap((file) => Object.values(pendingOf(file)))));

async function runProbe(pg) {
  // READ ONLY: a write anywhere in the probe would fail here, not just in review.
  const r = await pg.db.transaction(async (tx) => {
    await tx.query("set transaction read only");
    return tx.query(PROBE);
  });
  return r.rows;
}
const failing = (rows) => rows.filter((r) => r.status !== "PASS").map((r) => `${r.area}: ${r.check_name} | ${r.evidence}`);
const migrationRows = (rows, nums) => rows.filter((r) => r.area === "migration" && nums.some((n) => r.check_name.startsWith(`${n} applied`)));

(async () => {
  // ---- full: every migration applied ----
  const pg = await openDb({ upTo: "all" });
  ck("t2's sweep list (lifted catalog()) equals the probe's owned list", sorted(valuesOf("owned").map((r) => r[0])), sorted((await t2Catalog(pg)).map((t) => t.name)));
  ck("t3's SELF_EDITABLE equals the probe's self-editable list", valuesOf("self_editable").map((r) => r[0]), t3.SELF_EDITABLE);
  const profileCols = (await pg.query(`select a.attname::text as col from pg_attribute a
    where a.attrelid = 'public.profiles'::regclass and a.attnum > 0 and not a.attisdropped and a.attgenerated = '' order by a.attnum`)).rows.map((r) => r.col);
  // t3's own rule: every column outside SELF_EDITABLE, plus plan.
  ck("t3's protected columns equal the probe's", valuesOf("protected_cols").map((r) => r[0]), profileCols.filter((c) => !t3.SELF_EDITABLE.includes(c) || c === "plan"));
  const reviewed = valuesOf("reviewed_definer");
  ck("t3's CALLABLE equals the probe's reviewed (non-trigger) definer functions", sorted(reviewed.filter((r) => r[1] !== "trigger").map((r) => r[0])), sorted(Object.keys(t3.CALLABLE)));
  ck("every reviewed kind is one the probe knows", sorted(new Set(reviewed.map((r) => r[1]))), ["admin", "helper", "own", "read", "trigger"]);
  ck("t3's ADMIN_GATED entries are the probe's admin kind", sorted(reviewed.filter((r) => r[1] === "admin").map((r) => r[0])), sorted(Object.entries(t3.CALLABLE).filter(([, why]) => why.startsWith("opens with an is_admin() check")).map(([n]) => n)));
  ck("t3's SERVICE_ONLY equals the probe's service-only list", valuesOf("service_only").map((r) => r[0]), t3.SERVICE_ONLY);
  const fks = (await pg.query(`select cl.relname::text || '.' || a.attname::text || ' -> ' || rn.nspname || '.' || rc.relname as fk
    from pg_constraint k join pg_class cl on cl.oid = k.conrelid join pg_attribute a on a.attrelid = k.conrelid and a.attnum = k.conkey[1]
    join pg_class rc on rc.oid = k.confrelid join pg_namespace rn on rn.oid = rc.relnamespace
    where k.contype = 'f' and cl.relnamespace = 'public'::regnamespace and k.confrelid in ('public.profiles'::regclass, 'auth.users'::regclass)`)).rows.map((r) => r.fk);
  ck("the probe's foreign keys are the test database's", sorted(valuesOf("fk_expected").map((r) => `${r[0]}.${r[1]} -> ${r[2]}`)), sorted(fks));
  ck("the probe has a row for 166, 167 and 168", ["166", "167", "168"].map((n) => new RegExp(`'${n} `).test(PROBE)), [true, true, true]);
  ck("the suites list exactly migration 168 as pending (167 applied 2026-12-02)", PENDING_MIGRATIONS, ["168"]);

  const full = await runProbe(pg);
  ck("full: every row is PASS", failing(full), []);
  const areas = {};
  for (const r of full) areas[r.area] = (areas[r.area] || 0) + 1;
  ck("full: rows in every area", Object.keys(areas).sort(), ["base policy", "definer", "foreign key", "migration", "profile guard", "rls"]);
  ck("full: one RLS row per listed table, plus the catch-all", areas.rls, valuesOf("owned").length + 1);
  ck("full: a definer row for each reachable function (not vacuous)", full.filter((r) => r.area === "definer").length >= 40, true);
  ck("full: the base policy text is printed in full", full.find((r) => r.check_name === "live matches the stand-in: profiles.profiles_self").evidence,
    "live: ALL PERMISSIVE to public using ((id = auth.uid()) OR is_parent_of(id)) with check ((id = auth.uid()) OR is_parent_of(id))");

  // ---- the probe can FAIL: break the test database on purpose ----
  await pg.exec(`
    alter table public.pathway_plan disable row level security;
    alter table public.profiles disable trigger protect_profile_columns_trigger;
    grant execute on function public.increment_scout_usage to authenticated;
    create policy profiles_leak on public.profiles for select using (true);
    alter policy scout_history_read on public.scout_history using (true);
    grant insert on public.profiles to authenticated;
    alter table public.events drop constraint events_created_by_fkey;
    alter table public.events add constraint events_created_by_fkey foreign key (created_by) references public.profiles(id) on delete cascade;
  `);
  await pg.exec(`
    drop policy profiles_linked on public.profiles;
    create policy profiles_linked on public.profiles for select using (exists (select 1 from parent_links where parent_id = auth.uid() and athlete_id = profiles.id));
  `);
  const broken = await runProbe(pg);
  const failed = broken.filter((r) => r.status === "FAIL").map((r) => r.check_name);
  ck("broken: exactly the rows of what was broken FAIL", sorted(failed), sorted([
    "row level security on: pathway_plan",
    "protect_profile_columns_trigger is enabled, BEFORE UPDATE, for each row",
    "service role only: increment_scout_usage",
    "callable by a client role: increment_scout_usage(uuid)",
    "only the known policies on profiles",
    "live matches the stand-in: scout_history.scout_history_read",
    "167 applied: anon and authenticated cannot INSERT or DELETE profiles rows",
    "on delete SET NULL: events.created_by -> public.profiles",
    "166 (withdrawn) has not run: profiles_linked needs an approved link on both sides (126.2)",
  ]));
  ck("broken: the extra policy is printed in the evidence", /profiles_leak: SELECT PERMISSIVE to public using true/.test(broken.find((r) => r.check_name === "only the known policies on profiles").evidence), true);
  await pg.close();

  // ---- live: the pending migrations held back ----
  const live = await openDb({ upTo: "live" });
  const liveRows = await runProbe(live);
  ck("live: the FAIL rows are exactly the pending migrations' rows", failing(liveRows).map((l) => l.split(" | ")[0]),
    migrationRows(liveRows, PENDING_MIGRATIONS).map((r) => `${r.area}: ${r.check_name}`));
  ck("live: each pending migration has a row", migrationRows(liveRows, PENDING_MIGRATIONS).length, PENDING_MIGRATIONS.length);
  ck("live: each FAIL says which file to run", migrationRows(liveRows, PENDING_MIGRATIONS).map((r) => /-> run supabase-migration-16[78]-/.test(r.evidence)), PENDING_MIGRATIONS.map(() => true));
  ck("live: the 167 row PASSes (applied 2026-12-02)", migrationRows(liveRows, ["167"]).map((r) => r.status), ["PASS"]);
  console.log(`live state: ${failing(liveRows).length} FAIL of ${liveRows.length}: ${failing(liveRows).map((l) => l.split(" | ")[0]).join("; ")}`);
  await live.applyPending();
  ck("live, then applyPending(): every row is PASS", failing(await runProbe(live)), []);
  await live.close();

  console.log(`full: ${full.length} rows, ${Object.entries(areas).map(([a, n]) => `${a} ${n}`).join(", ")}`);
  console.log(`time: ${Date.now() - started} ms`);
  console.log(f ? `${p}/${p + f} passed, ${f} FAILED` : `${p}/${p} passed`);
  process.exit(f ? 1 : 0);
})().catch((e) => {
  console.log(`FAIL  ${e.stack || e.message}`);
  console.log(`${p}/${p + f + 1} passed, ${f + 1} FAILED`);
  process.exit(1);
});
