#!/usr/bin/env node
// Repeats AVA's page-speed check locally: loads pages served by tools/time-first-screen.cjs in a real
// headless Chrome, as a first-time visitor on a phone (390x844, mobile, 4x slower CPU) and on a desktop
// (1280x800, full CPU speed), and prints how long each page could not answer a tap (tbt) beside fcp, lcp
// and cls. Not a test (it needs Chrome), so it lives outside tests/; tests/test_blocking_time.cjs covers
// the arithmetic (tools/_blocking-time.cjs) the page runs.
//
// Usage:  node tools/run-speed-chrome.cjs [--no-sandbox] [--runs 3] [--cpu 4] [--rtt 165] [--mbps 9]
//           [--budget 300] [--busy=<ms>] [--late-font=<ms>] [--attribute] [--widths 390,1280] [--chrome PATH] PAGE ...
//   PAGE   a path such as /about.html (default: /about.html /index.html)
//   --runs   loads per page and width (default 3), each in a fresh tab of one fresh Chrome profile
//   --cpu    the phone's CPU slowdown, Emulation.setCPUThrottlingRate (default 4; desktop is never slowed)
//   --rtt / --mbps  the network, applied by the time-first-screen server to every response (default
//            165 ms extra round trip and 9 Mbps down, a fast-4G connection)
//   --budget the tbt budget in ms (default 300); verdict is blockingVerdict() from tools/_blocking-time.cjs
//   --busy=<ms>  POSITIVE CONTROL: one synchronous loop of <ms> right after FCP; the verdict must fail
//   --late-font=<ms>  the server's stand-in web font, answered <ms> after it is asked for (see
//            time-first-screen.cjs): this Chrome has no internet, so without it no web font ever arrives
//   --attribute  also records a Chrome trace of each load and prints what the main thread did inside its
//            long tasks (ParseHTML, ParseStyleSheet, RecalculateStyles, Layout, Paint, EvaluateScript,
//            GC, Fonts, Images, Other), ms of self time, plus the busiest trace event names
//   --chrome PATH (or CHROME_PATH); default Playwright's chromium_headless_shell, else Google Chrome.
//   --no-sandbox passes Chrome's own flag: needed when this runs inside another sandbox.
//   --tap    at phone widths, clicks the menu button (.nav-toggle) the moment DOMContentLoaded fires and
//            adds tapMs (how long until aria-expanded="true"; null if it never opened within TAP_WAIT_MS)
// Prints one JSON line per load: page, width, run, fcp, lcp, cls, boot, mounted (null except on golsz-app.html),
// tbt, longest, longtasks, capped, verdict. `--cpu 1 --rtt 150 --mbps 1.6` is time-first-screen.cjs's budget
// connection (no CPU slowdown), so its BUDGETS (home LCP, app boot and mounted, CLS) can be read from this too.
// Exit code 1 when a load gave no reading, failed its budget, or (with --tap) did not open the menu.
// Chrome talks over a private pipe and every host but this Mac goes to a proxy that is not there, so the
// page cannot reach the internet (web fonts fail, as in the other tools); the server binds to 127.0.0.1.
"use strict";

const { spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { blockingVerdict } = require("./_blocking-time.cjs");

const DEFAULTS = { runs: 3, cpu: 4, rttMs: 165, mbps: 9, budget: 300, widths: [390, 1280] };
const TIMING_WAIT_MS = 60000; // a load that sends no timing line by then is reported as no reading
const TRACE_CATEGORIES = ["-*", "devtools.timeline", "disabled-by-default-devtools.timeline", "v8.execute", "v8",
  "blink.user_timing", "loading", "toplevel", "blink", "fonts"].join(",");
// Trace event name -> the category printed by --attribute. Anything else is "Other".
const BUCKETS = [
  ["ParseHTML", /^ParseHTML$/],
  ["ParseStyleSheet", /^ParseAuthorStyleSheet$/],
  ["RecalculateStyles", /^(UpdateLayoutTree|RecalculateStyles|ScheduleStyleRecalculation|Document::recalcStyle|Document::updateStyle|Document::rebuildLayoutTree)$|^StyleEngine::/],
  ["Layout", /^(Layout|UpdateLayout|LocalFrameView::performLayout)$|^InlineNode::/],
  ["Paint", /^(Paint|PrePaint|Layerize|PaintImage|CompositeLayers|UpdateLayerTree|Commit)$|^Blink\.(CompositingInputs|Compositing|Paint|PrePaint|Layerize)\./],
  ["EvaluateScript", /^(EvaluateScript|v8\.compile|v8\.compileModule|v8\.evaluateModule|v8\.run|V8\.Execute|FunctionCall|TimerFire|EventDispatch|FireAnimationFrame|RunMicrotasks|v8\.callFunction)$/],
  ["GC", /GC/],
  ["Fonts", /font/i],
  ["Images", /^(Decode Image|ImageDecodeTask|Decode LazyPixelRef)$/],
];

const bucketOf = (name) => (BUCKETS.find(([, re]) => re.test(name)) || ["Other"])[0];

function option(name, fallback) {
  const eq = process.argv.find((a) => a.startsWith("--" + name + "="));
  if (eq) return eq.slice(name.length + 3);
  const i = process.argv.indexOf("--" + name);
  return i === -1 ? fallback : process.argv[i + 1];
}
const VALUE_FLAGS = ["--runs", "--cpu", "--rtt", "--mbps", "--budget", "--widths", "--chrome"];
const pages = process.argv.slice(2).filter((a, i, all) => a.startsWith("/") && !VALUE_FLAGS.includes(all[i - 1]));
const runs = Number(option("runs", DEFAULTS.runs));
const cpu = Number(option("cpu", DEFAULTS.cpu));
const rttMs = Number(option("rtt", DEFAULTS.rttMs));
const mbps = Number(option("mbps", DEFAULTS.mbps));
const budget = Number(option("budget", DEFAULTS.budget));
const busyMs = Number(option("busy", 0));
const lateFontMs = option("late-font", null);
const widths = String(option("widths", DEFAULTS.widths.join(","))).split(",").map(Number);
const attribute = process.argv.includes("--attribute");
const tap = process.argv.includes("--tap");
const TAP_WAIT_MS = 10000;
const shell = path.join(os.homedir(), "Library", "Caches", "ms-playwright", "chromium_headless_shell-1194", "chrome-mac", "headless_shell");
const chromePath = option("chrome", process.env.CHROME_PATH || (fs.existsSync(shell) ? shell : "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"));

// The time-first-screen server, and its timing lines one at a time, in the order the loads report.
function startServer() {
  return new Promise((resolve, reject) => {
    const args = [path.join(__dirname, "time-first-screen.cjs"), "0", "--rtt=" + rttMs, "--mbps=" + mbps];
    if (busyMs) args.push("--busy=" + busyMs);
    if (lateFontMs !== null) args.push("--late-font=" + Number(lateFontMs));
    const child = spawn(process.execPath, args, { stdio: ["ignore", "pipe", "inherit"] });
    const lines = [], waiting = [];
    let rest = "", port = null;
    child.stdout.on("data", (chunk) => {
      rest += chunk;
      for (let nl; (nl = rest.indexOf("\n")) >= 0; rest = rest.slice(nl + 1)) {
        const line = rest.slice(0, nl);
        const m = /http:\/\/127\.0\.0\.1:(\d+)/.exec(line);
        if (port === null && m) { port = Number(m[1]); resolve({ port, nextTiming, stop: () => child.kill() }); }
        if (line.startsWith("timing ")) { const w = waiting.shift(); if (w) w(line); else lines.push(line); }
      }
    });
    child.on("exit", () => { if (port === null) reject(new Error("the timing server stopped before it printed its port")); });
    function nextTiming(ms) {
      if (lines.length) return Promise.resolve(lines.shift());
      return new Promise((done) => {
        const timer = setTimeout(() => { waiting.splice(waiting.indexOf(got), 1); done(null); }, ms);
        const got = (line) => { clearTimeout(timer); done(line); };
        waiting.push(got);
      });
    }
  });
}

// One field of a timing line: a number, or null for "-" or a missing field.
function field(line, name) {
  const m = new RegExp("(?:^|\\s)" + name + "=(-|[\\d.]+)(?=\\s|$)").exec(line || "");
  return m && m[1] !== "-" ? Number(m[1]) : null;
}

function startChrome() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "golsz-speed-chrome-"));
  const args = ["--headless=new", "--remote-debugging-pipe", "--user-data-dir=" + profile, "--no-first-run",
    "--no-default-browser-check", "--disable-gpu", "--hide-scrollbars", "--mute-audio", "--disable-extensions",
    "--disable-background-networking", "--proxy-server=http://127.0.0.1:9", "--proxy-bypass-list=localhost;127.0.0.1;[::1]"];
  if (process.argv.includes("--no-sandbox")) args.push("--no-sandbox");
  const chrome = spawn(chromePath, args.concat("about:blank"), { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
  const pending = new Map();
  const listeners = [];
  let nextId = 1;
  let buf = Buffer.alloc(0);
  chrome.stdio[4].on("data", (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    for (let end; (end = buf.indexOf(0)) >= 0; buf = buf.subarray(end + 1)) {
      const msg = JSON.parse(buf.subarray(0, end).toString("utf8"));
      const waiting = msg.id && pending.get(msg.id);
      if (!waiting) { listeners.forEach((fn) => fn(msg)); continue; }
      pending.delete(msg.id);
      if (msg.error) waiting.reject(new Error(msg.error.message)); else waiting.resolve(msg.result);
    }
  });
  chrome.on("exit", () => { pending.forEach((w) => w.reject(new Error("Chrome stopped"))); pending.clear(); });
  chrome.stdio[3].on("error", () => {});
  const send = (method, params, sessionId) => new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    chrome.stdio[3].write(JSON.stringify({ id, method, params: params || {}, ...(sessionId ? { sessionId } : {}) }) + "\0");
  });
  const stop = () => {
    chrome.kill("SIGKILL");
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch (e) {}
  };
  return { send, listeners, stop };
}

// --attribute: self time of every main-thread event inside each task over 50 ms, by category. Trace
// events on one thread nest, so a stack gives each event its parent; self = duration minus children's.
function attributeTrace(events) {
  const mainThreads = new Set(events.filter((e) => e.ph === "M" && e.name === "thread_name" && e.args && e.args.name === "CrRendererMain").map((e) => e.pid + ":" + e.tid));
  const byThread = new Map();
  events.forEach((e) => {
    if (e.ph !== "X" || typeof e.dur !== "number" || !mainThreads.has(e.pid + ":" + e.tid)) return;
    const key = e.pid + ":" + e.tid;
    if (!byThread.has(key)) byThread.set(key, []);
    byThread.get(key).push({ name: e.name, ts: e.ts, dur: e.dur, self: e.dur });
  });
  const categories = {}, names = {}, longTasks = [];
  byThread.forEach((list) => {
    list.sort((a, b) => a.ts - b.ts || b.dur - a.dur);
    const stack = [];
    list.forEach((ev) => {
      while (stack.length && stack[stack.length - 1].ts + stack[stack.length - 1].dur <= ev.ts) stack.pop();
      const parent = stack[stack.length - 1];
      if (parent) parent.self -= ev.dur;
      const isTask = ev.name === "RunTask" || ev.name === "ThreadControllerImpl::RunTask";
      ev.task = parent ? parent.task : (isTask && ev.dur > 50000 ? ev : null);
      if (ev.task === ev) longTasks.push(ev);
      stack.push(ev);
    });
    list.forEach((ev) => {
      if (!ev.task || ev.self <= 0) return;
      const bucket = bucketOf(ev.name);
      categories[bucket] = (categories[bucket] || 0) + ev.self / 1000;
      names[ev.name] = (names[ev.name] || 0) + ev.self / 1000;
    });
  });
  const top = (o, n) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n).map(([name, ms]) => ({ name, ms: Math.round(ms) }));
  return { longTasksInTrace: longTasks.length, longTaskMs: Math.round(longTasks.reduce((s, t) => s + t.dur, 0) / 1000),
    categories: top(categories, 12), topEvents: top(names, 12).map((e) => ({ ...e, category: bucketOf(e.name) })) };
}

// --tap: the first tap a visitor can make while the page still loads. Resolves to the ms from the click to
// aria-expanded="true" on .nav-toggle (the page's own state, read after its handler ran), or null.
function tapMenuOnDomContentLoaded(chrome, sessionId) {
  return new Promise((resolve) => {
    const onEvent = async (m) => {
      if (m.method !== "Page.domContentEventFired" || m.sessionId !== sessionId) return;
      chrome.listeners.splice(chrome.listeners.indexOf(onEvent), 1);
      try {
        const box = await chrome.send("Runtime.evaluate", { returnByValue: true, expression:
          "(() => { const r = document.querySelector('.nav-toggle').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()" }, sessionId);
        const { x, y } = box.result.value;
        const started = Date.now();
        for (const type of ["mousePressed", "mouseReleased"]) {
          await chrome.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 }, sessionId);
        }
        const opened = await chrome.send("Runtime.evaluate", { awaitPromise: true, returnByValue: true, expression:
          "new Promise((done) => { const t = document.querySelector('.nav-toggle'); const at = Date.now();" +
          " (function look() { if (t.getAttribute('aria-expanded') === 'true' && document.querySelector('.mobile-panel.is-open')) return done(true);" +
          " if (Date.now() - at > " + TAP_WAIT_MS + ") return done(false); setTimeout(look, 10); })(); })" }, sessionId);
        resolve(opened.result.value === true ? Date.now() - started : null);
      } catch (e) { resolve(null); }
    };
    chrome.listeners.push(onEvent);
  });
}

async function load(chrome, server, page, width, run) {
  const { targetId } = await chrome.send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await chrome.send("Target.attachToTarget", { targetId, flatten: true });
  const phone = width < 700;
  const height = phone ? 844 : 800;
  await chrome.send("Page.enable", {}, sessionId);
  await chrome.send("Emulation.setDeviceMetricsOverride", { width, height, screenWidth: width, screenHeight: height, deviceScaleFactor: phone ? 2 : 1, mobile: phone }, sessionId);
  await chrome.send("Emulation.setCPUThrottlingRate", { rate: phone ? cpu : 1 }, sessionId);
  const trace = [];
  let traceDone = null;
  const onMessage = (m) => {
    if (m.method === "Tracing.dataCollected" && m.sessionId === sessionId) trace.push(...m.params.value);
    if (m.method === "Tracing.tracingComplete" && m.sessionId === sessionId && traceDone) traceDone();
  };
  chrome.listeners.push(onMessage);
  const tapped = tap && phone ? tapMenuOnDomContentLoaded(chrome, sessionId) : null;
  if (attribute) await chrome.send("Tracing.start", { categories: TRACE_CATEGORIES, transferMode: "ReportEvents" }, sessionId);
  const timing = server.nextTiming(TIMING_WAIT_MS);
  await chrome.send("Page.navigate", { url: "http://127.0.0.1:" + server.port + page }, sessionId);
  const line = await timing;
  const tapMs = tapped ? await tapped : undefined;
  let attribution;
  if (attribute) {
    const complete = new Promise((r) => { traceDone = r; });
    await chrome.send("Tracing.end", {}, sessionId);
    await Promise.race([complete, new Promise((r) => setTimeout(r, 20000))]);
    attribution = attributeTrace(trace);
  }
  chrome.listeners.splice(chrome.listeners.indexOf(onMessage), 1);
  await chrome.send("Target.closeTarget", { targetId });
  const tbt = field(line, "tbt");
  const verdict = blockingVerdict({ tbt, budget });
  return { page, width, run, cpu: phone ? cpu : 1, fcp: field(line, "fcp"), lcp: field(line, "lcp"), cls: field(line, "cls"),
    boot: field(line, "boot"), mounted: field(line, "mounted"), tbt, longest: field(line, "longest"), longtasks: field(line, "longtasks"), capped: field(line, "tbtCapped") === 1,
    busy: busyMs || 0, budget, ...(tapMs !== undefined ? { tapMs } : {}), verdict: verdict.verdict, reason: verdict.reason, ...(attribution ? { attribution } : {}), ...(line ? {} : { error: "no timing line within " + TIMING_WAIT_MS / 1000 + " s" }) };
}

async function main() {
  if (!fs.existsSync(chromePath)) throw new Error("Chrome not found at " + chromePath + " (use --chrome PATH)");
  const list = pages.length ? pages : ["/about.html", "/index.html"];
  const server = await startServer();
  const chrome = startChrome();
  let bad = 0;
  try {
    const v = await chrome.send("Browser.getVersion");
    console.log(JSON.stringify({ browser: v.product, cpu, rttMs, mbps, budget, busy: busyMs || 0, lateFontMs: lateFontMs === null ? null : Number(lateFontMs), runs, widths }));
    for (const width of widths) {
      for (const page of list) {
        for (let run = 1; run <= runs; run++) {
          const out = await load(chrome, server, page, width, run);
          if (out.verdict !== "pass" || out.tapMs === null) bad++;
          console.log(JSON.stringify(out));
        }
      }
    }
  } finally {
    chrome.stop();
    server.stop();
  }
  process.exitCode = bad ? 1 : 0;
}

if (require.main === module) main().catch((e) => { console.error(String(e.message || e)); process.exitCode = 1; });

module.exports = { attributeTrace, field, startChrome, DEFAULTS };
