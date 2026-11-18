# AI Development Handoff

## Project
GOLSZ (the owner calls it "GOLSZ 3"): AI sports-passport and pathway app, live at golsz.com.
Stable facts and commands: AGENTS.md. Long form, authoritative: CLAUDE.md.

## Last Agent
Claude Code (AVA job 250, t6-r1-1: the schema file checked against every applied migration), 2026-11-18. t1-t6 the same day.
Before: Claude Code (AVA job 216, merged as #16), 2026-11-14.

## Current Branch
`ava/250-an-athlete-s-data-stays-theirs` (AVA commits each step, then merges). Branched from fc303bb (main, job 216).

## Last Completed Work
- Job 250 t6-r1-1. New `tests/test_schema_file_covers_migrations.cjs` (10): reads the 148 applied migration files in order
  (not 162/165/167/168; 166 withdrawn) and checks the test DB has every definer/client-granted function (prosecdef,
  last grant/revoke to anon/authenticated), person FK (ON DELETE) and policy on a person table they leave. It found,
  now carried verbatim in marked sections: 115 (2 admin-gated functions), 133 (moderation_queue.recipient_id SET NULL),
  155 (sync_athlete_actions body; test_action_mirror now holds the copy equal to 155), 158.5 search_events (anon
  revoked), 160.2 (athlete_outcomes policies). Followed: t3 CALLABLE +3, t4 KEPT_DEIDENTIFIED +recipient_id, probe
  FKs 51 and reviewed list +3; probe live state 2 FAIL of 199 (167, 168). Control: removing 115, 133 or 155 from a
  copy makes check() report exactly those items (node_modules/.cache/covers-control/control.cjs).
- Job 250 t6 attempt 2 (review fixes). supabase-schema.sql now carries 126.5, 126.8, 126.11, 126.12, 126.14, 126.15
  verbatim (before 135) and 158's protect_parent_link_columns(): the probe had promised the owner "only 167/168 FAIL"
  while the file lacked them, and by their SQL 8 more rows would have FAILed on live (3 reporter/appeal FKs SET NULL,
  clubs_read to authenticated, 4 definer functions). With them the test DB's live state FAILed exactly those 8 + 167/168;
  the probe's expectations, t3's CALLABLE (+ reset_scout_intelligence, admin-gated) and t4's KEPT_DEIDENTIFIED (+ the 3
  report/appeal columns) now follow production, and privacy.html's line on reports/appeals is back to "with the link to
  your account removed" (t4 had changed it from the stale file). The live tool fails closed: only 200-with-no-row or
  401/403 is a refusal; any other answer FAILs as "inconclusive" (6 new controls). OWNER-RUNBOOK 9a/9b say what a FAIL
  beyond 167/168 means; CLAUDE.md says to carry the migration into supabase-schema.sql, never into the stand-in.
- Job 250 t6. `supabase-probe-data-ownership.sql`: one read-only SELECT for the SQL Editor, one row per check
  (area, check_name, PASS/FAIL, evidence): RLS on t2's 41 relations + any other owned table; the stand-in's ASSUMED
  base policies vs live (live text printed in full), every policy on the five base tables, live `is_parent_of()`,
  `on_auth_user_created`; the profile guard (trigger, self-editable list, default-deny loop, t3's 31 protected
  columns, unknown live columns); 50 foreign keys' ON DELETE + unknown ones; SECURITY DEFINER EXECUTE grants vs t3's
  reviewed list and the 4 service-only functions; 166 not run, 167 and 168 applied. Suite
  `tests/test_probe_data_ownership.cjs` 28: one statement, no write/DDL/GRANT/set_config (scanner proven on 4
  mutants), runs in a READ ONLY transaction; lists equal t2's catalog(), t3's SELF_EDITABLE/CALLABLE/SERVICE_ONLY
  (lifted) and the test DB's FKs; full: 195 rows all PASS; live state: FAIL only the 167 and 168 rows (= the three
  suites' PENDING_FIXES), all PASS after applyPending(); 8 deliberate breakages FAIL exactly their rows.
- `tools/check-live-isolation.cjs` (+ `tests/test_check_live_isolation.cjs` 66): two throwaway athletes from
  `GOLSZ_ISOLATION_{A,B}_{EMAIL,PASSWORD}` (values never printed; refuses without all four, before any network),
  anon key and URL from js/app.js; as A reads and PATCHes B's pathway_plan/scout_history/profiles (B's own value),
  self-PATCHes plan/is_admin, then checks B's rows unchanged; vacuous (B has no row) is FAIL; signs both out.
  `--dry-run` against a local stub: 11 PASS; each of 8 leaks in the stub makes exactly its line FAIL; 6 non-answers
  (503/400/429/500/502) each make exactly their line FAIL as inconclusive.
- Docs: CLAUDE.md § "An athlete's data stays theirs", AGENTS.md summary, OWNER-RUNBOOK.md section 9, CHANGELOG.md.
- Job 250 t5 (Settings' delete in a browser): the preview answers `/api/delete-account` with the REAL handler,
  `drive=deleteaccount` (+ `&billing=active`, `&fail=delete`); app fixes `deletingRef`, "Deleting…", translated
  role=alert failure line, the warning names what is lost, `C.limeText` contrast, plain `sb.auth.signOut()`;
  `test_preview_onboarding.cjs` 232. Details: CLAUDE.md "Delete my account from Settings".
- **Recorded run 2026-11-18, attempt 2** (`tools/run-onboarding-chrome.cjs --no-sandbox --chrome <playwright
  headless_shell 1194>`, one server + fresh profile per width/theme, pages `deleteaccount&billing=active`,
  `deleteaccount&fail=delete`, `deleteaccount`, in that order; all four in one `$AVA_RUN` call, 15 s; run three times,
  the same each time, the last on the final bundle, `app.js?v=02b4c1516db054a4`):

  | page | 390 dark | 390 light | 1280 dark | 1280 light |
  |---|---|---|---|---|
  | billing=active | done: screen Delete confirmation, deleteCalls 1, rows 12/12 kept, sheetKept, 409 text in role=alert | same | same | same |
  | fail=delete | done: failAlert "Couldn’t delete your account just now. Try again.", sheetKept, then Auth; deleteCalls 2, rows 0 | same | same | same |
  | deleteaccount | done: Auth > Auth (reloaded), deleteCalls 1, storeRowsForUser 0, otherRows 5, session cleared | same | same | same |

  Every page: busy "Deleting… (disabled)"; settingsScroll and confirmScroll = width/width (document); doc = width.
  Console errors: only the app's own "GOLSZ delete account error: ..." on the fail pages. Failed requests: only Google
  Fonts (no internet). pastEdge 1 on Auth only: the sign-up honeypot input at -9991 px (by design); 0 on the
  confirmation. Screenshots (looked at, 390 dark and light: warning and alert read, nothing clipped):
  node_modules/.cache/t5-run3/ and t5-run4/<width>-<theme>/ (not committed).
  Each run: `node tools/run-onboarding-chrome.cjs --width W --theme T --no-sandbox --chrome <headless_shell> --out DIR
  'drive=deleteaccount&billing=active' 'drive=deleteaccount&fail=delete' 'drive=deleteaccount'` (four backgrounded, one wait).
- Earlier the same day: t4 `test_account_erasure_in_postgres.cjs` 33 + migration 168; t3 `test_no_self_promotion.cjs`
  337 + migration 167; t2 `test_rls_athlete_isolation.cjs` 639; t1 `tests/_pg.cjs` (PGlite).

## Current Work
Job 250 t1-t6 done (build steps). Next: AVA's security review, regression run and final verification.

## Remaining Tasks
- OWNER (OWNER-RUNBOOK.md section 9, after this job merges): run the probe (expect only the 167/168 rows FAIL; any
  other FAIL = live differs from the repo's record, send the row to the next session), apply 167 then 168 (never a
  166), probe again (167/168 PASS), then `tools/check-live-isolation.cjs` with two
  throwaway athletes. Until then the stand-in's base policies/FKs/pre-004 is_parent_of() stay ASSUMED.
- OWNER: migration 165 NOT YET
  APPLIED; one real Basic purchase; LEGAL-REVIEW-BRIEF.md; admin MFA; Vercel Pro; PITR drill; portal plan
  switching; uptime probe; the daily check-in right after "Build my plan".
- Job 216, later: the card on a chat reopened from History; this week's other steps by name on Home (product
  question); wrap api/scout.js's prompt-building stretch so an unexpected throw refunds the reserved question.
- Agent-doable: carry the rest of migration 126 in supabase-schema.sql (126.1, .4, .6, .7, .9, .10, .16; 126.16's ACL loop, then drop the two
  ensure/respond_to_message_request entries from test_schema_file_covers_migrations' SUPERSEDED; without it several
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
2026-11-18 (t6-r1-1), by name through `$AVA_RUN` (the full `npm run check` left to AVA): schema_file_covers_migrations
10/10, no_self_promotion 349, rls_athlete_isolation 639, account_erasure_in_postgres 37, probe_data_ownership 28,
schema_in_postgres 42, action_mirror 57, and the 12 other suites that read the schema file, all green.
2026-11-18 (t6 attempt 2), through `$AVA_RUN`: `npm run --silent check` exit 0, 150/150 suites, 8,705 assertions;
`probe_data_ownership` 28/28, `check_live_isolation` 81/81, `no_self_promotion` 345/345, `account_erasure_in_postgres`
36/36, `rls_athlete_isolation` 639/639, `schema_in_postgres` 42/42. No network call (the live tool's stub is 127.0.0.1).

## Known Problems
- health-alert runs every 2.1-7.5 h, not 15 min. Payments live, no real purchase; webhook secret unverified. Admin MFA:
  owner not enrolled. Signup has NO bot protection (CAPTCHA off). Preview `&today=` fixes Date.now: no FAILED on a stall.
- UNVERIFIED (jobs 199, 216): live Anthropic model and live Supabase; Scout's today answer and card in fr/es/el; a
  real phone; Safari, Firefox, Google Chrome; a screen reader; web fonts.
- Job 250 t5: `api/delete-account.js`'s `logError` puts the athlete's id in `error_log.detail`; on a failed
  delete that row outlives the account (preview prints `errorLogRows`). Not fixed in t5: left for the security review.
- UNVERIFIED (job 250): the probe and check-live-isolation.cjs have NOT been run on live (no credentials or
  Supabase access here), so the stand-in's base policies and FKs are still ASSUMED; the real Supabase Auth/Storage
  APIs behind /api/delete-account (t5 used the store); PostgREST, pg_net; migrations 167, 168 on live.

## Next Recommended Action
Owner: OWNER-RUNBOOK.md section 9 (probe, 167, 168, probe, live check). Agent, if the probe FAILs a row beyond
167/168 on live: grep supabase-migration-*.sql for what it names and carry that migration into supabase-schema.sql
(only the stand-in's own base tables/policies are corrected in tests/fixtures/supabase-stand-in.sql), then rerun.

---
_How to update: overwrite the sections above (do not append a log); put the agent name
(Claude Code or OpenCode) and the date in Last Agent; keep this file under ~80 lines;
never put secrets here. Durable facts belong in AGENTS.md._
