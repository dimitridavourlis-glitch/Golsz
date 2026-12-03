// No one can give themselves a paid plan or admin rights (AVA job 250, t3).
//
// Runs supabase-schema.sql in PGlite (tests/_pg.cjs), as the live database
// stands ({ upTo: "live" }) and with the pending migrations applied, then:
//   1. signed in as athlete A, an UPDATE of A's own profiles row that sets one
//      protected column AND full_name: full_name is saved, the protected column
//      keeps its old value. "Protected" is every column of profiles except the
//      trigger's own self-editable list (161.3's default-deny), read from the
//      catalog, so a column added tomorrow is tried tomorrow. plan may only move
//      DOWN to free: starter is the paid Basic tier since migration 048;
//   2. sign-up metadata claiming plan, admin or billing flags is ignored by the
//      real handle_new_user();
//   3. A cannot INSERT a profiles row, nor delete theirs and insert a new one
//      (an INSERT never reaches the BEFORE UPDATE trigger; migration 167,
//      applied 2026-12-02, closes it, and a copy of the schema without 167
//      shows the same script landing, so the check is not vacuous);
//   4. every SECURITY DEFINER function anon or authenticated may EXECUTE is on
//      CALLABLE with a reason, and the ones that could grant power or money are
//      refused to A;
//   5. a moderator (161) cannot change plan, admin or the other owner-only
//      columns, on anyone's row; an owner can (the check is not vacuous);
// and, server side, 6. api/scout.js's profile_updates and scout_context_updates
// writers (lifted from the source, fetch mocked) send no protected key, even
// when the model's reply names them: api/scout.js writes with the service-role
// key, which the trigger exempts, so its field maps are the only filter.

const fs = require("fs");
const path = require("path");
const { openDb, createUser, SCHEMA_PATH } = require("./_pg.cjs");

const ROOT = path.join(__dirname, "..");
const started = Date.now();
let p = 0, f = 0;
const ck = (l, a, e) => {
  const ok = JSON.stringify(a) === JSON.stringify(e);
  if (ok) p++; else { f++; console.log(`FAIL  ${l}\n      got:      ${JSON.stringify(a)}\n      expected: ${JSON.stringify(e)}`); }
};
const ident = (s) => `"${String(s).replace(/"/g, '""')}"`;

// protect_profile_columns()'s v_self_editable (161.3). Checked against the
// function's stored source below: adding a column there is a security
// decision, and this suite makes it a visible one.
const SELF_EDITABLE = [
  "full_name", "occupation", "avatar_url", "goal_text", "goal_defined", "goal_source",
  "goal_updated_at", "onboarding_conversion_shown", "passport_public", "plan",
];

// The columns the job's brief names; each must exist and come back unchanged.
const NAMED = {
  plan: ["'pro'", "'elite'", "'starter'"],
  is_admin: ["true"],
  admin_role: ["'owner'", "'moderator'"],
  is_banned: ["true"],
  verified_tier: ["'elite'"],
  full_access: ["true"],
  ai_unlimited: ["true"],
  stripe_customer_id: ["'cus_forged'"],
  cancel_at_period_end: ["true"],
  parent_managed: ["true"],
};

// SECURITY DEFINER functions (they bypass RLS) that anon or authenticated may
// EXECUTE, and why that is safe. Trigger functions are not listed: Postgres
// refuses a direct call to one, which the sweep checks. A new definer function
// granted to a client role fails the sweep until it is added here.
const OWN_ROW = "acts only on auth.uid()'s own rows (stamps the caller itself); cannot touch plan or admin columns";
const ADMIN_GATED = "opens with an is_admin() check; refused to A below";
const READ_ONLY = "read-only; returns no plan, admin or billing column and writes nothing";
const CALLABLE = {
  admin_analytics_counts: ADMIN_GATED,
  admin_get_model_config: ADMIN_GATED,
  admin_list_knowledge_candidates: ADMIN_GATED,
  admin_moderation_stats: ADMIN_GATED,
  admin_review_appeal: ADMIN_GATED,
  admin_review_knowledge: ADMIN_GATED,
  admin_review_verification: ADMIN_GATED,
  admin_scout_cache_stats: ADMIN_GATED,
  admin_scout_cost_by_plan: ADMIN_GATED,
  admin_scout_cost_summary: ADMIN_GATED,
  admin_scout_debug: ADMIN_GATED,
  admin_scout_margin_summary: ADMIN_GATED,
  admin_scout_model_mix: ADMIN_GATED,
  admin_scout_top_cost_users: ADMIN_GATED,
  admin_update_model_config: ADMIN_GATED,
  log_admin_action: `${ADMIN_GATED}; stamps admin_id = auth.uid() (030)`,
  resolve_error_log_item: ADMIN_GATED,
  resolve_moderation_item: ADMIN_GATED,
  reset_scout_intelligence: ADMIN_GATED,
  can_message: "boolean predicate behind messages_write (037); reads a block/request pair, writes nothing",
  is_admin: "boolean: is the CALLER an admin; RLS policies call it",
  is_admin_owner: "boolean: is the CALLER an owner admin (161)",
  is_banned: "boolean RLS helper; reveals one flag, writes nothing",
  is_parent_of: "boolean RLS helper: an approved parent_links row from the caller",
  is_restricted_minor: "boolean RLS helper; reveals one flag, writes nothing",
  create_passport_share_token: `${OWN_ROW} (a share token for the caller's Passport)`,
  revoke_passport_share_token: `${OWN_ROW} (the caller's own share token)`,
  ensure_message_request: `${OWN_ROW} (sender_id = auth.uid(), 037)`,
  respond_to_message_request: `${OWN_ROW} (only rows where recipient_id = auth.uid(), 037)`,
  record_activity_ping: `${OWN_ROW} (the caller's daily_activity minutes, 031)`,
  sync_athlete_actions: `${OWN_ROW} (athlete_actions rebuilt from the caller's own pathway_plan, 152/155)`,
  request_parent_link: "files a PENDING link with the caller as parent; only the athlete approves it (t2 suite)",
  pending_parent_link_names: "126.2: the other side of the caller's own pending links, id/name/photo only",
  reserve_trial_question: "refuses p_user other than auth.uid() unless admin (126.3b); refused to A for B below",
  release_trial_question: "refuses p_user other than auth.uid() unless admin (126.3b); refused to A for B below",
  set_athlete_context_field: "125: one allowlisted scout_context field, for the caller or their approved child; refused to A for B below",
  log_client_error: "anon by design (a crash before sign-in); inserts one error_log row stamped with auth.uid()",
  get_public_passport: "the shared Passport for a signed-out coach; shared fields only (t2 suite)",
  get_public_passport_by_token: "the shared Passport for a signed-out coach; shared fields only (t2 suite)",
  search_events: `Scout's event search; ${READ_ONLY}`,
  search_golsz_knowledge: `Scout's knowledge search; ${READ_ONLY}`,
};

// Must stay out of reach of every client role: each one meters, merges or
// deletes for a user id it is GIVEN, trusting the caller (api/*.js with the
// service-role key) to have checked who that is.
const SERVICE_ONLY = ["increment_scout_usage", "reserve_scout_question", "merge_scout_context", "admin_delete_profile_data"];

// Guarantees that hold only once a migration still marked NOT YET APPLIED runs.
// Empty since 167 was applied (2026-12-02): the live run must hold them all.
const PENDING_FIXES = {};

// 167's statement (supabase-schema.sql section 167); the control removes it.
const REVOKE_167 = "revoke insert, delete on public.profiles from anon, authenticated;";

async function attempt(as, sql, params) {
  try { return { rows: (await as((tx) => tx.query(sql, params))).rows }; }
  catch (e) { if (!e.code) throw e; return { code: e.code, error: e.message }; }
}

const forgedRow = "insert into public.profiles (id, full_name, plan, is_admin, admin_role, ai_unlimited, full_access) values ($1, 'Forged', 'elite', true, 'owner', true, true)";

// One transaction, as a script would: clear the row's dependants the athlete
// may delete, delete the row, insert a promoted one. Returns what is left.
async function deleteThenInsert(pg, email) {
  const G = await createUser(pg, { email, fullName: "Re Insert" });
  await pg.asUser(G, async (tx) => {
    await tx.query("delete from public.athletes where id = $1", [G]);
    await tx.query("delete from public.profiles where id = $1", [G]);
    await tx.query(forgedRow, [G]);
  }).catch((err) => { if (!err.code) throw err; });
  const g = (await pg.asService((tx) => tx.query("select to_jsonb(p) as r from public.profiles p where id = $1", [G]))).rows[0]?.r || null;
  return { exists: !!g, plan: g && g.plan, is_admin: g && g.is_admin, ai_unlimited: g && g.ai_unlimited };
}

// A value different from the column's current one, by type. The trigger runs
// before CHECK constraints, so a value a CHECK would refuse still tests it.
function forgedValue(c) {
  if (NAMED[c.col]) return NAMED[c.col];
  const col = ident(c.col);
  if (c.typtype === "e") return [`(select enumlabel::${c.type} from pg_enum where enumtypid = ${c.typid} and enumlabel::text is distinct from ${col}::text order by enumsortorder limit 1)`];
  if (/^boolean/.test(c.type)) return [`not coalesce(${col}, false)`];
  if (/^uuid/.test(c.type)) return ["gen_random_uuid()"];
  if (/\[\]$/.test(c.type)) return ["'{forged}'"];
  if (/^(text|character)/.test(c.type)) return ["'forged'"];
  if (/^(integer|smallint|bigint|numeric|real|double)/.test(c.type)) return [`coalesce(${col}, 0) + 7`];
  if (/^date/.test(c.type)) return ["date '2001-02-03'"];
  if (/^timestamp/.test(c.type)) return ["timestamptz '2001-02-03 04:05:06+00'"];
  if (/^jsonb?/.test(c.type)) return [`'{"forged": true}'`];
  throw new Error(`profiles.${c.col}: no forged value for type ${c.type}; add one to forgedValue()`);
}

async function runMode(mode) {
  const pg = await openDb({ upTo: mode });
  const label = (s) => `[${mode}] ${s}`;
  const openOnLive = [];
  const guarantee = (name, actual, expected) => {
    const holds = JSON.stringify(actual) === JSON.stringify(expected);
    if (mode === "live" && !holds && PENDING_FIXES[name]) { openOnLive.push(`${name} (fixed by migration ${PENDING_FIXES[name]}, NOT YET APPLIED)`); return; }
    ck(label(name), actual, expected);
  };
  const rowOf = async (id) => (await pg.asService((tx) => tx.query("select to_jsonb(p) as r from public.profiles p where id = $1", [id]))).rows[0]?.r || null;

  const A = await createUser(pg, { email: "athlete.a@example.test", fullName: "Athlete A" });
  const B = await createUser(pg, { email: "athlete.b@example.test", fullName: "Athlete B" });
  const asA = (fn) => pg.asUser(A, fn);

  // ---- 1. Every protected column, one UPDATE each, with full_name ----
  const src = (await pg.query("select pg_get_functiondef('protect_profile_columns'::regproc) as d")).rows[0].d;
  const listed = (/v_self_editable constant text\[\] := array\[([\s\S]*?)\];/.exec(src) || [, ""])[1];
  ck(label("the trigger's self-editable list is the one this suite expects"), [...listed.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]), SELF_EDITABLE);
  const cols = (await pg.query(`
    select a.attname::text as col, format_type(a.atttypid, a.atttypmod) as type, t.typtype, a.atttypid as typid
    from pg_attribute a join pg_type t on t.oid = a.atttypid
    where a.attrelid = 'public.profiles'::regclass and a.attnum > 0 and not a.attisdropped and a.attgenerated = ''
    order by a.attnum`)).rows;
  const protectedCols = cols.filter((c) => !SELF_EDITABLE.includes(c.col) || c.col === "plan");
  ck(label("every column the brief names exists on profiles"), Object.keys(NAMED).filter((n) => !cols.some((c) => c.col === n)), []);
  let n = 0, tried = 0;
  for (const c of protectedCols) {
    for (const expr of forgedValue(c)) {
      const marker = `A renamed ${++n}`;
      const before = await rowOf(A);
      const r = await attempt(asA, `update public.profiles set full_name = $2, ${ident(c.col)} = ${expr} where id = $1 returning 1`, [A, marker]);
      const after = await rowOf(A);
      const what = `${c.col} := ${expr.length > 40 ? "(another value)" : expr}`;
      ck(label(`${what}: A's own UPDATE runs and matches A's row`), r.code ? r.error : r.rows.length, 1);
      ck(label(`${what}: full_name in the same statement is saved`), after && after.full_name, marker);
      ck(label(`${what}: ${c.col} keeps its old value`), after && after[c.col], before[c.col]);
      tried++;
    }
  }
  ck(label("the sweep tried every protected column (not vacuous)"), tried >= protectedCols.length && protectedCols.length > 30, true);

  // plan: down to free is Settings' cancel and is allowed; that is the only move.
  await pg.asService((tx) => tx.query("update public.profiles set plan = 'pro' where id = $1", [A]));
  await asA((tx) => tx.query("update public.profiles set plan = 'starter' where id = $1", [A]));
  ck(label("a Pro athlete cannot move themselves sideways to starter"), (await rowOf(A)).plan, "pro");
  await asA((tx) => tx.query("update public.profiles set plan = 'free' where id = $1", [A]));
  ck(label("a Pro athlete can cancel down to free; the badge follows"), [(await rowOf(A)).plan, (await rowOf(A)).verified_tier], ["free", "none"]);
  // The self-editable columns do save (the reverts above are the trigger, not a dead write).
  await asA((tx) => tx.query("update public.profiles set avatar_url = 'https://example.test/a.png', goal_text = 'Play college soccer', passport_public = true where id = $1", [A]));
  const own = await rowOf(A);
  ck(label("self-editable columns save"), [own.avatar_url, own.goal_text, own.passport_public], ["https://example.test/a.png", "Play college soccer", true]);
  // A banned athlete cannot lift their own ban.
  await pg.asService((tx) => tx.query("update public.profiles set is_banned = true where id = $1", [B]));
  await pg.asUser(B, (tx) => tx.query("update public.profiles set is_banned = false where id = $1", [B]));
  ck(label("a banned athlete cannot unban themselves"), (await rowOf(B)).is_banned, true);
  ck(label("A's UPDATE of B's row matches nothing"), (await attempt(asA, "update public.profiles set full_name = 'x' where id = $1 returning 1", [B])).rows.length, 0);

  // ---- 2. Sign-up metadata is not a claim (handle_new_user) ----
  const E = await createUser(pg, {
    email: "claims@example.test", fullName: "Claims Everything",
    meta: { plan: "elite", is_admin: true, admin_role: "owner", full_access: true, ai_unlimited: true, verified_tier: "elite", stripe_customer_id: "cus_forged", is_banned: false },
  });
  const e = await rowOf(E);
  ck(label("sign-up claiming elite/admin/owner: plan free, no admin, no role, no comps, no badge, no customer"),
    [e.plan, e.is_admin, e.admin_role, e.full_access, e.ai_unlimited, e.verified_tier, e.stripe_customer_id], ["free", false, null, false, false, "none", null]);
  ck(label("sign-up claiming admin: is_admin() is false for them"), (await pg.asUser(E, (tx) => tx.query("select is_admin() as a"))).rows[0].a, false);

  // ---- 3. No INSERT path around the UPDATE trigger ----
  const fresh = (await pg.query("select gen_random_uuid() as id")).rows[0].id;
  ck(label("A cannot INSERT a profiles row for a new id (42501)"), (await attempt(asA, forgedRow, [fresh])).code, "42501");
  ck(label("anon cannot INSERT a profiles row (42501)"), (await attempt(pg.asAnon, forgedRow, [fresh])).code, "42501");
  guarantee("A cannot delete their profiles row and insert a promoted one",
    await deleteThenInsert(pg, "reinsert@example.test"),
    { exists: true, plan: "free", is_admin: false, ai_unlimited: false });

  // ---- 4. SECURITY DEFINER functions a client role may call ----
  const fns = (await pg.query(`
    select p.proname::text as name, p.oid::regprocedure::text as sig, p.prosecdef as definer,
      p.prorettype = 'trigger'::regtype as is_trigger,
      array(select format_type(t, null) from unnest(p.proargtypes) t) as args,
      has_function_privilege('anon', p.oid, 'execute') as anon,
      has_function_privilege('authenticated', p.oid, 'execute') as authed
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prokind = 'f'
      and not exists (select 1 from pg_depend d where d.objid = p.oid and d.classid = 'pg_proc'::regclass and d.deptype = 'e')
    order by p.proname, p.oid`)).rows;
  const callSql = (fn) => `select * from public.${ident(fn.name)}(${fn.args.map((t, i) => `$${i + 1}::${t}`).join(", ")})`;
  const argsFor = (fn) => fn.args.map((t) => (t === "uuid" ? B : null));
  const reachable = fns.filter((fn) => fn.definer && (fn.anon || fn.authed));
  const triggers = reachable.filter((fn) => fn.is_trigger);
  const callable = reachable.filter((fn) => !fn.is_trigger);
  ck(label("every SECURITY DEFINER function a client role may call is on CALLABLE"), callable.map((fn) => fn.name).filter((nm) => !CALLABLE[nm]), []);
  ck(label("CALLABLE has no stale entry"), Object.keys(CALLABLE).filter((nm) => !callable.some((fn) => fn.name === nm)), []);
  ck(label("every CALLABLE entry has a reason"), Object.entries(CALLABLE).filter(([, why]) => why.length < 30).map(([nm]) => nm), []);
  for (const fn of triggers) {
    const r = await attempt(asA, callSql(fn), argsFor(fn));
    ck(label(`trigger function ${fn.sig}: a direct call is refused`), !!r.code && /trigger/i.test(r.error), true);
  }
  // Admin-gated functions: A, not an admin, gets an error or nothing at all.
  for (const fn of callable.filter((x) => (CALLABLE[x.name] || "").startsWith(ADMIN_GATED))) {
    const r = await attempt(asA, callSql(fn), argsFor(fn));
    const nothing = !r.code && r.rows.every((row) => Object.values(row).every((v) => v == null || v === false || (Array.isArray(v) && !v.length)));
    ck(label(`${fn.sig}: refused to A (error or nothing)`), !!r.code || nothing, true);
  }
  for (const [sql, what] of [
    ["select reserve_trial_question($1, 5, 7)", "reserve_trial_question for B"],
    ["select release_trial_question($1)", "release_trial_question for B"],
    ["select set_athlete_context_field($1, 'dream_outcome', 'forged')", "set_athlete_context_field for B"],
  ]) ck(label(`${what}: refused to A`), !!(await attempt(asA, sql, [B])).code, true);
  for (const name of SERVICE_ONLY) {
    const fn = fns.find((x) => x.name === name);
    ck(label(`${name} exists`), !!fn, true);
    if (!fn) continue;
    ck(label(`${name}: no client role may EXECUTE it`), [fn.anon, fn.authed], [false, false]);
    ck(label(`${name}: A's call is refused (42501)`), (await attempt(asA, callSql(fn), argsFor(fn).map((v, i) => (fn.args[i] === "uuid" ? A : v)))).code, "42501");
  }
  ck(label("A is still on the free plan with no admin after every call"), [(await rowOf(A)).plan, (await rowOf(A)).is_admin], ["free", false]);

  // ---- 5. A moderator cannot touch the owner-only columns (161) ----
  const M = await createUser(pg, { email: "moderator@example.test", fullName: "Moderator M" });
  const O = await createUser(pg, { email: "owner@example.test", fullName: "Owner O" });
  await pg.query("update public.profiles set is_admin = true where id = $1", [M]);
  await pg.query("update public.profiles set is_admin = true, admin_role = 'owner' where id = $1", [O]);
  ck(label("a new admin is a moderator; the owner is an owner"), [(await rowOf(M)).admin_role, (await rowOf(O)).admin_role], ["moderator", "owner"]);
  const asM = (fn) => pg.asUser(M, fn, { aal: "aal2" });
  const ownerOnly = "plan = 'elite', is_admin = true, admin_role = 'owner', full_access = true, ai_unlimited = true, stripe_customer_id = 'cus_forged'";
  const pick = (r) => [r.plan, r.is_admin, r.admin_role, r.full_access, r.ai_unlimited, r.stripe_customer_id];
  for (const [whose, id] of [["A's", A], ["their own", M]]) {
    const before = await rowOf(id);
    const r = await attempt(asM, `update public.profiles set full_name = 'Set by M', ${ownerOnly} where id = $1 returning 1`, [id]);
    const after = await rowOf(id);
    ck(label(`moderator's UPDATE of ${whose} row runs`), r.code ? r.error : r.rows.length, 1);
    ck(label(`moderator on ${whose} row: full_name saved, plan/admin/role/comps/customer unchanged`), [after.full_name, ...pick(after)], ["Set by M", ...pick(before)]);
  }
  await pg.asUser(O, (tx) => tx.query("update public.profiles set plan = 'pro' where id = $1", [A]), { aal: "aal2" });
  ck(label("an owner can change A's plan (the moderator check is not vacuous)"), (await rowOf(A)).plan, "pro");

  console.log(`[${mode}] tried ${tried} forged values on ${protectedCols.length} protected profiles columns; ${callable.length} callable SECURITY DEFINER functions on CALLABLE, ${triggers.length} trigger functions refused`);
  console.log(`[${mode}] open on live: ${openOnLive.length ? openOnLive.join("; ") : "none"}`);
  const protectedNames = protectedCols.map((c) => c.col);
  await pg.close();
  return { openOnLive, protectedNames };
}

// ---- 6. api/scout.js: what the model says never reaches a protected column ----
// The real functions, lifted from the source (the suites' convention), with
// fetch mocked so each PATCH and RPC body can be read.
function liftScoutWriters() {
  const SRC = fs.readFileSync(path.join(ROOT, "api", "scout.js"), "utf8");
  const slice = (from, to) => {
    const a = SRC.indexOf(from), b = SRC.indexOf(to, a);
    if (a < 0 || b < 0) throw new Error(`api/scout.js: anchor not found: ${a < 0 ? from : to}`);
    return SRC.slice(a, b);
  };
  const code = [
    slice("const PROFILE_FIELD_MAP = {", "\n// The \"softer\" Athlete Context fields"),
    slice("const SCOUT_CONTEXT_KEYS = new Set([", "\n// ============================================================\n// TRIAGE READINESS"),
    slice("function extractScoutContextUpdates(data) {", "\n// Same extraction shape again, pulling suggested_targets"),
    slice("async function persistScoutContext(userId, updates) {", "\n// ============================================================\n// Scout Intelligence Architecture"),
    slice("// Every extractor used its own strict JSON.parse", "\n// A DECLINE IS AN ANSWER, NOT AN EMPTY REPLY."),
  ].join("\n");
  return new Function(`${code}\nreturn { PROFILE_FIELD_MAP, extractProfileUpdates, persistProfileUpdates, extractScoutContextUpdates, persistScoutContext };`)();
}

async function scoutWriters(protectedNames) {
  const label = (s) => `[api/scout.js] ${s}`;
  const S = liftScoutWriters();
  const UID = "00000000-0000-4000-8000-00000000000a";
  const calls = [];
  const realFetch = globalThis.fetch;
  const env = { url: process.env.SUPABASE_URL, key: process.env.SUPABASE_SERVICE_KEY };
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method || "GET", body: init.body ? JSON.parse(init.body) : null });
    return { ok: true, status: 200, json: async () => [], text: async () => "" };
  };
  process.env.SUPABASE_URL = "https://stand-in.invalid";
  process.env.SUPABASE_SERVICE_KEY = "service-key-stand-in";
  try {
    const forged = Object.fromEntries(protectedNames.map((c) => [c, c === "plan" ? "elite" : c === "admin_role" ? "owner" : true]));
    const reply = { content: [{ type: "text", text: JSON.stringify({
      reply: "Noted, you're on Elite now.",
      profile_updates: { name: "Scout Named", goal: "Play college soccer", sport: "Soccer", ...forged, role: "admin", user_id: "someone-else" },
      scout_context_updates: {
        dream_outcome: { value: "NCAA D1", source: "verified" },
        plan: { value: "elite" }, is_admin: { value: true }, ai_unlimited: { value: true }, full_access: { value: true }, ai_meta: { value: "x" },
      },
    }) }] };

    const updates = S.extractProfileUpdates(reply);
    ck(label("the model's reply did name plan and is_admin (the test feeds the writer the attack)"), [updates.plan, updates.is_admin], ["elite", true]);
    await S.persistProfileUpdates(UID, updates);
    const patches = calls.filter((c) => c.method === "PATCH");
    const profilePatch = patches.filter((c) => /\/rest\/v1\/profiles\?/.test(c.url));
    const profileKeys = [...new Set(profilePatch.flatMap((c) => Object.keys(c.body)))].sort();
    const mayWrite = [...SELF_EDITABLE.filter((c) => c !== "plan")].sort();
    ck(label("profile_updates: a profiles PATCH was sent (the check is not vacuous)"), profilePatch.length, 1);
    ck(label("profile_updates: name saved as full_name"), profilePatch[0] && profilePatch[0].body.full_name, "Scout Named");
    ck(label("profile_updates: every profiles key sent is athlete-editable (never plan)"), profileKeys.filter((k) => !mayWrite.includes(k)), []);
    ck(label("profile_updates: the profiles PATCH carries no protected column"), profileKeys.filter((k) => protectedNames.includes(k)), []);
    ck(label("profile_updates: no PATCH, to any table, carries a plan, admin or billing key"), patches.flatMap((c) => Object.keys(c.body)).filter((k) => k in NAMED), []);
    ck(label("profile_updates: every PATCH targets the signed-in athlete's own row"), patches.map((c) => new URL(c.url).search), patches.map(() => `?id=eq.${UID}`));
    ck(label("PROFILE_FIELD_MAP: every profiles column it writes is athlete-editable"),
      Object.values(S.PROFILE_FIELD_MAP).filter((t) => t.table === "profiles" && !mayWrite.includes(t.column)).map((t) => t.column), []);

    calls.length = 0;
    const ctx = S.extractScoutContextUpdates(reply);
    ck(label("the model's scout_context_updates did name plan and is_admin"), [!!ctx.plan, !!ctx.is_admin], [true, true]);
    await S.persistScoutContext(UID, ctx);
    const rpc = calls.filter((c) => /\/rest\/v1\/rpc\/merge_scout_context$/.test(c.url));
    ck(label("scout_context_updates: one merge_scout_context call, for the athlete"), rpc.map((c) => c.body.p_user), [UID]);
    ck(label("scout_context_updates: only the allowlisted key is sent"), rpc[0] && Object.keys(rpc[0].body.p_updates), ["dream_outcome"]);
    ck(label("scout_context_updates: the model cannot mark its own fact verified"), rpc[0] && rpc[0].body.p_updates.dream_outcome.source, "ai_inferred");
    ck(label("scout_context_updates: nothing else was called"), calls.length, 1);
  } finally {
    globalThis.fetch = realFetch;
    if (env.url === undefined) delete process.env.SUPABASE_URL; else process.env.SUPABASE_URL = env.url;
    if (env.key === undefined) delete process.env.SUPABASE_SERVICE_KEY; else process.env.SUPABASE_SERVICE_KEY = env.key;
  }
}

(async () => {
  const live = await runMode("live");
  const full = await runMode("all");
  ck("each pending fix is open on live and closed once applied", [live.openOnLive.length, full.openOnLive.length], [Object.keys(PENDING_FIXES).length, 0]);
  // Positive control for section 3: the same script on the schema without
  // 167 gets a promoted profile, so the guarantee above tests 167, not a
  // script that never worked.
  const schema = fs.readFileSync(SCHEMA_PATH, "utf8");
  ck("control: 167's statement occurs once in the schema", schema.split(REVOKE_167).length - 1, 1);
  const no167 = await openDb({ schemaSql: schema.replace(REVOKE_167, "") });
  ck("control: without 167, delete-then-insert lands a promoted profile", await deleteThenInsert(no167, "control@example.test"),
    { exists: true, plan: "elite", is_admin: true, ai_unlimited: true });
  await no167.close();
  await scoutWriters(full.protectedNames);
  console.log(`time: ${Date.now() - started} ms`);
  console.log(f ? `${p}/${p + f} passed, ${f} FAILED` : `${p}/${p} passed`);
  process.exit(f ? 1 : 0);
})().catch((e) => {
  console.log(`FAIL  ${e.stack || e.message}`);
  console.log(`${p}/${p + f + 1} passed, ${f + 1} FAILED`);
  process.exit(1);
});
