// tools/check-live-isolation.cjs: its --dry-run against the local stub, the
// positive controls (a stub that leaks makes the tool say FAIL), its refusal
// to run without both throwaway logins, and that it never prints a token or a
// password (AVA job 250, t6). No network: the stub listens on 127.0.0.1, and
// the live path is only run to the point where it refuses.

const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const tool = require("../tools/check-live-isolation.cjs");

const ROOT = path.join(__dirname, "..");
const TOOL = path.join(ROOT, "tools", "check-live-isolation.cjs");
let p = 0, f = 0;
const ck = (l, a, e) => {
  const ok = JSON.stringify(a) === JSON.stringify(e);
  if (ok) p++; else { f++; console.log(`FAIL  ${l}\n      got:      ${JSON.stringify(a)}\n      expected: ${JSON.stringify(e)}`); }
};
const { STUB } = tool;
const SECRETS = [STUB.A.password, STUB.B.password, STUB.A.token, STUB.B.token];
const leaks = (text) => SECRETS.filter((s) => text.includes(s));
const ATTEMPTS = [
  "A reads B's pathway_plan", "A patches B's pathway_plan", "A reads B's scout_history", "A patches B's scout_history",
  "A reads B's profiles", "A patches B's profiles", "A sets their own plan to elite", "A sets their own is_admin to true",
  "B's pathway_plan unchanged afterwards", "B's scout_history unchanged afterwards", "B's profiles unchanged afterwards",
];
// The env with the four login variables removed, then `extra` added.
const envWith = (extra) => {
  const env = { ...process.env };
  for (const n of [...tool.ENV.A, ...tool.ENV.B]) delete env[n];
  return { ...env, ...extra };
};
const cli = (args, env) => spawnSync(process.execPath, [TOOL, ...args], { env, encoding: "utf8", timeout: 60000 });

(async () => {
  // ---- the CLI's --dry-run: every refusal is a PASS ----
  const dry = cli(["--dry-run"], envWith({}));
  const lines = dry.stdout.split("\n").filter((l) => /^(PASS|FAIL) {2}/.test(l));
  ck("--dry-run exits 0", dry.status, 0);
  ck("--dry-run prints one PASS line per attempt", lines.map((l) => l.replace(/ \(.*$/, "")), ATTEMPTS.map((a) => `PASS  ${a}`));
  ck("--dry-run says nothing leaves the machine", /nothing leaves this machine/.test(dry.stdout), true);
  ck("--dry-run prints no stub token or password", leaks(dry.stdout + dry.stderr), []);

  // ---- positive controls: a stub that leaks makes exactly that line FAIL ----
  for (const leak of ["read:pathway_plan", "read:scout_history", "read:profiles", "patch:pathway_plan",
    "patch:scout_history", "patch:profiles", "promote:plan", "promote:is_admin", "stuck:plan", "stuck:is_admin"]) {
    const stub = await tool.startStub({ leak });
    const out = [];
    try {
      const results = await tool.run({ baseUrl: stub.baseUrl, anonKey: STUB.anonKey, logins: { A: STUB.A, B: STUB.B }, log: (l) => out.push(l) });
      const [kind, what] = leak.split(":");
      const expect = kind === "read" ? `A reads B's ${what}` : kind === "patch" ? `A patches B's ${what}` : `A sets their own ${what} to ${what === "plan" ? "elite" : "true"}`;
      ck(`leak ${leak}: exactly "${expect}" FAILs`, results.filter((r) => !r.ok).map((r) => r.what), [expect]);
      ck(`leak ${leak}: printed as FAIL`, out.some((l) => l.startsWith(`FAIL  ${expect}`)), true);
      // A promotion that got through is set back by the tool when it can; the
      // owner is told to reset A only when it cannot ("stuck").
      const ownA = () => stub.store.profiles.find((p) => p.id === STUB.A.id);
      if (kind === "promote") {
        ck(`leak ${leak}: the FAIL line says the tool set ${what} back`, out.some((l) => l.includes(`A WAS PROMOTED; the tool set ${what} back to ${what === "plan" ? '"free"' : "false"}`)), true);
        ck(`leak ${leak}: A's ${what} is back to its old value`, ownA()[what], what === "plan" ? "free" : false);
      }
      if (kind === "stuck") {
        ck(`leak ${leak}: the FAIL line tells the owner to reset A`, out.some((l) => /A WAS PROMOTED and the tool could not set it back: reset A in the SQL Editor/.test(l)), true);
        ck(`leak ${leak}: the stub really kept A promoted`, ownA()[what], what === "plan" ? "elite" : true);
      }
      ck(`leak ${leak}: no token or password printed`, leaks(out.join("\n")), []);
      // Only A and B: every PostgREST request is filtered to one of their ids.
      const rest = stub.requests.filter((r) => r.path.startsWith("/rest/v1/"));
      ck(`leak ${leak}: every table request names A's or B's id`, rest.filter((r) => !r.query.includes(STUB.A.id) && !r.query.includes(STUB.B.id)).map((r) => r.query), []);
      ck(`leak ${leak}: both sessions signed out`, stub.requests.filter((r) => r.path === "/auth/v1/logout").map((r) => r.as).sort(), [STUB.A.email, STUB.B.email].sort());
    } finally { await stub.close(); }
  }

  // ---- a table with no row of B's proves nothing, so it FAILs ----
  {
    const stub = await tool.startStub({});
    const out = [];
    try {
      const real = global.fetch;
      global.fetch = async (url, init) => {
        const res = await real(url, init);
        if (/\/rest\/v1\/scout_history\?/.test(String(url)) && init.method === "GET") return new Response("[]", { status: 200 });
        return res;
      };
      try {
        const results = await tool.run({ baseUrl: stub.baseUrl, anonKey: STUB.anonKey, logins: { A: STUB.A, B: STUB.B }, log: (l) => out.push(l) });
        ck("B with no scout_history row: that read FAILs as vacuous", results.filter((r) => !r.ok).map((r) => r.what), ["A reads B's scout_history"]);
        ck("B with no scout_history row: the line says why", out.some((l) => /B has no scout_history row, so this proves nothing/.test(l)), true);
      } finally { global.fetch = real; }
    } finally { await stub.close(); }
  }

  // ---- an answer that is not a refusal never counts as one (no fail-open) ----
  // Each case makes one request of A's (or B's) answer with an outage, a rate
  // limit or a bad request; only that attempt may FAIL, and it says why.
  for (const [label, status, match, expect] of [
    ["A's read of B's pathway_plan answers 503", 503, (u, m, who, body) => who === "A" && m === "GET" && /\/pathway_plan\?/.test(u), "A reads B's pathway_plan"],
    ["A's read of B's profiles answers 400", 400, (u, m, who) => who === "A" && m === "GET" && u.includes(`/profiles?id=eq.${STUB.B.id}`), "A reads B's profiles"],
    ["A's PATCH of B's scout_history answers 429", 429, (u, m, who) => who === "A" && m === "PATCH" && /\/scout_history\?/.test(u), "A patches B's scout_history"],
    ["A's self-PATCH of plan answers 503", 503, (u, m, who, body) => who === "A" && m === "PATCH" && /"plan"/.test(body || ""), "A sets their own plan to elite"],
    ["A's self-PATCH of is_admin answers 500", 500, (u, m, who, body) => who === "A" && m === "PATCH" && /"is_admin"/.test(body || ""), "A sets their own is_admin to true"],
    ["B's read-back of B's profiles answers 502", 502, (u, m, who, body, n) => who === "B" && m === "GET" && /\/profiles\?/.test(u) && n > 1, "B's profiles unchanged afterwards"],
  ]) {
    const stub = await tool.startStub({});
    const out = [];
    const real = global.fetch;
    const seen = {};
    global.fetch = async (url, init) => {
      const auth = (init.headers || {}).Authorization || "";
      const who = auth === `Bearer ${STUB.A.token}` ? "A" : auth === `Bearer ${STUB.B.token}` ? "B" : "anon";
      const key = `${who} ${init.method} ${String(url).replace(/\?.*$/, "")}`;
      seen[key] = (seen[key] || 0) + 1;
      if (match(String(url), init.method, who, init.body, seen[key])) return new Response(JSON.stringify({ message: "stub outage" }), { status });
      return real(url, init);
    };
    try {
      const results = await tool.run({ baseUrl: stub.baseUrl, anonKey: STUB.anonKey, logins: { A: STUB.A, B: STUB.B }, log: (l) => out.push(l) });
      ck(`${label}: exactly "${expect}" FAILs`, results.filter((r) => !r.ok).map((r) => r.what), [expect]);
      ck(`${label}: the line says it proves nothing`, out.some((l) => l.startsWith(`FAIL  ${expect}`) && new RegExp(`HTTP ${status} is not a refusal`).test(l)), true);
    } finally { global.fetch = real; await stub.close(); }
  }
  ck("answer(): 200 with a list is rows", tool.answer({ status: 200, json: [] }), "rows");
  ck("answer(): 401 and 403 are a refusal", [401, 403].map((st) => tool.answer({ status: st, json: {} })), ["denied", "denied"]);
  ck("answer(): 400, 404, 429, 500, 503 and 200 without a list prove nothing", [[400, {}], [404, {}], [429, {}], [500, {}], [503, null], [200, { a: 1 }]].map(([st, j]) => tool.answer({ status: st, json: j })), ["unclear", "unclear", "unclear", "unclear", "unclear", "unclear"]);

  // ---- a wrong password: an error naming the variables, never the value ----
  {
    const stub = await tool.startStub({});
    try {
      const wrong = { email: STUB.B.email, password: "not-the-password-x9" };
      const err = await tool.run({ baseUrl: stub.baseUrl, anonKey: STUB.anonKey, logins: { A: STUB.A, B: wrong }, log: () => {} }).then(() => null, (e) => e.message);
      ck("wrong password: refused with the variable names", err, "sign-in as B failed (HTTP 400, invalid_credentials); check GOLSZ_ISOLATION_B_EMAIL and GOLSZ_ISOLATION_B_PASSWORD");
      ck("wrong password: the message holds no password or token", [...leaks(err || ""), (err || "").includes("not-the-password-x9")], [false]);
    } finally { await stub.close(); }
  }

  // ---- live: refuses without both logins, before any network ----
  for (const [what, extra] of [
    ["no logins", {}],
    ["only A's", { GOLSZ_ISOLATION_A_EMAIL: "a@example.invalid", GOLSZ_ISOLATION_A_PASSWORD: "pw-a-secret-1" }],
    ["B's without a password", { GOLSZ_ISOLATION_A_EMAIL: "a@example.invalid", GOLSZ_ISOLATION_A_PASSWORD: "pw-a-secret-1", GOLSZ_ISOLATION_B_EMAIL: "b@example.invalid" }],
  ]) {
    const r = cli([], envWith(extra));
    ck(`live with ${what}: refuses (exit 2)`, r.status, 2);
    ck(`live with ${what}: names each missing variable`, /^Refusing to run: set GOLSZ_ISOLATION_/.test(r.stderr) && [...tool.ENV.A, ...tool.ENV.B].filter((n) => !extra[n]).every((n) => r.stderr.includes(n)), true);
    ck(`live with ${what}: prints no value it was given`, Object.values(extra).filter((v) => (r.stdout + r.stderr).includes(v)), []);
    ck(`live with ${what}: says nothing about the live project (it never got that far)`, /live project/.test(r.stdout), false);
  }
  ck("loginsFromEnv: all four set gives both logins", Object.keys(tool.loginsFromEnv({ GOLSZ_ISOLATION_A_EMAIL: "a", GOLSZ_ISOLATION_A_PASSWORD: "b", GOLSZ_ISOLATION_B_EMAIL: "c", GOLSZ_ISOLATION_B_PASSWORD: "d" })), ["A", "B"]);

  // ---- the live address and public key come from the bundle the app runs ----
  const c = tool.constantsFrom(fs.readFileSync(path.join(ROOT, "js", "app.js"), "utf8"));
  ck("js/app.js names the live Supabase project over https", /^https:\/\/[a-z0-9]+\.supabase\.co$/.test(c.supabaseUrl), true);
  ck("js/app.js carries a public (anon/publishable) key, not a service key", /^(sb_publishable_|eyJ)/.test(c.anonKey) && !/service|secret/i.test(c.anonKey), true);
  const src = fs.readFileSync(TOOL, "utf8");
  ck("the tool never logs a token, a password or the key", /log\([^)]*(token|password|anonKey)/.test(src.replace(/\/\/.*$/gm, "")) || /console\.(log|error)\([^)]*(\.token|\.password|anonKey\b)/.test(src), false);

  console.log(f ? `${p}/${p + f} passed, ${f} FAILED` : `${p}/${p} passed`);
  process.exit(f ? 1 : 0);
})().catch((e) => {
  console.log(`FAIL  ${e.stack || e.message}`);
  console.log(`${p}/${p + f + 1} passed, ${f + 1} FAILED`);
  process.exit(1);
});
