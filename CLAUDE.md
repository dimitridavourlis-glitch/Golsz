# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

GOLSZ — "the LinkedIn for sport" / AI sports-recruiting agent. **Live at `golsz.com`, Montreal
(Canada)-based.** (Corrected 2026-09-07; this line previously said "pre-launch, Nicosia (Cyprus)-based",
which was true of an earlier incorporation plan and is not true of the shipped product — the site, the
Stripe account, and `terms.html`'s governing-law clause all say Québec/Canada.) The repo is two things
glued together, not one app:

1. **A static marketing site** — `index.html`, `contact.html`, `terms.html`, `css/styles.css`, `js/main.js`,
   `assets/`. Plain HTML/CSS/JS, no build step, no framework, no package manager.
2. **The real product** — `golsz-app.html`, a single self-contained React SPA (mobile app shell: Feed,
   Discover, AI Scout, Events, Passport/Profile, Messages), backed by `api/scout.js` (Vercel serverless proxy
   to the Anthropic API) and `supabase-schema.sql` (Postgres schema + RLS for Supabase).

The marketing site links into the app via query param instead of sharing any code — see "Integration point"
below.

**Tooling — this paragraph used to say the opposite, and it was the first thing anyone read.** There IS a
`package.json`, and the repo's best asset is behind it:

```
npm ci            # required — suites need @babel/parser, @babel/traverse and @electric-sql/pglite
npm run check     # syntax-checks every api/*.js, js/*.js and js/i18n/*.js, then runs the suite
npm run compile   # compiles golsz-app.jsx into js/app.js and js/i18n/{fr,es,el}.js
```

`npm run check` is the gate before any push. As of 2026-11-18 it runs **151 plain-Node `.cjs` suites, about 8,700
assertions** (`node tests/run-all.cjs` prints the current count), no framework — `tests/run-all.cjs` discovers anything matching `test_*.cjs`. Many suites lift
real expressions out of the source and `eval` them, so they fail when the source changes rather than when a
mock does. There is no linter.

**⚠️ `supabase-schema.sql` describes the live database, not a design intent.** The live Supabase project
(ref `wachjqfhlbchcuovyewg`) was built up across several undocumented sessions before this file existed, and
drifted from earlier design docs (different column names, missing columns). Everything in `supabase-schema.sql`
today was written by introspecting the real database directly (`information_schema`, `pg_proc`, `pg_policies`)
— trust it over anything that sounds like a plausible Postgres schema from memory. In particular:
`profiles` has **no `email` column** and uses `dob`, not `date_of_birth`; `athletes`/`coaches`/`agents` use
`id` directly (equal to `profiles.id`) with **no separate `profile_id` column**; `scout_history` is
`(id, user_id, messages jsonb, created_at)`, not role/content columns. If you're about to write SQL against
assumptions instead of a fresh introspection, stop and check the live schema first — the drift is exactly how
this file's predecessor version broke a running migration mid-session.

## Commands

There is no linter. There IS test and build tooling: the `package.json` scripts `check`, `test`, `compile`,
`unpublish` and `deploy`, plus `tests/run-all.cjs` (see "What this is" above and THE DEPLOY GATE below).
Relevant commands:

- **Test gate (run before any push):** `npm ci` once, then `npm run check` (syntax-checks `api/*.js`, `js/*.js`,
  `js/i18n/*.js` and `sw.js`, then runs every `tests/test_*.cjs`). `npm test` runs the suites alone;
  `node tests/run-all.cjs <text>` runs only suites whose file name contains `<text>`.
- **Recompile the app after editing its JSX (`golsz-app.jsx`):** `npm run compile` (see "The app" below).
- **Preview the static site locally:** serve the directory over HTTP (not `file://`, since `fetch`/module
  scripts and relative asset paths need a real origin) — e.g. `python3 -m http.server 8000` or `npx serve .`
  from the repo root, then open `index.html` / `golsz-app.html` in a browser.
- **Run the Scout serverless function locally:** `npx vercel dev` (requires the Vercel CLI and the env vars
  from "Backend config" below, either in `.env` or via `vercel env pull`). Plain static hosting will not
  execute `api/scout.js` — only Vercel (or an equivalent serverless platform) will.
- **Deploy:** push to a Vercel project (dashboard-connected or `vercel deploy`). Vercel auto-detects
  `api/scout.js` as a serverless function at `/api/scout` with zero config — no framework preset needed; the
  build gate is the `buildCommand` in `vercel.json` (see THE DEPLOY GATE). Netlify/Cloudflare Pages work for
  the static pages but would need their own equivalent of a serverless function for `api/scout.js` (Netlify
  Functions / Pages Functions) if not deploying to Vercel.
- **Database migrations:** there's no migration tool — `supabase-schema.sql` is applied by pasting it into
  the Supabase project's SQL Editor and running it once. Any schema changes should be made as additive SQL
  appended to (or as a new file alongside) that script, since it also defines the `handle_new_user()` trigger
  and RLS policies that the app depends on.

## Architecture

### Static site (`index.html`, `contact.html`, `terms.html`)

- One shared stylesheet, `css/styles.css`, drives every page via CSS custom properties defined once in
  `:root` — the whole visual identity (dark navy/charcoal grounds, gold accent, warm off-white text,
  Archivo + Space Mono type) is expressed as `--navy`, `--charcoal`, `--surface`, `--gold`,
  `--gold-bright`, `--ink`, `--ink-muted`, `--font-display`, `--font-mono`, etc. **The palette is navy
  and gold, and the token names match their values.** (An intermediate pass had these same tokens
  holding a pitch/lime palette while keeping the navy/gold *names*; that was reverted. The header
  comment in `styles.css` is authoritative if this file and it ever disagree.) When touching color,
  change the `:root` value, not individual selectors — there are ~280 `var()` call sites and only three
  hardcoded hexes outside `:root`. Note that the contrast ratios documented throughout that `:root`
  block were computed against a **dark** ground; a light theme invalidates all of them and they must be
  recomputed, not eyeballed.
- `js/main.js` is a single IIFE with no external deps: `initMobileNav()`, `initActiveNav()` (matches each
  nav link's `data-page` attribute against `location.pathname` to highlight the current page — only
  Home/Contact links carry `data-page` now, since Feed/Discover/Profile nav links point off-site into the
  app), `initScrollReveal()` (IntersectionObserver adding `.is-visible` to `.reveal` elements),
  `initHeroRegion()` (swaps the hero photo by region via `/api/geo`), and the marketing-page price swap
  (currency word and amounts read from one object so they cannot disagree — see the comment above
  `CURRENCIES`).
  **There is no form handling in this file any more.** `initForms()` / `validateForm()` / `showSuccess()`
  were deleted on 2026-09-07 along with contact.html's waitlist form: they validated, showed "You're on
  the list.", and submitted nothing anywhere. Do not reintroduce a client-only success state — if a form
  is ever added back, give it a real backend before it ships.
- **One look across the site and the sign-in screen (AVA job 199 design review, 2026-11-10).** `--navy` is the
  app's `--pitch` (#0A0A0A; it was a green-tinted #0D1210, so every ratio recorded in `:root` is now a floor), the
  header wordmark is the app's (Archivo weight 900, `font-stretch: 125%`), and `.btn-primary` is the app's submit
  button: flat `--gold` on `--radius-btn` (12px), glow on hover only. `--ink-soft` is secondary reading text;
  mono captions are 11px or more in `--ink-muted`. `.nav-links` has a desktop `margin-left` (`.nav-signin`'s auto
  margin takes the free room, so without it the first link touches the logo). `body` is a 100vh flex column and
  `body > main` grows, so a short page's footer reaches the bottom. `404.html` carries the shared header with
  absolute links and, because it loads no script, its phone menu is a `<details class="nav-menu">`. The home
  page's goal chips are capped (`.lx-chips` `max-width`) so they stay inside the header's edges; About's five-step
  strip keeps each arrow inside the `.journey-step` that follows it. `Auth` (golsz-app.html): tabs, fields and the
  submit button stay inside `AUTH_COLUMN` (440px), the card widens to 920px only while the plan cards are open on a
  desktop, every field has a visible `<label>`, the chosen tab is a raised surface (gold is the submit button's),
  and no text is under 11px. `tests/test_first_screen_design.cjs` pins all of it; it cannot see pixels, so look
  again in a browser after a change (375 and 1280 px).
- `index.html` is a single long page: How It Works, Features, and About are all sections on this one page
  (`#how-it-works`, `#features-section`, `#about-section`) rather than separate pages — an earlier
  consolidation collapsed a 5+ page site down to this plus Contact/Terms.

### The app (`golsz-app.html`)

- One HTML page plus generated scripts: React 18 + ReactDOM (UMD builds) and `@supabase/supabase-js`
  are loaded from CDN `<script>` tags. **The app's JSX source is `golsz-app.jsx`** (since 2026-11-14, AVA job
  216; until then it sat inside `golsz-app.html` in an inert `<script type="text/babel-deferred">` block, and
  the page keeps one comment line where it was). It is compiled ahead of time, never in the browser:
  `npm run compile` (`tools/precompile.cjs`, `@babel/standalone` pinned to 7.23.2, then terser) writes
  `js/app.js` (the app, with English) and `js/i18n/fr.js`, `es.js`, `el.js` (the other three dictionaries,
  lifted out of `I18N`; the page's loader fetches only the one in use, and a failed fetch still starts the app
  in English), and stamps one content hash over all four files into the page's `?v=`. After editing the JSX,
  run `npm run compile` and commit all four files; `test_compiled_artifact.cjs` rebuilds them and fails the
  gate if any is stale. Never hand-edit them. What is committed is what Vercel serves: its build compiles
  nothing (see THE DEPLOY GATE). The suites read the app through `tests/_app_source.cjs`: `appSource()` puts
  `golsz-app.jsx` back into the page where its block was, so every string anchor still finds what it found
  before (`test_anchor_integrity.cjs` checks those anchors against that text). Preview tools read the app's
  Supabase address from `js/app.js`, the bundle the page runs.
- **Boot order (2026-11-04).** The three CDN libraries in `<head>` carry `defer` (so the inline `#boot` logo paints
  while they download) and `<link rel="preload" as="script">` fetches `js/app.js` in parallel; `tools/precompile.cjs`
  stamps the same `?v=` hash into the preload and `APP_SRC` (its replace is global). The bottom loader's `compile()`
  returns until `DOMContentLoaded` (or `readyState === "complete"`), because deferred scripts run just before that
  event and `readyState` is already `"interactive"` while they still download. The two-rAF and 300 ms triggers, the
  12 s watchdog and `bootFailed("load")` are unchanged. `tests/test_boot_nonblocking.cjs` pins all of it; measure with
  `tools/time-first-screen.cjs` (`--fail-app` returns 404 for app.js, `--theme=light`).
- **First-screen speed (2026-11-04, AVA job 168).** Budgets, cold load on a simulated phone connection (150 ms
  extra round trip, 1.6 Mbps, no CPU throttling): home page (`index.html`) LCP <= 3000 ms; app boot screen visible
  <= 2500 ms; app first screen mounted (Auth, signed out) <= 5000 ms. Measure with
  `"$AVA_BROWSER" --serve "node tools/time-first-screen.cjs 8765" --port 8765 /index.html /golsz-app.html --widths 390,1280`;
  it prints `timing page=... fcp lcp boot mounted` per load (header of the tool lists `--lang`, `--theme`,
  `--fail-app`, `--rtt`, `--mbps`). What keeps it fast: the three CDN scripts are `defer`red, `js/app.js` is
  preloaded, the loader waits for `DOMContentLoaded` (see Boot order), and `index.html` loads `js/main.js` with
  `defer`. Recorded: app boot 755 ms -> 477-827; mounted 3717-3749 -> 2548-2916; app LCP ~3.85 s -> 3.03 s; home
  LCP 648-760 before, 804-1692 after (noisy machine, all inside budget). **Not measured (UNVERIFIED):** a real phone
  on real cellular (CPU, radio), a signed-in Home with live data, CDN latency from the production edge.
  The region hero JPEGs are not used on the home page, so they do not affect its LCP.
  **Recorded 2026-11-14 (AVA job 216 final verification), when the page lost its inert 1.5 MB JSX block and js/app.js
  its fr/es/el:** the same command, `/golsz-app.html` at 390/1280, back to back with the tree before (d7a6e8e, served by
  its own copy of the tool), ms: mounted 3347/2452 -> 1090-1107/1077-1124; LCP 2568-3404 -> 1128-1248; boot 183-300
  after; CLS 0. With `--lang=fr` (the page then fetches `js/i18n/fr.js` before the app runs): mounted 2487/2476 ->
  1118/1152. Home page LCP 1068/468. Load average 3-6. Production had served the stripped page since 2026-10-21 (Vercel
  built it at deploy), so its own numbers should barely move: the gain is in the repo's page, which is what AVA's speed
  check measures.
- **The first screen holds still (layout shift, 2026-11-10, AVA job 199).** Budget: layout shift (CLS) <= 0.10 on
  either page. AVA's speed check measured 0.23 on `/golsz-app.html` at phone size. Cause: the web fonts were only
  found when the app mounted (the `@import` in `CSS`), so the sign-up screen was drawn in the fallback font and
  redrawn in Archivo a moment later. The fallback's text is wider, so "See plans" sat on a second row
  (`flexWrap`) and jumped back up to the right, and every line changed height. Two fixes, both needed:
  (1) `golsz-app.html`'s `<head>` now loads the Google Fonts stylesheet itself, the way `index.html` does
  (preconnect, `rel="preload" as="style"`, then `media="print"` switched on by `onload`, so it never blocks the
  first paint). The boot screen's "Loading…" line is set in Archivo, which makes the browser fetch the font file
  before the app mounts. The address must stay the `@import`'s, character for character (one download);
  `tests/test_boot_nonblocking.cjs` pins it. The `@import` stays for a `<head>` load that failed.
  (2) `Auth` no longer moves when a font does arrive late: the plan summary row has no `flexWrap` (the sentence is
  `flex: "1 1 0"` and wraps inside its own column, the button is `nowrap`), and `AUTH_LINE` (1.2) is the line height
  of its fields, labels and tagline (`line-height: normal` comes from the font, so it changed with it).
  `tests/test_first_screen_design.cjs` pins these. Measured (Chromium 141 headless shell, 375 px, 4x slower CPU,
  fast-4G throttle, Archivo served from an npm copy): before 0.232; after 0.000 with the font in before mount, 0.042
  with the font file held back 8 s; 1280 px 0.000 and 0.0005. To measure again:
  `tools/time-first-screen.cjs` now prints `cls=<score>` and `shifted=[...]` (the elements that moved) on each
  timing line. A browser with no internet never gets the web font, so use `--late-font=<ms>` as the positive
  control: it answers the font stylesheet late with a stand-in (the name Archivo on this Mac's Arial Narrow).
  Recorded with `--late-font=6000`: sign-up screen 0.052, home page 0.015; with the plan row put back to
  `flexWrap`, 0.164. The stand-in is not Archivo, so those are not production's numbers.
  **UNVERIFIED:** the real Google Fonts files and their arrival time on a real phone; Safari and Firefox (neither
  reports layout shift); the signed-in screens (Home, Passport) with a late font.
- Component tree lives under one `<script>` block: `Feed`, `Discover`, `Events`, `Messages`, `Passport`
  (the "Digital Sports Passport" profile UI), `Scout` (AI chat), assembled by `GolszApp` (bottom tab bar on
  mobile, sidebar nav on desktop — see "Responsive layout" below) and mounted via `Root`, which decides
  between `Auth` and `GolszApp` based on Supabase session state.
- **All real data, no demo fallback anywhere** — `FEED`, `PLAYERS`, `EVENTS`, `THREADS` were all removed;
  the only hardcoded array left is `PASSPORT`, and it's used exclusively in the no-backend-at-all preview
  mode (`!sb`), never as a fallback for a real-but-empty query. Feed/Discover/Events/Passport/Messages all
  show an explicit "Loading…" state while their fetch is in flight and an honest empty state when it
  resolves to nothing — look for the `mapPost` / `mapAthlete` / `mapEvent` / `toPassport` helpers and the
  `load*()`-style fetch effects when touching any of these, not any hardcoded array.
- **Responsive layout** (`useIsDesktop()`, `min-width: 900px`): `GolszApp` renders two structurally
  different shells from the same page components/state — a sidebar-nav desktop layout and the original
  mobile bottom-tab-bar layout — branching on `isDesktop` before the final `return`. `Auth`'s plan cards
  (`.pricing-grid`) and `Discover`'s results (`.discover-grid`) go from 1/2 columns to 3 via CSS media
  queries in the shared `CSS` template string, not inline logic. **`<style>{CSS}</style>` must be included
  in every top-level screen** (`GolszApp`, `Auth`, `ResetPassword`, `PublicPassport`) — this has now been
  missed **twice**. `Auth` was missing it entirely (no fonts, no focus-visible outlines, no responsive grid
  on the whole pre-login flow), and `PublicPassport` was missing it until the 2026-08-12 audit, which made
  **every shared Passport link render black-on-black** — unreadable, on the one surface shown to coaches
  and universities by an athlete who could not see the problem themselves.
  The trap is that a top-level screen is any component rendered *outside* `GolszApp`'s tree — the no-login
  and pre-login surfaces, exactly the ones nobody logged in ever sees. If you add another, it needs
  `<style>{CSS}</style>` and it will not fail any test without it.
- **Verifying the shared Passport** (`?share=<token>`, signed out): no unit test can show a coach's view, so
  look at it. `tools/preview-public-passport.cjs` serves the repo and adds a fixture stub to an in-memory COPY
  of `golsz-app.html` (never the file on disk, never the deployed build; `tests/test_preview_public_passport.cjs`
  pins that). It answers `get_public_passport_by_token` locally, so nothing touches production. Open
  `/golsz-app.html?share=fake-token&fixture=<a|b|c|d>&theme=<dark|light>` at 390px and 1280px. Fixtures:
  **a** full athlete (club, country, 3 benchmarks with method and date); **b** the same with club and country
  null (the athlete hid them: no Club label, no country); **c** null (banned, removed or revoked: "This Passport
  isn't available"); **d** HTTP 500 first (error text + Try again), `&retry=1` taps it and shows the card.
  `theme=` sets `localStorage["golsz-theme"]` before load. The server prints each Supabase request with
  `auth=anon-key` (signed out) or `auth=other` (a user token, which must never appear). A browser with no
  internet gets React/Supabase from `npm pack` copies cached in `~/.cache/golsz-preview-vendor`. Last run
  2026-11-03: all 16 combinations (a-d x 2 widths x 2 themes) read correctly, no horizontal scroll at 390px.
  **`&fixture=crash`** (added 2026-11-03) lets the same tool prove the crash path: the lookup succeeds but the stub
  wraps `React.createElement` so rendering the component named `PublicPassport` throws (works because terser keeps
  function names; the UMD wrapper assigns `window.React` to an empty object and fills it later, so the stub
  intercepts the later `createElement` assignment). The stub answers `POST /rest/v1/rpc/log_client_error` with 204
  and the server prints `log_client_error auth=<kind> message=<text>`; `&reload=1` makes the page press Reload once.
  Recorded run 2026-11-03: 390 and 1280 px, dark and light: the "Something went wrong. / Reload" screen shows (no
  blank page, no sideways scroll), exactly one `log_client_error auth=anon-key message=fixture crash: PublicPassport
  render failed` per page load, and with `&reload=1` a second line follows, so Reload reloads. NOT run: the Errors tab
  itself (it needs an admin session; the RPC call is what is proven) and a real screen reader.
- **Theming (dark/light background, Settings button)**: every color in `C` (`C.pitch`, `C.chalk`, `C.lime`,
  etc.) is a CSS custom property string (`"var(--pitch)"`, ...), not a hardcoded hex value — the actual hex
  values live in the `CSS` template string's `:root { ... }` (dark, default) and `html[data-theme="light"]
  { ... }` (light) blocks. `useTheme()` toggles the `data-theme` attribute on `<html>` and persists to
  `localStorage["golsz-theme"]`; a tiny synchronous script in `<head>` reads that key before React even loads
  so there's no flash of the wrong background on reload. `SettingsButton` (header/sidebar, next to
  `NotificationBell`) is the only UI for it today. **`C.ink` is a deliberate exception** — a plain fixed hex
  (`#0D1210`), not a var — used for dark text sitting on top of lime buttons/chips (`background: C.lime,
  color: C.ink`); it must stay dark in both themes, since lime itself gets darkened for the light theme and
  theme-following text on top of it would go illegible. **Any new color must be added as a CSS var**, not a
  raw hex literal in a `style={{}}` object — a hardcoded hex will render correctly in dark mode (since that
  matches the old palette) but silently stay dark-mode-only forever once someone's on the light theme. Two
  CSS vars (`--lime-border`, `--amber-border`) exist specifically because `${C.lime}66`-style hex-alpha-suffix
  concatenation doesn't work once `C.lime` is a `var()` string (`var(--lime)66` isn't valid CSS) — use those
  instead of trying to append alpha digits to any `C.*` value.
  `C.limeText` (`--lime-text`) is gold used as *text*: same as `--lime` in dark, a darker gold in light so 9-13px text clears 4.5:1; `PublicPassport` uses it for its gold text, and `tests/test_public_passport_contrast.cjs` checks every text/background pair there in both themes.
- **Language (i18n) — English/French/Spanish/Greek, full app coverage.** `I18N` (a plain object of
  `{en, fr, es, el}` dictionaries, ~150 keys each) + `LangContext`/`LangProvider`/`useLang()` live right after
  `useTheme()`. `LangProvider` wraps the entire app once, at the `ReactDOM.createRoot(...).render(...)` call —
  any component can call `const { t } = useLang();` and immediately get working translations with zero extra
  plumbing. Persisted to `localStorage["golsz-lang"]`, same pattern as theme. Language selection lives inside
  the existing `SettingsButton` modal (a "LANGUAGE" section under "BACKGROUND"), not a separate button.
  Every screen (nav, `Auth`, `Feed`, `Discover`, `Messages`, `Scout`, `Passport` + its sub-components
  `FamilyAccess`/`Highlights`/`ProfileEditor`/`FollowListCard`/`BlockedAccounts`, `Events`/`AddToEventsModal`,
  `AdminPanel`, `ResetPassword`) is translated. **Deliberately left in English, by design, not oversight:**
  literal data values stored as-is in the DB (sport/position names in `SPORT_POSITIONS`/`POSITIONS`,
  `recruiting_status` option values, `SPORT_PREFERENCE` labels/options like "Left"/"Right") — translating the
  label without translating what's actually stored would create a display/data mismatch; plan tier names
  ("Starter"/"Pro"/"Elite", a brand label like Spotify's "Premium"); and a handful of rare edge-case fallback
  strings ("Unknown" reporter name, "(post deleted)", "Not signed in.") that aren't worth a translation key.
  `PLANS` sources `tag`/features from `plan_<id>_tag` / `plan_<id>_featN` keys via `featKeys` — if you add a
  plan or change its features, add the matching keys to all four languages or `t()` will silently fall back to
  the key name in fr/es/el. The "MOST POPULAR" ribbon is keyed off `pl.id === "pro"`, not an English string
  match — don't revert that to `pl.tag === "Most popular"`, `tag` isn't English text anymore.
  **`toPassport()` and `scoutGreetingFor()` are plain functions, not components** — they can't call `useLang()`
  themselves (hooks rule), so they take `t` as an explicit parameter from the calling component instead; if you
  add another helper like this that needs translated text, follow the same pattern rather than trying to call
  `useLang()` outside a component.
  **Watch for `t` shadowing**: several `.map()` callbacks in this codebase used `t` as a loop variable before
  `t` meant "translate" (e.g. Messages' conversation list) — `(t) => t.who` inside a component that also
  destructures `const { t } = useLang()` shadows the translator with the loop item, and `t("some_key")` inside
  that scope throws `t is not a function`. Already renamed the real collision (conversation `t` → `conv` in
  `Messages`); if you add a new `.map()` in a translated component, don't name the item `t`.
  **Scout's AI replies are language-aware too**, not just the UI chrome: the client sends `lang` in the
  `/api/scout` request body; `api/scout.js` validates it against `LANG_NAMES` (never interpolates the raw
  client string) and appends a "Respond in {language}" instruction to the real `SYSTEM_PROMPT` when it isn't
  English. This only affects the real server-side prompt — `golsz-app.html`'s `SYS` fallback constant (the
  unsupported direct-browser path, see the dual-system-prompt warning above) was deliberately left alone since
  it isn't what production actually uses.
- **Feed posts support a photo and links** (migration 016): `posts.image_url` is set client-side after a
  successful upload to the `post-images` Storage bucket (public read; write/delete restricted by RLS to files
  under the uploader's own `${uid}/...` path prefix — see `storage.foldername(name))[1] = auth.uid()::text` in
  the migration). No dedicated "link" field or UI — `Linkify` auto-detects any `http(s)://` URL typed into a
  post's body text and renders it as a real link at display time, both in Feed and anywhere else `p.body` is
  shown. `URL_RE_SPLIT` (has the `g` flag, used for `.split()`) and `URL_RE_TEST` (no `g` flag, used for
  `.test()`) are deliberately two separate `RegExp` objects — reusing one global-flagged regex for both would
  corrupt `lastIndex` between calls and silently drop every other match.
  **Post-images access, precisely**: every non-restricted-minor real account can upload (no plan/tier gate) —
  migration 017 added `not is_restricted_minor(auth.uid())` to `post_images_write` to match `posts_write`'s
  posture exactly, since the original migration 016 policy only checked the uploader's own uid-prefixed path,
  not whether they were restricted at all. Migration 017 also moved the 8MB size / image-only type check from
  client-side-only (`pickImage()`'s courtesy check) to real enforcement via the bucket's `file_size_limit` /
  `allowed_mime_types` columns — before that, anyone calling the Storage API directly with their own
  credentials could've uploaded a larger or non-image file. Uploaded images are publicly readable by anyone
  with the URL, signed in or not — consistent with `posts_read using (true)`, not a new category of exposure.
- **Passport is a real, editable profile** as of migration 008: `toPassport()` merges `profiles.full_name`
  with the full `athletes` row (sport, position, gender, grad_year, gpa, height_cm, weight_kg, foot,
  recruiting_status, country, club_name, bio) into the passport-shaped display object, showing "—" for
  unset fields rather than demo values. `ProfileEditor` is the edit form (owner-only writes, already covered
  by the pre-existing `athletes_rw`/`profiles_self` policies — no new RLS was needed). The "Trust Stamps" and
  "Career Timeline" sections are demo-only flourishes with no backing data model — they're hidden entirely
  once a real profile loads (`{!real && ...}`), not faked with real data. `club_id`/`clubs` is a separate,
  empty, read-only directory table (no insert policy) — `athletes.club_name` is the real free-text field the
  UI actually writes to; don't wire new features to `club_id` without adding real directory-management first.
- **Onboarding**: a fresh signup that gets an immediate session (`Auth`'s `onDone(true)`) is routed straight
  to the Passport tab with the profile editor auto-opened (`GolszApp`'s `startOnboarding` prop → initial
  `page` state → `Passport`'s `autoEdit` prop, consumed once via `onAutoEditConsumed` so revisiting the tab
  later doesn't reopen it). Existing users with an incomplete profile (`!athletes.sport`) instead see a
  dismissible "Finish building your profile" banner — not force-interrupted.
  **The goal step (AVA job 199, 2026-11-08).** `GolszApp` keeps two flags: `autoEdit` (opens the editor once)
  and `onboarding` (lasts until the goal step is built or skipped; `shouldAskCheckin` waits for it). `onboarding`
  starts with a fresh sign-up OR when GolszApp's own profile-complete read finds no sport ("Confirm email" is on,
  so a new athlete's first session is often a plain sign-in; a failed read does not count). The
  onboarding Passport save with a sport (`Passport`'s `onProfileSaved`, never in manage mode) opens
  `GoalSetup`, a full-screen step inside GolszApp's tree: the goal sentence (saved by `saveGoalText`, the
  writer GoalCard uses, with `cleanGoalText`/`goalTextError` as the one rule), a `PATHWAY_TYPES` select
  preselected by `starterPathwayType(sport)` and an optional timeline (`goalSetupFieldErrors`). "Build my plan"
  writes `starterPathwaySteps()` to `pathway_plan` in one upsert (`onConflict: "user_id"`, only
  pathway_type/target_timeline/milestones/updated_at), then `syncActions(sb)`, then Home (remounted via
  `planVersion` so it reads the new steps). No plan gate and no AI call. It resolves the athlete as
  `actingFor || user.id` like GoalCard; `buildingRef` stops a double tap; a row that already has steps
  (`planHasSteps`, checked when it opens and again right before the write) is never written over; a refused
  write keeps the form with a `role=alert` line and Retry. Home shows `SetGoalCard` ("Set your goal to get your
  plan") whenever the athlete has a sport and no steps (a skip, or a reload mid-way), opening the same step; a
  failed pathway read is still `LoadError`. Home shows the steps on every plan: the Today tile (its "N to do"
  badge is `C.pitch`/`C.chalk`; `C.ink` under it drew black on black in light), the next-step card, and the
  TODAY / THIS WEEK number tiles behind "Show my progress". Only the ways into Plan, which is locked below Basic,
  check `canTargets`: Reschedule, Drop, and a tap on those two tiles (on Free they are plain cells, `go: null`).
  Suite: `tests/test_goal_setup.cjs` (it runs the editor's own save through Passport's `onSaved` into
  `afterPassportSave`). `tests/test_starter_pathway.cjs` covers the pure plan builder.

### First visit: sign-up to a dated plan (AVA job 199)

- **Flow.** A new adult signs up (`Auth`; sign-up sends the adult account through and `GolszApp` gets `startOnboarding`),
  lands in the Passport tab with the profile editor auto-opened, fills the Passport and saves with a sport. The
  onboarding save opens `GoalSetup`. "Build my plan" saves the goal (`saveGoalText`) and writes dated steps to
  `pathway_plan`, then Home shows that athlete's own plan, not an empty or placeholder screen: the Today tile and the
  Today view name the next dated step (one label, the athlete's own), and TODAY and THIS WEEK appear as done/total
  counts behind "Show my progress" (0/1 and 0/3 in the recorded run). This week's other steps are counted, not listed
  by name, on Home; their names are on the Plan page (locked below Basic). Whether Home should list them is an open
  product question. A plain reload keeps the plan and shows the same Home. `SetGoalCard` appears on Home whenever
  the athlete has a sport and no pathway steps (a skip, or a reload mid-way); tapping it opens the same `GoalSetup`.
  `reloadmid` in the preview tool: Home shows the "set your goal" card, then completing `GoalSetup` lands on Home.
  Between "Build my plan" and Home the daily check-in ("How do you feel today?", `DailyCheckIn`) covers the screen:
  `shouldAskCheckin` waits only while `onboarding` is true, so it asks the moment the goal step ends, and the athlete
  taps an answer or "Skip for today" before seeing the plan (seen 2026-11-10 when the drives were executed).
- **`starterPathwaySteps({ sport, pathwayType, timeline, today, athlete, benchmarks, targets, pathwayRow, t })`**
  (pure, `golsz-app.html`; suite `tests/test_starter_pathway.cjs`). Returns 5-8 dated milestone steps (each with an
  `id`, translated `label` from `starter_step_*` in all four languages, `done`, `due` date, `category`, `stage`,
  `due_src`). Skips steps whose evidence is already on file (benchmarks/highlights/targets/academics by the gap
  engine's rules) and fills to at least five steps; places steps from today across the near term and ends with a
  review by the timeline horizon (or a default). No I/O, no AI.
- **`GoalSetup`** (full-screen, rendered by `GolszApp` over the app). Fields: goal (required, `cleanGoalText`/
  `goalTextError`, same rule as GoalCard), `PATHWAY_TYPES` preselected by `starterPathwayType(sport)`, optional
  timeline (`goalSetupFieldErrors` rejects an unreadable or past date). Resolves `actingFor || user.id`; reads the
  pathway row whole on open and again right before the write (`planHasSteps` -> `onDone`, never overwrites). "Build
  my plan" (`buildingRef` stops a double tap): saves the goal via `saveGoalText`, computes `starterPathwaySteps`,
  upserts `pathway_plan` on `user_id` writing only `pathway_type`, `target_timeline`, `milestones`, `updated_at`,
  then `syncActions(sb)` and Home (remounted via `planVersion`). No plan gate, no AI call. A refused save keeps the
  form with the typed values and a `role="alert"` line plus Retry.
- **Preview tool `tools/preview-onboarding.cjs`** (`node tools/preview-onboarding.cjs <port>`, then
  `/golsz-app.html`). Stand-in auth (signUp/getSession/getUser) and an in-memory store for `profiles`, `athletes`,
  `pathway_plan`, `outreach_targets`, `athlete_benchmarks`; any other table starts empty and keeps what the app writes;
  an insert without `created_at` gets one, later than the last, as Postgres's `default now()` does (without it a Scout
  chat reopened from the store showed the answer above the question);
  reads honour column filters, `order` and `limit`, and an upsert matches on its `on_conflict` columns (without them
  Home's "latest snapshot before today" read failed and the app logged it). Nothing reaches the real Supabase project;
  the stub is added to the served HTML in memory only; CDN libraries come from local vendor copies.
  Drives (each acts like a person, on English labels, and puts the store where it starts): `signup` (a brand-new
  account, store reset; must land in the Passport editor), `passport` (signed in, no sport: the app opens the locked
  editor itself; fills and saves; must land on `GoalSetup`), `goal` (signed in, sport, no plan: a new page load does
  not reopen `GoalSetup`, so it opens it from Home's set-goal card; builds; must land on Home), `home` (a plain reload
  of whatever the store holds), `today` (the same, staying in the Today view for a screenshot), `reloadmid` (the goal
  drive, failing unless Home showed the set-goal card first), `full` (signup, passport and goal in ONE page, the only
  drive in which `GoalSetup` opens from the Passport save). When the daily check-in covers Home (it does right after
  the plan is built, and on the day's first open) the drive taps "Skip for today" first and says `checkin: skipped`.
  A drive ending on Home taps the Today tile and "Show my progress" and reads the TODAY and THIS WEEK cells. The
  title then ends `[drive done; path: <screens in order>; screen: ...; today: <done>/<total>; thisWeek:
  <done>/<total>; badge: <"N to do">; next: <step>; labels: <n>/<all> on screen (...); goalSetupFrom: ...; scroll:
  <width>/<room> (<box>); goalSetupScroll: ...; todayViewScroll: ...; alerts: ...]`; a stuck drive says `[drive
  FAILED: timed out waiting for <what>; ...]`. The three scroll readings (Home's tiles, GoalSetup, the Today view)
  name the worst of: the document (`scrollWidth`/`innerWidth`), the screen's own element and every box around it that
  scrolls or clips (`scrollWidth`/`clientWidth`; rules `scrollBoxes`, `worstScroll`). Neither screen scrolls in the
  document (Home is inside `<main>`, GoalSetup inside a fixed sheet), so the document alone reads 390/390 even when
  the screen scrolls sideways; a screen that fits reads `390/390 (document)`. `&overflow=1` is the positive control:
  it puts a 2000 px bar into each screen before measuring, and the readings must then differ. `fail=pathway` refuses the first `pathway_plan` write only (the page
  stops asking after it), so Retry succeeds; the title adds `failAlert="..."; formKept; goalKept; plansAtFail;
  goalTextAtFail; retry`. The goal sentence is saved before the plan, so after a refused plan write the goal is
  already stored (`goalTextAtFail=saved`) and no `pathway_plan` row exists. `__store` returns the rows. Use one server
  per width and theme. Suite: `tests/test_preview_onboarding.cjs` (the pure rules `homeCounts`, `labelsShown`,
  `driveTitle`, `scrollBoxes`, `worstScroll`, `seedsSession`, each drive's starting store, the one-shot failure, and that every selector and label
  the drives use is still in `golsz-app.html`).
- **Runner `tools/run-onboarding-chrome.cjs`** (`node tools/run-onboarding-chrome.cjs --width 390 --theme dark`):
  for a session with no browser tool. One run starts a fresh preview server and a fresh headless Chrome profile, opens
  the drives in order (signup, passport, goal, home, reloadmid, `goal&fail=pathway`, full, today, `goal&overflow=1`,
  then job 216's Scout pages: `scouttoday&model=honest`, `scoutinvent` with `date`, `step` and `count`, `scoutlimit`,
  `scoutlast`) and prints one JSON line per page: the drive's result, `ms` (how long the page took; a drive gives the
  app's first screen 90 s, `BOOT_MS`, and each later step 30 s, `STEP_MS`, so a slow boot or step that lands shows
  here; the runner stops reading a page after 180 s, the server answers the hold image after 120 s; with the Mac's
  load average at 35-49 on 2026-11-14 pages that boot in 7 s took 30-45 s), console errors, failed requests, its own reading of the last
  screen (`doc` = document scrollWidth/innerWidth, `pastEdge` = visible elements past the window's edge) and a
  screenshot under `node_modules/.cache/onboarding-run`. `--chrome PATH` picks the binary; `--no-sandbox` is needed
  inside an agent's sandbox. Chrome talks over a pipe and cannot reach the internet. In AVA's OpenCode sandbox Google
  Chrome starts but its page loads hang; Playwright's `chromium_headless_shell` (in `~/Library/Caches/ms-playwright`) works.
- **Recorded run 2026-11-10** (Chromium 141 headless shell through the runner, 390x844 and 1280x800, dark and light,
  one server each; not AVA's browser tool, which OpenCode sessions do not get). The same in all four: signup `Auth >
  Passport editor`; passport `Passport editor > GoalSetup` (from the Passport save); goal `Daily check-in > Home
  (set-goal card) > GoalSetup > Home`, TODAY 0/1, THIS WEEK 0/3, badge "1 to do", next step "Ask Scout what to focus
  on this week"; home (a reload) the same Home; reloadmid saw the set-goal card, then Home; `fail=pathway`: "Couldn't
  save your plan. Try again.", form and goal kept, 0 plan rows, Retry lands on Home; full `Auth > Passport editor >
  GoalSetup > Home` (in a fresh profile the check-in sits before Home). No console errors except the app's own "goal
  setup save error" in the fail run. Every scroll reading was `<width>/<width> (document)` with 0 elements past the
  edge; at 390 px with `overflow=1` they read 2016/390, 2020/390 and 2012/390 while the document still read 390/390.
  AI_HANDOFF.md of that day has the table. Found and fixed: after a key press GoalSetup's sheet showed the browser's
  default focus ring around the whole screen (`outline: "none"` on its panel; the other dialogs still do this).
- **UNVERIFIED.** The web fonts (Archivo, Space Mono): the run had no internet, so text was drawn in the system
  fallback font and the widths are that font's. Google Chrome itself, Safari, Firefox. Live Supabase (RLS, PostgREST,
  the real upsert/auth), a real phone on cellular, a screen reader, and fr/es/el in a browser.

- **Follows** (migration 006): `follows(follower_id, followed_id)`, public read, insert/delete restricted to
  `follower_id = auth.uid()`. Feed and Discover both maintain their own `following` state/`toggleFollow()` —
  not shared, each fetches independently.
- **Messages** (migration 007, request model replaced in migration 037): real DMs, gated by `can_message()`
  — originally required a follow relationship, now an Instagram-style request/accept flow instead (see the
  dedicated section below); neither has blocked the other; restricted minors (see below) can't send or
  receive DMs either. `messages_delete` lets a sender unsend their own messages. The header's unread-message
  dot reflects a real `read_at is null` count now, refetched on every `page` change — it is not
  realtime/pushed.
- **Backend config is one block near the bottom of the file**: `SUPABASE_URL` / `SUPABASE_ANON_KEY` are set
  to the live project; `SCOUT_ENDPOINT` is `"/api/scout"` (relative — works on any Vercel deploy without
  hardcoding a domain); `STRIPE_LINKS` holds real (currently sandbox/test-mode) Stripe Payment Link URLs for
  Pro/Elite — swap these to Live-mode links (and rotate `STRIPE_WEBHOOK_SECRET` to the Live webhook's signing
  secret) before accepting real payments. `sb` (the Supabase client) is `null` whenever
  `SUPABASE_URL`/`SUPABASE_ANON_KEY` are blank, and
  code throughout checks `if (sb)` before touching auth — preserve that guard pattern rather than assuming
  `sb` exists.
- **Scout fetch has a fallback**: if `SCOUT_ENDPOINT` is unset, `Scout()`'s `send()` calls
  `https://api.anthropic.com/v1/messages` directly from the browser. That path has no API key attached (it
  would fail/CORS in practice) and exists only as a demo placeholder — it is not a secondary supported
  production path. Real usage always goes through `api/scout.js`.
- **Scout persists its transcript** to `scout_history` (`{role, content}` objects packed into the
  `messages` jsonb column, one row per turn) — see `logTurn()` in the `Scout` component. Rows with
  `messages = '[]'` are metering markers written server-side by `increment_scout_usage()`, not real turns —
  they flatten to nothing when a transcript is rebuilt client-side, so no special filtering is needed.
- **Scout has real conversation threads** (migration 010, `scout_history.conversation_id`), like Claude/
  ChatGPT: "New chat" (the `+` button) starts a fresh `conversation_id` client-side and resets `msgs`;
  "History" (the clock-arrow button) lists every past `conversation_id` for the user (grouped/previewed
  client-side from `scout_history`, not a separate table) and reopens one on tap. On mount, only the most
  recent conversation is restored — **this is a behavior change**: before migration 010, every turn a user
  had ever sent was flattened into one ever-growing chat on load; now older turns are only reachable through
  History. `conversationId` lives in component state, read via closure inside `send()`/`logTurn()` — if you
  add new call sites that log turns, make sure they're inside the component (not a ref) so a "New chat"
  mid-request doesn't retroactively mislabel an in-flight reply's conversation.
- **Minor safety**: `Auth`'s signup requires a parent/guardian email when the athlete is under 18
  (`isMinor`), sent as `parent_email` in the signup metadata. `handle_new_user()` auto-creates a *pending*
  `parent_links` row if that email already belongs to an account — approval still has to happen explicitly
  (see `FamilyAccess` / `RestrictedBanner`). Until approved, `is_restricted_minor()` blocks the minor from
  posting to Feed and hides them from Discover, enforced in RLS (`posts_write`, `athletes_read`), not just
  the UI — `RestrictedBanner` is a same-state client-side mirror of that check, for display only. This is
  mutual in-app consent, not COPPA/GDPR-K verified parental consent — get legal review before relying on it
  for real minors in production.
- **Feed moderation**: `Feed`'s compose box inserts into `posts` directly (RLS-gated, see above). Each real
  post has inline **Report** (writes to `post_reports`) and **Block** (writes to `blocks`, then the poster's
  future posts are filtered out client-side) actions, hidden on your own posts.
- **Admin panel** (migration 009): there's no separate admin login — it's the same auth, gated by
  `profiles.is_admin`. `AdminPanel` (reached via a button on Passport, only rendered when the signed-in
  user's own profile has `is_admin = true`) has three tabs: **Reports** (resolve or delete the underlying
  post for anything in `post_reports`, now trackable via `resolved_at` instead of only being visible in the
  raw table), **Users** (search `profiles`, toggle `is_admin`, override `plan`), **Events** (create or delete
  any event — previously nobody could create a real event from the UI at all, only demo data existed).
  Every capability is enforced server-side by `is_admin()` in RLS, not just hidden in the UI — the component
  re-checks `is_admin` itself on mount too, so it fails closed (shows "Admins only") regardless of how it's
  reached. `profiles_admin_write`'s RLS is row-level, not column-level — it technically lets an admin update
  any column on any profile, not just `is_admin`/`plan`; the UI just doesn't expose more than that. There is
  no admin ability to delete an account or view/moderate DMs (`messages`) — both would need a server-side
  Supabase Admin API call (service-role, not the anon client) and were deliberately left out of this pass.
- **Personal opportunities** (migration 011): `events.visibility` (`'public'` | `'private'`) reuses the one
  `events` table for two different things — the admin-curated public directory (still exists, still visible
  in the admin panel and via `events_read` RLS) and a private, per-user "save this as an opportunity" list.
  `AddToEventsModal` (used from Feed's per-post button, a per-message button in `Messages` for messages
  *from* the other person, and a manual "Add opportunity" button on the Events page) always inserts
  `visibility: 'private'` — there's no UI path to create a public event outside the admin panel.
  `Events()` (the athlete-facing page) only queries and renders `visibility = 'private'` rows — the public
  directory has no UI surface of its own right now beyond the admin panel's Events tab; it isn't shown to
  athletes. Real data only, no demo fallback (the old `EVENTS` array was removed).
- **Deleting a DM conversation is a per-user hide, not a real delete** (migration 013,
  `hidden_conversations`): `messages_delete` RLS only lets you delete messages you sent, so a true "delete
  the whole conversation" would either leave the other person's messages behind or require letting either
  side delete the other's messages (silently wiping the thread for both people). Instead, hitting delete on
  a conversation just upserts a `hidden_conversations(user_id, other_id, hidden_at)` row; `loadConversations()`
  filters out any thread whose last message is older than `hidden_at`. Nothing is destroyed, the other
  participant's view is untouched, and the thread reappears automatically the moment a new message arrives
  after the hide — same behavior as most DM apps' delete/archive.
- **Integration point with the static site**: `GolszApp`'s `page` state initializes from
  `?page=` in the URL (validated against `feed|discover|scout|events|profile|messages|admin`, default `feed`).
  This is the *only* thing connecting the two halves of the repo — the marketing site's nav links are
  plain `<a href="golsz-app.html?page=...">` tags, nothing more. Don't assume any shared state, routing, or
  build artifacts between `index.html`/`contact.html`/`terms.html` and `golsz-app.html`.

### `api/scout.js` (Vercel serverless function)

- Deliberately thin: owns the model name, the system prompt, and the tool config (`web_search_20250305`)
  server-side so a browser caller can't override any of them or run up the bill — the client only ever
  sends `{ messages }`.
- ⚠️ **`api/scout.js`'s `SYSTEM_PROMPT` and `golsz-app.html`'s `SYS` are two separate, hand-duplicated
  strings that must be kept in sync manually.** `golsz-app.html`'s `SYS` is only used by `Scout()`'s
  unsupported direct-browser fallback (when `SCOUT_ENDPOINT` is unset) — real production traffic always
  goes through `api/scout.js`'s `SYSTEM_PROMPT`. This already caused one real bug: an instruction (Scout
  must never confirm it's Claude/Anthropic-powered) was added only to `golsz-app.html`'s copy and had zero
  effect in production because `api/scout.js` never saw it. When editing Scout's behavior/instructions,
  **edit `api/scout.js`'s `SYSTEM_PROMPT` first** (it's the one that matters), then mirror the change into
  `golsz-app.html`'s `SYS` for consistency — not the other way around.
- Auth + metering are conditionally skipped: the `getUserId`/`meter` calls only run `if
  (process.env.SUPABASE_URL)`. Without that env var set, the endpoint accepts unauthenticated requests
  with no rate limiting. This is intentional for early preview deploys, not a bug.
- `meter()` reads the caller's plan from the `profiles` table and increments usage via the
  `increment_scout_usage` Postgres RPC (defined in `supabase-schema.sql`). **Four tiers, all capped — Elite
  is a higher ceiling, not unlimited**: Free at `FREE_DAILY_LIMIT` (default 3/day), Starter at
  `STARTER_DAILY_LIMIT` (default 8/day), Pro at `PRO_DAILY_LIMIT` (default 15/day), Elite at
  `ELITE_DAILY_LIMIT` (default 20/day) — matches `PLANS`' pricing in `golsz-app.html` ($0/$6/$14/$30). If you
  touch these limits again, update the marketing copy in the same commit rather than letting it drift out of
  sync with reality — this has bitten this file before (a card claiming "Unlimited" when the code no longer
  guaranteed it). **`plan_tier` now genuinely has a `'free'` value** (migration 048, added this session) —
  before that, `'starter'` did double duty as the free/default tier, and before migration 008, this file
  compared against a `'free'` string the enum didn't even contain yet, so the daily limit silently never
  fired for any user. If you ever add another plan tier, add it to the Postgres enum first
  (`alter type plan_tier add value ...`) and confirm it live before referencing it anywhere in code — don't
  assume a string is a valid enum value just because it appears in `PLANS`.
- `meter()` also reads `profiles.is_admin`; the daily-limit check is skipped entirely when `isAdmin` is
  true, regardless of `plan`. Admins are exempt from Scout's rate limit no matter their plan — being
  admin doesn't otherwise change `plan`, so without this check an admin account would get capped like
  anyone else.
- **`search_golsz_players` (migration 022)**: a second tool alongside `web_search_20250305`, but a *client-side*
  one from Anthropic's perspective — Anthropic only tells us the model wants to call it; this file has to
  actually run it and send a `tool_result` back, which is why the single Anthropic `fetch` became a loop
  (`MAX_TOOL_TURNS = 4`) that keeps turning the conversation over to Anthropic and back until `stop_reason`
  stops being `"tool_use"` for this tool. If it's still mid-tool-call after 4 turns, one final no-tools call
  forces real reply text rather than returning an empty `content` array (the client only renders text blocks,
  so that would've reproduced the empty-bubble bug documented elsewhere in this file). `searchPlayers()` calls
  the `search_players()` Postgres function with the service-role key, which **bypasses RLS entirely** — all
  the "don't surface a restricted minor or a banned account" filtering lives inside that SQL function
  (`is_restricted_minor()`/`is_banned()`, same helpers `athletes_read` RLS already uses), not in this file.
  Also scoped to `occupation = 'Player'` (or unset) since every profile gets an `athletes` row regardless of
  occupation, so a Coach/Scout/Physio's own athletes row (sport set, if they filled one in) shouldn't turn up
  in a search for real players.
- **Scout knows the athlete's day (2026-10-28, ADS Phase 6 items 1-3 and 6).** The app sends `today` (its local
  `isoDay()`) with each request; `resolveAthleteDay()` accepts it only as a real date within one day of the
  server's UTC day, else uses UTC. `dayBuckets()` turns `pathway_plan.milestones` into Home's numbers (due today,
  this week Monday-Sunday, late), by Home's rules (`suggestedDate` dates are never late; while resting only a
  recovery step is), and `tests/test_scout_today.cjs` diffs it against HomeTab's real code. The TODAY FOR THEM
  line tells the model to use only the dates it is given; new steps still carry `due_in_days`, now counted from
  the same day. "Missed" uses that day and the resting rule. `responseCacheFingerprint` carries the day and a
  step digest. `getAthleteState` reads run as one `Promise.all` round (they were sequential).
  Benchmark lines carry `benchmarkProvenance()` (who measured it, and the recorded protocol).
- **"What should I do today?" is answered from the athlete's plan and checked against it (AVA job 216):** see the
  next section, "Scout's today answer agrees with Home".

### Scout's today answer agrees with Home (AVA job 216)

If Scout and Home disagree about today, the athlete stops trusting both. So a today question gets the steps Home shows
as due today and Home's this-week count, never a date or step that is not in the plan, and an athlete who is out of
questions is told so with the count. Built 2026-11-12/13 in steps t1 (helpers), t4 (limit path), t2 (handler), t3
(card), t5 (rehearsal tools); t6 recorded the run below (2026-11-14). Every helper here is pure (no I/O, no AI) and
sits beside `dayBuckets()` in `api/scout.js` (see "Scout knows the athlete's day" above for Home's buckets).

- **Spotting the question: `isTodayQuestion(text)`.** Fixed en/fr/es/el patterns, never the classifier, so a
  classifier timeout cannot change the answer; the "What's next for me?" button (`scout_big_next`) counts. The handler
  tests what the athlete typed (`typedQuestion`) and acts only when the plan has steps (`pathwayComplete`) or could not
  be read; a plan with no steps gets neither card nor rule (Home shows its "set your goal" card there).
- **What Home shows: `todayCard(days, next, resting)`.** Home's TODAY and THIS WEEK done/total, every open step due
  today by name up to `TODAY_OPEN_CAP` (20) plus `todayOpenMore`, the late count and the next step.
  `pickNextMilestone()` is Home's `nextMilestone` rule (a date the athlete chose before one GOLSZ suggested, earliest
  first, then undated in list order); `getAthleteState` uses it (it had taken the earliest date of either kind). The
  prompt's TODAY FOR THEM line states the same names and numbers, then `TODAY_ANSWER_RULE` (step names in double quotes,
  this week as "N of M", nothing that is not in the context), or `TODAY_PLAN_UNREAD_RULE` when `pathway_plan` could not
  be read (say so, name nothing from it).
- **Holding the reply to the plan: `checkReplyAgainstPlan(reply, { allowedDates, labels, card, lang, allowedCounts })`
  -> `{ ok, reasons }`.** Flags a date or weekday not in the prompt (`datesInContext(text)` collects the allowed ones),
  a quoted step that is not a plan label (quotes are for step names only), and an "N of M"/"N/M" that is not Home's
  pair (each "today"/"week" word belongs to the count nearest to it; `allowedCounts` adds the prompt's other true pairs:
  the whole plan, Passport Strength). `finishTodayAnswer()` runs it on every way a reply goes back (fast model, deep
  model with its tool loop and forced no-tools reply, both failovers), before the replay entry is written, and adds
  `today_card` (or `today_unavailable`) and, when the check flags anything or throws, **`today_override`**. `reply_text`
  is left as it was; the app shows the plan in its place. Only the kinds of disagreement are logged (`console.warn
  "GOLSZ scout today answer disagrees with the plan"`, `error_log` source `scout_today_guard`), never the reply.
- **No stored answer for a today question.** It is never answered from `scout_faq` (`faqMatch` requires
  `!todayAnswer`, whatever the classifier matched) and never read from or written to the shared
  `scout_response_cache` (its `cacheKey` stays null): neither knows the athlete's steps. The per-user replay entry
  (`replayCacheKey(userId, requestId)`) is still written, so a Retry gets the same reply and card without a second charge.
- **Out of questions (t4).** When `reserve_scout_question` refuses, the handler answers 402 with `scout_usage` before
  any plan write, prompt or model call (the plan rows are read first, in the same round as the profile row that names
  the limit). The app's `scoutFailureFor()` says `scout_err_daily_left` ("You've used today's Scout
  questions. 0 of 3 left today. More tomorrow.", with the limit the server sent, never the client's copy of the plans),
  the header says "0 left" and `ScoutLimitCard` takes the place of the text box. A question allowed as the day's last is
  answered, then shows the same "0 left" and card. Known gap: the question is reserved before the prompt is built, and
  the `try` whose catch gives an unanswered question back starts after that, so an unexpected throw while the prompt is
  built costs the athlete that question (the one await there, `autoFixPathwayType`, catches its own errors).
- **The app: the "From your plan" card (t3).** `Scout.send()` keeps `today_card`, `today_override` and
  `today_unavailable` on the assistant message; `ScoutTodayCard` draws the card under the reply (read-only, no button,
  ScoutActionCard's shape capped at 440px): FROM YOUR PLAN, TODAY done/total with each open step due today by name (one
  with no name, or past the server's 20, is counted in "and N more"), THIS WEEK done/total, a late line only above 0,
  Home's resting words while resting, and "Nothing is due today." / Home's empty-week line. The labels and the late line
  are Home's own keys (`home_week_today`, `home_week_title`, `home_door_plan_late`). `scoutTodayLines(card, t)` decides
  every line and refuses a card whose numbers do not add up (then nothing is drawn and nothing guessed);
  `scoutTodaySentence(card, t)` says the same in words ('Today: "<step>". This week: 0 of 3 done.'). With
  `today_override` that sentence replaces the reply in the bubble and is what `logTurn` saves, and the offers (schools,
  steps, email) that came with the replaced reply are dropped; with no usable card the bubble says
  `scout_today_unavailable` instead. `today_unavailable` alone adds that line under the model's reply. A chat reopened
  from History has no card (scout_history keeps text only).
- **Suites.** `test_scout_today_answer.cjs` (the pure helpers, diffed against HomeTab's code through `_day_parity.cjs`,
  shared with `test_scout_today.cjs`; every reply check also runs on a twin built to break it);
  `test_scout_today_handler.cjs` (the real handler, network mocked: the card, the override, the logged kinds only, the
  FAQ/cache bypass, all four reply paths, no card without steps, `today_unavailable`); `test_scout_today_card.cjs` (both
  app helpers in all four languages, the card against Home's own TODAY/THIS WEEK tile code on generated plans, theme
  colours at 4.5:1 in both themes, the real Scout component against the real handler; harness `_app_mount.cjs`, shared
  with `test_scout_limit_path.cjs`, which proves the limit path from the handler's request log and the mounted Scout).
- **Rehearsal without live services (t5).** `tools/preview-onboarding.cjs` answers `/api/scout` with the REAL handler
  (its default export, given Vercel's `req.body` and `res.status().json()`) in the preview's own process. Its Supabase
  calls go to the page's in-memory store (`SUPABASE_URL` is a stand-in `.invalid` address) and its Anthropic calls to a
  scripted model, `&model=honest|date|step|count`: honest quotes the steps and counts the handler's TODAY FOR THEM line
  gives; the others make up one date, step or count. `&limit=1` and `&last=1` make `reserve_scout_question` refuse the
  question or allow it as the day's last. Drives `scouttoday` (it builds the plan first when the store has none),
  `scoutinvent` (default `step`), `scoutlimit` and `scoutlast` read Home's TODAY and THIS WEEK cells, ask Scout "What
  should I do today?" and start the title with `home today`, `home week`, `card today`, `card week`, `card steps`,
  `override`, `usage`, `limitCard` and `reply` (`replaced` when the bubble shows the plan's sentence instead). The server
  prints `scout <status> model=<script> ... calls: <n> store, <n> model, <n> refused` per question; anything but the
  stand-ins is refused. Questions reach the handler `SCOUT_SPACING_MS` (3.2 s) apart, past its 3 s rate limit. Suite:
  `tests/test_preview_onboarding.cjs`. `tools/run-onboarding-chrome.cjs` runs the drives in headless Chrome.
- **Recorded run 2026-11-14 (t6).** `tools/run-onboarding-chrome.cjs`, Chromium 141 headless shell (`--no-sandbox`),
  390x844 and 1280x800, dark and light: four runs, each with its own fresh preview server and Chrome profile, pages in
  this order: `goal`, `scouttoday&model=honest`, `scoutinvent&model=date`, `scoutinvent&model=step`,
  `scoutlast&last=1`, `scoutlimit&limit=1`. All 24 pages said `drive done`, and the four runs matched. Home showed TODAY
  0/1 and THIS WEEK 0/3, and its Today tile and Today view named "Ask Scout what to focus on this week". The card showed
  the same numbers and listed the same step. scouttoday: `override: no`, "2 left". scoutinvent date and step:
  `override: yes`, with 'Today: "Ask Scout what to focus on this week". This week: 0 of 3 done.' shown in place of the
  model's "...Have it done by 2027-02-07." and 'Today: "Run a 10 km time trial"...'. scoutlast: the answer and card,
  then "0 left", the limit card and no text box. scoutlimit: 402 with no model call, then "You've used today's Scout
  questions. 0 of 3 left today. More tomorrow.", "0 left", the limit card and no text box. Every page measured
  scrollWidth = innerWidth with 0 elements past the edge, including the Scout screen with the card at 390 px. The only
  console error was the app's own "GOLSZ scout send failed: ... More tomorrow." on scoutlimit. The only failed request
  was the Google Fonts stylesheet (the run had no internet). AI_HANDOFF.md of that day has the table and commands.
- **Run again on the final commit (2026-11-14, 9fd6819, after the source moved to `golsz-app.jsx`).** The same four
  runs and six pages, then `signup`, `passport`, `full` and a plain `lang=fr` load: 36/36 drives done, the same results
  and server lines as t6 in all four, and Home in French with no raw key names. AVA's browser tool loaded the signed-out
  sign-up screen in fr, es and el at 390 and 1280; each load fetched only its own `js/i18n/<lang>.js` (200) and read
  translated. AI_HANDOFF.md of that day has the table and commands.
- **UNVERIFIED.** The live Anthropic models: the run's replies are scripted, so how often a real reply trips
  `today_override`, and whether a real model follows `TODAY_ANSWER_RULE`, is unknown (the guard is model-independent).
  Live Supabase: RLS, PostgREST and the real `reserve_scout_question` (the run's store answers it). Scout's today
  answer and card in fr/es/el in a browser (the drives read English labels; the suites check the patterns and keys in
  all four languages). A real phone on cellular, Safari, Firefox,
  Google Chrome itself (the run used Chromium's headless shell), a screen reader, the web fonts (no internet in the run,
  so the fallback font's widths). Known gap by design: a chat reopened from History has no card.

### `api/stripe-webhook.js` (Vercel serverless function)

- Verifies the Stripe signature by hand (`crypto.createHmac`, no `stripe` npm dependency — keeps this
  project dependency-free like `api/scout.js`). Needs `bodyParser: false` (exported via `config`) since
  signature verification requires the raw request bytes, not Vercel's auto-parsed JSON.
- Handles five event types (`checkout.session.completed`, `customer.subscription.created/updated/deleted`,
  `invoice.payment_failed`). Checkout binds `stripe_customer_id` to the profile named by `client_reference_id`
  (see below); subscription events are matched by `stripe_customer_id`. Everything else is acknowledged with
  200 and ignored.
- **A paid plan is granted only for subscription status `active` or `trialing`** (`past_due` keeps it in sync
  while Stripe retries). `incomplete` — first payment not yet succeeded, e.g. abandoned 3-D Secure — records
  the billing state and leaves the plan alone; it used to grant the plan. (2026-10-09 audit.)
- **`stripe_customer_id` is never cleared on cancellation, so its presence does NOT mean "subscribed".** A
  profile on `plan = 'free'` with an old customer id is LAPSED: checkout may re-bind it to the new customer a
  Payment Link creates (logged with `console.warn`); a profile on a paid plan is still refused (takeover
  guard). Client-side, `hasActiveSubscription(plan, customerId)` and `planChoiceRoute()` in `golsz-app.html`
  are the one definition of "active" — use them, never a bare customer-id check (that is how every past
  subscriber was locked out of deleting their account).
- **Plan is resolved from the Stripe Price, never from the amount paid.** `api/_plan-catalog.js` matches on
  Payment Link metadata (`session.metadata.golsz_plan`), then `price.id` / `lookup_key`, and validates
  `currency` + `price.unit_amount` against the catalogue. `resolvePlanOrLog()` returns `{ plan: null, reason }`
  and logs on any mismatch — **it never guesses and never falls back to an amount-based inference.**
  `checkout.session.completed` often cannot resolve a plan alone (Stripe does not expand `line_items`);
  the `customer.subscription.created` event that follows carries `items.data[0].price` and is the
  authoritative source.
- **`amount_total` / `amount_paid` are deliberately never used.** They carry tax, discounts and proration,
  so they say nothing reliable about which product was bought. `unit_amount` is the recurring, tax-exclusive
  list price, which is why it can be compared exactly rather than with a tolerance band.
  **This section documented the opposite until 2026-08-12** — it described threshold inference from
  `amount_total` (Starter ≥ $6 / Pro ≥ $14 / Elite ≥ $30) months after production had deleted it, and a test
  suite was asserting against that ghost until the audit. Before that it had gone stale a *first* time, with
  thresholds left at old $29/$79 values while pricing moved, silently mapping every real Starter/Pro payment
  to `plan=null`. Twice now, in the same passage: **if you change how plans are resolved, change this file in
  the same commit.** `PLANS` in `golsz-app.html` is the other half of the pair and must not drift.
  Free never reaches this file — it has no Stripe link and never goes through checkout.
- **Attribution**: `Auth`'s checkout redirect in `golsz-app.html` appends
  `?client_reference_id=<user.id>&prefilled_email=<email>` to `STRIPE_LINKS[plan]` right after signup, so
  the webhook can identify who paid. If you ever change how/where checkout is triggered, keep that query
  param — it's the only link between a Stripe payment and a GOLSZ account.
- Register the deployed URL in the Stripe Dashboard (Developers → Webhooks), subscribed to
  `checkout.session.completed` and `customer.subscription.deleted`; the signing secret it gives you is
  `STRIPE_WEBHOOK_SECRET`.
- **`client_reference_id` (→ `profileId`) is validated as a real UUID (`UUID_RE`) before being interpolated
  into a PostgREST filter string.** Found during a full app audit: this value is whatever query param
  someone puts on the Payment Link URL when they start checkout — this app's own redirect always appends a
  real UUID, but anyone can open that same Payment Link by hand with an arbitrary value there. Without the
  UUID check, a crafted value (e.g. containing a URL-encoded `&` to smuggle in an extra filter clause) could
  have targeted a different row's `plan`/`stripe_customer_id` than the one actually paying. `customerId`
  isn't given the same treatment — it's Stripe's own generated `cus_...` id, not something the person
  initiating checkout can set directly, so it doesn't carry the same risk.

### `api/send-push.js` (Vercel serverless function)

- Real OS-level push notifications (phone lock screen / laptop notification center), not an in-app-only
  bell. Two moving parts: the client (in `golsz-app.html`) subscribes the browser via the Push API and
  stores the subscription in `push_subscriptions` (migration 014); this function is what actually sends.
- **Not triggered by a client request.** It's called by two Postgres triggers (migration 026,
  `notify_new_message` on `messages` and `notify_new_follower` on `follows`, both `AFTER INSERT`), sharing one
  trigger function (`notify_send_push()`) that calls `net.http_post()` (the `pg_net` extension) to POST
  `{ type, table, schema, record, old_record }` at this endpoint — this reads who to notify from `record` and
  looks up their `push_subscriptions` rows with the service role key. Older docs/UIs call this pattern
  "Database Webhooks"; some Supabase dashboard versions expose a wizard for it under Database → Webhooks,
  others only show Database → Triggers and have no such wizard — either way it's the same underlying
  mechanism, and migration 026 sets it up directly in SQL so it doesn't depend on which UI your project has.
  `net.http_post()` is async (queued by `pg_net`'s background worker, not awaited inline), so this doesn't add
  latency to a real message/follow insert.
- **Uses the `web-push` npm package** (the one deliberate exception to the "no npm dependency" pattern
  `api/scout.js`/`api/stripe-webhook.js` follow) — hand-rolling VAPID JWT signing + RFC 8291 payload
  encryption (ECDH/HKDF/AES-128-GCM) is real cryptography with no live device to test failures against; a
  maintained library is the safer call here. `package.json` at the repo root pulls it in; Vercel installs it
  automatically at deploy time, same as any Node serverless project.
- Requires a shared secret (`SUPABASE_WEBHOOK_SECRET`) checked against the `x-webhook-secret` header — the
  same value is embedded as a literal string inside `notify_send_push()`'s function body (a Postgres trigger
  has no way to read a Vercel env var at runtime, so this is unavoidable, and it's the same trade-off the
  old Dashboard-generated Webhook UI had). **If you ever rotate `SUPABASE_WEBHOOK_SECRET` in Vercel, re-run
  migration 026 with the new value too** — `create or replace function` makes that safe to redo any time.
- `VAPID_PUBLIC_KEY` is duplicated in `golsz-app.html` (client-safe, it's public by design) and in Vercel's
  env vars (server needs it too, to pair with `VAPID_PRIVATE_KEY` when signing). If you ever regenerate the
  VAPID keypair (`npx web-push generate-vapid-keys`), update both places or push sends will fail silently.
- Stale subscriptions (endpoint gone — uninstalled PWA, permission revoked, etc.) return 404/410 from the
  push service; this function deletes them from `push_subscriptions` on that response instead of retrying.
- **iOS only supports Web Push from an installed Home Screen app, never regular Safari/Chrome browsing** —
  true even on iOS 16.4+. `PushManager` can be feature-detected as present in regular mobile Safari and still
  throw the moment `pushManager.subscribe()` actually runs, which used to surface as a generic "something went
  wrong" with no way to self-diagnose. `isIOSDevice()` + `isStandaloneDisplay()` (both in `golsz-app.html`,
  next to `pushSupported()`) check for this upfront in `enablePushNotifications()` and throw a
  `{ code: "IOS_NEEDS_HOMESCREEN" }` error instead, which `NotificationBell` and `SettingsButton` both catch
  and turn into real instructions (`notif_ios_homescreen`, translated) — "Share → Add to Home Screen" — rather
  than a dead-end error. This is also why `<head>` now has the `apple-mobile-web-app-capable` meta tags and a
  `manifest.json`: without those, "Add to Home Screen" on iOS just makes a bookmark that still opens inside
  Safari's UI chrome (not standalone), so `isStandaloneDisplay()` would never actually pass even after
  installing.

### `api/admin-user-action.js` (Vercel serverless function)

- Backs the Admin Panel's ban/unban/delete buttons (migration 027) — the one place in the app that needs the
  real Supabase Admin API (service role key), so it can't be a client-callable RPC. Verifies the caller's JWT
  and checks `profiles.is_admin` itself (same `getUserId()` pattern as `api/scout.js`) before doing anything.
- `ban`/`unban` set `ban_duration` on the real `auth.users` row via the Admin API (`"876000h"` ≈ forever,
  `"none"` to lift it) in addition to the existing `profiles.is_banned` flag — the flag alone only ever gated
  app-level RLS/UI, not whether the account could actually log in.
- `delete` calls `admin_delete_profile_data(p_target uuid)` (`security definer`, granted to `service_role`
  only) to clean up the tables that don't cascade from `profiles`, then deletes the real `auth.users` row via
  the Admin API, which cascades to `profiles` and everything already cascading from it.
- Client calls this via `fetch("/api/admin-user-action", ...)` with a real `Authorization: Bearer` header
  (`AdminPanel`'s `callAdminUserAction()` in `golsz-app.html`) — not `sb.rpc()`, since there's no RPC to call
  anymore for these two actions.

### Real-time security alerts (`alertAdmins()` in `api/admin-user-action.js` and `api/moderate.js`)

- The founder asked for an immediate alert "if ever there is a hack or a security breach" rather than only
  finding out by opening the Admin Panel later. `alertAdmins(supaUrl, serviceKey, title, body)` — duplicated
  into both files, matching this codebase's existing per-file-helper convention rather than a shared module
  — pushes a real Web Push notification (same VAPID keys/`push_subscriptions` machinery as
  `api/send-push.js`) to every admin's registered device the moment either of these fires:
  1. **`api/admin-user-action.js`** — a signed-in but non-admin caller gets rejected (403) trying to
     ban/unban/delete a user. This is the clearest signal this endpoint can produce of someone actually
     probing for unauthorized admin access, as opposed to a normal user simply never hitting this endpoint.
  2. **`api/moderate.js`** — the classifier returns `minor_safety_triggered: true` on a `review`/`block`
     decision. Arguably the single most urgent thing this app can detect given who uses it, so it gets a
     push immediately rather than only showing up passively next time someone opens the Moderation tab.
- Triggered from inside these functions' own logic, not a Supabase Database Webhook — "a caller was
  rejected" or "the classifier flagged this" aren't row `INSERT`s on any table a webhook could hook into,
  they only ever happen inside this code. Awaited (not fire-and-forget) so Vercel doesn't tear the function
  down mid-send; wrapped in `try/catch` so a push failure can never block the real 401/403/200 response the
  endpoint always still returns regardless of whether the alert itself succeeds.
- **Honest scope, not full intrusion detection.** This does not (and structurally cannot, without a lot more
  work) catch: raw RLS-rejected REST calls made directly against Supabase bypassing these two endpoints
  entirely (those never reach this code at all — see the audit's live RLS testing elsewhere in this file),
  repeated failed login attempts (Supabase Auth's own login attempts aren't exposed to this app's tables),
  or a compromised admin account behaving suspiciously but still passing the `is_admin()` check. It's a
  real, working alert for the two concrete signals above — not a general security monitoring system. General
  application error visibility (not just these two security signals) is covered separately below.

### Application error log (migration 036, "Errors" tab)

- A lightweight, self-hosted stand-in for a third-party error tracker (Sentry etc.) — asked for right after
  the security alerts above, but broader: this is about the app just *breaking*, not a security signal.
  `error_log` (`source`, `message`, `detail jsonb`, `url`, `user_id`, `created_at`, `resolved_at`) captures
  two kinds of failures:
  1. **Client-side** — `golsz-app.html` registers global `window.addEventListener("error", ...)` and
     `("unhandledrejection", ...)` handlers (right after `sb` is defined, so they're active app-wide
     regardless of which screen is showing) that call `log_client_error(p_message, p_detail, p_url)`, a
     `security definer` RPC granted to **both** `anon` and `authenticated` — a crash can happen before
     someone's even signed in (e.g. on the signup screen), so restricting this to authenticated-only would
     silently lose exactly the crashes happening at the most fragile point (first-time visitors). Always
     stamps `user_id` from `auth.uid()` itself (null for anon), never trusts anything the client claims.
  2. **Server-side** — every `api/*.js` file (`scout.js`, `stripe-webhook.js`, `send-push.js`,
     `admin-user-action.js`, `moderate.js`) has its own small `logError(source, message, detail)` helper
     (duplicated per file, same convention as `alertAdmins()` above) called from its existing catch-all
     failure path, writing via the service role. `moderate.js`'s call sits in its fail-open catch block —
     that path deliberately still returns `{ decision: "allow" }` to the caller (see the moderation section
     above), but the underlying failure (e.g. Anthropic's API being down) is still worth an admin knowing
     about even though it doesn't block the user-facing action.
  3. Surfaced in a new 6th Admin Panel tab, "Errors" (`loadErrorLog()`/`resolveErrorLogItem()` in
     `AdminPanel`) — same list-with-dismiss pattern as the Moderation and Audit Log tabs.
- **Known trade-off, not an oversight:** `log_client_error` being open to `anon` means a bad actor could
  spam junk rows into `error_log` (no rate limiting on it, unlike `api/moderate.js`'s
  `increment_moderation_usage`). Accepted for now given this is an internal debugging tool at pre-launch
  scale, not hardened against abuse — revisit if it's ever actually exploited.
- **Passive, not push-alerted.** Unlike the two security signals above, entries here don't trigger a push
  notification — they're meant to be checked in the Errors tab, not paged for immediately. If genuinely
  urgent failure classes (e.g. every Stripe webhook failing) turn out to need immediate paging too, that's
  a reasonable follow-up, not something this migration does today. (Update: `api/health-alert.js` now pages
  admins in aggregate when 3 or more rows land in a 20-minute window; see Current state.)

### Admin action audit log (migration 030)

- `admin_action_log` (`admin_id`, `action`, `target_id`, `detail jsonb`, `created_at`) records every
  ban/unban/delete/plan-change/verify/report-moderation/event-management action taken from the Admin Panel.
  Built so it stays trustworthy even if an admin account itself is compromised: there is **no `authenticated`
  insert/update/delete policy at all** — the only two ways a row can be written are (a) `service_role` from
  `api/admin-user-action.js` (bypasses RLS, used for ban/unban/delete since those already need the service
  key for the real Auth API calls), or (b) `log_admin_action(p_action, p_target_id, p_detail)`, a
  `security definer` RPC that always stamps `admin_id` as `auth.uid()` itself, ignoring whatever the caller
  passes — so a compromised admin session can log real actions under its own name but can never forge an
  entry blaming someone else or blank out its own trail. Reads are admin-only (`is_admin()`), same as every
  other admin-only table here.
- Client side, `AdminPanel`'s `logAdmin(action, targetId, detail)` (`golsz-app.html`) fire-and-forgets the RPC
  after every action that doesn't already log server-side — `resolveReport`, `deleteReportedPost`,
  `setUserAdmin`, `setUserPlan`, `setUserVerifiedTier`, `deleteEvent`, `setEventBlocked`, `createEvent`.
  `setUserBanned`/`deleteUser` do **not** also call `logAdmin()` — those go through
  `api/admin-user-action.js`, which already writes the log entry server-side via a direct service-role
  insert (not the RPC — a service-role caller has no `auth.uid()`, so the RPC's `is_admin()` check would
  reject it); calling `logAdmin()` for those too would just duplicate the entry.
- New 4th "Audit log" tab in `AdminPanel`, alongside Reports/Users/Analytics — `loadAuditLog()` fetches the
  last 100 rows plus admin names (via `public_profile_names`) and renders them as simple cards (admin name,
  action, JSON detail, target id, time-ago). No new charting/UI dependency, same style as the other tabs.

### Content moderation (`api/moderate.js`, `moderateContent()`, migration 033)

- GOLSZ includes minors as users, many linked to a parent account, so user-generated text gets a
  defense-in-depth safety check before it can reach anyone else or get saved: Feed posts (headline+body),
  DMs, Passport bio, highlight titles, and anything typed into Scout. `moderateContent({ text, contentType,
  mediaDescription, recipientId, surface })` (`golsz-app.html`, right after `timeAgo()`) posts to
  `api/moderate.js`, which runs a detailed classifier system prompt (a small/fast Claude model,
  `MODERATION_MODEL`, defaults to `claude-haiku-4-5-20251001`) — a real classifier rather than a keyword
  blocklist, since blunt or creative phrasing trivially defeats keyword lists.
- **The BLOCK list includes plain profanity** (`PROFANITY` reason code) — deliberately stricter than a pure
  safety classifier would be, since GOLSZ is used by minors. This was added on top of a much more detailed
  trust-and-safety prompt supplied directly by the founder (minor-safety rules, reason codes, confidence,
  rationale) after testing showed a bare swear word with no sexual/harassing content correctly fell through
  every other BLOCK/REVIEW category and got allowed — that's expected behavior for a safety-only classifier,
  it just wasn't the actual policy wanted here, so the rule was added explicitly rather than left implicit.
- **Three-way decision, not just yes/no**: `allow` (publish/send immediately, no record kept), `review`
  (flagged as risky/uncertain — see below), `block` (rejected). Only `block` actually stops the content —
  the call site shows `moderation_blocked` inline and does not save/send it (input stays in place so the
  person can edit and retry). See `createPost()`, `Messages.send()`, `ProfileEditor.save()`,
  `Highlights.addHighlight()`, and `Scout.send()`.
- **`review` still publishes/sends immediately.** This was a deliberate product decision, not a shortcut:
  actually holding a DM or a Scout reply until an admin happens to check a queue would make real-time
  messaging unusable — there's no reliable "someone's watching the queue right now" guarantee on a small
  team. Instead, `review` (and `block`) decisions get logged to `moderation_queue` (migration 033) for
  human follow-up after the fact, visible in the Admin Panel's new "Moderation" tab
  (`loadModerationQueue()`/`resolveModerationItem()` in `AdminPanel`) — same pattern as the existing
  Reports tab (content exists; an admin reviews/dismisses it, doesn't gate its existence). `block` gets
  logged too, since for `block` the content was never saved anywhere else — `moderation_queue` is the only
  record of what was rejected and why.
- **Author/recipient minor-status and verification are resolved server-side, never trusted from the
  client.** `api/moderate.js` looks up the real caller's (and, for DMs, the recipient's) `profiles.occupation
  /is_minor/verified_tier` directly via the service key before ever calling the classifier — a client that
  could just claim "I'm not a minor" or "I'm verified" would trivially defeat the minor-safety rules
  otherwise. `occupation` (Player/Coach/Scout/Agent/Physio/Other) gets mapped to the classifier's closed
  role enum (athlete/coach/scout/agent/...); Physio/Other have no honest equivalent and are left `null`
  (unknown) rather than guessed — the classifier's own prompt says to resolve unknowns toward the stricter
  outcome, which is the right behavior for an unmapped role too.
- **Fails open on error** (network hiccup, Anthropic API down, malformed classifier response all return
  `{ decision: "allow" }` rather than blocking) — same trade-off as `profileComplete`'s fail-open check
  elsewhere in this file: a moderation-service hiccup shouldn't lock someone out of posting/messaging
  entirely. This is a layer on top of the existing report/block moderation tools, not the only safeguard.
- `api/moderate.js` requires a real signed-in user (same `getUserId()` pattern as `api/scout.js`) so it
  can't be hit as a free-standing endpoint by someone with no account at all.
- **Rate limited per user, per day** (migration 035) — `MODERATION_DAILY_LIMIT`, defaults to 300 — same
  shape as Scout's metering: `increment_moderation_usage(p_user)` is a `security definer` RPC granted only
  to `service_role` (never `authenticated`, so a client can't call it directly with someone else's id to
  falsely max out their count), incrementing a per-user-per-day counter in `moderation_check_usage`.
  Checked *before* the paid Anthropic call happens — once over the limit, `api/moderate.js` returns 429
  without ever calling the classifier, so the limit actually bounds cost, not just request count. Admins
  are exempt, matching Scout. Found missing during a full app audit — being signed in alone didn't stop a
  scripted account from calling this directly, outside the app's UI, to run up the bill.
- Only text is checked — **uploaded images (Feed post photos, avatars) are not moderated** by this. That
  would need a separate vision-based check and is a known gap, not an oversight.
- Scout gets a second, independent layer: its own system prompt (`SYSTEM_PROMPT` in `api/scout.js`, and the
  matching-but-currently-unused `SYS` constant in `golsz-app.html` — see the note under `api/scout.js` below
  about why that client copy doesn't actually control anything) now explicitly instructs it to stay on
  sports/recruiting topics and refuse 18+/sexual content regardless of framing (roleplay, "hypothetically,"
  etc.), on top of the pre-send `moderateContent()` check on the user's own message. Scout has no human
  recipient, so it's classified as `content_type: "direct_message"` with `recipient: null` — the closest
  honest fit in the classifier's schema, which doesn't have a dedicated AI-chat category.
- `moderation_queue` has the same trust shape as `admin_action_log` (migration 030): **no `authenticated`
  write policy at all** — the only write path is `api/moderate.js` itself via the service key, the only
  update path is `resolve_moderation_item()` (`security definer`, admin-gated). Reads are admin-only.

### Instagram-style message requests (migration 037)

- Replaces the original follow-gated messaging model (migration 007: could only message someone you followed
  or who followed you) with a request/accept flow, at the founder's explicit request to match Instagram's
  actual behavior. `message_requests` (`sender_id`, `recipient_id`, `status`) tracks exactly one thing per
  pair: has the recipient accepted messages from that specific sender. No `authenticated` insert/update
  policy on it at all — the only ways a row changes are two `security definer` RPCs:
  - `ensure_message_request(p_recipient)` — called by the client (`Messages.send()` in `golsz-app.html`)
    right before every message send; idempotent (a second call for the same pair is a no-op), always stamps
    `sender_id` as `auth.uid()` itself. This is what actually gates the system: `can_message()` requires a
    `message_requests` row to already exist, so skipping this call means the subsequent `messages` insert
    gets rejected by RLS — there's no way to bypass the request flow by writing to `messages` directly.
  - `respond_to_message_request(p_sender, p_accept)` — only ever updates a row where `recipient_id =
    auth.uid()`; `p_sender` just selects *which* pending request, it can never be used to accept/decline on
    someone else's behalf.
  - `can_message(a, b)` (same name/signature as migration 007, so `messages_write`'s RLS text needed zero
    changes) now returns true when: not blocked, AND (`a` originally requested `b` — status pending or
    accepted, so the original requester can keep sending while waiting, matching real Instagram — OR `b`
    originally requested `a` and `a` has accepted it, so once accepted either side can message freely).
- Client (`Messages` in `golsz-app.html`): `loadConversations()` also fetches `message_requests` and tags
  each conversation `isPendingReceived` (someone else messaged me first, I haven't decided yet) — those
  float to the top of the list with a "MESSAGE REQUEST" badge and inline Accept/Decline buttons, no separate
  screen needed. `loadThread()` derives `threadReqStatus` (`'pending_received' | 'pending_sent' | 'accepted'
  | null`): opening a still-pending-received thread replaces the text input with an Accept/Decline banner
  instead of letting you type (matching the founder's explicit ask that the recipient has to confirm before
  a conversation continues); a still-pending-sent thread shows a small "waiting for them to accept" hint but
  the input stays enabled, since the original requester can keep messaging while waiting. Declining reuses
  the existing `hideConversation()`/`hidden_conversations` mechanism — `can_message()` already stops that
  sender from reaching this person again once declined, so there's nothing left to reveal by un-hiding it.
- **The content moderation classifier (migration 033) is completely unaffected and still runs on every
  message regardless of request state** — `moderateContent()` is called in `send()` before
  `ensure_message_request`/the actual insert, exactly as it already was. Its own minor-safety rules (adult-
  to-minor DMs outside a parent-linked thread are at minimum "review", off-platform/secrecy/contact-
  solicitation attempts are blocked, etc.) apply identically whether this is someone's first-ever message to
  a stranger or message #500 in a long-running accepted conversation — nothing about the request/accept
  system weakens or bypasses it.
- **Known, considered trade-off, not an oversight:** this genuinely does expand who can send a *first*
  message to anyone, including an approved (non-restricted) minor — previously that required an existing
  follow relationship first; now it requires only an explicit accept from the minor themselves, backed by
  the moderation classifier's minor-safety rules on the message content itself. Unapproved minors are
  unaffected either way — `is_restricted_minor()` still blocks them from sending or receiving *any* message
  at all (see migration 005), request or otherwise, completely independent of this change.
- **View passport from a chat thread** (no migration — pure client change): the thread header's
  avatar+name is now a `<button onClick={() => onViewProfile(thread)}>` instead of static text, so tapping
  it while in a conversation navigates to that person's Passport — letting the recipient look the sender up
  before deciding whether to keep talking to them, at the founder's explicit request. Reuses the exact same
  `viewProfile(id)`/`onViewProfile` prop pattern already wired through `Feed`, `Discover`, and
  `FollowListCard`; `Messages` just gained the same `onViewProfile` prop, passed down from `GolszApp` as
  `onViewProfile={viewProfile}` at both render call sites (desktop and mobile).
- **Profile-view return stack** (`GolszApp`'s `profileStack` state, `golsz-app.html`): fixes the above so
  "Back" out of a viewed Passport actually returns you to wherever you came from — a chat thread, Feed,
  Discover, or a nested profile-within-a-profile — instead of always landing on your own profile. Every call
  to `viewProfile(id)` pushes a `{ page, viewProfileId }` snapshot of *where you were* onto `profileStack`
  before switching to `page="profile"`; `backFromProfile()` (now what both `Passport` render sites pass as
  `onBack`) pops the top snapshot and restores it. This stacks correctly for nested cases too — e.g. open
  someone's passport, tap into their followers list to view a different profile, back once returns to the
  first profile, back again returns to whatever page you started from (the thread/Feed/Discover stays intact
  the whole time since nothing clears `thread` while merely viewing a profile). `go(id)` (direct nav-bar
  taps) and `openThread(id)` (opening a conversation) both reset `profileStack` to `[]`, so a stray leftover
  "back" target can never survive a real, intentional navigation elsewhere.

### Time-on-app tracking (migration 031)

- No session-duration data existed anywhere before this — `daily_activity` (`user_id`, `activity_date`,
  `minutes`, one row per user per day) fills that gap with a lightweight heartbeat instead of a real session
  log. `GolszApp` (`golsz-app.html`) runs a `setInterval` every 60s, and if `document.visibilityState ===
  "visible"` it calls `record_activity_ping()`, which increments today's row for that user by 1 minute. No
  precise session start/stop is tracked — a real "session ended" event doesn't exist reliably on mobile
  Safari/PWAs (tabs get killed, phones lock), so accumulating minutes while visibly open is the practical
  substitute. This also means: **usage is only measured from when this shipped onward** — there's no
  historical backfill, so Admin Panel numbers start at zero and grow as real usage happens.
- `daily_activity` has **no `authenticated` write policy at all** — the only write path is
  `record_activity_ping(p_minutes)`, `security definer`, always using `auth.uid()` (a user can only ever
  increment their own count, and it's a no-op if `auth.uid()` is null). Admin reads: see migration 032 below.
- Admin Panel → Analytics → new "Time on app" card computes **average hours per *active* user**, not per
  total signup (`avgHours()` in `golsz-app.html`, right above `AdminPanel`) — someone who never opened the
  app in a given window doesn't drag the average toward zero and mask how engaged actual users are. Each of
  the three numbers (week/month/year) also shows the active-user count it's averaged over, so the figure is
  legible rather than a bare number. This aggregate comes from `admin_analytics_counts()` (migration 028's
  RPC, extended here) — pre-aggregated `activity_minutes_*`/`activity_users_*` for 7/30/365-day windows.

### Per-user daily activity (migration 032)

- Migration 031 initially kept `daily_activity` admin-visible only in aggregate, mirroring how `messages`/
  `scout_history` stay hidden row-by-row. This migration adds a direct `daily_activity_admin_read` policy
  (`is_admin()`, same shape as `profiles_admin_read`) so admins can see a specific person's actual daily
  numbers — unlike DMs or Scout conversations, a row here is just "N minutes active on this date," no more
  sensitive than the plan/ban-status/joined-date fields already shown per user in the Users tab.
- Admin Panel → Users → each row now has a clock-icon (`History`) toggle (`toggleUserActivity(userId)` in
  `AdminPanel`) that fetches that one user's last 30 days from `daily_activity` on demand — not for the
  whole visible list, so opening the Users tab with 100 rows doesn't fire 100 activity queries. Shows a
  14-day `Bars` sparkline (the most recent half of the 30-day fetch) plus accurate today/7-day/30-day totals
  computed from the full 30-day window (the 30-day fetch exists specifically so "last 30d" is a real
  30-day sum, not just whatever the 14-day sparkline happens to cover).

### Content-Security-Policy header (`vercel.json`)

- Static response headers (CSP, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`) applied via
  Vercel's `headers` config, scoped to everything except `/api/*` (serverless functions set their own CORS
  headers programmatically — a blanket static rule would conflict). Only takes effect on an actual Vercel
  deployment, not local static preview.
- `script-src` no longer includes `'unsafe-eval'` (removed in c62b9c9, once the JSX was compiled ahead of
  time into `js/app.js` rather than by Babel in the browser). It deliberately still includes
  `'unsafe-inline'` for the page's inline `<script>` blocks. This is an accepted, documented trade-off, not
  an oversight — the policy still meaningfully restricts which *origins* scripts/styles/images/connections
  can come from (cdnjs/jsdelivr/fonts/Supabase/Anthropic only).
- **Cache rules (2026-11-01).** `/js/app.js` is `immutable` for a year because it is requested as
  `app.js?v=<content hash>`. `/css/(.*)` and `/js/main.js` get `public, max-age=3600,
  stale-while-revalidate=86400` and are deliberately NOT immutable: neither has a content hash, so a long
  cache would serve stale CSS/JS after a deploy. One hour bounds the staleness; the revalidate window keeps
  repeat opens instant. `/assets/(.*)` keeps its own day-long rule. Do not add JSON comments to
  `vercel.json` (its schema rejects them). `tests/test_static_cache_headers.cjs` asserts all of this and
  that the CSP is unchanged.

### Signup bot protection (honeypot)

- `Auth`'s signup form (`golsz-app.html`) has a hidden `website` field (off-screen via inline style, plus
  `tabIndex={-1}`/`aria-hidden="true"`/`autoComplete="off"`) that no real user can see or tab into, but that
  generic form-filling bots commonly fill in anyway. `submit()` checks it first and silently returns (no
  error, no signup attempt) if it has any value — giving an automated script no signal that its submission
  was rejected, rather than a real error it could learn from. Real signups never touch this path since the
  field stays empty for anyone actually looking at the form.

### Logo mark (`assets/logo-mark.png`)

- The founder supplied the real brand mark as a JPEG (`assets/golsz.jpeg`, white background, full lockup
  with the "GOLSZ" wordmark and tagline baked in). `assets/logo-mark.png` is a processed derivative — cropped
  to just the circular icon (Python/Pillow: found the icon's row/column bounding box by scanning for non-
  white content, cropped with a small pad), background made transparent (alpha derived from distance-from-
  white per pixel, not a hard threshold, so anti-aliased edges stay smooth), and recolored so every opaque
  pixel is exactly `#C8F135` (this app's primary lime) regardless of the JPEG's original compression-shifted
  color. `golsz.jpeg` itself is kept as the source, not deployed-and-referenced anywhere.
- Shown two places: above the "GOLSZ." wordmark on the Auth screen (`Auth`, `golsz-app.html`), and next to
  the wordmark in both in-app headers (`GolszApp`'s desktop sidebar and mobile top bar) — not on
  `ResetPassword`/`BannedScreen`, which still show text-only, matching what was actually asked for.
- Only the dark-theme lime (`#C8F135`) is baked into the PNG — if the light theme (`--lime: #6B9C1F`, see
  the CSS variables) should ever show a different-colored mark, this flat PNG can't adapt the way a
  currentColor-based inline SVG could; revisit if that distinction ever actually matters in practice.

### Stored-URL XSS guard (`safeHref()`) and the root `ErrorBoundary`

Both found during a full app audit (browser crash-testing plus a systematic pass over `golsz-app.html`/`api/`).

- **Real, exploitable stored XSS, now fixed.** `Highlights.addHighlight()` validates a highlight's URL is
  http(s) client-side before inserting — but that's the app's own UI, not a real barrier. `posts_write`
  (RLS) only ever checked `author_id = auth.uid()`, and the owner-update policy on `athletes` (predates this
  schema file, not fully re-documented here) is the same shape — neither constrained the actual field
  content. Any signed-in user could bypass the client entirely with a direct REST call — e.g.
  `POST /posts { kind: 'clip', body: 'javascript:...' }` — and it would later render as a real, clickable
  `<a href>` in Feed, the post-detail viewer, and the Highlights list, for every user who saw it, not just
  the person who posted it. `safeHref(url)` (`golsz-app.html`, right after `initials()`) is a render-time
  guard — only renders as a real link if the value is actually `http(s)://...`, otherwise falls back to
  plain text — applied at all four render sites regardless of how the stored value got there. Migration 034
  additionally adds a `posts_clip_body_is_http` CHECK constraint so a bad row can't even be inserted for
  `posts` in the first place; `athletes.highlights` (a jsonb array) isn't given an equivalent DB-level
  constraint — validating every array element needs a trigger, not a plain CHECK — but the render-time guard
  already neutralizes the actual rendering risk there too.
- **No React error boundary existed at all** — a single component throwing during render (a bad API
  response shape, an unexpected null, etc.) unmounted the entire tree, leaving a blank screen with no
  recovery short of the person thinking to reload manually. The root render is now wrapped in an
  `ErrorBoundary` class component (right before the final `ReactDOM.createRoot(...).render(...)` call) that
  shows a "Something went wrong — Reload" screen instead. It also calls `reportClientError` ->
  `log_client_error` (the admin Errors tab); no third-party tracker (Sentry etc.) is wired up. The screen is
  inline-styled with FIXED dark colours, so it is readable in both themes and needs no `<style>{CSS}</style>`.
  Recorded crash run 2026-11-03: see "Verifying the shared Passport" (`fixture=crash`).

### Failures are shown, never an empty state; form field errors

- **Read-failure rule: a failed read is `LoadError` (with Retry), never the empty state.** supabase-js resolves with
  `{ error }` instead of throwing, so loaders wrap each read in `must(await sb...)` (throws into the loader's catch)
  and use `soft()` only for secondary lookups the screen can do without. Home, GoalCard, Feed, Discover, Messages
  (list and thread), Passport, PostsGrid, Events, Scout history, Settings privacy and verification status follow it.
  **Register every new loader in `tests/test_read_failures_shown.cjs`**: its AST checks fail when a loader can show
  "nothing here yet" after an error.
- **`signupFieldErrors({...})`** returns `{ field: i18nKey }` for every reason sign-up / sign-in cannot be submitted
  (including the under-18 refusal, shown under the date of birth); `Auth` derives `ok`, the messages and `submit()`'s
  refusal from it. **`profileFieldErrors(form, isPlayer, now)`** does the same for `ProfileEditor` (name; Player-only
  height 100-250 cm, weight 30-250 kg, GPA 0-5, graduation year 1950..this year+8; Coach team). Messages sit under
  their field with `aria-invalid`/`aria-describedby`, in `C.limeText` (the amber failed 4.5:1 on the light sheet).
  Suites: `test_signup_field_errors.cjs`, `test_profile_field_errors.cjs`. Browser runs 2026-11-03 (t7, t8) passed.

### Target clubs/coaches and outreach drafts (`Targets`, `outreach_targets`, migration 165)

An athlete keeps a list of the clubs, schools and coaches they are pursuing and writes a draft email to each one. The
list dates from migration 072; AVA job 184 (2026-11-06) added the field errors, the explicit draft save, the delete
warning, migration 165 and the preview tool below.

- **Where:** the Plan page (`?page=plan`), row "Schools & clubs" (`Collapsible`, anchor `#gz-schools`), drawn by
  `Targets` in `golsz-app.html`. Gated by `FEATURE_MIN_PLAN.targets = "starter"` (Basic and up; Free sees
  `FeatureLock`). Rows are written for `actingFor || uid`, and every update and delete also filters
  `.eq("user_id", ...)`. Scout can save an email it drafted onto a chosen target too (`saveDraftedEmail`: replacing
  a draft, or a draft it cannot see because the list did not load, takes a second tap).
- **Table `outreach_targets`** (migration 072; 077 added `fit_reasoning` and the status set; 079 `last_reminded_at`):
  `id`, `user_id` -> `profiles(id)` on delete cascade, `name` (not null), `contact_name`, `contact_email`, `status`
  (`researching | preparing | contacted | responded | follow_up | opportunity`, default `researching`), `notes`,
  `draft_email`, `fit_reasoning`, `created_at`, `updated_at`, `last_reminded_at`; index `(user_id, status)`. The draft
  is a column on the target's own row (one draft per target), so deleting a target deletes its draft. RLS: four
  policies, all `user_id = auth.uid() or is_parent_of(user_id)`; no admin read policy (the Analytics tab only gets
  counts, from migration 073's `admin_analytics_counts()`). `api/target-followup-reminders.js`
  (daily cron) pushes a reminder for a target whose `updated_at` is older than `TARGET_REMINDER_DAYS` (default 7)
  and stamps `last_reminded_at`.
- **`TARGET_LIMITS` and migration 165 are a pair.** `TARGET_LIMITS = { name: 120, contact_name: 120, contact_email:
  200, notes: 2000, fit_reasoning: 2000, draft_email: 10000 }` (above `ProfileEditor`) is what the form enforces;
  migration 165 repeats each cap as a NOT VALID check `outreach_targets_<column>_len` (new and changed rows only),
  adds `outreach_targets_name_not_blank`, and a `BEFORE UPDATE` trigger `outreach_targets_touch_updated_at` that
  moves `updated_at` only when something other than `updated_at`/`last_reminded_at` changed, so the reminder's own
  stamp does not reset Home's follow-up count. `tests/test_migration_165.cjs` diffs every cap against
  `TARGET_LIMITS`: change a cap in both, through a new migration. **165 is NOT YET APPLIED (2026-11-06)** and
  `supabase-schema.sql` says so; its header has the pre-run check, the post-run check and the rollback SQL. The app
  does not depend on it. Until it runs, the caps exist only in the client (a direct REST call can store more), and
  `updated_at` is whatever the writer sends (the app sends the current time on every update).
- **Rules** (pure, above `ProfileEditor`; `tests/test_outreach_targets.cjs` runs them, and the real handlers, from
  the source): `targetFieldErrors(draft)` returns `{ field: i18nKey }` (name required, any field over its cap, a
  filled contact email that is not name@domain.tld), shown under the field with `aria-invalid`/`aria-describedby` in
  `C.limeText`; `targetHasDraft(row)`; `targetDeleteCopy(row, t)` (armed word, draft warning, screen-reader label);
  `targetDeleteTap(armedId, armedAt, id, tappedAt)` returns `arm`, `wait` or `delete`; `TARGET_DELETE_ARM_MS = 6000`,
  `TARGET_DELETE_DOUBLE_TAP_MS = 500`.
- **Save rules.** Add: `addingRef` stops a double tap inserting twice; the form closes only once the insert succeeds.
  Edit (tap the name): the form stays open, with what was typed, until the update succeeds (`saveEdit`).
  `updateTarget` changes the screen first; if the write is refused it rolls back only the fields it wrote and
  returns false. Failure lines are `role=alert` and sit outside the Add form, so they show with it closed.
  `TargetTextArea` (fit reasoning, notes, draft email) saves on blur; the draft also has a **Save draft** button and
  a status line (Unsaved changes / Saving… / Saved / Not saved, try again), stops at its cap (`maxLength`), shows a
  counter from 90% of it and a "To: <contact_email>" hint. A box that closes while its save is still on the way
  (chevron, another row, the section) hands the text that is not stored to `TARGET_UNSAVED_TEXT`, a module-level Map
  (it survives a tab switch, not a reload): the card, and the closed section's `note`, name the target, and the box
  reopens with that text and "Not saved, try again".
- **Delete rules: two taps.** Tap 1 arms the row: the X becomes "Delete?", the status select and chevron step aside
  (`display:none`, so the button keeps keyboard focus), and when the target holds a draft a visible `role=alert` line
  says "Delete this and its draft email? Tap again to confirm." Tap 2 on the same row, at least 500 ms later (by the
  click's own `timeStamp`), deletes: `tapDelete` is `removeTarget`'s only caller. The row disarms after 6 s or when
  another row is armed. The row leaves the list at once; a refused delete puts it back in its place with "Couldn't
  delete this. It's still on your list. Try again."
- **Preview tool `tools/preview-targets.cjs`** (`node tools/preview-targets.cjs <port>`, then
  `/golsz-app.html?page=plan`): the Plan page signed in as a stand-in athlete on plan `pro`, with Supabase replaced
  by a store held in the server process (rows survive a reload, not a restart). The file on disk is never written
  and nothing reaches the real project (`tests/test_preview_targets.cjs` pins both). Fixture rows (`reset=seed`, also
  the start): Northfield College Soccer (Coach Rivera, rivera@example.edu, Contacted, holds a draft), Lakeside FC
  (Researching, fit reasoning), Metro United Academy (Dana Lopez, Follow up). Options: `reset=1` (empty list),
  `fail=select|insert|update|delete` (that call answers HTTP 500), `open=schools`, `theme=`, `lang=`, and `drive=`,
  which acts like a person: `add`, `adddouble`, `editbad`, `editgood`, `expand`, `draft`, `bigdraft`, `draftclose`,
  `draftreopen`, `draftsection`, `arm`, `armplain`, `armother`, `armwait`, `delete`, `deletedouble`, `look` (a plain
  reload); the tool's header says what each does. When a drive is done the page title ends `[drive done; rows:
  <name> <<email>> {<armed word>} | ...; draft: "<text>" (<status>); alerts: ...]`, the server prints `page <query>`
  and then each write as `outreach_targets <op> id=<id> fields=<names>`, and `GET /__store` returns the rows. **Use
  one server per width and theme for a flow that changes the store:** the browser tool loads every page at every
  `--widths` value, so with two widths each drive runs twice against one store:
  `"$AVA_BROWSER" --serve "node tools/preview-targets.cjs 8766 > node_modules/.cache/run.log 2>&1" --port 8766
  --widths 390 "/golsz-app.html?page=plan&theme=dark&reset=seed&drive=add" "/golsz-app.html?page=plan&theme=dark&drive=editgood" ...`
- **Recorded runs.** 2026-11-06 (job 184 t7, run four times, each time on fresh servers, with the same results), 390
  and 1280 px, dark and light, one server each, 8 page loads in order: add, editgood, look, draft, expand, arm, delete,
  look. In all four the added row and its edited email came back after a reload, the saved draft came back in its
  box after a reload, the first tap showed "Delete?" and the draft warning and wrote nothing, the second tap deleted
  that row only, and it stayed gone after a reload. No sideways scroll at 390 px, no console errors. Earlier runs
  with the same tool (t4-t6, same day) covered the field errors (`editbad`), `fail=update` (edit and draft),
  `fail=delete`, `adddouble`, `bigdraft`, a box closing mid-save
  (`draftclose`, `draftreopen`, `draftsection`), `armother`, `armwait` and `deletedouble`; AI_HANDOFF.md of that day
  (git history) has their details. t7 also ran, at both widths and themes, `fail=select` (no rows, "Couldn't load
  this. Check your connection and try again." with Retry, but the section's summary line above it still read "No
  schools or clubs yet", see below) and `fail=insert&drive=add` (nothing added, the form stays open with the typed
  name, "Couldn't add that. Try again.").
- **UNVERIFIED:** the real database: RLS, the PostgREST answers, and migration 165's caps and trigger (not applied;
  the preview's store knows none of them); a real phone; a screen reader reading the warning and status lines; any
  run in fr/es/el (the keys exist in all four languages, the suite checks that); Scout's `saveDraftedEmail` in a
  browser. Known and older than job 184: the section's summary line (`rosterSummary(t, items)`) says "No schools or
  clubs yet" when the read failed (seen under `fail=select`, above the load error) and, by the code, while the list
  is still loading, which breaks the read-failure rule; the row's expand chevron has no `aria-label` or
  `aria-expanded`; in the light theme the shared `LoadError` (every failed read in the app) draws its message in
  `--warn-text` and Retry in `--lime`, both #B58A1A, measured 3.17:1 on the card (under 4.5:1; `--lime-text` clears
  it). By design, text kept in `TARGET_UNSAVED_TEXT` is lost on a reload.

### `PostsGrid` — Instagram-style posts grid on the Passport

- Same `viewUserId` convention as `Highlights` right above it in `golsz-app.html` (`null` = own profile) —
  shown on both your own Passport and anyone else's. Fetches that person's own `posts` rows (already
  public-read via `posts_read`, no new RLS) and lays them out as a 3-column square grid.
- Image posts show the photo (`image_url`); text-only or `clip` (video-link) posts show a clean truncated-
  text tile instead of a blank square, so the grid never has empty-looking cells. Tapping any tile opens the
  full post (headline/body/image/likes/timestamp) in a bottom-sheet, same modal chrome as `ProfileEditor`.
- No new database objects — this only reads a table that was already fully public-read for Feed.

### Profile photo upload (migration 029)

- Same shape as post-images (migrations 016/017): its own Storage bucket (`avatars`, public read, owner-only
  write — `(storage.foldername(name))[1] = auth.uid()::text`), size/type limits baked into the bucket from
  the start (8MB, common image MIME types) instead of a follow-up hardening migration.
  `profiles.avatar_url` holds the public URL; `Passport`'s `pickAvatar()` (`golsz-app.html`) uploads via the
  exact same validate-then-upload-as-`ArrayBuffer` pattern Feed's post-image compose already uses (raw
  `File` uploads can arrive empty on some mobile browsers).
- `avatar_url` is on `public_profile_names` (same reasoning as `occupation`/`verified_tier`) so viewing
  someone *else's* Passport shows their photo too, not just your own. It's a normal self-editable profile
  field — not in `protect_profile_columns()`'s protected set, same bucket as `full_name`.
- Upload affordance (small camera-icon button overlaid on the initials/photo box, plus a short "use a sports
  photo, not a casual selfie" tip) only shows on your own Passport, never `viewingOther`.
- **Removable back to initials** — `removeAvatar()` (`golsz-app.html`, right after `pickAvatar()`) just sets
  `avatar_url` back to `null`; the Passport avatar box already falls back to showing initials whenever
  `avatarUrl` is falsy, so no separate "no photo" UI state needed. Shown as a small amber X button (top-right
  of the avatar box, opposite the lime camera button) only when a photo is actually set. Doesn't delete the
  file out of the `avatars` bucket — harmless, since it's keyed under that user's own folder and never
  linked from anywhere once the column is cleared, and a future re-upload always writes a fresh
  timestamped filename regardless. No migration needed — `avatar_url` was already nullable.

### Verified badge available for every occupation, including Player

- The verified-tier system (migration 025) was originally scoped to non-Player occupations only (Coach/
  Scout/Agent/Physio/Other) — the idea being that only those accounts make a professional claim worth
  verifying, while a Player is just an athlete describing themselves. The Admin Panel's Users tab tier
  buttons, and the checkmark badge next to a name on the Passport (`golsz-app.html`, both previously gated
  on `p.occupation !== "Player"`), have both been unlocked for every user regardless of occupation.
- `setUserVerifiedTier(id, tier)` already only ever updated `profiles.verified_tier` — it never touched
  `plan` (the paid subscription tier), so "verify someone without changing their payment plan" was already
  true architecturally; the actual gap was that the button (and the badge it controls) were invisible for
  Player accounts, not that verifying someone had a plan side effect.
- The Users-tab list now shows a small "✓ Pro/Elite" pill for verified Player accounts (next to their name),
  separate from the existing occupation+verification pill shown for non-Players — so an admin can see
  verification status for everyone at a glance, not just recruiters/scouts/agents.
- The "unverified" warning banner shown to viewers of an unverified profile (`passport_unverified_warning`,
  still gated to non-Player occupations) was deliberately left alone — that's a distinct concern (warning
  a viewer that an occupation *claim* like "I'm a licensed agent" hasn't been verified), not the verified
  badge itself, and doesn't read sensibly for a Player ("this account says it's a Player" isn't a claim
  needing verification the same way).

### Admin Panel "Analytics" tab (migration 028)

- Replaced the old standalone "Events" tab — event management (create/block/delete) didn't go away, it moved
  into a collapsed "▾ Manage events" sub-view within Analytics (`showEventsManager` state in `AdminPanel`),
  reusing the exact same `loadEvents`/`createEvent`/`deleteEvent`/`setEventBlocked` logic unchanged.
- `loadAnalytics()` in `AdminPanel` fetches `profiles`/`posts`/`follows`/`athletes` directly (all already
  admin-or-public readable — `profiles_admin_read`, `posts_read`, `follows_read`, `athletes_read` all bypass
  for `is_admin()`) and aggregates signups/posts-per-day (last 14 days), plan/occupation/verified-tier/sport/
  gender mix, total follows, a top-5-most-followed leaderboard, and a top-5-countries leaderboard **in JS**
  against a capped row set (`.limit(2000)` per table) — fine at today's scale, but would need real SQL
  aggregation (views, not client-side reduction) if the user base grows a lot. This is a known, deliberate
  scaling ceiling, not an oversight. Sport/gender/country all live on `athletes` (set by any occupation, not
  just Player — see `ProfileEditor`), not `profiles`. `country` is free text (a `<datalist>` only suggests
  values, doesn't restrict), so unlike sport/gender it's tallied as a top-5 leaderboard rather than a small
  fixed set of categories.
- **`messages` and `scout_history` are never read row-by-row for this** — both hold real private content (DM
  text, AI Scout conversations) and have no admin-read policy (`messages_read` is sender/recipient-only;
  `scout_history` has no admin policy at all). Instead, `admin_analytics_counts()` (`security definer`,
  `is_admin()`-gated, same pattern as every other admin RPC in this schema) returns only pre-aggregated
  numbers — total/7-day message counts, Scout conversation/user counts, push subscriber count — never a raw
  row or any message/conversation content.
- `Bars` and `BreakdownBar` (both in `golsz-app.html`, right above `AdminPanel`) are the only "charting" —
  plain `<div>`s sized by percentage, no charting library, consistent with this project's zero-extra-
  dependency client (same spirit as the hand-rolled `svg()` icon helper).

### Security audit — `public_profile_names` privacy leak + `api/moderate.js` filter injection (migration 038)

- **Real, live, confirmed-via-curl finding, now fixed:** `public_profile_names` (the view every cross-user
  name lookup in the app uses — Feed authors, Discover, Messages, Passport, follower lists) was a plain
  `select id, full_name, occupation, verified_tier, avatar_url from profiles` with no `where` clause, granted
  to `anon`. Postgres views run as their owner by default (no `security_invoker`), which bypasses the
  underlying table's RLS entirely — so unlike every other read path in this app (`profiles_read`,
  `athletes_read`, Discover), this view was never subject to `is_restricted_minor()`'s gating. Combined with
  the `anon` grant, **any completely unauthenticated request could read every real user's full name,
  occupation, verification tier, and avatar photo URL — including a restricted minor**, whose whole point is
  to be invisible outside their own session and their linked parent's. Confirmed live: a plain curl with the
  public anon key against the base `profiles` table correctly returned `[]`, but the same curl against
  `public_profile_names` returned every row with real names attached. Fixed by adding the exact
  `not is_restricted_minor(id) or id = auth.uid() or is_parent_of(id) or is_admin()` shape already used
  elsewhere in this schema to the view itself, and dropping the `anon` grant entirely (every real call site in
  `golsz-app.html` only ever queries this view from inside the authenticated app — no logged-out screen needs
  it; `api/send-push.js`'s usage is via the service-role key and is unaffected either way).
- **Real finding, now fixed:** `api/moderate.js`'s `body.recipientId` (client-supplied — this endpoint is a
  plain HTTP route reachable by anyone signed in, not only through the app's own UI) was interpolated
  unchecked into a PostgREST filter string inside `getProfileContext()`, the same filter-injection shape
  already identified and closed with a `UUID_RE` check in `api/stripe-webhook.js` and
  `api/admin-user-action.js` — but that treatment was never applied here. A crafted `recipientId` could widen
  or reroute that filter to resolve a *different* profile's minor/verified status than the one actually
  intended, undermining the minor-safety rule this whole endpoint exists to enforce. Fixed with the same
  `UUID_RE` check used in the other two files.
- Also reviewed and confirmed still solid (no changes needed): all 15 tables have RLS enabled (the naive
  `grep` for `enable row level security` under-counts due to this file's multi-space alignment — re-verified
  with a whitespace-tolerant regex); `protect_profile_columns()`/`protect_event_columns()` triggers (migration
  023) still correctly block self-privilege-escalation via `profiles_self`'s broad self-UPDATE policy;
  `increment_scout_usage`/`increment_moderation_usage` are both `service_role`-only (revoked from
  `authenticated`), so neither can be called directly by a client to grief another user's daily count;
  `message_requests`/`can_message`/`ensure_message_request`/`respond_to_message_request` (migration 037) all
  correctly scope to `auth.uid()`, never trusting a client-supplied identity; the Stripe webhook's signature
  verification is timing-safe and replay-guarded; `npm audit` reports zero dependency vulnerabilities.
- **Flagged, not fixed — a judgment call, not an oversight:** `log_client_error` is granted to both `anon` and
  `authenticated` with no rate limit at all, unlike every other metered endpoint in this app. This was a
  deliberate, already-documented tradeoff (crashes can happen pre-login, so anon needs to be able to log them;
  low abuse risk at pre-launch scale) rather than a bug — but it does mean a scripted flood could fill
  `error_log` and bury real errors under noise in the Admin Panel's Errors tab. Worth adding a coarse rate
  limit (per-IP or similar) before or shortly after real public launch, once there's actual traffic to weigh
  the cost against.

### Scout AI routing + "AI Model Usage"/cost analytics (migrations 039-043)

- `api/scout.js` classifies every Scout message (cheap Haiku call, taxonomy in `CLASSIFIER_SYSTEM`) and routes
  low-stakes, no-tool-needed intents (`simple_knowledge`, `player_comparison`, `agent_workflow`,
  `profile_assist`, `off_topic`) to a real Haiku reply instead of Sonnet; everything else (`career_advice`,
  `scouting_analysis`, `web_lookup`, `db_lookup`, low confidence, or a classifier failure/timeout) falls
  through to the original Sonnet + tool-loop path unchanged. Classification is capped at a 3.5s timeout
  (`withTimeout`) so a stuck classifier call can never block the real answer — it just falls through to Sonnet.
  If Haiku unexpectedly wants a tool despite being routed there, that response is discarded and the request
  escalates to Sonnet rather than returning a broken `tool_use` response with no tool-handling behind it.
- `scout_routing_log` records which model actually answered each real reply (`haiku`/`sonnet`/`database` —
  the last one is a placeholder that stays at 0 until DB-first club/coach/opportunity search, still unbuilt,
  replaces some of Sonnet's tool-use calls with a direct query and no LLM at all), plus the classifier's
  intent/confidence. **Deliberately never stores the question or answer text** — same "never expose real
  conversation content" boundary as `scout_history`/`messages` — so it's safe to read in aggregate. The only
  read path is `admin_scout_model_mix()` (`security definer`, `is_admin()`-gated, same pattern as
  `admin_analytics_counts()`), which the Admin Panel's Analytics tab uses for a new "AI Model Usage"
  `BreakdownBar` card (haiku/sonnet/database as a percentage of total real replies).
- The Haiku path deliberately still declares the same `tools` (`web_search` + `search_golsz_players`) even
  though those low-stakes intents shouldn't need them — dropping tools shrank the cacheable system-prompt
  block below Haiku 4.5's 4,096-token cache minimum (confirmed against real production traffic: every Haiku
  call was silently paying full input price with zero cache benefit until this was added back).
- Migration 040 extends `scout_routing_log` with real per-reply token counts and `estimated_cost_usd`,
  computed server-side in `api/scout.js` (`estimateCost()`) from Anthropic's own `usage` numbers using the
  same pricing math verified against real production traffic this session (per-1M input/output rates, cache
  reads at ~10% of input price, cache writes at ~1.25x). This is an estimate for planning/budgeting, not a
  bill — Anthropic's own invoice is always the source of truth. `admin_scout_cost_summary()` (same
  `security definer`/`is_admin()` pattern) aggregates this calendar month's total cost, average cost per
  message, and message count, shown on the Analytics tab's "AI Model Usage" card alongside the haiku/sonnet/
  database breakdown.
- Migration 041 makes the `database` bucket real: `scout_faq` holds pre-written answers to common athlete
  questions (seeded via migration 042, ~106 entries from a general + per-sport recruiting/development FAQ).
  Matching is **not** the trigram (`pg_trgm`/`match_scout_faq()`) approach 041 originally shipped with — real
  requirement was matching by meaning ("even if they don't write the question exactly the same... but it is
  the same context"), which plain text similarity can't do (a paraphrase like "how does a player get scouted
  onto an academy team" shares almost no trigrams with a stored "What is MLS NEXT?" despite meaning the same
  thing). Superseded same day: the classifier call `api/scout.js` already makes on every message
  (`classifyIntent()`) is handed the full FAQ id/question list (`getFaqList()`, cached in memory per language,
  5-minute TTL) via `buildClassifierSystem()`, and asked to return a `faq_id` if the message means the same
  thing as a listed question — genuine language understanding, not string matching, and it costs only the
  extra (cached) prompt tokens on a call that was happening anyway, not a second API call. A match returns the
  stored answer directly, logged as `answered_by='database'` with `estimated_cost_usd: 0`. The classifier is
  told explicitly to prefer `null` over guessing — a missed match just costs a normal answer; a wrong match
  serves the wrong information as if it were the real answer. `match_scout_faq()`/the trigram index from 041
  are left in place (harmless) but are no longer called by the app. `lang` still scopes the FAQ list fetched
  per request to the athlete's own language.
- Migration 043 adds `scout_faq_misses` and the Analytics tab's 4th sub-nav pill, "Common Questions" — real
  questions Scout couldn't match to `scout_faq`, so the FAQ list can grow from actual gaps over the next 1-6
  months instead of guessing (more real matches = more `database`-bucket traffic = lower monthly AI cost).
  **A deliberate, narrow exception** to this app's otherwise-consistent rule that admins never see real
  Scout/DM conversation content (`scout_history`/`messages` have no admin-read policy;
  `scout_routing_log` stores routing metadata only, never question/answer text — see migration 038's privacy
  audit): `logFaqMiss()` in `api/scout.js` only writes a row when a message did NOT match any FAQ (`faq_id`
  was null) AND its intent is one that could plausibly become a static FAQ answer
  (`simple_knowledge`/`career_advice`/`scouting_analysis`/`player_comparison` — never `off_topic`,
  `profile_assist`, `agent_workflow`, or `db_lookup`, which are personal, action-oriented, or not
  FAQ-shaped). No `user_id` or any identifying column is stored at all, and the question is truncated to 500
  characters. The Admin Panel reads it directly (`sb.from("scout_faq_misses")`), same pattern as `error_log`.

### AI Scout architecture — Phase 2 MVP (migrations 049-051)

The user handed over a 28-item "Master Intelligence & Multi-Model Protocol" spec: a persistent,
model-agnostic Athlete Context as real memory, an AI Manager/router, named specialists sharing one Scout
persona, and provider-swappable models. The spec's own instruction was to audit what exists first and
propose the smallest change before writing code — that audit + the approved MVP plan live at
`~/.claude/plans/rosy-doodling-toast.md` (kept for reference; not part of the repo).
Six pieces shipped, all additive, no existing behavior removed:

- **Bounded conversation context (migration 049, `scout_conversation_summaries`)**: `Scout()`'s `send()`
  used to resend the *entire* transcript to `/api/scout.js` on every turn, growing unbounded within a
  conversation — directly against the spec's "don't repeatedly send enormous conversation histories." Now
  it sends only the last `RECENT_TURNS` (6) messages plus a running summary string embedded in the same
  `PROFILE SO FAR: ...` prefix trick the last message already used for hard facts. The summary itself costs
  no extra model call — `classifyIntent()`'s existing per-turn Haiku call (already firing regardless) now
  also returns `summary_so_far` in its structured output, folding in the prior summary (read from the
  message text it already parses) plus the new turn. Persisted server-side only via
  `persistScoutSummary()` (service-role, upsert on `conversation_id`); the client holds its own copy in
  `summary` state, refreshed from `data.scout_summary` on every reply and re-hydrated on mount/history-load
  from the table. RLS: owner-scoped `SELECT` only — nothing but `api/scout.js`'s service-role key writes it.
- **Structured Athlete Context (migration 050, `athletes.scout_context` jsonb)**: holds the "softer"
  qualification facts the spec's Athlete Context describes that had no column before — `dream_outcome`,
  `target_level`, `target_country`, `timeline`, `perceived_strengths`, `perceived_weaknesses`, `main_gap`,
  `urgency`, `confidence`, `professional_interest`, `college_interest`, `trial_interest` — plus an `ai_meta`
  sub-object (below). Existing Passport columns (`sport`, `position`, `club_name`, etc.) are untouched; this
  is purely additive. Each field is `{value, source: 'athlete_stated'|'ai_inferred', confidence, updated_at}`
  — **never `'verified'`**, which is reserved for a real future verification pathway the model can't
  self-assign. `SYSTEM_PROMPT`'s JSON contract gained a second output key, `scout_context_updates` (alongside
  the existing `profile_updates`), extracted by `extractScoutContextUpdates()` and written via
  `merge_scout_context(p_user, p_updates)` — a `security definer` RPC granted only to `service_role` (same
  revoke-from-anon/authenticated pattern as `increment_scout_usage`) that does `scout_context = scout_context
  || p_updates`, so a partial update never clobbers fields it didn't touch. The client keeps its own
  flattened `{field: value}` mirror in `scoutContext` state (seeded on mount from the same column, updated
  from each reply's `scout_context_updates`) and includes it in the prompt as `SCOUT CONTEXT SO FAR: {...}`
  — this is what gives the classifier something real to judge "missing information" against below.
- **AI Manager fields (migration 051, `scout_routing_log.provider`/`.specialist`)**: `classifyIntent()`'s
  output grew two more fields — `missing_information` (up to 3 `scout_context` field names worth asking
  about next, validated against the same allowlist `persistScoutContext()` uses) and `recommended_specialist`
  (`college`/`pro_pathway`/`development`/`eligibility`, or `null` for the default Scout persona). Both are
  written into `scout_context.ai_meta` via `persistAiMeta()` — deliberately a **full replace** of that one
  key (not an accumulating merge like the fact fields above), since it's a live per-turn routing snapshot,
  not a fact that should persist once stale. `scout_routing_log` gained matching `provider` (hardcoded
  `"anthropic"` for now — see the model registry below) and `specialist` columns, both nullable/additive.
- **Named specialists (`SPECIALIST_FRAMING`, `buildSystemPrompt()`)**: rather than duplicating
  `SYSTEM_PROMPT` per specialist (a real maintenance/safety-drift risk — every rule, the JSON contract, and
  the occupation-branching logic would need to stay in sync across copies), `buildSystemPrompt(basePrompt,
  specialist)` layers ONE extra paragraph into the existing prompt via a string anchor
  (`"Everything in PROFILE SO FAR is already known"`), selected by `recommendedSpecialist` from the
  classifier. Falls back to the unmodified generalist prompt for `null`/unrecognized specialists. The
  hand-off is just: one natural acknowledgment clause on the first reply after a switch, never a "Connecting
  you to..." announcement, and never re-asking anything already in `profile`/`scoutContext`.
- **Provider-agnostic model registry (`MODEL_REGISTRY`, `callAnthropic()`)**: `api/scout.js` now has one
  `MODEL_REGISTRY = { FAST_CHAT: {...}, DEEP_SCOUT: {...} }` object instead of a standalone `HAIKU_MODEL`
  constant and an inline `process.env.SCOUT_MODEL || "claude-sonnet-5"` repeated at every call site.
  Anthropic-only in this pass (deliberately — the spec's own sequencing calls for a benchmark before picking
  a second real provider, not guessing) but every model reference in the file now reads
  `MODEL_REGISTRY.FAST_CHAT.model` / `.DEEP_SCOUT.model`, so swapping which model answers a role is a one-line
  registry edit, not a hunt through the file. `callAnthropic(apiKey, {model, system, messages, tools,
  thinking, maxTokens, stopSequences})` also consolidates what used to be three near-identical raw `fetch`
  blocks (the classifier call, the Haiku reply, the final forced no-tools Sonnet reply) into one helper — the
  Sonnet tool-loop still calls it directly per turn rather than through a higher-level abstraction, since it
  needs to inspect `stop_reason`/push new turns between calls, which a generic "messages in, reply out"
  signature can't express.
- **Explicitly deferred** (see the plan file): a second live model provider, the full Dream→Current
  Position→Gap→Pathway→Action discovery state machine, Media/Film AI (needs real video-content
  understanding, not just link storage), the formal 50-100-scenario model benchmark, and per-athlete cost
  tables. None of these were needed to prove out "one Scout, real memory, real routing, provider-swappable."

### Multi-Model AI Scout & Cost-Control System (migrations 052-056)

A second, much larger spec followed the Phase 2 MVP above: provider-agnostic cost tiers, deterministic
complexity scoring, per-plan tier caps, atomic daily-limit enforcement, a generic response cache,
database-first event search, rate limiting/idempotency, emergency kill switches, and an admin cost/margin
dashboard — written in generic TypeScript/Next.js SaaS vocabulary (`PLAN_MODEL_ACCESS`, `AiProviderAdapter`,
`ai_daily_usage`, a Jest-style test list) that doesn't match this repo's real stack (single-file JSX,
Babel, no TypeScript, no test framework). The JSX is no longer compiled in the browser: tools/precompile.cjs
compiles it once into js/app.js, which is COMMITTED. (From 2026-10-21 to 2026-11-14 Vercel also ran `split`,
`compile` and `strip` at deploy time; since AVA job 216 it serves the committed files as they are, see THE
DEPLOY GATE.) After editing the JSX in golsz-app.jsx you must run `npm run compile`, and
test_compiled_artifact.cjs fails the gate if you forget. The plan translating the spec onto the
real stack lives at `~/.claude/plans/rosy-doodling-toast.md` (overwritten from the
Phase 2 plan above — not part of the repo). Extends the Phase 2 MVP's real infrastructure rather than
building a parallel `ai_*` schema next to it.

- **`scout_model_config` (migration 052)**: provider/model/tier/pricing as an admin-editable table instead
  of hardcoded constants — `api/scout.js` reads it (service-role, 5-minute in-memory cache) to pick which
  model answers a tier and to estimate cost before calling it, falling back to hardcoded
  `ANTHROPIC_DEFAULTS` if a tier has no enabled row. Seeded with the real Haiku/Sonnet rows (economy/standard
  → Haiku, advanced/premium → Sonnet) plus Gemini/Grok/OpenAI rows seeded `enabled: false` — real,
  ready-to-flip placeholders, not live: no API keys exist for those providers in this project, and turning
  one on for live traffic needs a benchmark pass first, same reasoning as the Phase 2 MVP's deferral.
  Admin-only reads/writes via `admin_get_model_config()`/`admin_update_model_config()`.
- **`scout_daily_usage` + atomic reservation (migration 053)**: fixes a real, previously-unfixed race in
  `increment_scout_usage()` (migration ~008) — that function inserted a `scout_history` marker row
  unconditionally, then counted same-day markers, with the actual limit check happening *after* the insert
  in `api/scout.js`; two concurrent requests near a plan's limit boundary could both pass. `reserve_scout_question(p_user, p_plan_limit)`
  does the increment-and-check as one atomic `insert ... on conflict ... do update`, row-locked by Postgres
  for its duration — no check-then-act window. `release_scout_question()` gives the slot back when a
  reservation succeeded but no real answer was produced (provider failure); `record_scout_usage_cost()` adds
  real token/cost numbers once a reply completes. `api/scout.js`'s `meter()` was split into `getProfileMeta()`
  (plan/admin/unlimited lookup only) + these three RPC callers.
- **Complexity scoring + 4-tier routing (`complexityScore()`, `selectModelTier()`)**: a deterministic 0-100
  score (text length, classifier intent, `needs_tool`, strategic/multi-year phrasing) maps to
  economy/standard/advanced/premium, layered on top of the existing, production-validated
  `shouldRouteToHaiku()` gate rather than replacing it — the score only picks which tier within whichever
  side of that gate a message already falls on. `PLAN_MODEL_ACCESS` (free→standard, starter/pro→advanced,
  elite→premium) then caps the result — the one genuinely new behavior: a Free-plan user's non-tool-requiring
  Sonnet-bound question (career_advice, scouting_analysis) now gets capped down to Haiku instead of reaching
  Sonnet. Tool-requiring questions (db_lookup/web_lookup) are never capped by plan — search correctness isn't
  a discretionary luxury. Verified against the spec's own worked examples (Elite simple question → economy;
  Elite 3-year-strategy question → premium; Pro/Starter complex question → advanced, never premium) in a
  one-off Node test harness (there is no test *framework*; permanent suites are plain .cjs files in tests/).
- **Cost budget gate (`budgetGate()`, `TARGET_COSTS`/`HARD_MAX_COST_PER_REQUEST`)**: downgrades (never
  upgrades) a tier if its own worst-case cost — using that tier's `max_output_tokens` as the ceiling —
  would exceed an env-overridable per-plan hard limit.
- **`AiProviderAdapter` (`anthropicAdapter`, `unconfiguredAdapter()`)**: one shared `{provider, generate()}`
  shape; the handler calls `adapterFor(provider).generate(...)` without ever branching on provider name.
  Gemini/xAI/OpenAI adapters are code-complete stubs that throw if ever reached — never invoked while their
  `scout_model_config` rows stay disabled.
- **Response cache (migration 054, `scout_response_cache`)**: a plain TTL'd cache of actual answers Scout
  has already produced, distinct from the curated `scout_faq` — only for `simple_knowledge` (the one intent
  that's non-personalized by definition), keyed by intent+text+lang+tier, and never written if the response
  carried `profile_updates`/`scout_context_updates`.
- **`search_events()` (migration 055)**: mirrors `search_players()` for the `events` table — a second
  database-first tool (`search_golsz_events`) so "trials near me" gets a real, verified GOLSZ listing instead
  of falling through to general web search or an invented one.
- **Rate limiting + idempotency**: in-memory, scoped to one warm serverless instance (`isRateLimited()`,
  `isDuplicateRequest()`) — an honest, documented limitation, not a distributed guarantee; the daily-limit
  atomicity above is the real guarantee, this is a best-effort second layer against a double-click/retry-storm
  landing on the same instance. The client mints one `requestId` per QUESTION and reuses it on Retry (sent
  with `retry: true`); the server checks the replay cache BEFORE the rate limiter, so a retry after a timeout
  is served the original answer instead of being charged twice. (2026-10-09 audit.)
- **Emergency switches**: `SCOUT_GLOBAL_ENABLED`/`SCOUT_PREMIUM_ENABLED`/`SCOUT_DAILY_SPEND_LIMIT_USD`/
  `SCOUT_MONTHLY_SPEND_LIMIT_USD` env vars, checked before any model call or DB write; a tripped switch
  returns the same graceful message an ordinary outage would.
- **Client "questions remaining" UI**: `Scout()`'s header shows `{remaining} QUESTIONS LEFT TODAY` once a
  `scout_usage` field arrives on any response (present on success and on a 402 limit-reached response);
  never shown for admin/unlimited accounts (server omits the field).
- **Admin dashboard (migration 056)**: extends the existing Analytics → "AI Model Usage" card —
  `admin_scout_cost_by_plan()`, `admin_scout_cache_stats()`, `admin_scout_top_cost_users()` (dollar figures +
  call counts only, never question content — same metadata-yes/content-no boundary as `scout_faq_misses`),
  `admin_scout_margin_summary()` (AI cost as % of that plan's monthly revenue, with a ⚠ badge past the
  spec's own thresholds: Starter/Pro >10%, Elite >15%).
- **Explicitly not done**: no TypeScript/Jest/build-step introduced (verification instead: `node --check`,
  a full-file Babel syntax check, and a one-off Node harness for the tier-selection logic); no live
  Gemini/Grok/OpenAI traffic (no API keys in this project, deferred pending a benchmark); `scout_routing_log`'s
  anonymity (no `user_id`, migration-038 privacy audit) is unchanged — per-user cost visibility lives only in
  `scout_daily_usage`, which carries `user_id` + dollar figures, never conversation content.

### Scout double-reply fix — `sendingRef` re-entrancy guard

- **Real bug, not a formatting issue:** users reported Scout sometimes answering with two replies back-to-back
  for one question. Root cause: `Scout.send()` in `golsz-app.html` only guarded re-entrancy with the `busy`
  React state, but `setBusy(true)` didn't happen until *after* `await moderateContent(...)` — a real network
  round-trip. A fast double-click/double-Enter within that window fired `send()` twice; both calls read
  `busy` as still `false` (React hadn't re-rendered yet) and both went on to hit Scout's API independently,
  producing two separate user bubbles and two separate assistant replies.
- Fixed with `sendingRef` (a plain `useRef(false)`, not state) checked and set to `true` synchronously at the
  very top of `send()`, before the moderation-check await — refs update immediately, not on the next render,
  so a second call arriving mid-request is blocked regardless of network timing. Reset in the outer `finally`.
- Verified with a mock harness reproducing the exact race (two `.click()` calls fired synchronously, a mocked
  network delay simulating the moderation-check round-trip): the pre-fix shape produced 2 API calls and 2
  duplicate user/assistant bubbles; the fixed shape produced exactly 1 of each.
- **Follow-up (separate bug, opposite symptom):** users then reported needing to press send *multiple times*
  before anything seemed to happen. Cause: `setBusy(true)` — which drives the send button's `disabled` state —
  still didn't run until after `moderateContent()`'s await resolved, same gap as above. A real first press
  left the button looking completely normal for the whole moderation round-trip, so it looked unresponsive
  and got pressed again (the re-entrancy guard silently swallowed those extra presses, but with no visible
  feedback either way). Fixed by moving `setBusy(true)` to fire immediately alongside `sendingRef.current =
  true`, before the moderation await — the two finally blocks were consolidated into one so `busy` resets
  correctly on every exit path, including a moderation block.

### `supabase-schema.sql`

**Read the warning at the top of this repo's README section above before touching this file** — it's a
reference/documentation concatenation of the migrations that actually ran (002, 004, 005) against the live
project, not a from-scratch bootstrap script. The real tables:

- `profiles` — root identity, 1:1 with `auth.users`. Real columns: `id, full_name, role, plan, dob,
  created_at, is_minor, pending_parent_email, is_admin, stripe_customer_id, is_banned, occupation`. **No
  `email` column** — look it up via `auth.users` inside a `security definer` function if you ever need it,
  same pattern as `request_parent_link()`. **`occupation`** (migration 020) is a separate, purpose-built
  `check`-constrained text column (`'Scout' | 'Agent' | 'Coach' | 'Physio' | 'Other'`) — deliberately not
  reusing the pre-existing `role` column, since this file's own header warning says `role`'s enum values were
  never confirmed live. Captured at signup (`handle_new_user()` reads it from `raw_user_meta_data`, same as
  `date_of_birth`/`parent_email`/`plan`), editable later via `ProfileEditor`, and shown on the Passport header
  for both your own profile and anyone else's — which is why it's also added to `public_profile_names` (the
  narrow view that exists so Feed/Discover/Passport can show someone else's name without a blanket public-read
  policy on `profiles` itself, which would also leak `dob`/`plan`/`is_admin`).
- `athletes` / `coaches` / `agents` — 1:1 extensions of `profiles`, keyed by `id` (equal to `profiles.id`,
  **not** a separate `profile_id` column).
- `clubs` — standalone orgs, no write policy (read-only to every client today).
- `parent_links(id, parent_id, athlete_id, relationship, approved_at, created_at)` — `approved_at` null
  means pending. `is_parent_of(child)` requires an approved row; `is_restricted_minor(user)` is the inverse
  (true when the user is a minor with no approved link) and gates `posts_write` / `athletes_read`.
- `scout_history(id, user_id, messages jsonb, created_at)` — `messages` is a small jsonb array
  (`[{role, content}]`) per row, not separate role/content columns.
- `posts` / `post_likes` / `events` — added in migration 002; Feed/Discover/Events' real data source.
- `post_reports` / `blocks` — added in migration 005; minimum-viable moderation (report + block + admin
  delete via `is_admin()`, no queue UI).
- **Admin moderation (migration 019, ban/delete moved to the real auth layer in migration 027)**:
  `profiles.is_banned` (gates `posts_write`/`athletes_read` the same shape as `is_restricted_minor`, and the
  client force-signs a banned user out — see `Root()`'s ban check in `golsz-app.html`) and `events.is_blocked`
  (hides an event from everyone but admins via `events_read`, without deleting it) are still the app-level
  flags. But ban/unban/delete from the Admin Panel now go through `api/admin-user-action.js` instead of a
  direct client-side `profiles` update or RPC call — that endpoint verifies the caller is really an admin
  (via their JWT + a `profiles.is_admin` lookup, using the service role key), then calls the **Supabase Admin
  API** to do the real thing: `ban` sets `ban_duration` on the `auth.users` row (Supabase has no literal
  "forever," so `"876000h"` — ~100 years — is the convention for "until an admin lifts it") in addition to
  `profiles.is_banned`, and `delete` calls `admin_delete_profile_data(p_target uuid)` (a `security definer`
  function, granted to `service_role` only — **not** `authenticated`, since unlike the RPC it replaces it has
  no `is_admin()` check of its own; the endpoint already did that check before ever calling it) to clean up
  `athletes`/`coaches`/`agents`/`parent_links`/`scout_history` (these don't cascade from `profiles`), then
  deletes the real `auth.users` row via the Admin API — which cascades to `profiles` and everything that
  already cascades from it (`posts`/`post_likes`/`post_reports`/`blocks`/`follows`/`messages`/
  `hidden_conversations`/`push_subscriptions`). A banned/deleted account's actual login credential is now
  really gone/locked, not just hidden from the app. One known residual gap: an already-active session's
  access token isn't force-invalidated, so a just-banned user could keep working until that token's natural
  expiry (short-lived, but not instant) — the ban still blocks any *new* session from that point on.
- **⚠️ RLS in this project is row-level, not column-level — don't assume "you can update your own row" also
  means "only the columns the UI exposes."** `profiles_self` (an undocumented base policy, see the file-level
  warning above) grants a broad self-row UPDATE on `profiles`, which — with no column-aware guard — would let
  any signed-in user set their own `plan` to `'pro'`/`'elite'` for free, or flip `is_admin`/`is_banned` on
  themselves, via the exact same client call shape Settings' legitimate "switch to Starter"
  (`profiles.update({ plan: "starter" })`) already uses. Found and closed in migration 023 via a
  `protect_profile_columns()` `BEFORE UPDATE` trigger (not RLS — RLS's `WITH CHECK` only sees the new row, not
  a column-by-column diff against the old one): `is_admin`/`is_banned`/`stripe_customer_id` are silently reset
  to their prior value, and `plan` may only ever self-change *to* `'starter'`, unless the caller is an
  existing admin, `service_role` (the Stripe webhook), or has no PostgREST role context at all (`auth.role()
  is null` — direct SQL, i.e. the Supabase SQL Editor, which is how the very first admin gets bootstrapped;
  see "flip your own `profiles.is_admin` to true once via SQL" below). The same shape applied to
  `events.is_blocked` (an event's own creator could otherwise un-block their own admin-blocked listing) —
  `protect_event_columns()`, same pattern. **If you add another admin-only or payment-derived column to a
  table a regular user can already UPDATE their own row of, add it to one of these triggers (or a new one) —
  don't assume the existing RLS policy already covers it.**
- **`increment_scout_usage(p_user uuid)` is server-only, not by RLS but by revoked grants** (migration 023) —
  it never checked that the caller *is* `p_user` (it's meant to only run inside `api/scout.js`, metering the
  real signed-in caller that function already verified via `getUserId()`), so any authenticated client could
  previously call it directly via `supabase.rpc()` with an arbitrary `p_user` and inflate a *different* user's
  daily count, locking them out of free-tier Scout early. `EXECUTE` is now revoked from `public`/`authenticated`
  and granted only to `service_role`, which is how `api/scout.js` always calls it — no behavior change for the
  real caller, just closes the direct-RPC path for everyone else.
- There is no `programs` table (an earlier iteration had one for an NCAA/NAIA/USPORTS school directory) —
  Scout's target-school suggestions come entirely from its live web-search tool call, not a seeded table.
- **`search_players()` (migration 022)**: `security definer` function backing Scout's `search_golsz_players`
  tool (see `api/scout.js` above) — filters by sport/position/country/grad_year/gender/recruiting_status,
  scoped to `occupation is null or occupation = 'Player'` and re-applying `is_restricted_minor()`/`is_banned()`
  by hand, since the service-role caller bypasses `athletes_read` RLS entirely. This is the only thing
  standing between Scout's search tool and surfacing someone Discover itself would never show.
- `handle_new_user()` reads `full_name` / `date_of_birth` / `parent_email` out of the signup JWT's
  `raw_user_meta_data` (populated by `Auth`'s `signUp({ options: { data: {...} } })`), computes `is_minor`
  from the DOB, and auto-creates a pending `parent_links` row if `parent_email` already has an account.
- **`profiles.is_verified` (migration 024, superseded by `verified_tier` in migration 025 — see below)**: the
  real problem this closed — `occupation` is entirely self-declared (anyone can pick Scout/Agent/Coach/Physio
  at signup, zero check), and it's shown as a trust-looking badge right next to the person's name on the
  Passport, which is exactly the setup for impersonating a recruiter to a minor. This didn't (and doesn't)
  verify anything by itself — an admin still does that manually (checks a coaching license, calls the
  claimed club/agency, etc.) — it just recorded the result and flipped the *default*: `golsz-app.html`'s
  Passport shows a distinct amber "UNVERIFIED {OCCUPATION}" badge plus a same-styled warning banner (never
  send money, involve a parent/guardian before meeting in person) for any non-Player occupation with no
  badge, instead of every occupation getting the same trusted-looking lime pill.
- **`profiles.verified_tier` (migration 025)**: replaces the plain `is_verified` boolean with a three-state
  column (`'none' | 'pro' | 'elite'`) so the Passport can show a *differently colored* check for Elite vs Pro
  (lime vs blue, see `C.elite`/`C.eliteBorder`) — deliberately **not** a self-service request workflow (an
  earlier draft of this migration built exactly that — a `verification_requests` table plus an admin
  approve/deny screen — but it was rewritten before ever being applied to the live database once the actual
  requirement turned out to be different; the drops at the top of
  `supabase-migration-025-verified-tier.sql` are defensive cleanup for that unused table, in case it was ever
  run). The real design has two independent ways `verified_tier` changes:
  1. **Automatic, on plan change**: `protect_profile_columns()` (migrations 023/024) now also syncs
     `verified_tier` to match `new.plan` — but *only* inside the `if new.plan is distinct from old.plan`
     branch, i.e. only when a write actually changes the plan value. Subscribing to Pro auto-grants the Pro
     check, Elite auto-grants the Elite check, and dropping to Starter (self-service cancel in Settings, an
     admin's manual plan change, or `api/stripe-webhook.js`'s `service_role` write on a real Stripe
     cancellation) auto-clears it. This one function body is the single place all three of those write paths
     go through, so none of them need to duplicate this logic.
  2. **Manual, admin override, independent of plan**: the Admin Panel's Users tab has three buttons per
     non-Player user (Unverified / Pro check / Elite check) that call
     `profiles.update({ verified_tier })` directly — this is the actual point of the feature. An admin can
     revoke a still-paying Pro/Elite account's check the moment they look "shady," without cancelling their
     subscription or touching `plan` at all (the update only ever writes `verified_tier`), and conversely can
     grant a badge to a Starter account as a courtesy with no payment involved. This survives indefinitely
     because rule 1 only fires on an actual plan *change* — a Stripe renewal writes the same plan value that
     was already there, so it can never silently overwrite an admin's manual revoke/grant.
  `verified_tier` is in `protect_profile_columns()`'s protected-column set for *non-admin, non-service-role*
  callers, same reasoning `is_admin`/`is_banned` are protected (a regular user could otherwise self-grant a
  check the same way plan/`is_admin` self-escalation was possible before migration 023). Also carried in
  `public_profile_names` (same reasoning as `occupation` in migration 020) so viewing someone *else's*
  profile shows their tier, not just your own.
- Any new table holding a minor's private data should gate access with the same
  `auth.uid() = owner_id OR is_parent_of(owner_id)` pattern `profiles`/`scout_history` already use.

### Database rules run in tests (`tests/_pg.cjs`, AVA job 250)

- **What it does.** `openDb()` boots PGlite (`@electric-sql/pglite`, Postgres 18 compiled to WebAssembly, pinned
  exactly as a devDependency; in memory, no server, no network, no secrets), loads
  `tests/fixtures/supabase-stand-in.sql`, then applies `supabase-schema.sql` one statement at a time, so its real
  policies, triggers and functions run. The stand-in holds what Supabase provides: the roles `anon`,
  `authenticated` and `service_role` (BYPASSRLS), Supabase's default grants, `auth.users`, `auth.uid()` /
  `auth.role()` / `auth.jwt()` reading `request.jwt.claims` (including `aal`), `storage.buckets` /
  `storage.objects` / `storage.foldername()`, pgcrypto in `extensions`, a no-op `net.http_post()` and the
  `supabase_realtime` publication. It also holds the base tables the schema assumes (profiles, athletes, coaches,
  agents, clubs, parent_links, scout_history, with the columns its header documents), their base policies
  (`profiles_self`, `athletes_rw`, `scout_history_read`/`_insert`, `parent_links_read`, `clubs_read`), the pre-004
  `is_parent_of()` and the `on_auth_user_created` trigger.
- **Use.** `const pg = await openDb()`; `pg.asUser(uid, (tx) => ..., { aal })`, `pg.asAnon(fn)`,
  `pg.asService(fn)` run `fn` in one transaction with `SET LOCAL ROLE` and the claims, as PostgREST does;
  `pg.query()` alone is the superuser with no token (`auth.role()` is null, like the SQL Editor);
  `createUser(pg, {...})` inserts into `auth.users` so the schema's `handle_new_user()` makes the profile.
  `openDb({ upTo: "live" })` holds back the statements of every section marked NOT YET APPLIED that holds SQL, and
  only those (165 and 168 today; 162 has none in this file; 167, applied 2026-12-02, sits between them and is
  applied), and `pg.applyPending()` then applies them, so a test can state what holds on the live database today
  and after the pending migrations. Boot plus load takes about 5 s.
- **Skips.** A statement that fails must be on `SKIPPED` in `tests/_pg.cjs` with its reason; any other failure
  throws with the file line and migration number. Today the list is one entry: `create extension pg_net` (PGlite
  has none; the stand-in's no-op replaces it). An entry that stops failing is reported as stale.
- **Found by running it (2026-11-18).** `supabase-schema.sql` altered `stripe_events` (135) without ever creating
  it; 127's `create table` is now in the file (section "127.1"). It also described, without carrying, the RLS and
  policies of `athlete_actions` (144) and `assessment_snapshots` (156), so the test database had both with RLS off;
  they are now copied verbatim from their migration files into those sections. And it never recorded migration 126
  (applied; 161's section says the live `protect_profile_columns()` hashed to 126's body), so it still ran 004's
  approval-blind `profiles_linked`: in the test database either side of a PENDING `parent_links` row read the
  other's whole profiles row, which production stopped in 126.2. Section "126.2" (before 135) now carries 126.2
  verbatim: `profiles_linked` needs `approved_at is not null` on both sides, and `pending_parent_link_names()` gives
  each side of a pending link the other's id, name and photo only. t6 then carried 126.5, 126.8, 126.11, 126.12,
  126.14 and 126.15 verbatim (section before 135) and 158's `protect_parent_link_columns()` body (section 158): without
  them the test database had reports and appeals deleted with their author (live: kept, author nulled), clubs readable
  by anon, and four SECURITY DEFINER functions production has that it lacked. Still not in the file: 126.1, 126.4,
  126.6, 126.9 and 126.10 (function bodies, `athletes_read`'s text, function volatility, plain indexes: nothing the
  coverage suite below compares, so it cannot flag them) and 126.16's ACL loop (the coverage suite's `SUPERSEDED`
  names its two effects). 126.7's `search_events()` is overtaken by 158.5, which the file carries.
  (Attempt 1 of job 250 t2 read the stale policy as a live gap and wrote a migration 166 that would have reopened
  the athlete side; it was withdrawn before merge. Before writing a fix for a gap found here, check the migration
  files: the schema file can be behind production.)
- **The schema file keeps up with the applied migrations: `tests/test_schema_file_covers_migrations.cjs` (job 250
  t6-r1-1).** Reads every applied `supabase-migration-*.sql` in order (never 162, 165, 168; 166 is withdrawn;
  never a file whose header says `*** DO NOT APPLY`, which is 151 alone: it drops the index below and would break the
  sync with 42P10, see `test_migration_hygiene.cjs`), works out what each leaves behind, and checks the test database
  (full mode) has it: (a) every function created
  SECURITY DEFINER or granted EXECUTE to anon/authenticated, with the same `prosecdef` and the last explicit grant or
  revoke for anon and authenticated; (b) every column referencing profiles(id)/auth.users(id), with the ON DELETE
  action the last migration gave it; (c) every policy on a table with a person column; (d) every unique index, by name
  and table (two today); (e) every column a migration creates or adds (485 today; the probe's profile guard reads every
  live profiles column). Later `drop function/table/policy/index`, `drop column` and `rename column` remove items while reading; what
  a static read cannot see (a DO block) is in `SUPERSEDED` with its migration. Then it runs the carried
  `sync_athlete_actions()` as an athlete, the way the app calls it (`sb.rpc("sync_athlete_actions")`, no arguments,
  after a `pathway_plan` save): three calls (insert, the same plan again, the step ticked) must each succeed, leave
  one row with `legacy_milestone_id` set and update it in place; and `athlete_actions_legacy_idx` must be unique on
  (user_id, legacy_milestone_id) with predicate `legacy_milestone_id IS NOT NULL`. It found, and the file now carries
  verbatim, each in a marked section: 115 (the two admin-gated
  knowledge-review functions, granted to authenticated), 133 (`moderation_queue.recipient_id`, on delete set null),
  155 (`sync_athlete_actions()`'s body; `test_action_mirror.cjs` now holds the copy equal to 155's instead of
  forbidding it), 144's three indexes (without `athlete_actions_legacy_idx` every sync call raised 42P10 in the test
  database: its ON CONFLICT names that partial index), 158.5's `search_events()` (revoked from anon) and 160.2
  (`athlete_outcomes` read/append policies, the `for all` one dropped). (e) found section 127.2 creating
  `ops_heartbeat (id, beat_at)` where 127 and `api/health-alert.js` use `(name, last_ok_at)`; 127's SQL is now carried
  (t6, 2026-11-19). Two entries in `SUPERSEDED` are a gap, not a later migration: 130 revoked
  `ensure_message_request`/`respond_to_message_request` from authenticated, but PUBLIC still holds EXECUTE in the
  test database until 126.16's ACL loop is carried. When a migration is applied, this suite is what fails until the
  schema file carries it, which makes it the guard behind the live probe's promise that only the 168 row FAILs on
  live (next section).
- **One athlete can't reach another's records: `tests/test_rls_athlete_isolation.cjs` (job 250 t2).** Runs in both
  modes (live, then all). Signed in as A and as anon: SELECT, UPDATE (reassign B's row), DELETE and a forged-id
  INSERT against B's rows in twelve named tables (profiles, athletes, pathway_plan, scout_history, ...), each refused
  (42501) or matching nothing, B's rows unchanged (read as service_role). Then a catalog sweep: every public table or
  view with a column referencing profiles(id)/auth.users(id), or named user_id/athlete_id/owner_id (41 today), must
  have RLS on (a view: `security_invoker`), get a seeded row of B's (a generic seeder; `SEED_OVERRIDES` for CHECK
  lists, so a new table it cannot fill fails) and show A and anon none of B's rows. `ALLOWLIST` (posts, post_likes,
  follows, public_profile_names, events) gives each a reason and the predicate of what may show (only events'
  `visibility = 'public'` shows today). Also: a parent reads a child only through an approved link; while a link is
  pending neither side reads the other's profiles row, and `pending_parent_link_names()` shows the requester only
  that athlete, as id/full_name/avatar_url (anon refused); and the shared Passport RPC (158.6's body, loaded from its
  migration file, which is where it lives) returns exactly its shared fields, never dob, plan or email.
  `PENDING_FIXES` names a guarantee that waits on a NOT YET APPLIED migration (the live run then prints it under
  "open on live" instead of failing); it is empty, and the live run prints "open on live: none".
- **No one can give themselves a paid plan or admin rights: `tests/test_no_self_promotion.cjs` (job 250 t3).** Both
  modes. As athlete A, one UPDATE of A's own row per protected column, each with `full_name` in the same statement:
  full_name is saved, the column keeps its old value. "Protected" is every profiles column except the trigger's
  `v_self_editable` list (read from the catalog: 31 columns, 34 forged values today, including plan to pro, elite
  and starter, is_admin, admin_role, is_banned, verified_tier, full_access, ai_unlimited, stripe_customer_id,
  cancel_at_period_end, parent_managed); the suite fails if that list changes. plan may only move DOWN to `free`
  (Settings' cancel): `starter` is the paid Basic tier since 048, so a self-change to it is reverted (the 023
  bullet below that says "only to starter" predates 048). Also: sign-up metadata claiming plan elite, is_admin,
  admin_role owner and comps gives a free profile with none of them (the real `handle_new_user()`); A and anon
  cannot INSERT a profiles row; a banned athlete cannot unban themselves; every SECURITY DEFINER function anon or
  authenticated may EXECUTE is on `CALLABLE` with a reason (41 today; trigger functions are refused a direct call),
  the admin-gated ones are refused to A, and `SERVICE_ONLY` (increment_scout_usage, reserve_scout_question,
  merge_scout_context, admin_delete_profile_data) is not executable by any client role; a moderator (161) changes
  no plan/admin/role/comp/customer column on anyone's row while an owner can. Server side: `extractProfileUpdates`
  -> `persistProfileUpdates` and `extractScoutContextUpdates` -> `persistScoutContext`, lifted from api/scout.js with
  fetch mocked and fed a model reply naming every protected column: the profiles PATCH carries only
  athlete-editable keys (never plan) and the scout_context RPC only allowlisted ones. api/scout.js writes with the
  service-role key, which the trigger exempts, so `PROFILE_FIELD_MAP` is the only filter there.
  **Found:** the schema file ran 058's deny-list trigger and a pre-116 `handle_new_user()` (a sign-up claiming
  plan elite got Elite in the test database); 158.2, 126.3b and 161.1-161.3 are now carried verbatim, and the
  stand-in's `auth.users` gained `raw_app_meta_data` (158.2 reads it). **Real gap, closed by migration 167
  (APPLIED 2026-12-02, by AVA with the owner's approval #123, before job 250 was merged; its post-run check read
  all four privileges false):** the trigger guards UPDATE only, and `profiles_self` (ASSUMED: every command) plus
  Supabase's default grants let A delete their athletes and profiles rows and insert a profile with plan elite and
  is_admin true in one transaction. 167 revokes INSERT and DELETE on profiles from anon and authenticated (nothing
  legitimate uses them). Both runs now hold it (`PENDING_FIXES` is empty), and a control on a copy of the schema
  without 167's statement shows the same script landing a promoted profile, so the check is not vacuous.
- **Delete my account from Settings, in a browser (job 250 t5).** `tools/preview-onboarding.cjs` answers
  `/api/delete-account` with the REAL handler (with `api/_erasure.js`), its Supabase calls answered by the preview's
  store: auth user lookup (403 `user_not_found` once deleted), billing read, parent_links, storage list/delete, the
  `cache_key=like.` deletes, `admin_delete_profile_data` (027 + 168's tables) and the auth admin delete (removes every row
  whose own column holds the id; files and cached replies only go if the handler deletes them). `drive=deleteaccount`
  seeds a Passport plus a Scout chat, target, benchmark, a file per bucket, both cache-key shapes and a second athlete's
  rows, builds a plan if none, opens Settings, types DELETE and double-taps "Permanently delete". The app reloads itself,
  so the drive continues in the next page from sessionStorage (`CARRY_KEY`; that page's stub leaves the session as the
  app left it), waits for Auth, reloads once more. Title: `deleteCalls` (this page's), `storeRowsForUser` (auth user
  included), `otherRows`, `busy`, `session: cleared|KEPT`, `reload`, `settingsScroll`, `confirmScroll`.
  `&billing=active` (the subscription appears when the handler reads billing: stale client state) must end on the
  confirmation with the 409 text in a role=alert line; `&fail=delete` (auth delete answers 500 once, handler 502) shows
  the failure line, then a second confirm succeeds. App fixes found by it: a synchronous double tap sent two requests
  (now `deletingRef`), the busy label said "Saving…" (now `settings_delete_busy`), the failure line was not role=alert
  and showed the server's English (now `settings_delete_failed`, 4 languages), and the warning now names what is lost.
  The warning and the alert line are `C.limeText`: light `--warn-text` (#B58A1A) is 2.75:1 on the box's amber wash,
  `--lime-text` 5.23:1 (dark 8.51:1); the suite computes both themes with `tests/_contrast.cjs` (shared WCAG helper,
  reads the app's own theme blocks). The "Delete account" button that opens the box, and the managed-children title
  inside it, still use `C.warnText` (about 3:1 in light, unchanged; managed profiles are switched off).
  Success then calls the plain `sb.auth.signOut()`, as the app's other sign-outs do. By supabase-js 2.111.0's code
  (`_signOut`, read in the copy the page loads), every scope POSTs `/logout?scope=<scope>` and, except `others`, removes
  the session stored on the device whatever that call answers, so the scope does not decide whether the reload is
  signed out. The account's other sessions should go with its auth user (Supabase Auth's own tables; NOT tested here,
  the stand-in has no `auth.sessions`). (An earlier t5 attempt switched to `scope: "local"` on the false belief that a
  failed global call keeps the stored session.) Recorded run: AI_HANDOFF.md, 2026-11-18. **Known:** the handler's `logError` puts the
  athlete's id in `error_log.detail` on a failure, and that row outlives the account (the preview prints
  `errorLogRows`).
- **Deleting an account leaves nothing of it behind: `tests/test_account_erasure_in_postgres.cjs` (job 250 t4).**
  Both modes. Seeds athletes A and B (and C as the other party) in every public table with a uuid column referencing
  profiles(id)/auth.users(id) or named user_id, athlete_id, author_id, sender_id, recipient_id, follower_id, followed_id,
  parent_id, reporter_id, admin_id or target_id (40 today): A's row, B's row, and for a table naming two people one row
  per column with A there and B in the rest (B messaged A, B reported A, ...); plus both scout_response_cache key shapes
  for each and A's/B's files in storage.objects. Then, as service_role and in api/delete-account.js's order: the cache
  deletes (patterns captured from the real `deleteScoutReplyCache`), `admin_delete_profile_data(A)`, the auth.users
  delete. Asserts: no row of any public table or auth.users still holds A's id outside `KEPT_NAMING_A`, no row of A's
  survives with A's id nulled outside `KEPT_DEIDENTIFIED` (each entry quotes the privacy.html line that keeps it), every
  row of B's (naming B, not A) is still there unchanged, and a message B sent to A is deleted with A. **Decisions:**
  kept naming A: `admin_action_log.target_id` (the log of admin actions on the account) and `content_reports.target_id`
  (reports others made about the profile); kept with A's id nulled: error_log, moderation_queue (author, recipient
  since 133, and resolver), admin_action_log.admin_id, the reviewer columns of moderation_appeals/verification_requests,
  and a PUBLIC event's created_by. `PRIVACY_SAYS` maps every entry of both keep-lists to the words in privacy.html's
  "What we keep after deletion" list that say it stays, and the suite fails if the page loses them (t6-r1-2 added
  "or content that was sent to you" for the recipient and one line for an administrator's own work; a copy of the page
  without them failed exactly those 8 privacy checks). Reports A made and appeals A filed stay with A's id nulled (`content_reports`/`post_reports.reporter_id`,
  `moderation_appeals.user_id`: ON DELETE SET NULL since 126.11, in supabase-schema.sql since t6), as privacy.html says
  ("reports you made and appeals you submitted, with the link to your account removed"); t4 had changed that line to
  "deleted" from the stale schema file, and t6 put it back. Messages cascade on both sender and recipient, so B's
  message to A goes too; privacy.html now says "the ones you sent and the ones sent to you". Files are not removed by SQL: the suite
  shows A's storage.objects rows are still there after the SQL steps, and `test_delete_account.cjs` asserts the handler
  lists and deletes A's folder in avatars and post-images before the auth delete. **Found:** A's private events
  (`events.created_by` ON DELETE SET NULL) outlived the account; migration 168 (NOT YET APPLIED) adds their delete to
  `admin_delete_profile_data()`, which both delete paths call. Not covered: rows that name A only inside free text
  someone else wrote, and the Admin API's own removal of auth sessions and identities (the stand-in has no such tables).
- **What it proves:** the schema's own SQL (RLS policies, `protect_profile_columns()` and other triggers,
  `security definer` functions, grants and revokes) behaves as written when Postgres runs it under the API roles.
  `tests/test_schema_in_postgres.cjs` shows the harness is honest: RLS on a real table hides user B's rows from
  user A while a scratch table with RLS off shows them (RLS never applies to a superuser, so a harness that
  forgot the role would pass every isolation test), a broken statement fails the load, and 165's checks are
  absent in live mode and present after it.
- **What it does NOT prove.** Every base policy and base function in the stand-in is marked ASSUMED, NOT
  INTROSPECTED: it is written from this file's descriptions, not read from the live database, so a test that
  passes because of one proves the assumption, not production, until the owner runs the read-only live probe
  (`supabase-probe-data-ownership.sql`, next section) and it reads PASS. Also outside it: PostgREST itself (URL
  filters, `Prefer` headers, column selection), Supabase Auth and the Storage API (only their tables are stood
  in), `pg_net` sending anything, Realtime, the Admin API calls in `api/*.js`, and anything the live database
  holds that this file does not record.

### An athlete's data stays theirs (AVA job 250)

The brief: signed in as one athlete, a direct attempt to read or edit another's plan, Scout history or profile is
refused; no one can give themselves a paid plan or admin rights; an athlete can delete their account from Settings
and their data goes. Each is proven in the test database, and two tools carry the proof to production.

- **Proven in the test database (PGlite, `tests/_pg.cjs`, above), live state and with pending migrations:**
  `test_rls_athlete_isolation.cjs` (A and anon against B's rows in 41 owned tables/views, parent links, the shared
  Passport), `test_no_self_promotion.cjs` (31 protected profiles columns, sign-up metadata, INSERT/DELETE around
  the trigger, every SECURITY DEFINER function a client may call, the moderator rule, api/scout.js's writers),
  `test_account_erasure_in_postgres.cjs` (nothing of a deleted account outside a reasoned keep-list, B untouched).
  In a browser: Settings' delete (`drive=deleteaccount`, recorded 2026-11-18, AI_HANDOFF.md).
- **Two gaps found (2026-11-18):** 167 (no INSERT/DELETE on profiles for anon/authenticated: delete-then-insert of
  a promoted profile), APPLIED on live 2026-12-02 before the merge; and 168 (account deletion also deletes the
  athlete's private events), NOT YET APPLIED: the owner runs it (OWNER-RUNBOOK.md section 9). **166 was withdrawn
  and must never run** (it would have reopened the athlete side of a pending parent link).
- **The live probe: `supabase-probe-data-ownership.sql`.** One read-only SELECT over the catalogs, pasted into the
  SQL Editor; one row per check (area, check_name, PASS/FAIL, evidence), 199 rows in the test database. Areas:
  `rls` (each of t2's 41 relations, plus any other owned table live has), `base policy` (each policy the stand-in
  ASSUMES compared with live, the live text printed in full; every policy on those five base tables; the live
  `is_parent_of()`; `on_auth_user_created`), `profile guard` (the trigger enabled BEFORE UPDATE, its self-editable
  list, the default-deny loop and the plan rule, each of t3's 31 protected columns, live columns the repo does not
  know), `foreign key` (all 51 to profiles/auth.users with the ON DELETE action t4 proved, plus unknown ones),
  `definer` (every SECURITY DEFINER function anon/authenticated may EXECUTE must be on t3's reviewed list, admin
  ones must check `is_admin`; the four service-only ones callable by neither), `migration` (166 not run, 167, 168).
  `tests/test_probe_data_ownership.cjs`: one statement, no write/DDL/GRANT/set_config outside comments and literals
  (the scanner catches each in a mutant), run inside a READ ONLY transaction; its lists equal t2's `catalog()`, t3's
  `SELF_EDITABLE`/`CALLABLE`/`SERVICE_ONLY` (lifted from those suites) and the test database's foreign keys; all
  PASS with every migration; in the live state (167 applied) it FAILs exactly the 168 row (the union of the three
  suites' `PENDING_FIXES`), the 167 row PASSes, and all PASS after `applyPending()`; eight deliberate breakages (RLS off, trigger off, a granted
  service-only function, an open policy, a changed base policy, INSERT granted, a changed ON DELETE, a withdrawn-166
  policy) FAIL exactly their rows. Its expected values are the test database's, so they are production's only as far
  as supabase-schema.sql records production: the first version promised the owner "only 167/168 FAIL" while the file
  lacked most of the applied 126, which would have failed eight more rows on live (now carried, above). **The 168
  row is the only expected FAIL on live** (167 ran on 2026-12-02), and `tests/test_schema_file_covers_migrations.cjs` (previous
  section) is the guard that keeps that honest: it fails whenever an applied migration leaves a function, a person
  foreign key, a policy, a unique index or a column the schema file lacks. It compares no function bodies, policy text
  or plain indexes. The bodies the probe compares with the test database's, `protect_profile_columns()` and
  `admin_delete_profile_data()`, are carried from the last applied migration that changed them (161.3 and 027); its
  other body checks are rules that the uncarried 126.9 bodies also meet (`is_parent_of()` needs an approved link,
  admin functions check `is_admin`). The probe's header says the same, and
  `test_probe_data_ownership.cjs` checks the header names that suite. **A FAIL on live other than 168's means the
  repo's record differs from production** (a FAILing 167 row means 167 was undone). First grep the migration files
  (`supabase-migration-*.sql`) for the table, policy, key or function: if a migration made it what live prints (as
  126.11 and 126.12 did), carry that migration's SQL verbatim into `supabase-schema.sql` and rerun the suites. Only
  what the stand-in itself creates (the seven base tables' columns, keys and base policies, the pre-004
  `is_parent_of()`, `on_auth_user_created`) is corrected in `tests/fixtures/supabase-stand-in.sql`; never add a table
  a migration creates there (the harness loads the stand-in first, so the schema file's own `create table` would
  then meet it). If no migration explains it, it is a live change nobody recorded: a finding for the owner, not a
  test edit.
- **The live tool: `tools/check-live-isolation.cjs`.** Signs in to the live project as two throwaway athletes
  (`GOLSZ_ISOLATION_A_EMAIL`/`_A_PASSWORD`, `GOLSZ_ISOLATION_B_EMAIL`/`_B_PASSWORD`; values never printed, refuses
  to start without all four) with the public anon key and address from `js/app.js`. As A: read and PATCH B's
  `pathway_plan`, `scout_history` and `profiles` (the PATCH writes the value B already has), and PATCH A's own plan
  to elite and is_admin to true; then B's rows must be unchanged. A table with no row of B's FAILs as vacuous. Every
  request is filtered to A's or B's id; both sessions are signed out. Only a real refusal is a PASS: 200 with no
  row (RLS hid it) or 401/403; a self-promotion PASSes only when the PATCH answered 200 (the trigger reverted it) or
  401/403 AND A's row reads back unchanged. A self-promotion that got through still FAILs, and the tool at once
  PATCHes the old value back and reads it again (security review, 2026-11-19: otherwise a throwaway account whose
  password sits in an env var would keep Elite or admin rights, without MFA until 162, until someone reset it by
  hand); the line says whether that held, and only if not tells the owner to reset A in the SQL Editor. Any other
  answer to an attempt or a read-back (5xx, 400, 429, a body
  that is not a list) FAILs as "inconclusive" (`answer()`), so an outage can never print PASS. `--dry-run` runs
  the same code against a local stub (127.0.0.1, RLS as production has it). `tests/test_check_live_isolation.cjs`:
  the dry run prints 11 PASS lines; a stub that leaks one rule (`read:`, `patch:`, `promote:`, and `stuck:`, a
  promotion the tool cannot set back) makes exactly that line FAIL, `promote:` ends with A's old value restored and
  `stuck:` with the reset instruction; six requests answered 503/400/429/503/500/502 (a read, a PATCH, both self-promotions, B's read-back)
  each make exactly their line FAIL as inconclusive; a wrong
  password is refused naming the variables, never the value; the CLI refuses without both logins before any
  network; nothing printed holds a stub token or password.
- **UNVERIFIED until the owner runs them:** the probe and the live tool against production (neither has been run
  on live; this sandbox has no credentials and reaches no Supabase host), so the stand-in's base policies, base
  foreign keys and the pre-004 `is_parent_of()` are still ASSUMED; migration 168 on live (167's effect on live is
  known only from its post-run check, which AVA ran on 2026-12-02, not from the probe); PostgREST,
  Supabase Auth and Storage behaviour (the tool exercises PostgREST and Auth only once it runs live); the Admin
  API's removal of sessions and identities on delete.

## Current state

**Real when configured:** accounts, sessions, sign-out, per-user data isolation via RLS; Feed/Discover/
Events on real Supabase data with honest loading/empty states (every hardcoded demo array was removed —
there is no fake-content fallback anywhere in the app anymore); a working hosted Scout with the API key
protected server-side, free-tier metering (now correctly enum-safe, see `api/scout.js` above), and real
transcript persistence; parent verification (request/approve, RLS-enforced, not just UI); minor safety
(restricted posting/Discover/DM visibility until a parent approves); Feed post creation with report/block
moderation; follows (migration 006); real DMs with an Instagram-style request/accept flow (migration 007,
overhauled in 037) with live delivery via Realtime (migration 015 — an open thread updates the moment a
reply arrives, no manual refresh); a fully editable Passport with onboarding auto-opened right after signup
(migration 008); real Web Push notifications for new messages and new followers (migration 014,
`api/send-push.js`).

**The Message button shows for everyone now, not just people you follow.** Migration 037 replaced the
follow-based messaging gate with a request/accept model (see the dedicated section below), so
Feed/Discover/Passport's Message buttons no longer gate on `following`/`followedBy` at all — same
`p.id !== uid` (don't show it on your own content) check as before, just without the follow requirement. If
you add another place that surfaces a Message button, it doesn't need any follow-status check either.

**Not yet built / known gaps:**
- **Migration 168 (account deletion also deletes the athlete's private events, AVA job 250 t4) is NOT YET APPLIED
  (2026-11-18).** The one leftover live has today: `events.created_by` is ON DELETE SET NULL, so a deleted athlete's
  saved opportunities (private events) stay in the table with no owner, against privacy.html's "your planning data"
  is deleted. `tests/test_account_erasure_in_postgres.cjs` prints it on its live run ("leftovers on live:
  events.created_by ... fixed by migration 168"). Run 168 in the SQL Editor once job 250 is on `main`; its header has
  the pre/post checks, the rollback, and the separate (owner's) one-line cleanup for private events already orphaned.
- **Migration 167 (no INSERT or DELETE on profiles from anon/authenticated, AVA job 250 t3) is APPLIED
  (2026-12-02), before job 250 was merged.** AVA ran it in the SQL Editor with the owner's approval (#123); its
  post-run check read all four privileges false. It closes delete-then-insert of a promoted profile (see "No one can
  give themselves a paid plan or admin rights"); it was applied before the merge because this public repo spells
  out that path (security review, 2026-11-19 and 2026-12-03). Nothing in the app or api/ inserts or deletes profiles
  rows as a client role: every `insert into profiles` is in the SECURITY DEFINER `handle_new_user()`. Its header has
  the rollback, which reopens the path.
- **Migration 165 (outreach_targets caps + `updated_at` trigger, AVA job 184) is NOT YET APPLIED (2026-11-06).**
  Additive, and the app does not depend on it; run it in the SQL Editor once job 184 is on `main` (its header has
  the pre/post checks and the rollback). See "Target clubs/coaches and outreach drafts".
- **Migrations 158 and 160 are APPLIED (confirmed 2026-10-22 with `supabase-probe-migration-state.sql`; 159 too).**
  158 (access hardening, 2026-10-09 audit; written as 144, renumbered when main took 144–157) made, with the
  code from the same audit, `public_profile_names` `security_invoker` (it had become a full member
  directory for any signed-in account), makes `handle_new_user()` refuse a missing or under-18 date of birth
  (the 18+ rule had been client-only), stops a link's own initiator approving a `parent_links` row, limits
  storage listing to the owner's folder, keeps non-admin events private (Scout presented user-created
  "public" events as real GOLSZ listings), makes the shared-Passport RPCs honour `show_club`/`show_country`
  and hide banned users, rewrites `plan_config.live_features` to what is built, and sets Sonnet pricing to
  $2/$10. privacy.html already describes the post-144 behaviour. Its header lists the pre- and post-run checks.
- **The push-webhook secret was ROTATED 2026-10-22.** The old value was committed in an earlier version of
  migration 026 and is still in this PUBLIC repository's git history, but it no longer opens anything. The new
  value (256-bit, generated in the browser, never written to the repo) is in Vercel `SUPABASE_WEBHOOK_SECRET`
  (Production) and in the body of `notify_send_push()`. Verified: /api/send-push answers 200 to the right secret
  and 401 to a wrong, missing or one-character-off one, and the SHA-256 of the secret inside the database
  function equals the SHA-256 of the one Vercel holds. To rotate again, repeat all of it: set the env var,
  redeploy, re-run 026 with the new value (comments stripped from the function body: the probe's
  placeholder check reads the stored source). Everything else in the repo (this file, every
  migration) is public for the same reason — write nothing here you would not publish.
- **Admin MFA and roles: built 2026-10-22, merged to `main` the same day (91d8203) and live. Migration 161 is
  APPLIED in production (2026-10-22); migration 162 is NOT, and must not run until the owner has enrolled an
  authenticator.** Before: no second factor anywhere and every admin held the same full `is_admin`
  power. Now: (1) migration 161 adds `profiles.admin_role` (`owner` | `moderator`; existing admins become
  owners; a new admin is a moderator) and `is_admin_owner()`, and `protect_profile_columns()` reverts a
  moderator's writes to `is_admin`, `admin_role`, `plan`, `full_access`, `ai_unlimited` and
  `stripe_customer_id` and refuses to remove the last owner; (2) account deletion in
  `api/admin-user-action.js` is owner-only; (3) the Admin Panel (`AdminMfa`, `adminMfaState`) fetches
  nothing until the session is `aal2`, via Supabase Auth TOTP; the API also refuses an admin whose token
  lacks `aal2` (`code: "mfa_required"`); (4) migration 162 makes `is_admin()` itself require `aal2`, run
  ONLY after the owner has enrolled (it turns an unenrolled admin into an ordinary user). Until 161 runs,
  the API and panel fall back to "every admin is an owner" (PostgREST rejects a whole select for one
  unknown column). Not covered: the ~15 `admin_*` RPCs are still callable by any admin; MFA for athletes
  (admins only); no MFA recovery code beyond the TOTP secret the owner saves and the SQL in 162's header.
  Suites: `test_admin_mfa_roles.cjs`, `test_admin_user_action.cjs`. Owner steps: OWNER-RUNBOOK.md section 8.
- **CORRECTION 2026-10-22: under-18s cannot register at all today.** Managed profiles are switched off
  (`PARENT_ACCOUNTS_ENABLED = false` in `golsz-app.html` AND `api/create-child-account.js`, which refuses every
  request since 2026-09-20) and, once migration 158 is applied, `handle_new_user()` rejects a missing or
  under-18 date of birth. Read the next bullet as history plus the policy for *if* managed profiles return.
  What the legal review actually has to cover today: `LEGAL-REVIEW-BRIEF.md`.
- **AGE POLICY: GOLSZ contracts with and bills ADULTS ONLY (18+).** Changed 2026-09-07 on the founder's
  instruction, from a 16+ self-signup model. Anyone under 18 is a managed profile inside a parent or
  guardian's account and is never a contracting or paying party. The threshold lives in **four** places and
  they must not drift: `requiresParentAccount` and `childAgeOk` in `golsz-app.html`, the `age >= 18` check in
  `api/create-child-account.js` (this one is the actual enforcement — the client gate is only routing), and
  the `is_minor` expression in the `handle_new_user()` migrations. Note the migrations have **always** used
  18, so raising the gate from 16 closed a real pre-existing mismatch in which 16- and 17-year-olds
  self-signed up and were written to the database already flagged `is_minor = true`.
  `terms.html` (sections 1, 3, 4, 5, 11) and `privacy.html` (sections 2 and 5) were updated to match.
- **Legal review — still open, but the docs are now honest about it.** (Corrected 2026-09-07: this entry
  previously said the governing law was "the Republic of Cyprus" and that `terms.html` carried a
  placeholder promising moderation terms "before real accounts go live". Neither is still true.)
  `terms.html` now governs under **the Province of Québec and the federal laws of Canada**, carries an
  explicit legal-review note, and marks each clause needing counsel with `[Legal review advised]`.
  What remains genuinely unresolved: the parent-verification flow is mutual in-app consent, **not**
  identity-verified COPPA/GDPR-K parental consent, and the site takes money from minors' families. That
  needs a lawyer before this is defensible, not just a disclaimer.
- **js/app.js is MINIFIED (2026-10-22).** `tools/precompile.cjs` runs terser (pinned) inside `compile()`:
  top-level names are NOT mangled (golsz-app.html's loader and the suites refer to globals), function names ARE
  kept (stacks still name the screen), output is deterministic (test_compiled_artifact rebuilds and compares),
  the source-sha stamp is added after. Read bugs against the JSX in golsz-app.jsx, not the bundle. A bundle that
  fails to run takes the app down: change the minifier options on a branch, open the Vercel preview in a
  browser (it sits behind Vercel SSO; the owner's pane is signed in), and only then merge.
- **Webhook ordering (2026-10-22, migration 163).** `customer.subscription.created` can arrive before
  `checkout.session.completed` (no guaranteed order); only the checkout event can link a customer to a profile
  and this app holds no Stripe key. A subscription event for an unknown customer now stashes its plan in
  `stripe_pending_plans` (service role only) and STILL answers 500 (Stripe keeps retrying, failure stays
  loud); the checkout event applies and deletes the stash right after a successful bind. A refused (takeover)
  checkout never applies it. All stash writes are best-effort, so a missing table changes nothing.
  Unverified against real Stripe until the first purchase.
- **Stripe is LIVE, but has never taken a real payment.** (Corrected 2026-09-07; this entry previously said
  sandbox/test mode and that Live-mode links still needed creating. They exist — do not create them again.)
  Account `acct_1TqxVCRtNFWlwsi4` (Canada) holds 3 products, 9 Prices (CAD/USD/EUR × Basic/Pro/Elite),
  9 Live Payment Links, a customer portal set to cancel-at-period-end, and webhook destination
  `we_1UBeHtRtNFWlwsi4uWHnFphA` → `https://golsz.com/api/stripe-webhook` on 5 events.
  **The portal login link and the CAD Basic Payment Link share a short code** (`.../p/login/bJe5kF64...` and
  `buy.stripe.com/bJe5kF64...`). Verified against the live account on 2026-10-09: both are genuine — Stripe
  reuses short codes across the two hosts. A previous guard rejected the portal link for that reason and
  silently disabled Manage billing for every subscriber; do not reintroduce it. The portal allows cancel (at
  period end), card updates and invoices, but **plan switching is disabled**, so an active subscriber is told
  to email hello@golsz.com to change tier (`settings_plan_switch_contact`) — remove that message if plan
  switching is ever enabled in the portal configuration (`bpc_1UBZUwRtNFWlwsi4HXthKxbz`). All nine
  `STRIPE_PRICE_*` vars are set in Vercel Production and `STRIPE_WEBHOOK_SECRET` holds that destination's
  signing secret.
  **THE SIGNING SECRET IS UNVERIFIED AND THE TEST SUITE CANNOT VERIFY IT.** An unsigned POST to the
  endpoint returns 400 whether the secret is right or wrong, so that smoke test cannot come out
  differently in the good and bad cases. Only one real purchase settles it: buy Basic (~CA$9), check the
  destination's Event deliveries for Total 1 / Failed 0, confirm `profiles.plan` flips, then cancel in the
  portal to exercise the downgrade. Until that has run, do not describe payments as working. This project
  already shipped once with 61/61 green and no webhook destination at all.
- **`golsz.com` is live on Vercel.** (Corrected 2026-09-07; this entry previously said DNS still pointed at
  a GoDaddy parking page.) The custom domain serves the real deployment — `/api/geo` returns the deployed
  commit SHA in its `version` field, which is the quickest way to confirm what is actually in production.
- **Adaptive Pricing cannot be turned off on Payment Links.** Per-currency Prices only set the *default*
  presentment currency; Stripe still offers local-currency conversion, and disabling Managed Payments does
  not change this (tested). Documented next to `STRIPE_LINKS` in `golsz-app.html`. Don't re-investigate.
- **Email deliverability is resolved** — Resend's `golsz.com` domain verification completed and Supabase's
  SMTP sender now sends from a real `@golsz.com` address, confirmed working by the founder. (Note this is
  independent of `golsz.com`'s web-hosting DNS above — domain email records and the domain's nameserver/A
  records are separate DNS concerns; email can work while the site itself is still parked, as it is here.)
- ~~`contact.html`'s waitlist form~~ **FIXED 2026-09-07.** The form, its fake "You're on the list."
  success block, and the `initForms()`/`validateForm()`/`showSuccess()` handlers in `js/main.js` were all
  deleted. `contact.html` is now a real contact page: a "Start free" CTA plus the two monitored addresses
  (`hello@` / `invest@`). The "Join the waitlist" footer links on contact/terms/privacy now read
  "Contact us". Removed rather than wired to a provider, because signups are open — the honest CTA is
  "Start free", not "wait".
- **Pricing is three currencies, nine Prices** (corrected 2026-09-07; this entry previously said a single
  `$6/$14/$30` — Pro is 15, not 14, and there was never just one currency). Amounts are **fixed per
  currency, never FX-converted at runtime**: Basic 6 EUR / 9 CAD / 7 USD, Pro 15 / 23 / 16, Elite 30 / 45 /
  32. The one server-side definition is `PLAN_PRICING` in `api/_plan-catalog.js`; it is mirrored by
  `PLANS` in `golsz-app.html` and `CURRENCIES` in `js/main.js`, and `tests/test_pricing.cjs` +
  `tests/test_cad_pricing.cjs` diff all three so they cannot drift. Presentment currency is chosen by
  `api/geo.js` from Vercel edge headers (ca / us / eu / default→USD).
  Note the internal plan enum is `starter`, but it is displayed as **Basic** everywhere — `displayName`
  carries that mapping; don't rename the enum.
  Each tier is gated by a real AI Scout daily question limit (3 free / 8 / 15 / 20), enforced in
  `api/scout.js`. **Still true:** secondary bullets like "priority visibility", "identity verification"
  and "full Passport Strength breakdown" are not backed by any distinct mechanic beyond the question
  limit — gating them needs a product decision on what they mean first.
- **`coaches`/`agents` now have real RLS (migration 027)** — owner-only (`id = auth.uid()`), same simple
  shape as `push_subscriptions`. Still unused by the app today (every occupation's extra fields live in
  `athletes` — see `ProfileEditor` — so nothing actually writes to these two tables yet), but they're no
  longer fully locked the moment something does.
- **Production monitoring exists, but only for Scout outages; there is no third-party error tracker (e.g.
  Sentry).** `.github/workflows/health-alert.yml` calls `/api/health-alert` every 15 minutes (GitHub
  Actions, not Vercel Cron: the project is on the Hobby plan, which only allows daily crons; needs the repo
  secret `CRON_SECRET` and the variable `PROD_BASE_URL`). `api/health-alert.js` looks at the last 20 minutes
  and web-pushes every admin when at least half of 5+ Scout calls failed or 3+ `error_log` rows appeared
  (tunable via `HEALTH_*`). It stamps `ops_heartbeat` (migration 127) on each successful run, and the daily
  Vercel cron `api/target-followup-reminders.js` pushes admins if that stamp is older than
  `HEARTBEAT_MAX_AGE_HOURS` (default 6) — so a dead monitor is noticed within a day. If the workflow call
  itself fails, it opens a GitHub issue. If the check itself crashes, `api/health-alert.js` also pushes admins
  from its catch block (fixed text plus the error's constructor name; GitHub holds no VAPID or service-role secret).
  **MEASURED 2026-10-28: GitHub does not run it every 15 minutes.** 60 runs from 10-18 to 10-28 were 2.1 to
  7.5 hours apart (median 4.2 h; 4 gaps over 6 h), all green: GitHub delays and drops scheduled workflows. So
  an outage can go unseen for hours, and a gap over `HEARTBEAT_MAX_AGE_HOURS` can raise a false "monitor
  dead". The fix is a scheduler that keeps time (Vercel Pro cron, or the external uptime probe in the backlog). Individual `error_log` entries stay passive (see the "Application
  error log" section); only the count above pages anyone.
- **Push notifications are fully wired (migration 026)** — `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`,
  `VAPID_SUBJECT`, and `SUPABASE_WEBHOOK_SECRET` are set as Vercel env vars, and the two triggers that call
  `api/send-push.js` (see above) are created directly in SQL rather than the Dashboard Webhooks wizard, since
  not every Supabase project's dashboard still shows that wizard.

## THE DEPLOY GATE (vercel.json buildCommand)

`vercel.json` sets `buildCommand: "npm run check && npm run unpublish"`.
The first step, `npm run check`, is the gate. The second, `unpublish` (`tools/unpublish-internal.cjs`,
2026-10-22), deletes the repo's working papers from the served tree: root `*.md`, `opencode.json`,
`golsz-app.jsx` (the app's source; the page runs `js/app.js`), `supabase-*.sql`, `tests/`, `tools/`,
`golsz-guard/`, `.github/`, `.claude/`. Before it, `outputDirectory: "."` made all of those public URLs
(verified live 2026-10-22). It NEVER touches `api/` (Vercel builds the functions from it after buildCommand)
and refuses to run without `VERCEL=1` or an explicit directory, so it cannot empty a working checkout.
`api/*.js` is still readable as a static file; the repo is public, so that is accepted. It runs on Vercel's
throwaway checkout and its output is never committed.
**Nothing is compiled at deploy time (since 2026-11-14, AVA job 216).** From 2026-10-21 (2b44ac2, c3742a0) the
buildCommand also ran `split` (lift fr/es/el into `js/i18n/`), a second `compile` (an English-only `js/app.js`)
and `strip` (cut the JSX block out of the served `golsz-app.html`), so the repo served a different, 1.5 MB page
from production's, and that is the page AVA's speed check measures. `npm run compile` now writes those same
files, they are committed, and the gate fails if they are stale (`test_compiled_artifact.cjs`), so the files
the gate checked are the files Vercel serves. `tests/test_served_bundle.cjs` pins all of it: no build step
after the gate, the page carries no source, `js/app.js` carries English only, each dictionary is its own file.
Until 2b44ac2 the buildCommand was just `npm run check` and the repo had no deploy-time build, which is the
situation the WHY below describes.

WHY: pushing to main deploys production through Vercel's git integration,
which does NOT go through `npm run deploy`. `.github/workflows/check.yml`
runs the same suite on every push, but ALONGSIDE the deploy rather than
before it, so a red build shipped anyway and the workflow only made the
failure visible afterwards. Verified in the dashboard on 2026-09-11: no
framework preset, no build command, no overrides — Vercel ran no build at
all, and nothing could stop a broken commit reaching golsz.com.

OUTPUT DIRECTORY MUST BE SET TO "." — and this was learned the hard way on
2026-09-11. The dashboard's Output Directory placeholder reads "`public` if
it exists, or `.`", and I assumed that fallback held once a build command
was added. It does not. With a buildCommand set, Vercel REQUIRES an output
directory and defaults to `public`, which does not exist here, so the
deploy failed with "No Output Directory named public found after the Build
completed" even though the suite had passed. `outputDirectory: "."` restores
the previous behaviour explicitly. Serverless functions are built from
api/ regardless and are unaffected.

IN vercel.json, NOT THE DASHBOARD: versioned with the code it gates,
visible in a diff, applies to preview deploys too, and cannot be switched
off silently in project settings. vercel.json takes precedence over the
dashboard, so the two cannot disagree.

DO NOT ADD JSON COMMENTS HERE. Vercel validates vercel.json against a
strict schema and rejects unknown keys — a `"//buildCommand"` comment key
failed the deploy on 2026-09-11 with "should NOT have additional
property". Rationale goes in this file instead.

COST: a failing test blocks the deploy. That is the point. The suite is
deterministic and needs no network and no secrets (check.yml proved that
under `env -i`), so a failure means the code is broken.

## Shared with OpenCode (added 2026-10-22)

Claude Code and OpenCode take turns in this same folder. OpenCode loads AGENTS.md
automatically, and this file and AI_HANDOFF.md through opencode.json. AGENTS.md is a
summary of this file for OpenCode; this file stays authoritative. When a fact here changes,
update the matching summary in AGENTS.md too.

Shared rules (the same list is in AGENTS.md § Shared rules):

1. Read CLAUDE.md, AGENTS.md and AI_HANDOFF.md before substantial work.
2. Run `git status` before making changes (and `git fetch` to see whether origin moved).
3. Never destroy another agent's uncommitted work: no `git reset --hard`, `git checkout -- .`,
   `git restore .`, `git clean` or `git stash drop` on changes you did not make. Commit only
   your own files (`git add <paths>`, then `git commit -- <paths>`).
4. Never force push (`--force`, `--force-with-lease`) without the owner's explicit permission.
5. Never commit secrets: .env files, API keys, tokens, private keys, credentials.
   Document variable names only, never values. This repo is public.
6. Never delete branches simply to resolve a conflict. Resolve it, or stop and ask the owner.
7. Run the appropriate tests/build checks after substantial changes.
8. Update AI_HANDOFF.md after meaningful development work: which agent, date, what changed,
   test status, next step.
9. Use descriptive Git commits: what changed and why.
10. GitHub is the shared source of truth between Claude Code and OpenCode: fetch before you
    start; commit and push when you stop. A push to main deploys production, so follow this
    file's pre-push checks first.

Current state, written by whichever agent worked last:

@AI_HANDOFF.md
