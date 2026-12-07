# AI Development Handoff

## Project
GOLSZ (the owner calls it "GOLSZ 3"): AI sports-passport and pathway app, live at golsz.com.
Stable facts and commands: AGENTS.md. Long form, authoritative: CLAUDE.md.

## Last Agent
Frontend engineer (AVA job 294, t2: About answers a tap within 300 ms), 2026-12-07. t1 (QA agent) the same day.
Before: QA agent and Frontend engineer (job 235, phone finish line), 2026-11-16..18; Claude Code (job 216), 2026-11-14.

## Current Branch
`ava/294-make-about-html-answer-taps-sooner-while` (from main 23c7c5d); diff this job against main.

## Last Completed Work
- **Job 294 t2: /about.html.** `about.html` loads `js/main.js` with `defer`; its 8 sections after the hero carry
  `.cv-auto` (content-visibility: auto; contain-intrinsic-size: auto 900px); `initAnchorLanding()` (js/main.js) adds
  `.cv-drawn` before anchor jumps. `tools/run-speed-chrome.cjs --tap` clicks `.nav-toggle` at DOMContentLoaded and
  prints `tapMs`. Suite `test_about_responsive_load.cjs` (50); six broken copies (defer removed, class on the hero,
  intrinsic size removed, #how-it-works id removed, class in the header, initAnchorLanding call removed) each failed it.
- **t2 figures** (`"$AVA_RUN" --timeout 300 node tools/run-speed-chrome.cjs --no-sandbox --runs 3 [opts] /about.html`,
  HeadlessChrome/141.0.7390.37, load average 2-3; ms):
  - before (HEAD abafd9e): 390 tbt 0/0/0, lcp 656/428/472, longest 248/72/83; 1280 tbt 0, lcp 456/584/484; cls 0
  - before `--late-font=1500 --attribute --widths 390`: tbt 0/0/0, longest 312/67/62, lcp 1984/1868/1956, cls 0.018
  - defer only, same late-font run: tbt 0/0/0, longest 129/77/71, lcp 2000/1876/1948, cls 0.018
  - defer + cv-auto, same: tbt 0/0/0, longest 280/59/59 (run 1 = cold tab, 77 ms script), lcp 2064/1888/1980, cls 0.019
  - final code: 390 tbt 0/0/0, lcp 704/440/468, longest 161/67/0; 1280 tbt 0/0/0, lcp 432/544/520; cls 0
  - final code `--tap`: 390 tbt 52/0/0, tapMs 226/10/6 (menu open, aria-expanded true, all 3); 1280 tbt 0/0/0
  - AVA's browser tool, 390 and 1280: /about.html and #product, #how-it-works, #about-section load with no console
    errors and scrollWidth = innerWidth. Before the anchor fix, #how-it-works (1280) and #about-section (390) landed
    ~290 and ~370 px low against the unchanged copy's shots; after it they match those shots.
  - Nav link clicks (`tools/check-about-anchors.cjs <port> --no-sandbox`, repo served by python3 -m http.server):
    Product, How it works, About land at top 0 at 390 (phone menu) and 1280 (header); on the copy without
    initAnchorLanding, #about-section landed at -839 (390) and -994 (1280).
  - LCP: within 10% of today's back-to-back before run at both widths; 1280 reads 24% above t1's 388/416/400, and so did
    the unchanged code today (456/584/484), so that gap is machine noise, not this change.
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
2026-12-07, t1 (tools and tests only, no app code): AVA's `npm ci`, `npm run check` and `npm test` passed on 6837aba,
all suites, including blocking_time 16/16 and time_first_screen 34/34. Run here after that install, the same two and
served_bundle 35/35 pass.

## Known Problems
- health-alert runs every 2.1-7.5 h, not 15 min. Payments live, no real purchase; webhook secret unverified. Admin MFA:
  owner not enrolled. Signup has NO bot protection (CAPTCHA off). Preview `&today=` fixes Date.now: no FAILED on a stall.
- UNVERIFIED (jobs 199, 216, 235): live Anthropic model and Supabase; real iOS Safari; golsz.com itself.

## Next Recommended Action
t3: the same runner on /index.html, /contact.html, /privacy.html, /terms.html before vs after (3+ loads each, back to
back). UNVERIFIED: that AVA's online check (real Google Fonts) now reads <= 300 ms; offline tbt was 0 before and after.

---
_How to update: overwrite the sections above (do not append a log); put the agent name
(Claude Code or OpenCode) and the date in Last Agent; keep this file under ~80 lines;
never put secrets here. Durable facts belong in AGENTS.md._
