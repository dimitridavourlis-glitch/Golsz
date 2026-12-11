#!/usr/bin/env node
// Two checks of /about.html in headless Chrome at 390 px (phone) and 1280 px (desktop), AVA job 294 t2.
//
// Default: clicks the nav links Product, How it works and About (the phone menu's links at 390 px, the
// header's at 1280 px) and prints where each target section's top lands (0 = at the top of the window) and
// whether initAnchorLanding() (js/main.js) drew every .cv-auto section first. Without it, #about-section
// landed about one screen off (-839 at 390, -994 at 1280).
//
// --scroll: opens the page with no hash and scrolls it top to bottom in 300 px mouse-wheel steps, pausing
// SCROLL_PAUSE_MS after each. Per width it prints scrollHeight at the start and every change of it during the
// scroll (`heightChanges`: the scrollbar's length moving), the .reveal elements in view (`fading`: readings
// between opacity 0 and 1, `hiddenInView`: still at 0 after their pause), each <section>'s height at the end
// (`heights`) and its content height (`cvHeights`, the value for its --cv-height stand-in in about.html), and
// document scrollWidth/innerWidth. With --shots DIR it saves a screenshot when each section reaches the
// top of the window. Run it on the unchanged page and on a change, back to back, and compare.
//
// Usage: python3 -m http.server <port> --bind 127.0.0.1 (from the repo root, or from a copy), then
//        node tools/check-about-anchors.cjs <port> [--no-sandbox] [--scroll] [--shots DIR] [--widths 390,1280]
// Chrome comes from tools/run-speed-chrome.cjs (same binary, flags and private pipe).
"use strict";
const fs = require("fs");
const path = require("path");
const { startChrome } = require("./run-speed-chrome.cjs");

const port = process.argv[2];
const option = (name) => { const i = process.argv.indexOf("--" + name); return i === -1 ? null : process.argv[i + 1]; };
const widths = String(option("widths") || "390,1280").split(",").map(Number);
const shotsDir = option("shots");
const SCROLL_STEP_PX = 300;
const SCROLL_PAUSE_MS = 250;
const SETTLE_MS = 2500;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function openPage(chrome, width, hash) {
  const { targetId } = await chrome.send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await chrome.send("Target.attachToTarget", { targetId, flatten: true });
  const ev = (expression) => chrome.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId).then((r) => r.result.value);
  await chrome.send("Page.enable", {}, sessionId);
  await chrome.send("Emulation.setDeviceMetricsOverride", { width, height: width < 700 ? 844 : 800, deviceScaleFactor: 1, mobile: width < 700 }, sessionId);
  await chrome.send("Page.navigate", { url: "http://127.0.0.1:" + port + "/about.html" + (hash || "") }, sessionId);
  await sleep(SETTLE_MS);
  return { targetId, sessionId, ev };
}

async function anchors(chrome, width) {
  for (const id of ["product", "how-it-works", "about-section"]) {
    const { targetId, ev } = await openPage(chrome, width);
    const sel = width < 700 ? '.mobile-panel a[href="about.html#' + id + '"]' : '.site-header .nav-links a[href="about.html#' + id + '"]';
    if (width < 700) await ev("document.querySelector('.nav-toggle').click()");
    const out = await ev("(async () => { const a = document.querySelector('" + sel.replace(/'/g, "\\'") + "'); if (!a) return 'no link'; a.click(); await new Promise(r => setTimeout(r, 2500));" +
      " const t = document.getElementById('" + id + "').getBoundingClientRect().top; return { top: Math.round(t), scrollY: Math.round(scrollY), drawn: document.documentElement.classList.contains('cv-drawn'), hash: location.hash }; })()");
    console.log(JSON.stringify({ width, id, ...((typeof out === "object") ? out : { error: out }) }));
    await chrome.send("Target.closeTarget", { targetId });
  }
}

// One reading of the page during the scroll: where it is, how long it is, and the reveals in view.
const READ = "(() => { const vh = innerHeight; const rv = [...document.querySelectorAll('.reveal')].filter((el) => {" +
  " const r = el.getBoundingClientRect(); return r.bottom > 0 && r.top < vh - 40 && r.height > 0; })" +
  ".map((el) => Number(getComputedStyle(el).opacity));" +
  " const secs = [...document.querySelectorAll('main section')].map((s, i) => ({ i, id: s.id || ('section-' + i), top: Math.round(s.getBoundingClientRect().top) }));" +
  " return { y: Math.round(scrollY), h: document.documentElement.scrollHeight, rv, secs }; })()";

async function fullScroll(chrome, width) {
  const { targetId, sessionId, ev } = await openPage(chrome, width);
  const x = Math.round(width / 2), y = width < 700 ? 422 : 400;
  const first = await ev(READ);
  const heightChanges = [];
  const shots = [];
  const shot = new Set();
  let last = first, fading = 0, hiddenInView = 0, readings = 0, steps = 0;
  for (; steps < 200; steps++) {
    await chrome.send("Input.dispatchMouseEvent", { type: "mouseWheel", x, y, deltaX: 0, deltaY: SCROLL_STEP_PX }, sessionId);
    await sleep(SCROLL_PAUSE_MS);
    const now = await ev(READ);
    readings += now.rv.length;
    fading += now.rv.filter((o) => o > 0 && o < 1).length;
    if (now.h !== last.h) heightChanges.push({ step: steps + 1, scrollY: now.y, from: last.h, to: now.h });
    for (const s of now.secs) {
      if (shotsDir && !shot.has(s.id) && s.top <= 120 && s.top > -SCROLL_STEP_PX) {
        shot.add(s.id);
        await sleep(900); // let its reveals finish fading in before the picture
        const after = await ev(READ);
        hiddenInView += after.rv.filter((o) => o === 0).length;
        const { data } = await chrome.send("Page.captureScreenshot", { format: "png" }, sessionId);
        const file = path.join(shotsDir, width + "-" + s.id + ".png");
        fs.writeFileSync(file, Buffer.from(data, "base64"));
        shots.push(file);
      }
    }
    const atEnd = now.y === last.y && steps > 0;
    last = now;
    if (atEnd) break;
  }
  // cvHeights: each section's content height (its box minus padding and border), the value its --cv-height
  // stand-in needs: contain-intrinsic-size sizes the content box, and padding and border are added to it.
  const end = await ev("(() => ({ heights: Object.fromEntries([...document.querySelectorAll('main section')].map((s, i) => [s.id || ('section-' + i), Math.round(s.getBoundingClientRect().height)]))," +
    " cvHeights: Object.fromEntries([...document.querySelectorAll('main section')].map((s, i) => { const c = getComputedStyle(s);" +
    " const edges = ['paddingTop', 'paddingBottom', 'borderTopWidth', 'borderBottomWidth'].reduce((sum, k) => sum + parseFloat(c[k]), 0);" +
    " return [s.id || ('section-' + i), Math.round(s.getBoundingClientRect().height - edges)]; }))," +
    " revealsShown: document.querySelectorAll('.reveal.is-visible').length, reveals: document.querySelectorAll('.reveal').length," +
    " doc: document.documentElement.scrollWidth + '/' + innerWidth, cvDrawn: document.documentElement.classList.contains('cv-drawn')," +
    " cvSections: document.querySelectorAll('.cv-auto').length }))()");
  console.log(JSON.stringify({ width, mode: "scroll", steps, endY: last.y, scrollHeightStart: first.h, scrollHeightEnd: last.h,
    heightChanges, readings, fading, hiddenInView, ...end, shots: shots.length }));
  await chrome.send("Target.closeTarget", { targetId });
}

(async () => {
  if (shotsDir) fs.mkdirSync(shotsDir, { recursive: true });
  const chrome = startChrome();
  try {
    for (const width of widths) {
      if (process.argv.includes("--scroll")) await fullScroll(chrome, width); else await anchors(chrome, width);
    }
  } finally { chrome.stop(); }
})();
