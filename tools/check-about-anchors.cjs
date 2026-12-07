#!/usr/bin/env node
// Clicks the nav links Product, How it works and About on /about.html (the phone menu's links at 390 px, the
// header's at 1280 px) and prints where each target section's top lands (0 = at the top of the window) and
// whether initAnchorLanding() (js/main.js) drew every .cv-auto section first. AVA job 294 t2: without it,
// #about-section landed about one screen off (-839 at 390, -994 at 1280).
// Usage: python3 -m http.server <port> --bind 127.0.0.1 (from the repo root), then
//        node tools/check-about-anchors.cjs <port> [--no-sandbox]
// Chrome comes from tools/run-speed-chrome.cjs (same binary, flags and private pipe).
"use strict";
const { startChrome } = require("./run-speed-chrome.cjs");
const port = process.argv[2];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const chrome = startChrome();
  try {
    for (const width of [390, 1280]) {
      for (const id of ["product", "how-it-works", "about-section"]) {
        const { targetId } = await chrome.send("Target.createTarget", { url: "about:blank" });
        const { sessionId } = await chrome.send("Target.attachToTarget", { targetId, flatten: true });
        const ev = (expression) => chrome.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId).then((r) => r.result.value);
        await chrome.send("Page.enable", {}, sessionId);
        await chrome.send("Emulation.setDeviceMetricsOverride", { width, height: width < 700 ? 844 : 800, deviceScaleFactor: 1, mobile: width < 700 }, sessionId);
        await chrome.send("Page.navigate", { url: "http://127.0.0.1:" + port + "/about.html" }, sessionId);
        await sleep(2500);
        const sel = width < 700 ? '.mobile-panel a[href="about.html#' + id + '"]' : '.site-header .nav-links a[href="about.html#' + id + '"]';
        if (width < 700) await ev("document.querySelector('.nav-toggle').click()");
        const out = await ev("(async () => { const a = document.querySelector('" + sel.replace(/'/g, "\\'") + "'); if (!a) return 'no link'; a.click(); await new Promise(r => setTimeout(r, 2500));" +
          " const t = document.getElementById('" + id + "').getBoundingClientRect().top; return { top: Math.round(t), scrollY: Math.round(scrollY), drawn: document.documentElement.classList.contains('cv-drawn'), hash: location.hash }; })()");
        console.log(JSON.stringify({ width, id, ...((typeof out === "object") ? out : { error: out }) }));
        await chrome.send("Target.closeTarget", { targetId });
      }
    }
  } finally { chrome.stop(); }
})();
