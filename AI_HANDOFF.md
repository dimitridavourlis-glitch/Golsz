# AI Development Handoff

## Project
GOLSZ (the owner calls it "GOLSZ 3"): AI sports-passport and pathway app, live at golsz.com.
Stable facts and commands: AGENTS.md. Long form, authoritative: CLAUDE.md.

## Last Agent
Claude Code (AVA job 250, t4: deleting an account leaves nothing of it behind), 2026-11-18. t1-t3 the same day.
Before: Claude Code (AVA job 216, merged as #16), 2026-11-14.

## Current Branch
`ava/250-an-athlete-s-data-stays-theirs` (AVA commits each step, then merges). Branched from fc303bb (main, job 216).

## Last Completed Work
- Job 250 t4. `tests/test_account_erasure_in_postgres.cjs`, 33 assertions, both modes, ~5 s. Seeds A, B (and C as the
  other party) in the 40 public tables with a person uuid column (FK to profiles/auth.users, or named user_id,
  athlete_id, author_id, sender_id, recipient_id, follower_id, followed_id, parent_id, reporter_id, admin_id,
  target_id), plus both scout_response_cache key shapes and A's/B's files in both buckets; deletes A as
  api/delete-account.js does (patterns captured from the real `deleteScoutReplyCache`, then
  `admin_delete_profile_data`, then auth.users), as service_role. Zero rows name A outside `KEPT_NAMING_A`
  (admin_action_log.target_id, content_reports.target_id) or survive de-identified outside `KEPT_DEIDENTIFIED`;
  B's 42 rows unchanged; B's message to A deleted (privacy.html now says sent and received).
- Found: A's PRIVATE events outlive the account (`events.created_by` ON DELETE SET NULL). Migration 168 (NOT YET
  APPLIED, `supabase-migration-168-complete-erasure.sql`, schema section 168) adds `delete from events where
  created_by = p_target and visibility = 'private'` to `admin_delete_profile_data()`. Live run prints "leftovers on
  live: events.created_by (row kept, A's id set to null) x1 (fixed by migration 168, NOT YET APPLIED)"; all: none.
- privacy.html (dated 18 November 2026; legal pin moved): reports you made and appeals you submitted are DELETED
  (they cascade; the page said kept de-identified); messages deleted are "the ones you sent and the ones sent to you".
- `test_delete_account.cjs` +2: the handler lists `{prefix: uid}` and deletes `<uid>/<file>` in avatars, then
  post-images, before the auth delete.
- Mutants (copies under `node_modules/.cache/t4/m1..m3`, made by `node node_modules/.cache/t4/make-mutants.cjs`, run
  with `"$AVA_RUN" --timeout 400 bash -c 'for r in m1 m2 m3; do node node_modules/.cache/t4/$r/tests/test_account_erasure_in_postgres.cjs
  > node_modules/.cache/t4/$r.log; done'`), all exit 1: m1, `delete from scout_history` removed from both
  admin_delete_profile_data() bodies (027, 168): 25/33, both modes (auth delete blocked by scout_history_user_id_fkey,
  so A's rows and auth user remain). m2, `create table zz_uncovered (... user_id uuid not null references
  profiles(id))` before 165: 25/33, both modes (blocked by zz_uncovered_user_id_fkey). m3, the same table with `on
  delete set null`: 31/33 ("zz_uncovered.user_id (row kept, A's id set to null)", both modes). Real files: 33/33.
- t3 (same day): `test_no_self_promotion.cjs` 337, migration 167; t2: `test_rls_athlete_isolation.cjs` 639; t1: `tests/_pg.cjs`.

## Current Work
Job 250 t1-t4 done. Next: t5 (Settings delete in a browser), t6 (read-only live probe that confirms or corrects the
stand-in's ASSUMED base policies and base FKs, incl. whether profiles_self covers INSERT/DELETE).

## Remaining Tasks
- Job 250: t5, t6. Until t6 runs, a rule test that passes because of a stand-in base policy proves the assumption,
  not production (profiles_self, athletes_rw, scout_history_read/_insert, parent_links_read, clubs_read, the
  pre-004 is_parent_of(), on_auth_user_created, FK on-delete behaviour of the base tables).
- OWNER: run migrations 167 and 168 (after this job merges; header has pre/post checks and rollback); migration 165 NOT YET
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
2026-11-18 (t4), through `$AVA_RUN`: `npm run --silent check` exit 0, 148/148 suites, 8,552 assertions;
`node tests/run-all.cjs account_erasure_in_postgres` 33/33, `delete_account` 35/35, `legal_consistency` 69/69,
`schema_in_postgres` 42/42, `no_self_promotion` 337/337, `rls_athlete_isolation` 639/639. No network call.

## Known Problems
- health-alert runs every 2.1-7.5 h, not 15 min. Payments live, no real purchase; webhook secret unverified. Admin MFA:
  owner not enrolled. Signup has NO bot protection (CAPTCHA off). Preview `&today=` fixes Date.now: no FAILED on a stall.
- UNVERIFIED (jobs 199, 216): live Anthropic model and live Supabase; Scout's today answer and card in fr/es/el; a
  real phone; Safari, Firefox, Google Chrome; a screen reader; web fonts.
- UNVERIFIED (job 250): the stand-in's base policies and base FKs against the live database (t6); PostgREST,
  Supabase Auth, the Storage API and pg_net themselves are not in the test database; migrations 167, 168 against live.

## Next Recommended Action
Job 250 t5: delete an account from Settings in a real browser (preview with a stand-in /api/delete-account).

---
_How to update: overwrite the sections above (do not append a log); put the agent name
(Claude Code or OpenCode) and the date in Last Agent; keep this file under ~80 lines;
never put secrets here. Durable facts belong in AGENTS.md._
