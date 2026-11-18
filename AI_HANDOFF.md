# AI Development Handoff

## Project
GOLSZ (the owner calls it "GOLSZ 3"): AI sports-passport and pathway app, live at golsz.com.
Stable facts and commands: AGENTS.md. Long form, authoritative: CLAUDE.md.

## Last Agent
Claude Code (AVA job 250, t1: the app's real database rules run in a private test copy), 2026-11-18.
Before: Claude Code (AVA job 216, merged as #16), 2026-11-14.

## Current Branch
`ava/250-an-athlete-s-data-stays-theirs` (AVA commits each step, then merges). Branched from fc303bb (main, job 216).

## Last Completed Work
- Job 250 t1 (CLAUDE.md § Architecture > Database rules run in tests). `@electric-sql/pglite` 0.5.16 (published
  2026-11-09) is an exact-pinned devDependency (package.json + package-lock.json). `tests/_pg.cjs` boots it, loads
  `tests/fixtures/supabase-stand-in.sql` (roles, default grants, auth.*, storage.*, pgcrypto, no-op net.http_post,
  the base tables and their ASSUMED, NOT INTROSPECTED base policies), then applies supabase-schema.sql statement by
  statement: 767 of 768 applied, 1 on the named `SKIPPED` list (`create extension pg_net`). Helpers `asUser(uid, fn,
  { aal })`, `asAnon(fn)`, `asService(fn)`, `createUser(pg, {...})`; `openDb({ upTo: "live" })` stops before 165
  and `applyPending()` applies it. Suite `tests/test_schema_in_postgres.cjs`, 42 assertions, ~5 s.
- Found by running the schema: section 135 altered `stripe_events` that the file never created. Added 127's
  `create table if not exists stripe_events` (copied from supabase-migration-127) as section "127.1" before 135.
- Mutant checks (copies under `node_modules/.cache/mutant-schema/`, each with tests/_pg.cjs, the suite, the fixture
  and the schema, run with `"$AVA_RUN" --timeout 200 bash -c "node .../m1/tests/test_schema_in_postgres.cjs; ..."`):
  m1, schema copy with 134's policy `user_id = auth.uid()` changed to `user_idx = auth.uid()`: exit 1, "supabase-schema.sql
  line 6158 (migration 134) failed and is not on SKIPPED in tests/_pg.cjs: column "user_idx" does not exist".
  m2, harness copy without `set local role ${role}`: exit 1, 37/42; "RLS ON: A sees none of B's scout_history rows"
  got 1, current_user "postgres" in asUser/asAnon/asService. The real files pass 42/42. The suite also keeps a
  permanent negative control (a broken statement inserted after the schema's 20th fails the load at its line).

## Current Work
Job 250 t1 done. Next steps of the job: t2 (one athlete can't read or change another's records), t3 (no
self-granted paid plan or admin), t4 (account deletion leaves nothing), t5 (Settings delete in a browser), t6
(read-only live probe that confirms or corrects the stand-in's ASSUMED base policies).

## Remaining Tasks
- Job 250: t2-t6 as above. Until t6 runs, a rule test that passes because of a stand-in base policy proves the
  assumption, not production (profiles_self, athletes_rw, scout_history_read/_insert, parent_links_read,
  clubs_read, the pre-004 is_parent_of(), on_auth_user_created, FK on-delete behaviour of the base tables).
- Job 216, later: the card on a chat reopened from History; this week's other steps by name on Home (product
  question); wrap api/scout.js's prompt-building stretch so an unexpected throw refunds the reserved question.
- OWNER: migration 165 NOT YET APPLIED; one real Basic purchase; LEGAL-REVIEW-BRIEF.md; admin MFA; Vercel Pro;
  PITR drill; portal plan switching; uptime probe; the daily check-in right after "Build my plan".
- Agent-doable: ADS Phase 6 4-5; Reschedule/Drop from Home; `removed_at` on stages; self-host fonts+CDN libs (CSP);
  admin RPC for `stripe_pending_plans`; Targets summary; other dialogs' focus ring; Scout timestamp/chip contrast.

## Important Architecture Decisions
- Push to `main` = production deploy; buildCommand `npm run check && npm run unpublish` (the suite is the gate). App JSX
  in golsz-app.jsx, compiled at author time to committed js/app.js + js/i18n/*.js. Migrations run by hand. 12-function
  Vercel ceiling (`_`-prefixed `api/` are shared modules). Adults only.
- Database rules are tested in PGlite, never against the live project; the stand-in is the only place Supabase's
  plumbing and the undocumented base policies are written down, each marked ASSUMED.

## Latest Test / Build Status
2026-11-18, through `$AVA_RUN`: `npm run --silent check` exit 0, 145/145 suites, 7,541 assertions. After `npm ci`:
`node tests/run-all.cjs schema_in_postgres` 42/42; standalone run prints `time: 5103 ms (budget 20000 ms)`.
Not run with the network denied (`sandbox-exec` cannot nest in AVA's runner); the suite makes no network call
(PGlite reads its WebAssembly from node_modules).

## Known Problems
- health-alert runs every 2.1-7.5 h, not 15 min. Payments live, no real purchase; webhook secret unverified. Admin MFA:
  owner not enrolled. Signup has NO bot protection (CAPTCHA off). Preview `&today=` fixes Date.now: no FAILED on a stall.
- UNVERIFIED (jobs 199, 216): live Anthropic model and live Supabase; Scout's today answer and card in fr/es/el; a
  real phone; Safari, Firefox, Google Chrome; a screen reader; web fonts.
- UNVERIFIED (job 250 t1): the stand-in's base policies and base FKs against the live database (t6); PostgREST,
  Supabase Auth, the Storage API and pg_net themselves are not in the test database.

## Next Recommended Action
Job 250 t2: use `openDb()` and `asUser` to show that athlete A cannot read or change B's plan, Scout history or profile.

---
_How to update: overwrite the sections above (do not append a log); put the agent name
(Claude Code or OpenCode) and the date in Last Agent; keep this file under ~80 lines;
never put secrets here. Durable facts belong in AGENTS.md._
