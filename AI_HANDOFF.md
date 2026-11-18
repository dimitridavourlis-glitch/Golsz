# AI Development Handoff

## Project
GOLSZ (the owner calls it "GOLSZ 3"): AI sports-passport and pathway app, live at golsz.com.
Stable facts and commands: AGENTS.md. Long form, authoritative: CLAUDE.md.

## Last Agent
Claude Code (AVA job 250, t5 attempt 2: delete my account from Settings, in a browser), 2026-11-18. t1-t4 the same day.
Before: Claude Code (AVA job 216, merged as #16), 2026-11-14.

## Current Branch
`ava/250-an-athlete-s-data-stays-theirs` (AVA commits each step, then merges). Branched from fc303bb (main, job 216).

## Last Completed Work
- Job 250 t5. `tools/preview-onboarding.cjs` answers `/api/delete-account` with the REAL handler against its store
  (storage list/delete, `like.` cache deletes, `admin_delete_profile_data`, auth admin delete as a cascade by id) and
  has `drive=deleteaccount` (+ `&billing=active`, `&fail=delete`); the drive continues across the app's own reload via
  sessionStorage. Runner PAGES end with the three delete pages. CLAUDE.md "Delete my account from Settings" has details.
- App fixes (golsz-app.jsx, compiled): `deletingRef` stops a synchronous double tap sending two requests; busy label
  `settings_delete_busy` ("Deleting…", was "Saving…"); failure line is `role=alert`, translated
  `settings_delete_failed` (was the server's English); the warning names what is lost (Passport, results, goal and plan,
  Scout chats, messages, posts, photos) in en/fr/es/el; the warning and alert line are `C.limeText` (light
  `--warn-text` was 2.75:1 on the amber wash; now 5.23:1, dark 8.51:1); success calls the plain `sb.auth.signOut()`.
  Attempt 1 used `scope: "local"`, justified by a false reading of supabase-js: 2.111.0's `_signOut` POSTs
  `/logout?scope=<scope>` for every scope and, except `others`, removes the stored session whatever it answers.
- `tests/test_preview_onboarding.cjs` 232 (+26): starting store, the real handler's 409/502/200 against it, other
  athlete's rows kept, no re-sign-in after delete, the selectors and app text the drive uses, the ref, sign-out only
  after a successful delete, and the two lines' contrast in both themes (new shared helper `tests/_contrast.cjs`).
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
Job 250 t1-t5 done. Next: t6 (read-only live probe of the stand-in's ASSUMED base policies and FKs).

## Remaining Tasks
- Job 250: t6. Until it runs, a rule test that passes because of a stand-in base policy proves the assumption,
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
2026-11-18 (t5 attempt 2), through `$AVA_RUN`, on the final tree: `npm run --silent check` exit 0, 148/148 suites,
8,585 assertions; `compiled_artifact` 17/17, `preview_onboarding` 232/232. No network call.

## Known Problems
- health-alert runs every 2.1-7.5 h, not 15 min. Payments live, no real purchase; webhook secret unverified. Admin MFA:
  owner not enrolled. Signup has NO bot protection (CAPTCHA off). Preview `&today=` fixes Date.now: no FAILED on a stall.
- UNVERIFIED (jobs 199, 216): live Anthropic model and live Supabase; Scout's today answer and card in fr/es/el; a
  real phone; Safari, Firefox, Google Chrome; a screen reader; web fonts.
- Job 250 t5: `api/delete-account.js`'s `logError` puts the athlete's id in `error_log.detail`; on a failed
  delete that row outlives the account (preview prints `errorLogRows`). Not fixed in t5: left for the security review.
- UNVERIFIED (job 250): the real Supabase Auth/Storage APIs behind /api/delete-account (t5 used the store); the
  stand-in's base policies and FKs against live (t6); PostgREST, Auth, Storage, pg_net; migrations 167, 168 on live.

## Next Recommended Action
Job 250 t6: the read-only live probe.

---
_How to update: overwrite the sections above (do not append a log); put the agent name
(Claude Code or OpenCode) and the date in Last Agent; keep this file under ~80 lines;
never put secrets here. Durable facts belong in AGENTS.md._
