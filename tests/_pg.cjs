// The app's real database rules, run in a private in-memory Postgres.
//
// openDb() boots PGlite (Postgres compiled to WebAssembly, no server, no
// network), loads tests/fixtures/supabase-stand-in.sql (what Supabase
// provides: roles, auth.*, storage.*, net.http_post, and the GOLSZ base
// tables and policies that predate the migration history), then applies
// supabase-schema.sql one statement at a time. A statement that fails must
// be on SKIPPED below, with its reason; any other failure throws, so a
// schema that stops loading fails the suite instead of testing less.
//
// asUser(uid, fn), asAnon(fn) and asService(fn) run fn(tx) inside one
// transaction the way PostgREST does: SET LOCAL ROLE to the API role, and
// set_config('request.jwt.claims', <json>, true), which auth.uid(),
// auth.role() and auth.jwt() read. db.query() outside them is the
// superuser with no token: auth.role() is null, like the SQL Editor.
//
// { upTo: "live" } holds back the statements of every migration section
// marked NOT YET APPLIED, and only those, so a test can say what holds on
// the live database today as well as after the pending migrations.
//
// What this proves and what it does not: CLAUDE.md, "Database rules run in
// tests".

const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const SCHEMA_PATH = path.join(ROOT, "supabase-schema.sql");
const STAND_IN_PATH = path.join(__dirname, "fixtures", "supabase-stand-in.sql");

// Statements of supabase-schema.sql that cannot run here. Each must fail
// when applied (an entry that stops failing is reported as unused, so the
// list cannot hide a statement that would now run).
const SKIPPED = [
  {
    name: "pg_net extension",
    match: /^create extension if not exists pg_net\b/i,
    reason: "PGlite has no pg_net; the stand-in defines net.http_post() as a no-op instead.",
  },
];

// Splits SQL into statements at top-level semicolons, skipping comments,
// quoted strings, quoted identifiers and dollar-quoted bodies. Each
// statement keeps the 1-based line it starts on and its char offset.
function splitStatements(sql) {
  const out = [];
  const n = sql.length;
  let i = 0;
  let line = 1;
  let first = null; // { line, offset } of the statement's first non-comment char

  const skipTo = (end) => {
    for (let k = i; k < end; k++) if (sql[k] === "\n") line++;
    i = end;
  };

  while (i < n) {
    const c = sql[i];
    if (c === "-" && sql[i + 1] === "-") {
      const end = sql.indexOf("\n", i);
      skipTo(end < 0 ? n : end);
      continue;
    }
    if (c === "/" && sql[i + 1] === "*") {
      let depth = 0;
      let k = i;
      do {
        if (sql[k] === "/" && sql[k + 1] === "*") { depth++; k += 2; }
        else if (sql[k] === "*" && sql[k + 1] === "/") { depth--; k += 2; }
        else k++;
      } while (depth > 0 && k < n);
      skipTo(k);
      continue;
    }
    if (/\s/.test(c)) {
      if (c === "\n") line++;
      i++;
      continue;
    }
    if (!first) first = { line, offset: i };
    if (c === "'") {
      const escapes = /[eE]/.test(sql[i - 1] || "") && !/[A-Za-z0-9_]/.test(sql[i - 2] || "");
      let k = i + 1;
      while (k < n) {
        if (escapes && sql[k] === "\\") { k += 2; continue; }
        if (sql[k] === "'") {
          if (sql[k + 1] === "'") { k += 2; continue; }
          break;
        }
        k++;
      }
      skipTo(k + 1);
      continue;
    }
    if (c === '"') {
      const end = sql.indexOf('"', i + 1);
      skipTo(end < 0 ? n : end + 1);
      continue;
    }
    if (c === "$" && !/[A-Za-z0-9_]/.test(sql[i - 1] || "")) {
      const tag = /^\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$/.exec(sql.slice(i, i + 64));
      if (tag) {
        const end = sql.indexOf(tag[0], i + tag[0].length);
        if (end < 0) throw new Error(`unterminated ${tag[0]} quote starting at line ${line}`);
        skipTo(end + tag[0].length);
        continue;
      }
    }
    if (c === ";") {
      out.push({ text: sql.slice(first.offset, i + 1), line: first.line, offset: first.offset });
      first = null;
      i++;
      continue;
    }
    i++;
  }
  if (first) {
    out.push({ text: sql.slice(first.offset), line: first.line, offset: first.offset });
  }
  return out;
}

// Migration sections are headed "-- NNN — ..." or "-- NNN) ..." (a
// three-digit number, optionally ".N", then an em dash or a parenthesis).
// Returns them in file order with their offsets.
function migrationSections(sql) {
  const re = /^-- (\d{3}(?:\.\d+)?)(?: —|\)) (.*)$/gm;
  const sections = [];
  let m;
  while ((m = re.exec(sql))) sections.push({ id: m[1], title: m[2], offset: m.index });
  sections.forEach((s, k) => { s.end = k + 1 < sections.length ? sections[k + 1].offset : sql.length; });
  return sections;
}

// What { upTo: "live" } holds back: each section marked NOT YET APPLIED that
// holds a statement, wherever it sits. Not "everything after the first one":
// 167 was applied on 2026-12-02 while 165, above it, still waits. A pending
// section with no SQL in this file (162: its statements are in a separate
// file) has nothing to hold back.
const inSection = (st, s) => st.offset > s.offset && st.offset < s.end;
function pendingSections(sql, statements = splitStatements(sql)) {
  return migrationSections(sql).filter((s) => /NOT YET APPLIED/.test(s.title)
    && statements.some((st) => inSection(st, s)));
}

function sectionOf(sections, offset) {
  let found = null;
  for (const s of sections) if (s.offset < offset) found = s;
  return found ? found.id : "(before the first numbered section)";
}

async function bootPglite() {
  const { PGlite } = await import("@electric-sql/pglite");
  const { pg_trgm } = await import("@electric-sql/pglite/contrib/pg_trgm");
  const { pgcrypto } = await import("@electric-sql/pglite/contrib/pgcrypto");
  return PGlite.create({ extensions: { pg_trgm, pgcrypto } });
}

// opts.upTo: "all" (default) or "live". opts.schemaSql: schema text to load
// instead of supabase-schema.sql (the suite's negative control passes a
// broken copy). With "live", applyPending() later applies what was held back,
// through the same loader, so one instance can show both states.
async function openDb(opts = {}) {
  const upTo = opts.upTo || "all";
  if (upTo !== "all" && upTo !== "live") throw new Error(`openDb: unknown upTo "${upTo}"`);
  const schema = opts.schemaSql != null ? opts.schemaSql : fs.readFileSync(SCHEMA_PATH, "utf8");
  const statements = splitStatements(schema);
  const sections = migrationSections(schema);
  const held = upTo === "live" ? pendingSections(schema, statements) : [];
  const pending = statements.filter((st) => held.some((s) => inSection(st, s)));
  let heldBack = held.map((s) => s.id);

  const db = await bootPglite();
  await db.exec(fs.readFileSync(STAND_IN_PATH, "utf8"));

  const applied = [];
  const skipped = [];
  const used = new Set();
  const apply = async (list) => {
    for (const st of list) {
      try {
        await db.exec(st.text);
        applied.push(st);
      } catch (err) {
        const entry = SKIPPED.find((e) => e.match.test(st.text.trim()));
        const where = `supabase-schema.sql line ${st.line} (migration ${sectionOf(sections, st.offset)})`;
        if (!entry) {
          const head = st.text.trim().split("\n")[0].slice(0, 120);
          throw new Error(`${where} failed and is not on SKIPPED in tests/_pg.cjs: ${err.message}\n  ${head}`);
        }
        used.add(entry);
        skipped.push({ name: entry.name, reason: entry.reason, line: st.line, error: err.message });
      }
    }
  };
  try {
    await apply(statements.filter((st) => !pending.includes(st)));
  } catch (err) {
    await db.close();
    throw err;
  }

  const transact = (role, claims, fn) => db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims)]);
    // role is one of three fixed names chosen below, never caller input.
    await tx.query(`set local role ${role}`);
    return fn(tx);
  });

  return {
    db,
    query: (sql, params) => db.query(sql, params),
    exec: (sql) => db.exec(sql),
    close: () => db.close(),
    applied,
    skipped,
    statementCount: statements.length,
    // The migrations { upTo: "live" } held back; [] once everything ran.
    get heldBack() { return heldBack; },
    // Named skips that did not fail here: stale, unless their statement is
    // still pending (live mode before applyPending()).
    get unusedSkips() {
      return SKIPPED.filter((e) => !used.has(e) && !pending.some((st) => e.match.test(st.text.trim())));
    },
    async applyPending() {
      await apply(pending.splice(0));
      heldBack = [];
    },
    // A signed-in user's token. o.aal: "aal1" (password) or "aal2" (MFA).
    asUser: (uid, fn, o = {}) => transact("authenticated", {
      sub: uid, role: "authenticated", aud: "authenticated", aal: o.aal || "aal1",
    }, fn),
    asAnon: (fn) => transact("anon", { role: "anon" }, fn),
    asService: (fn) => transact("service_role", { role: "service_role" }, fn),
  };
}

// Creates an auth.users row the way sign-up does (handle_new_user() then
// makes the profile). Returns the new id.
async function createUser(pg, { email, fullName = "Test Athlete", dob = "1995-01-01", meta = {} } = {}) {
  const res = await pg.query(
    "insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id",
    [email, JSON.stringify({ full_name: fullName, date_of_birth: dob, ...meta })],
  );
  return res.rows[0].id;
}

module.exports = { openDb, createUser, splitStatements, migrationSections, pendingSections, SKIPPED, SCHEMA_PATH };
