# AI Development Handoff

## Project
GOLSZ (the owner calls it "GOLSZ 3"): AI sports-passport and pathway app, live at golsz.com.
Stable facts and commands: AGENTS.md. Long form, authoritative: CLAUDE.md.

## Last Agent
Claude Code (AVA job 250, t2: one athlete can't read or change another's records), 2026-11-18. t1 the same day.
Before: Claude Code (AVA job 216, merged as #16), 2026-11-14.

## Current Branch
`ava/250-an-athlete-s-data-stays-theirs` (AVA commits each step, then merges). Branched from fc303bb (main, job 216).

## Last Completed Work
- Job 250 t2. `tests/test_rls_athlete_isolation.cjs`, 626 assertions, both modes (live, then all), ~20 s. As A and as
  anon: SELECT / UPDATE (reassign to A) / DELETE / forged-id INSERT on B's rows in 12 named tables (profiles,
  athletes, pathway_plan, scout_history, scout_conversation_summaries, outreach_targets, athlete_benchmarks,
  scout_daily_usage, daily_activity, messages B->C, push_subscriptions, passport_share_tokens): all 42501 or 0 rows,
  B's rows unchanged as service_role. Catalog sweep: 41 owned tables/views, 40 seeded with B's rows; ALLOWLIST (5, a
  reason each): A sees only events' public row. Parent: approved link only. Shared Passport: exactly 20 shared keys.
- Gap found, open on live: a pending `parent_links` row (anyone: `request_parent_link('<email>')`) let the requester
  read the athlete's whole `profiles` row via `profiles_linked`. Fix: supabase-migration-166-athlete-isolation.sql,
  NOT YET APPLIED (schema section 166, CLAUDE.md Known gaps). Live-mode output: "open on live: pending parent link
  reads the child's profile row (fixed by migration 166, NOT YET APPLIED)"; all mode: none.
- Schema file corrected (it described these, live has them): 144's and 156's RLS + policies copied verbatim from
  their migration files (the test DB had both tables with RLS off). 158.6's passport RPC bodies are loaded by the
  suite from supabase-migration-158 (the schema file keeps only the old 079 body, by its own convention).
- Mutants (copies under `node_modules/.cache/mutant-schema/r1|r2`, each with tests/_pg.cjs, the suite, the fixture,
  the schema and migration 158; `"$AVA_RUN" --timeout 200 bash -c "node .../r1/tests/test_rls_athlete_isolation.cjs; ..."`):
  r1, `pathway_plan_own_read` widened to `using (true)`: exit 1, 614/626 (pathway_plan SELECT by A and anon, the
  sweep, the parent checks). r2, new table `athlete_private_notes (user_id -> profiles)` with RLS off, before 165:
  exit 1, 628/634 ("athlete_private_notes has RLS on", A and anon see B's rows, both modes). Real files: 626/626.
- Job 250 t1: `tests/_pg.cjs` runs supabase-schema.sql in PGlite 0.5.16 (exact pin) on the stand-in fixture; suite
  `test_schema_in_postgres.cjs` 42/42 (~5 s); added 127.1 (`stripe_events`); its mutants m1/m2 are in git history.

## Current Work
Job 250 t1, t2 done. Next: t3 (no self-granted paid plan or admin), t4 (account deletion leaves nothing), t5 (Settings delete in a browser), t6
(read-only live probe that confirms or corrects the stand-in's ASSUMED base policies).

## Remaining Tasks
- Job 250: t3-t6 as above. Until t6 runs, a rule test that passes because of a stand-in base policy proves the
  assumption, not production (profiles_self, athletes_rw, scout_history_read/_insert, parent_links_read,
  clubs_read, the pre-004 is_parent_of(), on_auth_user_created, FK on-delete behaviour of the base tables).
- Job 216, later: the card on a chat reopened from History; this week's other steps by name on Home (product
  question); wrap api/scout.js's prompt-building stretch so an unexpected throw refunds the reserved question.
- OWNER: migrations 165 and 166 NOT YET APPLIED; one real Basic purchase; LEGAL-REVIEW-BRIEF.md; admin MFA; Vercel Pro;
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
2026-11-18 (t2), through `$AVA_RUN`: `npm run --silent check` exit 0, 146/146 suites, 8,167 assertions;
`node tests/run-all.cjs rls_athlete_isolation` 626/626 (~20 s, both modes); `schema_in_postgres` 42/42.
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
Job 250 t3: with `openDb()`/`asUser`, show A cannot set their own plan, admin_role, is_admin or full_access.

---
_How to update: overwrite the sections above (do not append a log); put the agent name
(Claude Code or OpenCode) and the date in Last Agent; keep this file under ~80 lines;
never put secrets here. Durable facts belong in AGENTS.md._
