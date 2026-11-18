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
- Job 250 t2. `tests/test_rls_athlete_isolation.cjs`, 639 assertions, both modes (live, then all), ~7-11 s. As A and
  as anon: SELECT / UPDATE (reassign to A) / DELETE / forged-id INSERT on B's rows in 12 named tables (profiles,
  athletes, pathway_plan, scout_history, scout_conversation_summaries, outreach_targets, athlete_benchmarks,
  scout_daily_usage, daily_activity, messages B->C, push_subscriptions, passport_share_tokens): all 42501 or 0 rows,
  B's rows unchanged as service_role. Catalog sweep: 41 owned tables/views, 40 seeded with B's rows; ALLOWLIST (5, a
  reason each): A sees only events' public row. Parent: approved link only; pending = neither side reads the other's
  profiles row, `pending_parent_link_names()` gives the requester only the athlete's id/full_name/avatar_url, anon
  refused. Shared Passport: exactly 20 shared keys. Both modes print "open on live: none"; PENDING_FIXES is empty.
- No live gap. Attempt 1 read the schema file's stale 004 `profiles_linked` as one and wrote a migration 166; 126 is
  applied and 126.2 already requires an approved link on both sides, so 166 (which would have reopened the athlete
  side) is deleted. 126.2 is now carried verbatim (schema section "126.2", before 135): `profiles_linked` +
  `pending_parent_link_names()`; the rest of 126 is still not. golsz-app.jsx never calls that function (grep).
- Schema file corrected (it described these, live has them): 144's and 156's RLS + policies, verbatim from their
  migration files. 158.6's passport RPC bodies are loaded by the suite from supabase-migration-158.
- Mutants, attempt 2 (fresh copies under `node_modules/.cache/mutant-schema/r1..r4`, each with tests/_pg.cjs, the
  suite, the fixture, the schema and migration 158; `"$AVA_RUN" --timeout 400 bash -c "for r in r1 r2 r3 r4; do node
  node_modules/.cache/mutant-schema/\$r/tests/test_rls_athlete_isolation.cjs > ...\$r.log; done"`), all exit 1:
  r1, `pathway_plan_own_read` widened to `using (true)`: 627/639 (pathway_plan SELECT and sweep by A and anon, two
  parent checks, both modes). r2, new table `athlete_private_notes (user_id -> profiles)` with RLS off, before 165:
  641/647 ("has RLS on", A and anon see B's rows, both modes). r3, 126.2's two `approved_at is not null` removed
  (004's policy): 635/639 (pending link: requester reads the athlete's records; athlete reads the requester's row).
  r4, only the athlete side's removed (what 166 would have left): 637/639 (athlete reads the requester's row).
  Real files: 639/639.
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
- OWNER: migration 165 NOT YET APPLIED; one real Basic purchase; LEGAL-REVIEW-BRIEF.md; admin MFA; Vercel Pro;
  PITR drill; portal plan switching; uptime probe; the daily check-in right after "Build my plan".
- Agent-doable: ADS Phase 6 4-5; Reschedule/Drop from Home; `removed_at` on stages; self-host fonts+CDN libs (CSP);
  admin RPC for `stripe_pending_plans`; Targets summary; other dialogs' focus ring; Scout timestamp/chip contrast;
  carry the rest of migration 126 in supabase-schema.sql; check how FamilyAccess names a pending link's other side.

## Important Architecture Decisions
- Push to `main` = production deploy; buildCommand `npm run check && npm run unpublish` (the suite is the gate). App JSX
  in golsz-app.jsx, compiled at author time to committed js/app.js + js/i18n/*.js. Migrations run by hand. 12-function
  Vercel ceiling (`_`-prefixed `api/` are shared modules). Adults only.
- Database rules are tested in PGlite, never against the live project; the stand-in is the only place Supabase's
  plumbing and the undocumented base policies are written down, each marked ASSUMED.

## Latest Test / Build Status
2026-11-18 (t2, attempt 2), through `$AVA_RUN`: `npm run --silent check` exit 0, 146/146 suites, 8,180 assertions;
`node tests/run-all.cjs rls_athlete_isolation` 639/639 (11 s, both modes, "open on live: none"); `schema_in_postgres` 42/42.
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
