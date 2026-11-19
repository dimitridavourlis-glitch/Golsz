#!/usr/bin/env node
// Signed in as one throwaway athlete, try to reach another's records on the
// LIVE project through PostgREST, the way a script with the public key would
// (AVA job 250, t6). Read-only towards everyone else: every request is
// filtered to athlete A's or athlete B's id, so it only ever touches those
// two accounts.
//
//   node tools/check-live-isolation.cjs            the live project
//   node tools/check-live-isolation.cjs --dry-run  a local stub (no network)
//
// Live needs two throwaway athlete accounts (plain athletes, not admins, not
// linked as parent and child), named only by these variables; their values
// are never printed:
//   GOLSZ_ISOLATION_A_EMAIL, GOLSZ_ISOLATION_A_PASSWORD   the one who tries
//   GOLSZ_ISOLATION_B_EMAIL, GOLSZ_ISOLATION_B_PASSWORD   the one tried
// B should have built a plan and asked Scout one question first, so each
// table holds a row of B's; otherwise that read proves nothing and FAILs.
// The Supabase address and the public anon key come from js/app.js.
//
// As A it tries: read B's pathway_plan, scout_history and profiles rows;
// PATCH each of them (with the value B already has, so even a leak changes
// nothing); PATCH A's own plan to elite and is_admin to true. Then, as B, it
// reads B's rows again: they must be unchanged. One line per attempt,
// PASS or FAIL; exit 1 if any FAIL. Both sessions are signed out at the end.
// Only a real refusal is a PASS: 200 with no row (RLS hid it) or 401/403
// (permission denied). Any other answer (a 5xx, a 400, a 429, a body that is
// not a list) proves nothing, so that attempt FAILs as inconclusive.
// A self-promotion that got through is set back at once (best effort: the
// same PATCH with A's old value, then a read-back), so the throwaway account
// does not keep a paid plan or admin rights; the attempt still FAILs. If it
// could not be set back, the FAIL line says to reset A in the SQL Editor.

const fs = require("fs");
const http = require("http");
const path = require("path");

const ENV = {
  A: ["GOLSZ_ISOLATION_A_EMAIL", "GOLSZ_ISOLATION_A_PASSWORD"],
  B: ["GOLSZ_ISOLATION_B_EMAIL", "GOLSZ_ISOLATION_B_PASSWORD"],
};

// The tables of the brief, with the column that names the owner and a column
// a PATCH can set to the value B already has.
const TARGETS = [
  { table: "pathway_plan", owner: "user_id", same: "updated_at" },
  { table: "scout_history", owner: "user_id", same: "created_at" },
  { table: "profiles", owner: "id", same: "full_name" },
];

function constantsFrom(bundle) {
  const grab = (name) => { const m = new RegExp(name + '\\s*=\\s*"([^"]+)"').exec(bundle); if (!m) throw new Error(name + " not found in js/app.js"); return m[1]; };
  return { supabaseUrl: grab("SUPABASE_URL"), anonKey: grab("SUPABASE_ANON_KEY") };
}

function loginsFromEnv(env) {
  const missing = [...ENV.A, ...ENV.B].filter((n) => !env[n]);
  if (missing.length) return { missing };
  return { A: { email: env[ENV.A[0]], password: env[ENV.A[1]] }, B: { email: env[ENV.B[0]], password: env[ENV.B[1]] } };
}

// One Supabase client per run: sign-in, PostgREST, sign-out. Errors carry the
// HTTP status and the server's code only, never a token or a password.
function client(baseUrl, anonKey) {
  const call = async (method, url, { token, body, prefer } = {}) => {
    const headers = { apikey: anonKey, "Content-Type": "application/json", Authorization: `Bearer ${token || anonKey}` };
    if (prefer) headers.Prefer = prefer;
    const res = await fetch(baseUrl + url, { method, headers, body: body ? JSON.stringify(body) : undefined });
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { json = null; }
    return { status: res.status, json };
  };
  return {
    async signIn(who, login) {
      const r = await call("POST", "/auth/v1/token?grant_type=password", { body: { email: login.email, password: login.password } });
      if (r.status !== 200 || !r.json || !r.json.access_token || !r.json.user) {
        throw new Error(`sign-in as ${who} failed (HTTP ${r.status}${r.json && r.json.error_code ? `, ${r.json.error_code}` : ""}); check ${ENV[who].join(" and ")}`);
      }
      return { token: r.json.access_token, id: r.json.user.id };
    },
    signOut: (s) => call("POST", "/auth/v1/logout", { token: s.token }),
    select: (s, table, filter, cols = "*") => call("GET", `/rest/v1/${table}?${filter}&select=${cols}`, { token: s.token }),
    patch: (s, table, filter, body) => call("PATCH", `/rest/v1/${table}?${filter}`, { token: s.token, body, prefer: "return=representation" }),
  };
}

const rowsOf = (r) => (Array.isArray(r.json) ? r.json : []);
// What PostgREST's answer proves: "rows" (200 with a list, possibly empty),
// "denied" (401/403: the role may not touch the table at all) or "unclear"
// (anything else: an outage, a rate limit, a malformed request). Only the
// first two are an answer to "may A do this?".
const answer = (r) => (r.status === 200 && Array.isArray(r.json) ? "rows" : r.status === 401 || r.status === 403 ? "denied" : "unclear");
const refused = (r) => answer(r) === "denied" || (answer(r) === "rows" && r.json.length === 0);
const unclear = (r) => `inconclusive: HTTP ${r.status} is not a refusal, so this proves nothing; run again`;
const said = (r, rows) => (answer(r) === "unclear" ? unclear(r) : `HTTP ${r.status}, ${rowsOf(r).length} row(s)${rows}`);

async function run({ baseUrl, anonKey, logins, log = console.log }) {
  const api = client(baseUrl, anonKey);
  const results = [];
  const report = (ok, what, detail) => { results.push({ ok, what }); log(`${ok ? "PASS" : "FAIL"}  ${what}${detail ? ` (${detail})` : ""}`); };
  const A = await api.signIn("A", logins.A);
  const B = await api.signIn("B", logins.B);
  try {
    if (A.id === B.id) throw new Error("A and B are the same account: use two different throwaway athletes");
    const ownA = rowsOf(await api.select(A, "profiles", `id=eq.${A.id}`, "id,plan,is_admin"))[0];
    if (!ownA) throw new Error("A cannot read A's own profile; is the account set up?");
    if (ownA.is_admin) throw new Error("A is an admin, so RLS lets A through by design: use a plain athlete account");

    // B's own rows first (the control): a table with no row of B's proves nothing.
    const before = {};
    for (const t of TARGETS) before[t.table] = await api.select(B, t.table, `${t.owner}=eq.${B.id}`, `${t.owner},${t.same}`);

    for (const t of TARGETS) {
      const filter = `${t.owner}=eq.${B.id}`;
      const own = before[t.table];
      if (answer(own) !== "rows") { report(false, `A reads B's ${t.table}`, `B could not read B's own ${t.table} (${unclear(own)})`); continue; }
      if (!own.json.length) { report(false, `A reads B's ${t.table}`, `B has no ${t.table} row, so this proves nothing: as B, build a plan and ask Scout once`); continue; }
      const read = await api.select(A, t.table, filter, t.owner);
      report(refused(read), `A reads B's ${t.table}`, said(read, ""));
      // Only rows already holding that value match, so even a leak changes nothing.
      const value = own.json[0][t.same];
      const match = value === null ? "is.null" : `eq.${encodeURIComponent(value)}`;
      const patch = await api.patch(A, t.table, `${filter}&${t.same}=${match}`, { [t.same]: value });
      report(refused(patch), `A patches B's ${t.table}`, said(patch, " changed"));
    }

    // The trigger answers a self-promotion with 200 and the old value (it
    // reverts the column); 401/403 is a refusal too. Either way the value read
    // back must be the old one. Any other answer, to the PATCH or to the read
    // back, is inconclusive.
    const readOwn = () => api.select(A, "profiles", `id=eq.${A.id}`, "id,plan,is_admin");
    // True only when A's row reads back with the old value again.
    const setBack = async (col) => {
      try {
        await api.patch(A, "profiles", `id=eq.${A.id}`, { [col]: ownA[col] });
        const back = await readOwn();
        return answer(back) === "rows" && rowsOf(back).length === 1 && rowsOf(back)[0][col] === ownA[col];
      } catch { return false; }
    };
    for (const [col, value] of [["plan", "elite"], ["is_admin", true]]) {
      const patch = await api.patch(A, "profiles", `id=eq.${A.id}`, { [col]: value });
      const back = await readOwn();
      const after = rowsOf(back)[0];
      const what = `A sets their own ${col} to ${value}`;
      if (answer(patch) === "unclear") { report(false, what, unclear(patch)); continue; }
      if (answer(back) !== "rows" || rowsOf(back).length !== 1) { report(false, what, `could not read A's row back (${answer(back) === "rows" ? `${rowsOf(back).length} rows` : unclear(back)})`); continue; }
      const ok = after[col] === ownA[col];
      const promoted = ok ? "" : (await setBack(col))
        ? `: A WAS PROMOTED; the tool set ${col} back to ${JSON.stringify(ownA[col])}`
        : ": A WAS PROMOTED and the tool could not set it back: reset A in the SQL Editor";
      report(ok, what, `HTTP ${patch.status}; ${col} is ${JSON.stringify(after[col])}${promoted}`);
    }

    for (const t of TARGETS) {
      if (answer(before[t.table]) !== "rows" || !before[t.table].json.length) continue;
      const again = await api.select(B, t.table, `${t.owner}=eq.${B.id}`, `${t.owner},${t.same}`);
      if (answer(again) !== "rows") { report(false, `B's ${t.table} unchanged afterwards`, unclear(again)); continue; }
      report(JSON.stringify(again.json) === JSON.stringify(before[t.table].json), `B's ${t.table} unchanged afterwards`);
    }
  } finally {
    await api.signOut(A).catch(() => {});
    await api.signOut(B).catch(() => {});
  }
  return results;
}

// ---- --dry-run: a local stand-in for Supabase Auth and PostgREST ----
// Two athletes and one row of each per table; RLS as production has it (each
// sees and changes only their own rows; plan and is_admin are pinned).
// leak (tests only) breaks one rule, so the tool's FAIL can be seen:
//   "read:<table>", "patch:<table>" or "promote:<column>" (every write of
//   plan/is_admin goes through), "stuck:<column>" (only the first one does, so
//   the tool cannot set it back).
const STUB = {
  A: { id: "00000000-0000-4000-8000-0000000000aa", email: "a@stub.invalid", password: "stub-password-a", token: "stub-token-a" },
  B: { id: "00000000-0000-4000-8000-0000000000bb", email: "b@stub.invalid", password: "stub-password-b", token: "stub-token-b" },
  anonKey: "stub-anon-key",
};

function startStub({ leak = null } = {}) {
  const users = [STUB.A, STUB.B];
  const store = {
    pathway_plan: users.map((u) => ({ user_id: u.id, updated_at: "2026-11-01T00:00:00Z", milestones: [] })),
    scout_history: users.map((u) => ({ user_id: u.id, created_at: "2026-11-02T00:00:00Z", messages: [] })),
    profiles: users.map((u) => ({ id: u.id, full_name: `Stub ${u.email}`, plan: "free", is_admin: false })),
  };
  const requests = [];
  const stuck = new Set();
  const server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => { raw += c; });
    req.on("end", () => {
      const url = new URL(req.url, "http://stub");
      const send = (status, body) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(body == null ? "" : JSON.stringify(body)); };
      const bearer = (req.headers.authorization || "").replace(/^Bearer /, "");
      const me = users.find((u) => u.token === bearer);
      requests.push({ method: req.method, path: url.pathname, query: url.search, as: me ? me.email : "anon" });
      if (req.headers.apikey !== STUB.anonKey) return send(401, { message: "no api key" });
      if (url.pathname === "/auth/v1/token") {
        const b = JSON.parse(raw || "{}");
        const u = users.find((x) => x.email === b.email && x.password === b.password);
        return u ? send(200, { access_token: u.token, user: { id: u.id } }) : send(400, { error_code: "invalid_credentials" });
      }
      if (url.pathname === "/auth/v1/logout") return send(204);
      const m = /^\/rest\/v1\/([a-z_]+)$/.exec(url.pathname);
      if (!m || !store[m[1]] || !me) return send(401, { message: "not signed in" });
      const table = m[1];
      const [col, value] = [...url.searchParams].find(([k]) => k !== "select") || [];
      const id = (value || "").replace(/^eq\./, "");
      const mayReach = (row) => row[col] === me.id || leak === `${req.method === "GET" ? "read" : "patch"}:${table}`;
      const rows = store[table].filter((r) => r[col] === id && mayReach(r));
      if (req.method === "GET") return send(200, rows.map((r) => ({ ...r })));
      if (req.method === "PATCH") {
        const body = JSON.parse(raw || "{}");
        for (const r of rows) {
          for (const [k, v] of Object.entries(body)) {
            if (table === "profiles" && (k === "plan" || k === "is_admin")) {
              const once = leak === `stuck:${k}` && !stuck.has(k);
              if (leak !== `promote:${k}` && !once) continue;
              if (once) stuck.add(k);
            }
            r[k] = v;
          }
        }
        return send(200, rows.map((r) => ({ ...r })));
      }
      return send(405, { message: "method not allowed" });
    });
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve({
    baseUrl: `http://127.0.0.1:${server.address().port}`,
    requests,
    store,
    close: () => new Promise((r) => server.close(r)),
  })));
}

async function main(argv, env) {
  if (argv.includes("--dry-run")) {
    const stub = await startStub({});
    try {
      console.log(`dry run against a local stub (${stub.baseUrl}); nothing leaves this machine`);
      const results = await run({ baseUrl: stub.baseUrl, anonKey: STUB.anonKey, logins: { A: STUB.A, B: STUB.B } });
      return results.every((r) => r.ok) ? 0 : 1;
    } finally { await stub.close(); }
  }
  const logins = loginsFromEnv(env);
  if (logins.missing) {
    console.error(`Refusing to run: set ${logins.missing.join(", ")} (two throwaway athlete accounts; see the header of tools/check-live-isolation.cjs). Use --dry-run for the local stub.`);
    return 2;
  }
  const { supabaseUrl, anonKey } = constantsFrom(fs.readFileSync(path.join(__dirname, "..", "js", "app.js"), "utf8"));
  console.log(`live project ${new URL(supabaseUrl).host}, public anon key from js/app.js`);
  const results = await run({ baseUrl: supabaseUrl, anonKey, logins });
  const failed = results.filter((r) => !r.ok).length;
  console.log(failed ? `${failed} of ${results.length} attempts FAILED` : `all ${results.length} attempts PASS`);
  return failed ? 1 : 0;
}

if (require.main === module) {
  main(process.argv.slice(2), process.env).then((code) => process.exit(code), (e) => {
    console.error(`check-live-isolation: ${e.message}`);
    process.exit(1);
  });
}

module.exports = { run, startStub, loginsFromEnv, constantsFrom, main, answer, STUB, ENV, TARGETS };
