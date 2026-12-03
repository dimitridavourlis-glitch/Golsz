// supabase-schema.sql, run in a real (in-memory) Postgres: tests/_pg.cjs.
//
// Proves the harness the database-rule suites stand on: the schema loads
// with only the named skips, a statement that breaks fails the load, SET ROLE
// really applies row level security (RLS never applies to a superuser, so a
// harness that forgot the role would pass every isolation test), the token
// claims reach auth.uid()/auth.role()/auth.jwt(), and { upTo: "live" } holds
// back exactly the pending migrations (165 and 168), never the applied 167
// between them. CLAUDE.md, "Database rules run in tests".

const fs = require("fs");
const { openDb, createUser, splitStatements, migrationSections, pendingSections, SKIPPED, SCHEMA_PATH } = require("./_pg.cjs");

const started = Date.now();
let p = 0, f = 0;
const ck = (l, a, e) => {
  const ok = JSON.stringify(a) === JSON.stringify(e);
  if (ok) p++; else { f++; console.log(`FAIL  ${l}\n      got:      ${JSON.stringify(a)}\n      expected: ${JSON.stringify(e)}`); }
};
const one = async (q, sql, params) => (await q.query(sql, params)).rows[0];

(async () => {
  // ---- The statement splitter (pure) ----
  const texts = (sql) => splitStatements(sql).map((s) => s.text);
  ck("splits at top-level semicolons only", texts("select 1; -- a; b\nselect 'x;y'; select 1 as \"a;b\";"),
    ["select 1;", "select 'x;y';", "select 1 as \"a;b\";"]);
  ck("dollar-quoted bodies stay whole", texts("do $$ begin perform 1; end $$; select $t$ ; $t$;"),
    ["do $$ begin perform 1; end $$;", "select $t$ ; $t$;"]);
  ck("$1 is a parameter, not a quote", texts("create function f(int) returns int language sql as $$ select $1; $$; select 2;"),
    ["create function f(int) returns int language sql as $$ select $1; $$;", "select 2;"]);
  ck("E'' strings honour backslash escapes", texts("select E'a\\';b'; select 2;"), ["select E'a\\';b';", "select 2;"]);
  ck("nested block comments are skipped", texts("/* a /* b; */ c; */ select 1;"), ["select 1;"]);
  ck("each statement keeps its first line", splitStatements("-- c\n\nselect 1;\n  select\n 2;").map((s) => s.line), [3, 4]);

  // ---- { upTo: "live" } holds back exactly the pending sections ----
  // One instance shows both states: live first, then applyPending() runs the
  // held-back statements through the same loader, which is the full mode.
  const schema = fs.readFileSync(SCHEMA_PATH, "utf8");
  const sts = splitStatements(schema);
  const sections = migrationSections(schema);
  const held = pendingSections(schema);
  ck("live holds back the pending sections that hold SQL", held.map((s) => s.id), ["165", "168"]);
  ck("each held-back section is marked NOT YET APPLIED", held.every((s) => /NOT YET APPLIED/.test(s.title)), true);
  ck("167 sits between them and is marked APPLIED", sections.filter((s) => s.id === "167").map((s) => s.title), ["APPLIED 2026-12-02."]);
  const sectionAt = (st) => sections.filter((s) => s.offset < st.offset).pop();
  const dropped = sts.filter((st) => held.some((s) => s.offset === (sectionAt(st) || {}).offset));
  ck("the held-back statements are the pending sections' own (165: 17, 168: 3)", dropped.length, 20);
  const pg = await openDb({ upTo: "live" });
  ck("openDb reports what live held back", pg.heldBack, ["165", "168"]);
  ck("live applied all but the held-back statements", pg.applied.length + pg.skipped.length, sts.length - dropped.length);
  const has = async (sql) => (await one(pg, sql)).n;
  const NAME_LEN = "select count(*)::int as n from pg_constraint where conname = 'outreach_targets_name_len'";
  const TOUCH = "select count(*)::int as n from pg_trigger where tgname = 'outreach_targets_touch_updated_at'";
  const PROFILE_INSERT_DELETE = `select (has_table_privilege('authenticated', 'public.profiles', 'insert')
    or has_table_privilege('authenticated', 'public.profiles', 'delete')
    or has_table_privilege('anon', 'public.profiles', 'insert')
    or has_table_privilege('anon', 'public.profiles', 'delete')) as n`;
  const PRIVATE_EVENTS = "select (pg_get_functiondef('admin_delete_profile_data(uuid)'::regprocedure) like '%visibility = ''private''%') as n";
  ck("live: 165's name cap is absent", await has(NAME_LEN), 0);
  ck("live: 165's updated_at trigger is absent", await has(TOUCH), 0);
  ck("live: 168's private-events delete is absent", await has(PRIVATE_EVENTS), false);
  ck("live: 167 is in effect (no client role may INSERT or DELETE profiles)", await has(PROFILE_INSERT_DELETE), false);
  await pg.applyPending();
  ck("full: nothing held back any more", pg.heldBack, []);
  ck("full: 165's name cap is present", await has(NAME_LEN), 1);
  ck("full: 165's updated_at trigger is present", await has(TOUCH), 1);
  ck("full: 168's private-events delete is present", await has(PRIVATE_EVENTS), true);

  // ---- The whole schema loads ----
  ck("every statement was applied or skipped", pg.applied.length + pg.skipped.length, pg.statementCount);
  ck("the schema has hundreds of statements (splitter found them)", pg.statementCount > 700, true);
  ck("every skip is on the named list", pg.skipped.every((s) => SKIPPED.some((e) => e.name === s.name)), true);
  ck("every named skip has a reason", SKIPPED.every((e) => typeof e.reason === "string" && e.reason.length > 20), true);
  ck("no named skip is stale (each one still fails)", pg.unusedSkips.map((e) => e.name), []);
  ck("skipped statements", pg.skipped.map((s) => `${s.name} @${s.line}`), [`pg_net extension @${schema.split("\n").findIndex((l) => /^create extension if not exists pg_net\b/.test(l)) + 1}`]);
  for (const s of pg.skipped) console.log(`  skipped line ${s.line}: ${s.name}: ${s.reason} (${s.error})`);

  // ---- A statement that breaks fails the load (negative control) ----
  const at = sts[20];
  const broken = schema.slice(0, at.offset) + "select * from no_such_table_in_schema;\n" + schema.slice(at.offset);
  let brokenErr = null;
  try { const b = await openDb({ schemaSql: broken }); await b.close(); } catch (e) { brokenErr = e.message; }
  ck("a broken statement fails the load", brokenErr !== null, true);
  ck("the failure names the statement's line", !!brokenErr && brokenErr.includes(`supabase-schema.sql line ${at.line} `), true);
  ck("the failure says it is not on the named list", !!brokenErr && brokenErr.includes("not on SKIPPED"), true);

  // ---- Positive control: SET ROLE applies RLS ----
  const a = await createUser(pg, { email: "a@example.test", fullName: "Athlete A" });
  const b = await createUser(pg, { email: "b@example.test", fullName: "Athlete B" });
  ck("sign-up trigger made both profiles", (await one(pg, "select count(*)::int as n from profiles where id in ($1, $2)", [a, b])).n, 2);
  ck("sign-up trigger made both athletes rows", (await one(pg, "select count(*)::int as n from athletes where id in ($1, $2)", [a, b])).n, 2);
  await pg.query("insert into scout_history (user_id, messages) values ($1, '[]'), ($2, '[]')", [a, b]);
  await pg.exec("create table rls_off_scratch (user_id uuid, note text)");
  await pg.query("insert into rls_off_scratch values ($1, 'a'), ($2, 'b')", [a, b]);
  ck("scratch table has RLS off", (await one(pg, "select relrowsecurity from pg_class where relname = 'rls_off_scratch'")).relrowsecurity, false);
  ck("scout_history has RLS on", (await one(pg, "select relrowsecurity from pg_class where relname = 'scout_history'")).relrowsecurity, true);
  ck("the superuser sees B's scout_history row", (await one(pg, "select count(*)::int as n from scout_history where user_id = $1", [b])).n, 1);
  ck("the superuser has no token: auth.role() is null", (await one(pg, "select auth.role() as r")).r, null);

  const asA = await pg.asUser(a, async (tx) => ({
    who: await one(tx, "select current_user as u, (select rolsuper from pg_roles where rolname = current_user) as su"),
    uid: (await one(tx, "select auth.uid() as id")).id,
    role: (await one(tx, "select auth.role() as r")).r,
    aal: (await one(tx, "select auth.jwt() ->> 'aal' as aal")).aal,
    ownRows: (await one(tx, "select count(*)::int as n from scout_history where user_id = $1", [a])).n,
    bRls: (await one(tx, "select count(*)::int as n from scout_history where user_id = $1", [b])).n,
    bNoRls: (await one(tx, "select count(*)::int as n from rls_off_scratch where user_id = $1", [b])).n,
  }));
  ck("asUser runs as authenticated", asA.who.u, "authenticated");
  ck("authenticated is not a superuser", asA.who.su, false);
  ck("auth.uid() is the user", asA.uid, a);
  ck("auth.role() is authenticated", asA.role, "authenticated");
  ck("the token's aal defaults to aal1", asA.aal, "aal1");
  ck("A sees A's own scout_history row", asA.ownRows, 1);
  ck("RLS ON: A sees none of B's scout_history rows", asA.bRls, 0);
  ck("RLS OFF: A sees B's scratch row", asA.bNoRls, 1);
  ck("asUser can carry aal2", (await pg.asUser(a, (tx) => one(tx, "select auth.jwt() ->> 'aal' as aal"), { aal: "aal2" })).aal, "aal2");
  ck("the role ends with the transaction", (await one(pg, "select current_user as u")).u, "postgres");

  const asAnon = await pg.asAnon(async (tx) => ({
    u: (await one(tx, "select current_user as u")).u,
    uid: (await one(tx, "select auth.uid() as id")).id,
    role: (await one(tx, "select auth.role() as r")).r,
  }));
  ck("asAnon runs as anon with no user", asAnon, { u: "anon", uid: null, role: "anon" });

  const asSvc = await pg.asService(async (tx) => ({
    u: (await one(tx, "select current_user as u")).u,
    role: (await one(tx, "select auth.role() as r")).r,
    all: (await one(tx, "select count(*)::int as n from scout_history where user_id in ($1, $2)", [a, b])).n,
  }));
  ck("asService runs as service_role, which bypasses RLS", asSvc, { u: "service_role", role: "service_role", all: 2 });

  await pg.close();
  console.log(`time: ${Date.now() - started} ms (budget 20000 ms)`);
  console.log(f ? `${p}/${p + f} passed, ${f} FAILED` : `${p}/${p} passed`);
  process.exit(f ? 1 : 0);
})().catch((e) => {
  console.log(`FAIL  ${e.stack || e.message}`);
  console.log(`${p}/${p + f + 1} passed, ${f + 1} FAILED`);
  process.exit(1);
});
