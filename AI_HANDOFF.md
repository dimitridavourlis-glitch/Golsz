# AI Development Handoff

## Project
GOLSZ (the owner calls it "GOLSZ 3"): AI sports-passport and pathway app, live at golsz.com.
Stable facts and commands: AGENTS.md. Long form, authoritative: CLAUDE.md.

## Last Agent
Claude Code (AVA job 250, t6 after its sub-steps: verified, column check added), 2026-11-19. t6-r1-2 the same day;
t1-t6-r1-1 on 2026-11-18. Before: Claude Code (AVA job 216, merged as #16), 2026-11-14.

## Current Branch
`ava/250-an-athlete-s-data-stays-theirs` (AVA commits each step, then merges). Branched from fc303bb (main, job 216).

## Last Completed Work
- t6 (returned after t6-r1-1/-2): reran probe_data_ownership 29/29, check_live_isolation 81/81, schema_file_covers
  19/19. The coverage suite now also checks (e) every column an applied migration creates or adds (485; the probe's
  profile guard reads every live profiles column; `plan_config.price_usd` is in SUPERSEDED, 120 renamed it in a DO
  block). Run on the unchanged schema file it FAILed exactly `ops_heartbeat.name`/`last_ok_at`: section 127.2
  created `(id, beat_at)`, which api/health-alert.js never writes; 127's SQL is now carried verbatim (21/21). Checked
  by script: the 40 profiles columns = the probe's 31 protected + 10 self-editable; the base tables' policies from
  every applied migration = the probe's row-21 lists.
- t6-r1-2: the probe header, OWNER-RUNBOOK.md 9a/9b, CLAUDE.md and AGENTS.md now say the 167 and 168 rows are the
  ONLY expected FAILs on live and name `tests/test_schema_file_covers_migrations.cjs` as the guard that keeps that
  honest (it compares no function bodies, policy text or plain indexes; the probe's body checks are 161.3/027 bodies
  or rules 126.9's bodies also meet). `test_probe_data_ownership.cjs` now checks the header names that suite (29).
- t6-r1-2 also: privacy.html section 7 matches t4's keep-lists ("or content that was sent to you", 133; one line for
  an administrator's own work), dated 19 November 2026; `PRIVACY_SAYS` in the erasure suite pins it (a copy with the
  old lines failed exactly those 8 checks).
- Earlier (CLAUDE.md "An athlete's data stays theirs"): t6-r1-1 coverage suite + 115/133/155/144/158.5/160.2 carried;
  t6 probe, live tool, 126.5-.15 carried; t4 erasure + 168; t3 self-promotion + 167; t2 isolation; t1 `tests/_pg.cjs`.
- t5 recorded run 2026-11-18 (`tools/run-onboarding-chrome.cjs --no-sandbox`, 390/1280 x dark/light, three times, the
  same each time): `billing=active` kept the confirmation (409 text, role=alert, 12/12 rows); `fail=delete` showed
  the retry line, then Auth, 0 rows; `deleteaccount` Auth > Auth, 0 rows of the user, 5 of the other, session cleared.

## Current Work
Job 250 build steps done (t1-t6). Next: security review, regression, final verification.

## Remaining Tasks
- OWNER (OWNER-RUNBOOK.md section 9, after the merge): the probe (only the 167/168 rows should FAIL; any other FAIL =
  live differs from the repo's record), 167 then 168 (never a 166), the probe again (all PASS), then
  `tools/check-live-isolation.cjs`.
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
2026-11-19 (t6), by name via `$AVA_RUN`: probe_data_ownership 29/29 (live state: 2 FAIL of 199, exactly 167 and 168),
check_live_isolation 81/81, schema_file_covers 21/21, schema_in_postgres 42/42, migration_hygiene 22/22,
health_alert 31/31. t6-r1-2: account_erasure_in_postgres 52, legal_consistency 69, legal_pages_visible 6. t6-r1-1:
action_mirror 57, no_self_promotion 349, rls_athlete_isolation 639. The full suite: AVA's regression step.

## Known Problems
- health-alert runs every 2.1-7.5 h, not 15 min. Payments live, no real purchase; webhook secret unverified. Admin MFA:
  owner not enrolled. Signup has NO bot protection. Preview `&today=` fixes Date.now (no FAILED on a stall).
  `api/delete-account.js`'s `logError` puts the athlete's id in `error_log.detail`; on a failed delete that row
  outlives the account (privacy.html says so; left for the security review).
- UNVERIFIED: the probe and check-live-isolation.cjs on live (no credentials here), so the stand-in's base policies,
  FKs and pre-004 is_parent_of() stay ASSUMED; migrations 167, 168 on live; the real Supabase Auth/Storage behind
  /api/delete-account; PostgREST, pg_net; live Anthropic; a real phone; Safari, Firefox, Google Chrome; a screen
  reader; web fonts; Scout's today card in fr/es/el.

## Next Recommended Action
Owner: OWNER-RUNBOOK.md section 9. Agent, if the probe FAILs a row beyond 167/168 on live: carry the migration that
explains it into supabase-schema.sql (only the stand-in's own base tables/policies go in the stand-in), then rerun.

---
_How to update: overwrite the sections above (do not append a log); put the agent name
(Claude Code or OpenCode) and the date in Last Agent; keep this file under ~80 lines;
never put secrets here. Durable facts belong in AGENTS.md._
