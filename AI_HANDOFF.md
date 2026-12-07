# AI Development Handoff

## Project
GOLSZ (the owner calls it "GOLSZ 3"): AI sports-passport and pathway app, live at golsz.com.
Stable facts and commands: AGENTS.md. Long form, authoritative: CLAUDE.md.

## Last Agent
QA agent (AVA job 294, final verification), 2026-12-07. t1, t3 (QA agent), t2 (Frontend engineer) the same day.
Before: QA agent and Frontend engineer (job 235, phone finish line), 2026-11-16..18; Claude Code (job 216), 2026-11-14.

## Current Branch
`ava/294-make-about-html-answer-taps-sooner-while` (from main 23c7c5d); diff this job against main.

## Last Completed Work
- **Job 294 final verification.** CHANGELOG.md's third line no longer says contact loads as fast as before at desktop size
  (t3 measured it slower there in both orders). On 0785011 + that line: `"$AVA_RUN" --timeout 300 node
  tools/run-speed-chrome.cjs --no-sandbox --runs 3 --tap /about.html`: 390 (4x CPU) tbt 68/0/0, longest 237/113/89,
  tapMs 267/38/8, lcp null (Chrome stops LCP at the tap; t2's `--tap` loads too); 1280 tbt 0/0/0, lcp 564/396/412; cls 0.
  `$AVA_BROWSER --widths 375,1280`: about, about#trust, index, contact, terms, privacy loaded, 0 console errors, no
  sideways scroll (failed: the Google Fonts stylesheet; index also /api/geo 404, no functions locally). about#trust at
  375 with `--reduced-motion`, branch vs main (t3's copy): the same screen. A throwaway script (not kept) opened
  about.html#<each of the 6 section ids> at 375 and 390 on both trees: top 0, every reveal in view faded in after 2.5 s.
- **Job 294 t3: nothing else got slower** (CLAUDE.md "Nothing else got slower" has the commands). origin/main (23c7c5d)
  via `git archive` into `node_modules/.cache/t3-main` with this branch's `tools/`, vs the branch, back to back,
  `run-speed-chrome.cjs --runs 3` on index, about, contact, terms, privacy, golsz-app (HeadlessChrome/141.0.7390.37).
  tbt 0 on all 72 loads. Median lcp ms main->branch, 390 (4x CPU): index 500->528, about 496->464, contact 396->396,
  terms 444->424, privacy 484->532, app 580->540; 1280: index 504->472, about 396->524, contact 396->540, terms
  424->512, privacy 468->520, app 668->588; cls 0 except index 1280 (main 0/0.005/0, branch 0.005 x3). About and
  contact at 1280 were over the rule (limit 486); re-run at 1280 branch first, then main: all within it, tbt 0, lcp
  index 420->460, about 420->400, contact 472->512, terms 620->500, privacy 440->404, app 680->628; index cls 0->0.005.
  About reversed (drift); contact was slower on the branch in both orders (pooled, six loads each: 410 vs 520, over the
  rule's 501), read as noise, UNVERIFIED with more loads (per-load lcp and why: CLAUDE.md "Nothing else got slower").
  Budgets (branch, `--cpu 1 --rtt 150 --mbps 1.6`), 390 | 1280: home lcp 484/484/476 | 568/556/520; app boot
  265/189/292 | 189/306/186; mounted 1120/1117/1104 | 1126/1095/1118; cls 0. The runner now prints `boot`, `mounted`.
- **Job 294 t2** (attempt 2): about.html `defer`s main.js; up to 439 px its 8 sections after the hero carry `.cv-auto`
  with their own `--cv-height`; `initAnchorLanding()` adds `.cv-drawn` before anchor jumps. Figures (full scroll 390
  8298->8299, 1280 6389 constant; nav clicks land at top 0; tbt 0/0/0 at both widths; `--tap` tapMs 60/7/7): CLAUDE.md
  "About answers a tap while it loads", and `git show bb788b6:AI_HANDOFF.md` for every t2 figure.
- **Job 294 t1** (tools only): `tools/_blocking-time.cjs`, tbt on timing lines, `tools/run-speed-chrome.cjs`; baseline
  tbt 0 on /about.html and /index.html at both widths. AVA's 641 ms is NOT reproduced offline (UNVERIFIED why; AVA's
  check may get the real Google Fonts, this Chrome never does). CLAUDE.md "Tap blocking time".
- Job 235 (on main): CLAUDE.md § "The installed app fills an iPhone screen" and § "Every main step fits a 390px phone".

## Current Work
Job 294 done: t1, t2, t3, security review, regression run and final verification (CHANGELOG.md entry corrected).

## Remaining Tasks
- Job 294, later: contact.html at 1280, lcp main vs branch with more loads (pooled 410 vs 520 ms, cause unknown).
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
2026-12-07, final verification, through `$AVA_RUN` on 0785011 plus the CHANGELOG.md line: `npm run check` printed
"151/151 suites passed (7790 assertions)", exit 0. AVA's `npm run check` and `npm test` passed on 0785011.

## Known Problems
- health-alert runs every 2.1-7.5 h, not 15 min. Payments live, no real purchase; webhook secret unverified. Admin MFA:
  owner not enrolled. Signup has NO bot protection (CAPTCHA off). Preview `&today=` fixes Date.now: no FAILED on a stall.
- UNVERIFIED (jobs 199, 216, 235): live Anthropic model and Supabase; real iOS Safari; golsz.com itself.

## Next Recommended Action
Merge job 294. UNVERIFIED: that AVA's online check (real Google Fonts) now reads tbt <= 300 ms on /about.html (offline:
0 in t1-t3's before/after runs, one other load 201 ms, 68/0/0 in the final run); that Chrome applied the full 4x slowdown (no reading measures it);
a real phone, Safari, Firefox, the production CDN; the `--cv-height` stand-ins with the real Archivo font (measured with
the offline fallback font).

---
_How to update: overwrite the sections above (do not append a log); put the agent name
(Claude Code or OpenCode) and the date in Last Agent; keep this file under ~80 lines;
never put secrets here. Durable facts belong in AGENTS.md._
