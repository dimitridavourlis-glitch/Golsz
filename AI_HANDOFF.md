# AI Development Handoff

## Project
GOLSZ (the owner calls it "GOLSZ 3"): AI sports-passport and pathway app, live at golsz.com.
Stable facts and commands: AGENTS.md. Long form, authoritative: CLAUDE.md.

## Last Agent
Claude Code (AVA job 250, t3: no one can give themselves a paid plan or admin rights), 2026-11-18. t1, t2 the same day.
Before: Claude Code (AVA job 216, merged as #16), 2026-11-14.

## Current Branch
`ava/250-an-athlete-s-data-stays-theirs` (AVA commits each step, then merges). Branched from fc303bb (main, job 216).

## Last Completed Work
- Job 250 t3. `tests/test_no_self_promotion.cjs`, 337 assertions, both modes, ~10 s. As A, one UPDATE per protected
  profiles column (every column but the trigger's v_self_editable: 31 columns, 34 forged values incl. plan
  pro/elite/starter, is_admin, admin_role, is_banned, verified_tier, full_access, ai_unlimited, stripe_customer_id,
  cancel_at_period_end, parent_managed) with full_name in the same statement: full_name saved, column unchanged.
  plan moves only DOWN to free; starter is paid Basic since 048, so the brief's "free->starter is allowed" is not
  what production does (161's trigger reverts it) and the suite asserts the revert. Sign-up metadata claiming
  elite/admin/owner/comps -> free, no admin, no role. 37 callable SECURITY DEFINER functions on CALLABLE with
  reasons; admin-gated ones refused to A; SERVICE_ONLY four not executable by any client role. Moderator: no
  plan/admin/role/comp/customer change on A's or own row; owner can. api/scout.js writers (lifted, fetch mocked):
  profiles PATCH only athlete-editable keys, scout_context RPC only allowlisted keys, source never "verified".
- Schema file caught up with production (verbatim): 158.2 `handle_new_user()` (it ran a pre-116 body: sign-up with
  plan 'elite' got Elite in the test DB), 126.3b trial RPCs, 161.1-161.3 (`admin_role`, `is_admin_owner()`, the
  live default-deny trigger; it ran 058's deny-list). Stand-in `auth.users` gained `raw_app_meta_data`.
- Real gap (under the ASSUMED `profiles_self` for every command + Supabase default grants): in one transaction A
  deleted their athletes and profiles rows and inserted a profile with plan elite, is_admin and ai_unlimited true;
  an INSERT never reaches the UPDATE trigger. Migration 167 (NOT YET APPLIED) revokes INSERT and DELETE on profiles
  from anon and authenticated; nothing legitimate uses them (handle_new_user is definer; deletes go through the
  Admin API; golsz-app.jsx never inserts/deletes profiles, grepped). Live run: "open on live: A cannot delete
  their profiles row and insert a promoted one (fixed by migration 167, NOT YET APPLIED)"; all mode: none.
- Mutants (copies under `node_modules/.cache/t3/m1..m3`, made by `node_modules/.cache/t3/make-mutants.cjs`, run with
  `"$AVA_RUN" --timeout 400 bash -c 'for r in m1 m2 m3; do node node_modules/.cache/t3/$r/tests/test_no_self_promotion.cjs
  > node_modules/.cache/t3/$r.log; done'`), all exit 1: m1, the plan branch (`if new.plan is distinct from old.plan
  and new.plan <> 'free'`) removed from 161.3's trigger: 329/337 (plan pro/elite/starter kept + Pro->starter, both
  modes). m2, `grant_me_elite()` SECURITY DEFINER granted to authenticated, before 165: 335/337 ("every SECURITY
  DEFINER function a client role may call is on CALLABLE" got ["grant_me_elite"], both modes). m3, `plan: { table:
  "profiles", column: "plan" }` added to api/scout.js's PROFILE_FIELD_MAP: 333/337 (four api/scout.js checks).
  Real files: 337/337.
- t2 (same day): `test_rls_athlete_isolation.cjs` 639 assertions; t1: `tests/_pg.cjs` on PGlite 0.5.16.

## Current Work
Job 250 t1-t3 done. Next: t4 (account deletion leaves nothing), t5 (Settings delete in a browser), t6 (read-only
live probe that confirms or corrects the stand-in's ASSUMED base policies, incl. whether profiles_self covers
INSERT/DELETE).

## Remaining Tasks
- Job 250: t4-t6. Until t6 runs, a rule test that passes because of a stand-in base policy proves the assumption,
  not production (profiles_self, athletes_rw, scout_history_read/_insert, parent_links_read, clubs_read, the
  pre-004 is_parent_of(), on_auth_user_created, FK on-delete behaviour of the base tables).
- OWNER: run migration 167 (after this job merges; header has pre/post checks and rollback); migration 165 NOT YET
  APPLIED; one real Basic purchase; LEGAL-REVIEW-BRIEF.md; admin MFA; Vercel Pro; PITR drill; portal plan
  switching; uptime probe; the daily check-in right after "Build my plan".
- Job 216, later: the card on a chat reopened from History; this week's other steps by name on Home (product
  question); wrap api/scout.js's prompt-building stretch so an unexpected throw refunds the reserved question.
- Agent-doable: carry the rest of migration 126 in supabase-schema.sql (126.16's ACL loop: without it several
  definer functions stay anon-callable in the test DB that production revoked from anon); by 161's code (not
  tested) a moderator can still write current_period_end, cancel_at_period_end, payment_past_due and
  free_ai_lifetime_used on anyone (161's owner-only list is plan, admin, role, comps, customer); ADS Phase 6 4-5;
  Reschedule/Drop from Home; `removed_at` on stages; self-host fonts+CDN libs (CSP); admin RPC for
  `stripe_pending_plans`; Targets summary; other dialogs' focus ring; Scout timestamp/chip contrast.

## Important Architecture Decisions
- Push to `main` = production deploy; buildCommand `npm run check && npm run unpublish` (the suite is the gate). App JSX
  in golsz-app.jsx, compiled at author time to committed js/app.js + js/i18n/*.js. Migrations run by hand. 12-function
  Vercel ceiling (`_`-prefixed `api/` are shared modules). Adults only.
- Database rules are tested in PGlite, never against the live project; the stand-in is the only place Supabase's
  plumbing and the undocumented base policies are written down, each marked ASSUMED.

## Latest Test / Build Status
2026-11-18 (t3), through `$AVA_RUN`: `npm run --silent check` exit 0, 147/147 suites, 8,517 assertions;
`node tests/run-all.cjs no_self_promotion` 337/337 (both modes); the suite makes no network call (fetch is mocked
for api/scout.js; PGlite reads its WebAssembly from node_modules).

## Known Problems
- health-alert runs every 2.1-7.5 h, not 15 min. Payments live, no real purchase; webhook secret unverified. Admin MFA:
  owner not enrolled. Signup has NO bot protection (CAPTCHA off). Preview `&today=` fixes Date.now: no FAILED on a stall.
- UNVERIFIED (jobs 199, 216): live Anthropic model and live Supabase; Scout's today answer and card in fr/es/el; a
  real phone; Safari, Firefox, Google Chrome; a screen reader; web fonts.
- UNVERIFIED (job 250): the stand-in's base policies and base FKs against the live database (t6); PostgREST,
  Supabase Auth, the Storage API and pg_net themselves are not in the test database; migration 167 against live.

## Next Recommended Action
Job 250 t4: with `openDb()`, delete an athlete the way api/delete-account.js does and show no row of theirs remains.

---
_How to update: overwrite the sections above (do not append a log); put the agent name
(Claude Code or OpenCode) and the date in Last Agent; keep this file under ~80 lines;
never put secrets here. Durable facts belong in AGENTS.md._
