# AI Development Handoff

## Project
GOLSZ (the owner calls it "GOLSZ 3"): AI sports-passport and pathway app, live at golsz.com.
Stable facts and commands: AGENTS.md. Long form, authoritative: CLAUDE.md.

## Last Agent
Frontend engineer (AVA job 294, t2 attempt 2: About answers a tap within 300 ms), 2026-12-07. t1 (QA agent) the same day.
Before: QA agent and Frontend engineer (job 235, phone finish line), 2026-11-16..18; Claude Code (job 216), 2026-11-14.

## Current Branch
`ava/294-make-about-html-answer-taps-sooner-while` (from main 23c7c5d); diff this job against main.

## Last Completed Work
- **Job 294 t2: /about.html** (attempt 2). `about.html` loads `js/main.js` with `defer`; up to 439 px wide its 8 sections
  after the hero carry `.cv-auto` (content-visibility: auto; contain-intrinsic-size: auto var(--cv-height)), each with
  its own `--cv-height` = its content height at 390 px (attempt 1's generic 900 px made the page shrink while
  scrolling). `initAnchorLanding()` adds `.cv-drawn` before anchor jumps. `tools/check-about-anchors.cjs --scroll`
  scrolls in 300 px wheel steps and prints `heightChanges`, reveal opacities, `heights`, `cvHeights`, shots. Suite
  `test_about_responsive_load.cjs` (52); nine broken copies (defer removed, class on the hero, one --cv-height removed,
  the intrinsic-size line removed, a generic 900px, no media query, #how-it-works id removed, class in the header,
  initAnchorLanding call removed) each failed it.
- **t2 figures** (HeadlessChrome/141.0.7390.37; repo or `git show abafd9e` copy served by python3 -m http.server):
  - full scroll, `node tools/check-about-anchors.cjs <port> --no-sandbox --scroll --shots DIR`, scrollHeight px:
    unchanged 390 8299 constant, 1280 6389 constant; 900 px stand-ins 390 10756->8299, 1280 9828->6389 (5-6 changes);
    final 390 8298->8299 (one 1 px change), 1280 6389 constant; final 360 8355->8568, 430 8214->8122 (widest step
    131 and 50). Reveals: 15/15 shown at both widths, mid-fade readings 18/14 (unchanged 16/14), none still at 0 at 390
    after its pause; 1 at 1280 before and after. doc 390/390, 1280/1280. Shots: the nine 1280 ones byte-identical to
    the unchanged page; 390 ones differ by tens of bytes, same picture (scout pair looked at, 1 px offset at most).
  - nav clicks (same tool, no --scroll): Product, How it works, About land at top 0 at 390 and 1280.
  - `node tools/run-speed-chrome.cjs --no-sandbox --runs 3 /about.html`, back to back, ms: unchanged 390 tbt 0/0/0 lcp
    728/444/568, 1280 tbt 0/0/0 lcp 420/468/448; final 390 tbt 0/0/0 lcp 492/428/428, 1280 tbt 0/0/0 lcp 492/400/548;
    cls 0 all. Earlier final run: 390 lcp 452/464/484, 1280 516/520/452. `--tap --widths 390`: tbt 0/0/0, tapMs
    60/7/7 (menu opened all 3). 1280 now has no .cv-auto at all, so its LCP gap to t1's 388/416/400 is noise.
- **Job 294 t1** (tools only): `tools/_blocking-time.cjs`, tbt on `time-first-screen.cjs` timing lines, the runner;
  suites `test_blocking_time.cjs` (16), `test_time_first_screen.cjs` (34). t1 baseline, ms: /about.html 390 fcp
  700/464/412, tbt 0/0/0, longest 289/101/55; /index.html 390 fcp 592/412/472, tbt 0/0/0, longest 93/56/93; both
  pages 1280 fcp 408-580, tbt 0; lcp (6837aba) /about.html 390 764/404/512, 1280 388/416/400; /index.html 390
  544/576/556, 1280 532/448/488; cls 0 except 0.005 (index 1280). `--busy=400 --widths 390 /about.html`: tbt 355/351/351, fail.
- **t1's long task, by kind** (`--attribute --widths 390`, self ms): RecalculateStyles 8-29, Layout 13-22, Fonts 15-21,
  Paint 8-11; `--late-font=1500` then read tbt 0/149/0, longest 380/173/483. `npm ci` empties node_modules/.cache.
- **Not reproduced:** AVA's 641 ms. Here no long task runs more than 50 ms past FCP, so tbt is 0. UNVERIFIED why AVA's
  check differs (it may get the real Google Fonts, which this offline Chrome never does, or throttle differently).
- Job 235 (on main): CLAUDE.md § "The installed app fills an iPhone screen" and § "Every main step fits a 390px phone".

## Current Work
Job 294 t1, t2 done. Next: t3 (nothing else got slower).

## Remaining Tasks
- Job 294: t3, security review, full regression run, final verification.
- Job 216, later: the card on a chat reopened from History; this week's other steps by name on Home (product question);
  wrap api/scout.js's prompt build (after the question is reserved) in the `try` that refunds it.
- OWNER: the daily check-in covers Home right after "Build my plan" (skip it that day?); migration 165 NOT YET APPLIED;
  one real Basic purchase; LEGAL-REVIEW-BRIEF.md; admin MFA; Vercel Pro; PITR drill; portal plan switching; uptime probe.
- Agent-doable: ADS Phase 6 4-5; Reschedule/Drop from Home; `removed_at` on stages; self-host fonts+CDN libs (CSP);
  admin RPC for `stripe_pending_plans`; Targets summary; other dialogs' focus ring; Scout timestamp/chip contrast.

## Important Architecture Decisions
- Push to `main` = production deploy; buildCommand `npm run check && npm run unpublish` (the suite is the gate). App JSX
  in golsz-app.jsx, compiled to committed js/app.js + js/i18n/*.js. Migrations run by hand. Adults only.

## Latest Test / Build Status
2026-12-07, t2 attempt 2, run here: about_responsive_load 52/52; legal_ (2 suites), marketing_fonts_nonblocking,
static_cache_headers, geo_call_scope, first_screen_design, anchor_integrity, and every suite reading about.html,
styles.css or main.js (cache_headers, commercial_polish, legal_pages_visible, pricing, time_first_screen) pass.
AVA's `npm run check` and `npm test` passed on c95fd90 (all suites, about_responsive_load 52/52). Re-run here on
c95fd90 through `$AVA_RUN`, `npm run check` printed "151/151 suites passed (7790 assertions)".

## Known Problems
- health-alert runs every 2.1-7.5 h, not 15 min. Payments live, no real purchase; webhook secret unverified. Admin MFA:
  owner not enrolled. Signup has NO bot protection (CAPTCHA off). Preview `&today=` fixes Date.now: no FAILED on a stall.
- UNVERIFIED (jobs 199, 216, 235): live Anthropic model and Supabase; real iOS Safari; golsz.com itself.

## Next Recommended Action
t3: the same runner on /index.html, /contact.html, /privacy.html, /terms.html before vs after (3+ loads each, back to
back). UNVERIFIED: that AVA's online check (real Google Fonts) now reads <= 300 ms (offline tbt was 0 before and after);
the stand-ins with the real Archivo font (measured with the offline fallback font, so section heights may differ).

---
_How to update: overwrite the sections above (do not append a log); put the agent name
(Claude Code or OpenCode) and the date in Last Agent; keep this file under ~80 lines;
never put secrets here. Durable facts belong in AGENTS.md._
