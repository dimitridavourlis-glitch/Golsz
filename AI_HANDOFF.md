# AI Development Handoff

## Project
GOLSZ (the owner calls it "GOLSZ 3"): AI sports-passport and pathway app, live at golsz.com.
Stable facts and commands: AGENTS.md. Long form, authoritative: CLAUDE.md.

## Last Agent
Claude Code (AVA job 250, security review of all job changes, attempt 3), 2026-11-19. t6 and t6-r1-2 the same day;
t1-t6-r1-1 on 2026-11-18. Before: Claude Code (AVA job 216, merged as #16), 2026-11-14.

## Current Branch
`ava/250-an-athlete-s-data-stays-theirs` (AVA commits each step, then merges). Branched from fc303bb (main, job 216).

## Last Completed Work
- Security review (`git diff -C -C fc303bb..HEAD`, attempts 2-3): no critical or high finding in the changed code.
  Checked: Settings delete (React text only, `deletingRef`, bearer token so no CSRF; api/ unchanged, the user comes
  from the verified token); 167 (all 7 `insert into profiles` are in definer `handle_new_user()`); 168 (definer,
  `search_path`, service only); every grant, revoke, function, policy and DO block added to supabase-schema.sql is
  verbatim in a migration file (scripted: 22/15/22/2); the probe prints only `is_parent_of()`'s body and policy text
  (no function-held secret); the preview (127.0.0.1, traversal guard, env overwritten, other fetches refused); no
  secret patterns in the diff; PGlite 0.5.16 exact, dev-only; `npm audit` 0. Fixed: check-live-isolation.cjs sets a
  promoted throwaway account back (attempt 2); owner docs now say apply 167 FIRST and soon: this public repo spells
  out the path it closes (attempt 3; OWNER-RUNBOOK 9, CLAUDE.md, AGENTS.md).
- Earlier (details: CLAUDE.md "Database rules run in tests" and "An athlete's data stays theirs"): t6 column check
  (127's `ops_heartbeat` carried); t6-r1-2 probe promise + privacy.html section 7 (`PRIVACY_SAYS`); t6-r1-1 coverage
  suite + 115/133/155/144/158.5/160.2 carried; t6 probe, live tool, 126.5-.15; t4 erasure + 168; t3 self-promotion +
  167; t2 isolation; t1 `tests/_pg.cjs`.
- t5 recorded run 2026-11-18 (`tools/run-onboarding-chrome.cjs --no-sandbox`, 390/1280 x dark/light, three times, the
  same each time): `billing=active` kept the confirmation (409 text, role=alert, 12/12 rows); `fail=delete` showed
  the retry line, then Auth, 0 rows; `deleteaccount` Auth > Auth, 0 rows of the user, 5 of the other, session cleared.

## Current Work
Job 250 build steps and security review done. Next: regression, final verification.

## Remaining Tasks
- OWNER (OWNER-RUNBOOK.md section 9): 167 FIRST, as soon as possible; then the probe (only 167/168 FAIL, or only 168
  if 167 ran; any other FAIL = live differs from the repo's record), 168 (never a 166), the probe again (all PASS),
  then `tools/check-live-isolation.cjs`.
- OWNER: migration 165 NOT YET APPLIED; one real Basic purchase; LEGAL-REVIEW-BRIEF.md; admin MFA; Vercel Pro; PITR
  drill; portal plan switching; uptime probe; the daily check-in right after "Build my plan".
- Agent-doable: carry the rest of 126 that the coverage suite cannot see: 126.1 (reserve_scout_question/
  reserve_free_ai_question bodies), 126.4 (posts/messages/post-images write policies, public_profile_names,
  search_players and get_public_passport* bodies), 126.6 (athletes_read `to authenticated` + scout_visible), 126.9
  (helpers STABLE), 126.10 (plain indexes). 126.16 is tracked by the suite's SUPERSEDED (drop the two entries when
  carried); 126.7 is overtaken by the carried 158.5. By 161's code a moderator can still write current_period_end,
  cancel_at_period_end, payment_past_due, free_ai_lifetime_used on anyone. SUPERSEDED matching by exact signature for
  overloads; ADS Phase 6 4-5; Reschedule/Drop from Home; self-host fonts+CDN libs (CSP); admin RPC for
  `stripe_pending_plans`; Targets summary; dialogs' focus ring; Scout timestamp/chip contrast; job 216's leftovers.

## Important Architecture Decisions
- Push to `main` = production deploy; buildCommand `npm run check && npm run unpublish` (the suite is the gate). JSX in
  golsz-app.jsx -> committed js/app.js + js/i18n/*.js. Migrations by hand. 12-function Vercel ceiling. Adults only.
- Database rules are tested in PGlite, never live; the stand-in holds only Supabase's plumbing and the undocumented
  base policies (each ASSUMED); what a migration made goes in supabase-schema.sql, verbatim.

## Latest Test / Build Status
2026-11-19, by name via `$AVA_RUN`, security review attempt 3: check_live_isolation 97, compiled_artifact 17,
no_self_promotion 349, rls_athlete_isolation 639, account_erasure_in_postgres 52, probe_data_ownership 29 (live state: 2
FAIL of 199, exactly 167 and 168), delete_account 35, schema_file_covers 21, first_screen_design 78, static_cache_headers
11, unpublish_internal 53; `npm audit` 0. Earlier (t6, t6-r1-*): schema_in_postgres 42, migration_hygiene 22,
health_alert 31, legal_consistency 69, legal_pages_visible 6, action_mirror 57. Full suite: AVA's regression step.

## Known Problems
- health-alert runs every 2.1-7.5 h, not 15 min. Payments live, no real purchase; webhook secret unverified. Admin MFA:
  owner not enrolled. Signup has NO bot protection. Preview `&today=` fixes Date.now (no FAILED on a stall).
  `api/delete-account.js`'s `logError` puts the athlete's id in `error_log.detail`; on a failed delete that row
  outlives the account. Security review: low, kept (privacy.html section 7 says so, only admins read error_log, and
  the id names the storage folder a failed file removal leaves to be cleaned by hand).
- Informational (security review): 108's `reserve_trial_question`/`release_trial_question` are still EXECUTE for
  authenticated, so an athlete can lower their own `scout_trial_used`; nothing in api/, the app or
  `reserve_scout_question` reads that counter today. Revoke both from authenticated before any trial gate returns.
- UNVERIFIED: the probe and check-live-isolation.cjs on live (no credentials here), so the stand-in's base policies,
  FKs and pre-004 is_parent_of() stay ASSUMED; migrations 167, 168 on live; the real Supabase Auth/Storage behind
  /api/delete-account; PostgREST, pg_net; live Anthropic; a real phone; Safari, Firefox, Google Chrome; a screen
  reader; web fonts; Scout's today card in fr/es/el.

## Next Recommended Action
Owner: apply 167 now, then OWNER-RUNBOOK.md section 9. Agent, if the probe FAILs a row beyond 167/168 on live: carry
the migration that explains it into supabase-schema.sql (stand-in: only its own base tables/policies), then rerun.

---
_How to update: overwrite the sections above (do not append a log); put the agent name
(Claude Code or OpenCode) and the date in Last Agent; keep this file under ~80 lines;
never put secrets here. Durable facts belong in AGENTS.md._
