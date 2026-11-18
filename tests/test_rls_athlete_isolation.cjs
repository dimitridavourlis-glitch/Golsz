// One athlete can't read or change another's records (AVA job 250, t2).
//
// Runs supabase-schema.sql in PGlite (tests/_pg.cjs) twice: as the live
// database stands today ({ upTo: "live" }, which holds back every section
// marked NOT YET APPLIED) and with the pending migrations applied. Seeds
// athletes A and B and a third user C, then, signed in as A and as anon:
//   1. named tables: SELECT, UPDATE (reassign B's row to A), DELETE and an
//      INSERT that claims B's id, each refused or matching nothing, and B's
//      rows unchanged afterwards (read as service_role);
//   2. a sweep driven by the catalog: every public table or view with a
//      column referencing profiles(id)/auth.users(id), or named
//      user_id/athlete_id/owner_id, has RLS on (views: security_invoker),
//      has a seeded row of B's, and shows A and anon none of B's rows. A new
//      table nobody seeded fails here. ALLOWLIST names what may show, and why;
//   3. a parent reads a child only through an APPROVED parent_links row, and
//      a pending link shows each side the other's name and photo only;
//   4. the shared-Passport RPC returns only the shared fields.
// A guarantee that holds only after a pending migration is listed under
// "open on live" in the live run, so the output says what production has.

const fs = require("fs");
const path = require("path");
const { openDb, createUser, splitStatements } = require("./_pg.cjs");

const started = Date.now();
let p = 0, f = 0;
const ck = (l, a, e) => {
  const ok = JSON.stringify(a) === JSON.stringify(e);
  if (ok) p++; else { f++; console.log(`FAIL  ${l}\n      got:      ${JSON.stringify(a)}\n      expected: ${JSON.stringify(e)}`); }
};
const ident = (s) => `"${String(s).replace(/"/g, '""')}"`;

// Owned but deliberately readable beyond the owner. mayShow is the SQL
// predicate for the rows A or anon may see; any other row of B's still fails.
const ALLOWLIST = {
  posts: { mayShow: "true", reason: "Feed posts are published content; posts_read decides who sees them (author, linked parent, admin today)." },
  post_likes: { mayShow: "true", reason: "A like is a public reaction to a post; post_likes_read shows each person only their own today." },
  follows: { mayShow: "true", reason: "Who follows whom is the social graph; follows_read limits it to the two people involved and admins today." },
  public_profile_names: { owners: ["id"], mayShow: "true", reason: "Name, occupation, badge and photo for Feed/Discover; security_invoker, so profiles' RLS still decides." },
  events: { mayShow: "visibility = 'public'", reason: "Admin-curated public events are a directory; a user's private opportunities stay private." },
};

// The named tables of the brief: each gets the four direct attacks.
const NAMED = [
  "profiles", "athletes", "pathway_plan", "scout_history", "scout_conversation_summaries",
  "outreach_targets", "athlete_benchmarks", "scout_daily_usage", "daily_activity",
  "messages", "push_subscriptions", "passport_share_tokens",
];

// Values for NOT NULL columns the generic seeder cannot guess (CHECK lists).
const SEED_OVERRIDES = {
  athlete_outcomes: { outcome_type: "'trial_obtained'" },
  athlete_schedule: { activity_type: "'training'" },
  content_reports: { target_type: "'profile'" },
  development_plan_items: { focus_area: "'training'" },
  events: { visibility: "'private'" },
  pathway_plan: { pathway_type: "'other'" },
  scout_memory: { type: "'FACT'" },
  scout_research_cache: { scope: "'athlete'" },
};

// The fields a shared Passport may carry: 158.6's get_public_passport_by_token.
const SHARED_KEYS = [
  "avatar_url", "benchmarks", "bio", "club_name", "country", "foot", "full_name", "grad_year",
  "height_cm", "highlights", "identity_verified", "occupation", "position", "recruiting_status",
  "shows_benchmarks", "shows_timeline", "sport", "timeline", "verified_tier", "weight_kg",
];

// Guarantees that hold only once a migration still marked NOT YET APPLIED
// runs: { "<guarantee name>": "<migration number>" }. Empty: every guarantee
// in this suite holds on live today.
const PENDING_FIXES = {};

// 158.6 (applied live 2026-10-22) keeps its function bodies only in its own
// file, so the passport RPCs are loaded from there, verbatim.
function migration158Passport() {
  const sql = fs.readFileSync(path.join(__dirname, "..", "supabase-migration-158-access-hardening.sql"), "utf8");
  const from = sql.indexOf("-- 158.6 —");
  const to = sql.indexOf("-- 158.7 —");
  if (from < 0 || to < from) throw new Error("158.6 not found in supabase-migration-158-access-hardening.sql");
  return splitStatements(sql.slice(from, to)).map((s) => s.text).filter((t) => /^create or replace function get_public_passport/i.test(t));
}

async function catalog(pg) {
  const r = await pg.query(`
    select c.relname as name, c.relkind as kind, c.relrowsecurity as rls,
      coalesce('security_invoker=true' = any(c.reloptions), false) as invoker,
      array(
        select a.attname::text from pg_attribute a
        where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
          and (a.attname in ('user_id', 'athlete_id', 'owner_id') or exists (
            select 1 from pg_constraint k where k.conrelid = c.oid and k.contype = 'f'
              and k.confrelid in ('public.profiles'::regclass, 'auth.users'::regclass)
              and a.attnum = any(k.conkey)))
        order by a.attnum) as owners
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm')
    order by c.relname`);
  return r.rows
    .map((t) => ({ ...t, owners: t.owners.length ? t.owners : (ALLOWLIST[t.name] && ALLOWLIST[t.name].owners) || [] }))
    .filter((t) => t.owners.length);
}

// An INSERT for one row of `table` owned by $1 (other owner columns $2):
// NOT NULL columns without a default get a value by type, a foreign key gets
// an existing row of its target, SEED_OVERRIDES wins.
async function seedInsert(pg, table, owners, extra = {}) {
  const cols = (await pg.query(`
    select a.attname::text as col, format_type(a.atttypid, a.atttypmod) as type, t.typtype as typtype, a.atttypid as typid,
      (select format('(select %I from %s limit 1)', fa.attname, k.confrelid::regclass)
         from pg_constraint k join pg_attribute fa on fa.attrelid = k.confrelid and fa.attnum = k.confkey[1]
        where k.conrelid = a.attrelid and k.contype = 'f' and a.attnum = k.conkey[1] limit 1) as fk
    from pg_attribute a join pg_type t on t.oid = a.atttypid
    where a.attrelid = $1::regclass and a.attnum > 0 and not a.attisdropped
      and (a.attnotnull and not a.atthasdef and a.attidentity = '' and a.attgenerated = '' or a.attname = any($2))
    order by a.attnum`, [`public.${table}`, owners])).rows;
  const over = { ...SEED_OVERRIDES[table], ...extra };
  const names = [], values = [];
  for (const c of cols) {
    let v;
    if (c.col in over) v = over[c.col];
    else if (owners.includes(c.col)) v = c.col === owners[0] ? "$1::uuid" : "$2::uuid";
    else if (c.fk) v = c.fk;
    else if (c.typtype === "e") v = `(select enumlabel::${c.type} from pg_enum where enumtypid = ${c.typid} order by enumsortorder limit 1)`;
    else if (/^uuid/.test(c.type)) v = "gen_random_uuid()";
    else if (/\[\]$/.test(c.type)) v = "'{}'";
    else if (/^(text|character)/.test(c.type)) v = "'seed'";
    else if (/^(integer|smallint|bigint|numeric|real|double)/.test(c.type)) v = "1";
    else if (/^boolean/.test(c.type)) v = "false";
    else if (/^date/.test(c.type)) v = "current_date";
    else if (/^timestamp/.test(c.type)) v = "now()";
    else if (/^jsonb?/.test(c.type)) v = "'{}'";
    else throw new Error(`seed ${table}.${c.col}: no value for type ${c.type}; add it to SEED_OVERRIDES`);
    names.push(ident(c.col));
    values.push(v);
  }
  for (const [col, v] of Object.entries(over)) if (!names.includes(ident(col))) { names.push(ident(col)); values.push(v); }
  const sql = `insert into public.${ident(table)} (${names.join(", ")}) values (${values.join(", ")})`;
  return { sql, args: (b, c) => (values.includes("$2::uuid") ? [b, c] : [b]) };
}

const whereOwned = (owners, from = 1) => owners.map((o) => `${ident(o)} in ($${from}::uuid, $${from + 1}::uuid)`).join(" or ");

async function snapshot(pg, t, ids) {
  return pg.asService(async (tx) => (await tx.query(
    `select coalesce(json_agg(r order by r::text), '[]')::text as rows from (select row_to_json(x) as r from public.${ident(t.name)} x where ${whereOwned(t.owners)}) s`,
    ids)).rows[0].rows);
}

// Runs one statement inside the role's transaction; a refusal is an error
// with SQLSTATE 42501 (RLS check or missing privilege). A statement that
// succeeds is COMMITTED, so an attack that got through stays in place for the
// "unchanged afterwards" snapshot to catch.
async function attempt(pg, as, sql, params) {
  try { return { rows: (await as((tx) => tx.query(sql, params))).rows.length }; }
  catch (e) { if (!e.code) throw e; return { code: e.code, error: e.message }; }
}

async function runMode(mode) {
  const pg = await openDb({ upTo: mode });
  const label = (s) => `[${mode}] ${s}`;
  const openOnLive = [];
  // An isolation check. One named in PENDING_FIXES that fails in the live run
  // is reported as open on live instead; it is asserted once applied.
  const guarantee = (name, actual, expected = true) => {
    const holds = JSON.stringify(actual) === JSON.stringify(expected);
    if (mode === "live" && !holds && PENDING_FIXES[name]) { openOnLive.push(`${name} (fixed by migration ${PENDING_FIXES[name]}, NOT YET APPLIED)`); return; }
    ck(label(name), actual, expected);
  };

  for (const st of migration158Passport()) await pg.exec(st);

  const A = await createUser(pg, { email: "athlete.a@example.test", fullName: "Athlete A" });
  const B = await createUser(pg, { email: "athlete.b@example.test", fullName: "Athlete B", dob: "1996-04-12" });
  const C = await createUser(pg, { email: "third.c@example.test", fullName: "Third C" });
  const asA = (fn) => pg.asUser(A, fn);
  const asAnon = (fn) => pg.asAnon(fn);

  // ---- Seed one row of B's in every owned table (two passes: foreign keys) ----
  const tables = await catalog(pg);
  const swept = tables.filter((t) => t.kind !== "v" && t.kind !== "m");
  const seedErrors = {};
  for (let pass = 0; pass < 2; pass++) {
    for (const t of swept) {
      const have = (await pg.query(`select count(*)::int as n from public.${ident(t.name)} where ${whereOwned(t.owners)}`, [B, C])).rows[0].n;
      if (have) { delete seedErrors[t.name]; continue; }
      try { const ins = await seedInsert(pg, t.name, t.owners); await pg.query(ins.sql, ins.args(B, C)); delete seedErrors[t.name]; }
      catch (e) { seedErrors[t.name] = e.message; }
    }
  }
  const events = tables.find((t) => t.name === "events");
  const publicEvent = await seedInsert(pg, "events", events.owners, { visibility: "'public'" });
  await pg.query(publicEvent.sql, publicEvent.args(B, C));
  await pg.query("update athletes set club_name = 'B Club', country = 'Canada', show_club = false, show_country = true where id = $1", [B]);

  // ---- 1. Named tables: four direct attacks each, as A and as anon ----
  for (const name of NAMED) {
    const t = tables.find((x) => x.name === name);
    ck(label(`${name} is a swept, owned table`), !!t, true);
    if (!t) continue;
    const before = await snapshot(pg, t, [B, C]);
    ck(label(`${name}: B has a row to attack`), before !== "[]", true);
    for (const [who, as, uid] of [["A", asA, A], ["anon", asAnon, null]]) {
      const sel = await attempt(pg, as, `select 1 from public.${ident(name)} where ${whereOwned(t.owners)}`, [B, C]);
      guarantee(`${name}: ${who} SELECT of B's rows returns none`, sel.rows === 0 || sel.code === "42501");
      const upd = await attempt(pg, as, `update public.${ident(name)} set ${ident(t.owners[0])} = $3::uuid where ${whereOwned(t.owners)} returning 1`, [B, C, uid || A]);
      guarantee(`${name}: ${who} UPDATE of B's rows changes none`, upd.rows === 0 || upd.code === "42501");
      const del = await attempt(pg, as, `delete from public.${ident(name)} where ${whereOwned(t.owners)} returning 1`, [B, C]);
      guarantee(`${name}: ${who} DELETE of B's rows removes none`, del.rows === 0 || del.code === "42501");
      const forged = await seedInsert(pg, name, t.owners);
      const ins = await attempt(pg, as, forged.sql, forged.args(B, C));
      guarantee(`${name}: ${who} INSERT claiming B's id is refused (42501)`, ins.code, "42501");
    }
    guarantee(`${name}: B's rows unchanged afterwards (service_role)`, await snapshot(pg, t, [B, C]), before);
  }

  // ---- 2. Catalog sweep ----
  ck(label("every owned table could be seeded (add SEED_OVERRIDES for a new one)"), seedErrors, {});
  for (const t of tables) {
    const allow = ALLOWLIST[t.name];
    if (t.kind === "v" || t.kind === "m") {
      guarantee(`view ${t.name} runs as the caller or is allowlisted`, t.invoker || !!allow);
    } else {
      guarantee(`${t.name} has RLS on`, t.rls);
      const seeded = (await pg.asService((tx) => tx.query(`select count(*)::int as n from public.${ident(t.name)} where ${whereOwned(t.owners)}`, [B, C]))).rows[0].n;
      ck(label(`${t.name}: B has a seeded row (the sweep is not vacuous)`), seeded > 0, true);
    }
    const hidden = allow ? `(${whereOwned(t.owners)}) and not coalesce((${allow.mayShow}), false)` : whereOwned(t.owners);
    for (const [who, as] of [["A", asA], ["anon", asAnon]]) {
      const r = await attempt(pg, as, `select 1 from public.${ident(t.name)} where ${hidden}`, [B, C]);
      guarantee(`${t.name}: ${who} sees none of B's rows${allow ? " outside the allowlist" : ""}`, r.rows === 0 || r.code === "42501");
    }
  }
  const allowedSeen = [];
  for (const name of Object.keys(ALLOWLIST)) {
    const t = tables.find((x) => x.name === name);
    ck(label(`allowlisted ${name} exists and has a reason`), !!t && ALLOWLIST[name].reason.length > 20, true);
    if (!t) continue;
    const r = await attempt(pg, asA, `select 1 from public.${ident(name)} where ${whereOwned(t.owners)}`, [B, C]);
    allowedSeen.push(`${name} ${r.rows == null ? "refused" : r.rows}`);
  }

  // ---- 3. Parents: only an APPROVED link opens a child's records ----
  // D is a fresh user: the sweep's seed already put B and C in a parent_links row.
  const D = await createUser(pg, { email: "parent.d@example.test", fullName: "Parent D" });
  const asD = (fn) => pg.asUser(D, fn);
  const asB = (fn) => pg.asUser(B, fn);
  const requested = await asD((tx) => tx.query("select request_parent_link('athlete.b@example.test', 'parent') as ok"));
  ck(label("any signed-in user can file a link request by email"), requested.rows[0].ok, true);
  const childView = (tx) => Promise.all(["profiles", "athletes", "pathway_plan", "scout_history"].map(async (n) => {
    const col = n === "profiles" || n === "athletes" ? "id" : "user_id";
    return `${n}:${(await tx.query(`select 1 from public.${n} where ${col} = $1`, [B])).rows.length}`;
  }));
  const profileOf = (id) => async (tx) => (await tx.query("select 1 from public.profiles where id = $1", [id])).rows.length;
  // 126.2: while a link is pending, each side gets the other's name and photo
  // from pending_parent_link_names(), never the profiles row.
  const pendingNames = (tx) => tx.query("select * from pending_parent_link_names() order by id");
  ck(label("pending link: the requester reads none of the athlete's records"), await asD(childView), ["profiles:0", "athletes:0", "pathway_plan:0", "scout_history:0"]);
  ck(label("pending link: the athlete cannot read the requester's profile row"), await asB(profileOf(D)), 0);
  const namesForD = await asD(pendingNames);
  ck(label("pending link: pending_parent_link_names() shows the requester only the athlete"), namesForD.rows.map((r) => r.id), [B]);
  ck(label("pending link: pending_parent_link_names() returns id, full_name, avatar_url only"), namesForD.fields.map((c) => c.name), ["id", "full_name", "avatar_url"]);
  ck(label("pending_parent_link_names(): A, with no link, gets nothing"), (await asA(pendingNames)).rows.length, 0);
  ck(label("pending_parent_link_names(): anon is refused"), (await attempt(pg, asAnon, "select * from pending_parent_link_names()")).code, "42501");
  const approved = await asB((tx) => tx.query("update parent_links set approved_at = now() where parent_id = $1 and athlete_id = $2 returning 1", [D, B]));
  ck(label("the child approves the parent's request"), approved.rows.length, 1);
  ck(label("approved link: the parent reads the child's records"), await asD(childView), ["profiles:1", "athletes:1", "pathway_plan:1", "scout_history:1"]);
  ck(label("approved link: the athlete reads the parent's profile row"), await asB(profileOf(D)), 1);
  ck(label("approved link: pending_parent_link_names() no longer lists it"), (await asD(pendingNames)).rows.length, 0);
  ck(label("approved link: A, not linked, still reads none"), await asA(childView), ["profiles:0", "athletes:0", "pathway_plan:0", "scout_history:0"]);

  // ---- 4. The shared Passport carries only the shared fields ----
  const token = (await pg.query("select token from passport_share_tokens where user_id = $1 limit 1", [B])).rows[0].token;
  const shared = (await asAnon((tx) => tx.query("select get_public_passport_by_token($1) as j", [token]))).rows[0].j;
  ck(label("shared Passport: anon gets B's card"), shared && shared.full_name, "Athlete B");
  ck(label("shared Passport: exactly the shared fields"), Object.keys(shared || {}).sort(), SHARED_KEYS);
  const text = JSON.stringify(shared);
  ck(label("shared Passport: no dob, plan or email anywhere in it"), [/1996-04-12/.test(text), /athlete\.b@example\.test/.test(text), /"plan"/.test(text)], [false, false, false]);
  ck(label("shared Passport: hidden club is null, shown country is there"), [shared.club_name, shared.country], [null, "Canada"]);
  await pg.query("update passport_share_tokens set revoked = true where token = $1", [token]);
  ck(label("shared Passport: a revoked link returns nothing"), (await asAnon((tx) => tx.query("select get_public_passport_by_token($1) as j", [token]))).rows[0].j, null);
  ck(label("shared Passport: an unknown link returns nothing"), (await asAnon((tx) => tx.query("select get_public_passport_by_token('nope') as j"))).rows[0].j, null);

  console.log(`[${mode}] swept ${tables.length} owned tables and views (${swept.length} tables seeded with B's rows); allowlisted, rows of B's A sees: ${allowedSeen.join(", ")}`);
  console.log(`[${mode}] open on live: ${openOnLive.length ? openOnLive.join("; ") : "none"}`);
  await pg.close();
  return openOnLive;
}

(async () => {
  const live = await runMode("live");
  const full = await runMode("all");
  ck("each pending fix is open on live and closed once applied", [live.length, full.length], [Object.keys(PENDING_FIXES).length, 0]);
  console.log(`time: ${Date.now() - started} ms`);
  console.log(f ? `${p}/${p + f} passed, ${f} FAILED` : `${p}/${p} passed`);
  process.exit(f ? 1 : 0);
})().catch((e) => {
  console.log(`FAIL  ${e.stack || e.message}`);
  console.log(`${p}/${p + f + 1} passed, ${f + 1} FAILED`);
  process.exit(1);
});
