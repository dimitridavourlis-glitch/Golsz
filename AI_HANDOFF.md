# AI Development Handoff

## Project
GOLSZ (the owner calls it "GOLSZ 3"): AI sports-passport and pathway app, live at golsz.com.
Stable facts and commands: AGENTS.md. Long form, authoritative: CLAUDE.md.

## Last Agent
QA agent (AVA job 294, t1: measure how long a page cannot answer a tap), 2026-12-07.
Before: QA agent and Frontend engineer (job 235, phone finish line), 2026-11-16..18; Claude Code (job 216), 2026-11-14.

## Current Branch
`ava/294-make-about-html-answer-taps-sooner-while` (from main 23c7c5d); diff this job against main.

## Last Completed Work
- **Job 294 t1: blocking time (tbt) is measured.** `tools/_blocking-time.cjs` (pure: `totalBlockingTime`, `longestTask`,
  `blockingVerdict`, injected into the page from source), `tools/time-first-screen.cjs` (longtask observer; every
  `timing` line has `tbt= longest= longtasks=`; `--busy=<ms>` control; about/contact/privacy/terms now served with the
  script), runner `tools/run-speed-chrome.cjs` (CDP pipe, Playwright headless shell, 390x844 at 4x CPU, 1280x800,
  165 ms / 9 Mbps, `--runs`, `--budget`, `--attribute`, `--late-font`). Suites: `test_blocking_time.cjs` (16; all 14
  broken copies failed it), `test_time_first_screen.cjs` (34).
- **Baseline 2026-12-07, today's code** (`"$AVA_RUN" --timeout 540 node tools/run-speed-chrome.cjs --no-sandbox /about.html
  /index.html`, HeadlessChrome/141.0.7390.37, 3 runs each; ms):
  - /about.html 390 4x CPU: fcp 700/464/412, tbt 0/0/0, longest 289/101/55, longtasks 2/1/1
  - /index.html 390 4x CPU: fcp 592/412/472, tbt 0/0/0, longest 93/56/93, longtasks 1/1/1
  - /about.html and /index.html 1280: fcp 408-580, tbt 0, longtasks 0; cls 0 everywhere but one 0.005 (index 1280)
  - lcp, not kept from that run: the same command again on 6837aba (load average 1.2-2.5) read lcp = fcp on all 12
    loads, tbt 0: /about.html 390 764/404/512, 1280 388/416/400; /index.html 390 544/576/556, 1280 532/448/488.
  - `--busy=400 --widths 390 /about.html`: tbt 355/351/351, verdict fail (positive control), exit 1.
  - Noise: a later single load (`--runs 1 /about.html`, final runner file) read tbt 201 at 390 (fcp 1452, 3 long
    tasks, longest 289; pass) and a 168 ms task at 1280 (tbt 0). Compare runs on a quiet machine, 3+ loads each.
- **What the phone's long task is made of** (`--attribute --widths 390 /about.html`, self ms inside long tasks): one
  55-99 ms task, adding 0 after FCP: RecalculateStyles 8-29, Layout 13-22, Fonts 15-21 (FontCache::GetFontPlatformData),
  Paint 8-11. With `--late-font=1500` (a stand-in font arriving after FCP): tbt 0/149/0, longest 380/173/483, lcp
  ~2 s; run 2 had 320 ms of script (FunctionCall) and 94 ms of ResourceFetcher::requestResource inside long tasks.
  The raw lines and the 14 broken copies were in node_modules/.cache, which AVA's `npm ci` on 6837aba deleted, so these
  figures are the saved attribution. `npm ci` empties node_modules: keep raw lines a later step needs in this file.
- **Not reproduced:** AVA's 641 ms. Here no long task runs more than 50 ms past FCP, so tbt is 0. UNVERIFIED why AVA's
  check differs (it may get the real Google Fonts, which this offline Chrome never does, or throttle differently).
- Job 235 (on main): CLAUDE.md § "The installed app fills an iPhone screen" and § "Every main step fits a 390px phone".

## Current Work
Job 294 t1 done. Next: t2 (About page answers a tap within 300 ms), t3 (nothing else got slower).

## Remaining Tasks
- Job 294: t2, t3, security review, full regression run, final verification.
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
t2: reproduce AVA's 641 ms first (try `--late-font`, `--cpu 6`, more runs), then cut the work in the About page's
first long task; `--attribute` names it.

---
_How to update: overwrite the sections above (do not append a log); put the agent name
(Claude Code or OpenCode) and the date in Last Agent; keep this file under ~80 lines;
never put secrets here. Durable facts belong in AGENTS.md._
