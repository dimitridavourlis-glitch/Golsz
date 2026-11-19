// Deleting an account leaves nothing of it behind (AVA job 250, t4).
//
// Runs supabase-schema.sql in PGlite (tests/_pg.cjs) as live stands today
// ({ upTo: "live" }) and with the pending migrations applied. Seeds athlete A
// (deleted), athlete B (must be untouched) and a third user C in every table
// that can hold a user's data, found through the catalog: columns referencing
// profiles(id)/auth.users(id), plus uuid columns with the person names below.
// Each table gets A's row and B's row (other person columns = C) and, where a
// table names two people, a row per column with A in it and B in the rest (B
// sent A a message, B reported A, ...). Then, as service_role, the database
// steps api/delete-account.js takes, in its order: the scout_response_cache
// deletes (the patterns are captured from api/_erasure.js itself),
// admin_delete_profile_data(A), then the auth.users delete. Asserted:
//   - no row anywhere (every public table, auth.users) still holds A's id,
//     except KEPT_NAMING_A, each with the privacy.html line that keeps it;
//   - no row of A's survives with A's id nulled out, except KEPT_DEIDENTIFIED;
//   - privacy.html's "What we keep after deletion" list says, in the words of
//     PRIVACY_SAYS, that each entry of both keep-lists stays;
//   - every row of B's (naming B, not A) is still there, unchanged;
//   - a message B sent to A goes with A's account (privacy.html section 7).
// Storage files are removed by the Storage API, not SQL: test_delete_account.cjs
// asserts the handler lists and deletes both buckets. Here A's storage.objects
// rows are only counted, to show what the API call has to remove.

const fs = require("fs");
const path = require("path");
const { openDb, createUser } = require("./_pg.cjs");

const started = Date.now();
let p = 0, f = 0;
const ck = (l, a, e) => {
  const ok = JSON.stringify(a) === JSON.stringify(e);
  if (ok) p++; else { f++; console.log(`FAIL  ${l}\n      got:      ${JSON.stringify(a)}\n      expected: ${JSON.stringify(e)}`); }
};
const ident = (s) => `"${String(s).replace(/"/g, '""')}"`;

const PERSON_COLUMNS = ["user_id", "athlete_id", "author_id", "sender_id", "recipient_id", "follower_id",
  "followed_id", "parent_id", "reporter_id", "admin_id", "target_id"];

// Rows that still hold A's id after deletion, on purpose. Key: table.column.
const KEPT_NAMING_A = {
  "admin_action_log.target_id": "privacy.html section 7 keeps 'the log of actions GOLSZ administrators took on your account'.",
  "content_reports.target_id": "privacy.html section 7 keeps 'reports other people made about your profile'; the report is the reporter's record.",
};
// Rows A was named in that stay with A's id set to null (FK on delete set null).
const KEPT_DEIDENTIFIED = {
  "admin_action_log.admin_id": "Audit trail of an admin's actions; privacy.html: 'Actions GOLSZ administrators take on accounts are logged'.",
  "error_log.user_id": "privacy.html section 7: 'error reports, with the link to your account removed'.",
  "error_log.resolved_by": "An admin resolving an error report; the report is not the admin's data.",
  "moderation_queue.author_id": "privacy.html section 7: 'moderation records about content you wrote, with the link to your account removed'.",
  "moderation_queue.recipient_id": "privacy.html section 7: 'moderation records about ... content that was sent to you, with the link to your account removed' (133: on delete set null).",
  "moderation_queue.resolved_by": "An admin resolving another person's moderation record.",
  "moderation_appeals.reviewed_by": "An admin reviewing another person's appeal; the appeal is the appellant's.",
  "content_reports.reporter_id": "privacy.html section 7 keeps 'reports you made ... with the link to your account removed' (migration 126.11: on delete set null).",
  "post_reports.reporter_id": "privacy.html section 7 keeps 'reports you made ... with the link to your account removed' (migration 126.11: on delete set null).",
  "moderation_appeals.user_id": "privacy.html section 7 keeps 'appeals you submitted, with the link to your account removed' (migration 126.11: on delete set null).",
  "verification_requests.reviewed_by": "An admin reviewing another person's verification request.",
  "events.created_by": "Only a PUBLIC event (the admin-curated directory) keeps its row; a private opportunity is planning data and is deleted (migration 168).",
};
// Kept rows must also pass this, else they are leftovers.
const KEPT_ONLY_WHERE = { "events.created_by": "visibility = 'public'" };

// The words in privacy.html section 7's "What we keep after deletion" list
// that tell a person each kept entry above stays. Checked below, so the page
// and the keep-lists cannot drift apart.
const KEEPS_REPORTS = "reports you made and appeals you submitted, with the link to your account removed";
const KEEPS_MODERATION = "moderation records about content you wrote or content that was sent to you, with the link to your account removed";
const KEEPS_ADMIN_WORK = "the error reports, moderation records, appeals and verification requests you resolved or reviewed";
const PRIVACY_SAYS = {
  "admin_action_log.target_id": "the log of actions GOLSZ administrators took on your account",
  "content_reports.target_id": "reports other people made about your profile or messages",
  "admin_action_log.admin_id": "if you were a GOLSZ administrator, the record of that work, with the link to your account removed: the actions you took",
  "error_log.user_id": "error reports, with the link to your account removed",
  "error_log.resolved_by": KEEPS_ADMIN_WORK,
  "moderation_queue.author_id": KEEPS_MODERATION,
  "moderation_queue.recipient_id": KEEPS_MODERATION,
  "moderation_queue.resolved_by": KEEPS_ADMIN_WORK,
  "moderation_appeals.reviewed_by": KEEPS_ADMIN_WORK,
  "content_reports.reporter_id": KEEPS_REPORTS,
  "post_reports.reporter_id": KEEPS_REPORTS,
  "moderation_appeals.user_id": KEEPS_REPORTS,
  "verification_requests.reviewed_by": KEEPS_ADMIN_WORK,
  "events.created_by": "the public events you listed",
};
const PRIVACY_PATH = path.join(__dirname, "..", "privacy.html");
// The keep list's text: from its heading to the end of its <ul>, tags removed.
const keepListText = (html) => {
  const start = html.indexOf("What we keep after deletion");
  const end = start < 0 ? -1 : html.indexOf("</ul>", start);
  return end < 0 ? "" : html.slice(start, end).replace(/<[^>]+>/g, "").replace(/\s+/g, " ");
};

// Leftovers that only a NOT YET APPLIED migration removes: { "table.column": "NNN" }.
const PENDING_FIXES = { "events.created_by": "168" };

// Values for NOT NULL columns the generic seeder cannot guess (CHECK lists).
const SEED_OVERRIDES = {
  athlete_outcomes: { outcome_type: "'trial_obtained'" },
  athlete_schedule: { activity_type: "'training'" },
  content_reports: { target_type: "'profile'" },
  development_plan_items: { focus_area: "'training'" },
  events: { visibility: "'private'" },
  pathway_plan: { pathway_type: "'other'" },
  push_subscriptions: { endpoint: "'https://push.example.test/' || gen_random_uuid()" },
  scout_memory: { type: "'FACT'" },
  scout_research_cache: { scope: "'athlete'" },
};

// The two scout_response_cache key shapes api/scout.js writes per athlete
// (replayCacheKey, scopeFingerprintToAthlete), and one shared key.
const cacheKeys = (uid) => [`req:${uid}:r1`, `career_advice:en:standard:u:${uid}|fp1:what next`];
const SHARED_CACHE_KEY = "simple_knowledge:en:economy:what is mls next";

// The LIKE patterns api/_erasure.js sends, read from the real function.
async function erasurePatterns(uid) {
  const { deleteScoutReplyCache } = require(path.join(__dirname, "..", "api", "_erasure.js"));
  const saved = global.fetch;
  const urls = [];
  global.fetch = async (url) => { urls.push(String(url)); return { ok: true, status: 204, text: async () => "" }; };
  try { await deleteScoutReplyCache("https://example.supabase.co", "service-key", uid); } finally { global.fetch = saved; }
  return urls.map((u) => decodeURIComponent(u.split("cache_key=like.")[1] || "").replace(/\*/g, "%"));
}

async function catalog(pg) {
  return (await pg.query(`
    select c.relname as name,
      array(select a.attname::text from pg_attribute a
        where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped and a.atttypid = 'uuid'::regtype
          and (a.attname = any($1) or exists (
            select 1 from pg_constraint k where k.conrelid = c.oid and k.contype = 'f'
              and k.confrelid in ('public.profiles'::regclass, 'auth.users'::regclass) and a.attnum = any(k.conkey)))
        order by a.attnum) as owners,
      array(select a.attname::text from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey)
        where i.indrelid = c.oid and i.indisprimary order by a.attnum) as pk
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p') order by c.relname`, [PERSON_COLUMNS])).rows;
}

// One INSERT for `table`, people[col] = uuid for each person column given.
// NOT NULL columns get a value by type; a foreign key to an owned table gets a
// row owned by the same person (so B's rows never hang off A's), else any row.
async function seedRow(pg, table, people, owned) {
  const cols = (await pg.query(`
    select a.attname::text as col, format_type(a.atttypid, a.atttypmod) as type, t.typtype, a.atttypid as typid,
      (select json_build_object('table', k.confrelid::regclass::text, 'col', fa.attname::text)
         from pg_constraint k join pg_attribute fa on fa.attrelid = k.confrelid and fa.attnum = k.confkey[1]
        where k.conrelid = a.attrelid and k.contype = 'f' and a.attnum = k.conkey[1] limit 1) as fk
    from pg_attribute a join pg_type t on t.oid = a.atttypid
    where a.attrelid = $1::regclass and a.attnum > 0 and not a.attisdropped
      and (a.attnotnull and not a.atthasdef and a.attidentity = '' and a.attgenerated = '' or a.attname = any($2))
    order by a.attnum`, [`public.${table}`, Object.keys(people)])).rows;
  const over = SEED_OVERRIDES[table] || {};
  const owner = Object.values(people)[0];
  const names = [], values = [], args = [];
  const arg = (v) => { args.push(v); return `$${args.length}::uuid`; };
  for (const c of cols) {
    let v;
    if (c.col in people) v = arg(people[c.col]);
    else if (c.col in over) v = over[c.col];
    else if (c.fk) {
      const target = owned[c.fk.table.replace(/^public\./, "")];
      v = target ? `(select ${ident(c.fk.col)} from ${c.fk.table} where ${ident(target[0])} = ${arg(owner)} limit 1)`
        : `(select ${ident(c.fk.col)} from ${c.fk.table} limit 1)`;
    } else if (c.typtype === "e") v = `(select enumlabel::${c.type} from pg_enum where enumtypid = ${c.typid} order by enumsortorder limit 1)`;
    else if (/^uuid/.test(c.type)) v = "gen_random_uuid()";
    else if (/\[\]$/.test(c.type)) v = "'{}'";
    else if (/^(text|character)/.test(c.type)) v = "'seed'";
    else if (/^(integer|smallint|bigint|numeric|real|double)/.test(c.type)) v = "1";
    else if (/^boolean/.test(c.type)) v = "false";
    else if (/^date/.test(c.type)) v = "current_date";
    else if (/^timestamp/.test(c.type)) v = "now()";
    else if (/^jsonb?/.test(c.type)) v = "'{}'";
    else throw new Error(`seed ${table}.${c.col}: no value for type ${c.type}; add it to SEED_OVERRIDES`);
    names.push(ident(c.col)); values.push(v);
  }
  for (const [col, v] of Object.entries(over)) if (!names.includes(ident(col))) { names.push(ident(col)); values.push(v); }
  const r = await pg.query(`insert into public.${ident(table)} (${names.join(", ")}) values (${values.join(", ")}) returning row_to_json(${ident(table)}.*) as j`, args);
  return r.rows[0].j;
}

const rowsOf = async (pg, table) => (await pg.query(`select row_to_json(t.*)::text as j from public.${ident(table)} t`)).rows.map((r) => r.j);
const names = (json, id) => json.includes(id);

async function runMode(mode) {
  const pg = await openDb({ upTo: mode });
  const label = (s) => `[${mode}] ${s}`;
  const A = await createUser(pg, { email: "erase.a@example.test", fullName: "Athlete A" });
  const B = await createUser(pg, { email: "keep.b@example.test", fullName: "Athlete B" });
  const C = await createUser(pg, { email: "third.c@example.test", fullName: "Third C" });

  // ---- Seed ----
  const tables = (await catalog(pg)).filter((t) => t.owners.length);
  const owned = Object.fromEntries(tables.map((t) => [t.name, t.owners]));
  const plan = [];
  for (const t of tables) {
    const rest = (who, other) => Object.fromEntries(t.owners.map((o, k) => [o, k === 0 ? who : other]));
    plan.push({ t, kind: "A", people: rest(A, C) }, { t, kind: "B", people: rest(B, C) });
    if (t.owners.length > 1) {
      for (const col of t.owners) plan.push({ t, kind: "shared", col, people: Object.fromEntries(t.owners.map((o) => [o, o === col ? A : B])) });
    }
  }
  const seeded = new Map(); // plan entry -> row json
  const seedErrors = {};
  // Sign-up already made A's and B's profiles and athletes rows.
  for (const e of plan.filter((x) => x.kind !== "shared")) {
    const [first] = e.t.owners;
    const have = (await pg.query(`select row_to_json(x.*) as j from public.${ident(e.t.name)} x where ${ident(first)} = $1 limit 1`, [e.people[first]])).rows[0];
    if (have) seeded.set(e, have.j);
  }
  for (let pass = 0; pass < 3; pass++) {
    for (const e of plan) {
      if (seeded.has(e)) continue;
      const key = `${e.t.name}/${e.kind}${e.col ? "." + e.col : ""}`;
      try { seeded.set(e, await seedRow(pg, e.t.name, e.people, owned)); delete seedErrors[key]; }
      catch (err) { seedErrors[key] = err.message.split("\n")[0]; }
    }
  }
  // A shared row a unique key refuses (one row per pair, say) is not needed:
  // A's and B's own rows are. Report only those.
  const ownErrors = Object.fromEntries(Object.entries(seedErrors).filter(([k]) => !k.includes("/shared")));
  ck(label("A and B each have a row in every table that names a person (add SEED_OVERRIDES for a new one)"), ownErrors, {});
  ck(label("every person table has a primary key (the nulled-row check finds A's rows by it)"), tables.filter((t) => !t.pk.length).map((t) => t.name), []);
  const refusedShared = Object.keys(seedErrors).filter((k) => k.includes("/shared"));
  for (const uid of [A, B]) for (const key of cacheKeys(uid)) await pg.query("insert into scout_response_cache (cache_key, response, expires_at) values ($1, '{}', now() + interval '1 day')", [key]);
  await pg.query("insert into scout_response_cache (cache_key, response, expires_at) values ($1, '{}', now() + interval '1 day')", [SHARED_CACHE_KEY]);
  for (const bucket of ["avatars", "post-images"]) {
    for (const uid of [A, B]) await pg.query("insert into storage.objects (bucket_id, name, owner) values ($1, $2, $3)", [bucket, `${uid}/photo.jpg`, uid]);
  }
  const msgBtoA = await pg.query("insert into messages (sender_id, recipient_id, body) values ($1, $2, 'hello A') returning id", [B, A]);

  // B's rows: every row that names B and not A, as it stands now.
  const allTables = (await catalog(pg)).map((t) => t.name);
  const bBefore = {};
  for (const name of allTables) bBefore[name] = (await rowsOf(pg, name)).filter((j) => names(j, B) && !names(j, A));
  const aSeeded = [...seeded.entries()].filter(([e]) => e.kind !== "B");

  // ---- Delete A the way api/delete-account.js does, as service_role ----
  const patterns = await erasurePatterns(A);
  ck(label("api/_erasure.js sends both per-athlete cache patterns"), patterns, [`req:${A}:%`, `%:u:${A}|%`]);
  await pg.asService(async (tx) => {
    for (const pat of patterns) await tx.query("delete from scout_response_cache where cache_key like $1", [pat]);
    await tx.query("select admin_delete_profile_data($1)", [A]);
  });
  // The Admin API deletes auth.users as Supabase's auth role, not through
  // PostgREST; the superuser stands in for it. Its cascades run as the owner.
  let authDelete = "ok";
  try { await pg.query("delete from auth.users where id = $1", [A]); } catch (e) { authDelete = e.message; }
  ck(label("the auth.users delete succeeds (no table blocks it)"), authDelete, "ok");

  // ---- Nothing names A, outside the keep-list ----
  const leftovers = [];
  const kept = [];
  for (const name of allTables) {
    for (const j of (await rowsOf(pg, name)).filter((x) => names(x, A))) {
      const row = JSON.parse(j);
      const cols = Object.keys(row).filter((c) => row[c] === A).map((c) => `${name}.${c}`);
      const ok = cols.length && cols.every((c) => KEPT_NAMING_A[c]);
      (ok ? kept : leftovers).push(cols.length ? cols.join("+") : `${name} (A's id inside a text or json value)`);
    }
  }
  // A's rows that survived with A's id nulled out.
  for (const [e, row] of aSeeded) {
    const t = e.t;
    if (!t.pk.length) continue;
    const where = t.pk.map((c, k) => `${ident(c)}::text = $${k + 1}`).join(" and ");
    const left = (await pg.query(`select row_to_json(x.*) as j from public.${ident(t.name)} x where ${where}`, t.pk.map((c) => String(row[c])))).rows[0];
    if (!left) continue;
    const nulled = Object.keys(row).filter((c) => row[c] === A && left.j[c] === null).map((c) => `${t.name}.${c}`);
    if (!nulled.length) continue; // still names A: counted above
    for (const col of nulled) {
      const only = KEPT_ONLY_WHERE[col];
      const fits = KEPT_DEIDENTIFIED[col] && (!only || (await pg.query(`select 1 from public.${ident(t.name)} x where ${where} and (${only})`, t.pk.map((c) => String(row[c])))).rows.length);
      (fits ? kept : leftovers).push(`${col} (row kept, A's id set to null)`);
    }
  }
  const tally = (list) => [...list.reduce((m, x) => m.set(x, (m.get(x) || 0) + 1), new Map())].map(([k, n]) => `${k} x${n}`).sort();
  const pending = mode === "live" ? leftovers.filter((l) => PENDING_FIXES[l.split(" ")[0]]) : [];
  const real = leftovers.filter((l) => !pending.includes(l));
  ck(label("zero rows still name A or hold A's data outside the keep-list"), tally(real), []);
  ck(label("auth.users has no row for A"), (await pg.query("select count(*)::int as n from auth.users where id = $1", [A])).rows[0].n, 0);
  ck(label("A's cached Scout replies are gone, B's and the shared one stay"),
    (await pg.query("select cache_key from scout_response_cache order by cache_key")).rows.map((r) => r.cache_key),
    [...cacheKeys(B), SHARED_CACHE_KEY].sort());
  ck(label("a message B sent to A is deleted with A's account (privacy.html: messages you sent or received)"),
    (await pg.query("select count(*)::int as n from messages where id = $1", [msgBtoA.rows[0].id])).rows[0].n, 0);
  const files = (await pg.query("select bucket_id || '/' || name as f from storage.objects where name like $1 order by 1", [`${A}/%`])).rows.map((r) => r.f);
  ck(label("A's files are still in storage.objects after the SQL steps (the Storage API removes them; test_delete_account.cjs)"), files, [`avatars/${A}/photo.jpg`, `post-images/${A}/photo.jpg`]);

  // ---- B is untouched ----
  const bChanged = [];
  let bTotal = 0;
  for (const name of allTables) {
    const after = await rowsOf(pg, name);
    const still = bBefore[name].filter((j) => after.includes(j)).length;
    bTotal += bBefore[name].length;
    if (still !== bBefore[name].length) bChanged.push(`${name}: ${bBefore[name].length} -> ${still}`);
  }
  ck(label("every row of B's is still there, unchanged"), bChanged, []);
  ck(label("B's rows were seeded in every person table (the check is not vacuous)"),
    tables.filter((t) => !bBefore[t.name].length).map((t) => t.name), []);

  const seededTables = [...new Set([...seeded.keys()].map((e) => e.t.name))].sort();
  console.log(`[${mode}] seeded ${seededTables.length} tables: ${seededTables.join(", ")}`);
  console.log(`[${mode}] B's rows checked: ${bTotal}; rows still naming A outside the keep-list: ${real.length}`);
  console.log(`[${mode}] shared rows (A and B) a key or check refused: ${refusedShared.join(", ") || "none"}`);
  console.log(`[${mode}] kept on purpose: ${tally(kept).join(", ") || "none"}`);
  console.log(`[${mode}] leftovers on live: ${pending.length ? tally(pending).map((l) => `${l} (fixed by migration ${PENDING_FIXES[l.split(" ")[0]]}, NOT YET APPLIED)`).join("; ") : "none"}`);
  await pg.close();
  return pending;
}

(async () => {
  for (const [k, v] of Object.entries({ ...KEPT_NAMING_A, ...KEPT_DEIDENTIFIED })) ck(`keep-list ${k} has a reason`, v.length > 30, true);
  ck("PRIVACY_SAYS covers exactly the keep-lists",
    Object.keys(PRIVACY_SAYS).sort(), Object.keys({ ...KEPT_NAMING_A, ...KEPT_DEIDENTIFIED }).sort());
  const keepList = keepListText(fs.readFileSync(PRIVACY_PATH, "utf8"));
  for (const [k, words] of Object.entries(PRIVACY_SAYS)) {
    ck(`privacy.html's "What we keep after deletion" list covers ${k}: "${words}"`, keepList.includes(words), true);
  }
  const live = await runMode("live");
  const all = await runMode("all");
  ck("each pending fix is open on live and closed once applied",
    [[...new Set(live.map((l) => l.split(" ")[0]))].sort(), all.length], [Object.keys(PENDING_FIXES).sort(), 0]);
  console.log(`time: ${Date.now() - started} ms`);
  console.log(f ? `${p}/${p + f} passed, ${f} FAILED` : `${p}/${p} passed`);
  process.exit(f ? 1 : 0);
})().catch((e) => {
  console.log(`FAIL  ${e.stack || e.message}`);
  console.log(`${p}/${p + f + 1} passed, ${f + 1} FAILED`);
  process.exit(1);
});
