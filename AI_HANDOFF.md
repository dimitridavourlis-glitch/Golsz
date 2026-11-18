# AI Development Handoff

## Project
GOLSZ (the owner calls it "GOLSZ 3"): AI sports-passport and pathway app, live at golsz.com.
Stable facts and commands: AGENTS.md. Long form, authoritative: CLAUDE.md.

## Last Agent
Claude Code (AVA job 250, t6-r1-1 attempt 3: CHANGELOG no longer claims the live check ran), 2026-11-18.
t1-t6 the same day. Before: Claude Code (AVA job 216, merged as #16), 2026-11-14.

## Current Branch
`ava/250-an-athlete-s-data-stays-theirs` (AVA commits each step, then merges). Branched from fc303bb (main, job 216).

## Last Completed Work
- t6-r1-1 attempt 3: CHANGELOG.md claimed "A new read-only check confirms the live site follows the same rules" (never
  run on live; there it would FAIL 167/168). Now: tested on a private copy, live check ready but not run, and 167's
  self-promotion fix reaches live once its database update is applied. Code and SQL unchanged.
- t6-r1-1 attempt 2: the 144 section carries 144's three indexes verbatim (lines 126-135), incl. the partial unique
  `athlete_actions_legacy_idx` (without it the carried sync_athlete_actions() raised 42P10). The suite (19): 151 never
  counted (`NEVER_APPLIED`, from its `*** DO NOT APPLY` header); (d) unique indexes; `syncRuns()` calls the RPC as A like
  `sb.rpc("sync_athlete_actions")` (insert, same plan, tick: each ok, one row updated in place) and reads the index.
- **Positive control** (`node node_modules/.cache/covers-control/control.cjs` via `$AVA_RUN`, 25 s; not committed), each
  on a copy of the schema file: 115 removed -> check() 2 open (its two functions); 133's FK removed -> 1 open
  (moderation_queue.recipient_id); 155 removed -> 1 open (sync_athlete_actions); athlete_actions_legacy_idx removed -> 1
  open (that unique index) and syncRuns() `{ok:false, code:"42P10"}` on all 3 calls, 0 rows; real file -> 0 open, 3 ok.
- Earlier steps (details: CLAUDE.md "An athlete's data stays theirs"): t6-r1-1 attempt 1 (e3082f1) the suite's (a)-(c)
  and 115, 133, 155, 158.5, 160.2 carried; t6 the probe (199 rows), check-live-isolation.cjs, 126.5-126.15 carried;
  t4 erasure suite + migration 168; t3 self-promotion suite + migration 167; t2 isolation suite; t1 `tests/_pg.cjs`.
- t5 (Settings' delete, real handler in the preview). **Recorded run 2026-11-18, attempt 2** (`tools/run-onboarding-
  chrome.cjs --no-sandbox --chrome <playwright headless_shell 1194>`, a server + fresh profile per 390/1280 x dark/light,
  three times, the same each time, last on `app.js?v=02b4c1516db054a4`): `deleteaccount&billing=active` confirmation
  kept, deleteCalls 1, rows 12/12 kept, 409 text in role=alert; `&fail=delete` "Couldn’t delete your account just now.
  Try again.", sheet kept, then Auth, deleteCalls 2, rows 0; `deleteaccount` Auth > Auth (reloaded), deleteCalls 1,
  storeRowsForUser 0, otherRows 5, session cleared. All 12 pages done; busy "Deleting… (disabled)"; scroll = width;
  console errors only the app's own on fail pages; failed requests only Google Fonts; pastEdge 1 on Auth only (the
  honeypot). Screenshots looked at: node_modules/.cache/t5-run3/, t5-run4/<width>-<theme>/ (not committed).

## Current Work
Job 250 t1-t6 done (build steps). Next: t6-r1-2 (the probe's promise and docs), security review, regression, final.

## Remaining Tasks
- OWNER (OWNER-RUNBOOK.md section 9, after the merge): the probe (only 167/168 should FAIL; any other FAIL = live
  differs from the repo's record), 167 then 168 (never a 166), the probe again, then `tools/check-live-isolation.cjs`.
- OWNER: migration 165 NOT YET APPLIED; one real Basic purchase; LEGAL-REVIEW-BRIEF.md; admin MFA; Vercel Pro; PITR
  drill; portal plan switching; uptime probe; the daily check-in right after "Build my plan".
- Agent-doable: carry the rest of 126 (126.1, .4, .6, .7, .9, .10, .16; with 126.16's ACL loop drop the two
  ensure/respond_to_message_request SUPERSEDED entries); by 161's code a moderator can still write
  current_period_end, cancel_at_period_end, payment_past_due, free_ai_lifetime_used on anyone; SUPERSEDED matching
  by exact signature for overloads; ADS Phase 6 4-5; Reschedule/Drop from Home; self-host fonts+CDN libs (CSP);
  admin RPC for `stripe_pending_plans`; Targets summary; dialogs' focus ring; Scout timestamp/chip contrast; job 216's
  leftovers (card on a reopened chat, refund on a prompt-building throw; Home's week list is a product question).

## Important Architecture Decisions
- Push to `main` = production deploy; buildCommand `npm run check && npm run unpublish` (the suite is the gate). JSX in
  golsz-app.jsx -> committed js/app.js + js/i18n/*.js. Migrations by hand. 12-function Vercel ceiling. Adults only.
- Database rules are tested in PGlite, never live; the stand-in holds only Supabase's plumbing and the undocumented
  base policies (each ASSUMED); what a migration made goes in supabase-schema.sql, verbatim.

## Latest Test / Build Status
2026-11-18 (t6-r1-1 attempt 3; the control above reran the same), by name via `$AVA_RUN`: schema_file_covers 19/19
(147 applied migrations; 67 functions, 44 person FKs, 89 policies, 2 unique indexes), migration_hygiene 22, action_mirror
57, no_self_promotion 349, rls_athlete_isolation 639, account_erasure_in_postgres 37, probe_data_ownership 28 (live state:
2 FAIL of 199, exactly 167 and 168), schema_in_postgres 42: all green. (The 11 other schema-reading suites: attempt 2.)

## Known Problems
- health-alert runs every 2.1-7.5 h, not 15 min. Payments live, no real purchase; webhook secret unverified. Admin MFA:
  owner not enrolled. Signup has NO bot protection. Preview `&today=` fixes Date.now (no FAILED on a stall).
  `api/delete-account.js`'s `logError` puts the athlete's id in `error_log.detail`; on a failed delete that row
  outlives the account (left for the security review).
- UNVERIFIED: the probe and check-live-isolation.cjs on live (no credentials here), so the stand-in's base policies,
  FKs and pre-004 is_parent_of() stay ASSUMED; migrations 167, 168 on live; the
  real Supabase Auth/Storage behind /api/delete-account; PostgREST, pg_net; live Anthropic; a real phone; Safari,
  Firefox, Google Chrome; a screen reader; web fonts; Scout's today card in fr/es/el.

## Next Recommended Action
Owner: OWNER-RUNBOOK.md section 9. Agent, if the probe FAILs a row beyond 167/168 on live: carry the migration that
explains it into supabase-schema.sql (only the stand-in's own base tables/policies go in the stand-in), then rerun.

---
_How to update: overwrite the sections above (do not append a log); put the agent name
(Claude Code or OpenCode) and the date in Last Agent; keep this file under ~80 lines;
never put secrets here. Durable facts belong in AGENTS.md._
