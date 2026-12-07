// /about.html must answer a tap within 300 ms while it loads on a phone (AVA job 294, t2).
//
// AVA's speed check measured 641 ms of blocking time on /about.html (390 px, 4x slower CPU): on a slow
// CPU most of this long static page's cost is style, layout and paint for the whole document, done again
// when the web font arrives. Two changes keep that off the main thread, and this suite holds them:
//   1. js/main.js is loaded with `defer` (as index.html does). main.js starts on DOMContentLoaded, which
//      fires after deferred scripts run, so its behaviour is the same.
//   2. Every section after the hero carries `.cv-auto` (content-visibility: auto), so the browser skips it
//      until it nears the screen. Each one needs an intrinsic size (its stand-in height until then; `auto`
//      keeps the real one once drawn) or the page would collapse and the scrollbar jump. The header and the
//      hero never carry it: the first view must always be drawn.
// The nav's anchors (about.html#product, #how-it-works, #about-section) must still find their sections.
//
// Run against a copy (e.g. a mutant under node_modules/.cache) with ABOUT_LOAD_ROOT=<dir holding
// about.html, css/styles.css and js/main.js>.
"use strict";
const fs = require("fs");
const path = require("path");

const root = process.env.ABOUT_LOAD_ROOT || path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
const ABOUT = read("about.html");
const CSS = read("css/styles.css").replace(/\/\*[\s\S]*?\*\//g, "");
const MAIN_JS = read("js/main.js");
const CLASS = "cv-auto";

let n = 0, failed = 0;
function ok(cond, msg) { n++; if (!cond) { failed++; console.log("FAIL: " + msg); } }

const classesOf = (tag) => ((/\bclass="([^"]*)"/.exec(tag) || [])[1] || "").split(/\s+/).filter(Boolean);
const idOf = (tag) => (/\bid="([^"]*)"/.exec(tag) || [])[1] || null;
const tagsWithClass = (html) => (html.match(/<[a-z][^>]*>/gi) || []).filter((t) => classesOf(t).includes(CLASS));

// Every CSS rule (selector, body); @media wrappers are skipped, their inner rules kept.
const rules = [];
for (const m of CSS.matchAll(/([^{}]+)\{([^{}]*)\}/g)) rules.push({ selector: m[1].trim(), body: m[2] });
const INTRINSIC = /contain-intrinsic-size:\s*auto\s+\d+(?:\.\d+)?(?:px|rem|em|vh|svh|dvh)\b/;

console.log("-- js/main.js is deferred --");
const mainScripts = ABOUT.match(/<script\b[^>]*\bsrc="(?:\/)?js\/main\.js[^"]*"[^>]*>/gi) || [];
ok(mainScripts.length === 1, "about.html loads js/main.js exactly once (found " + mainScripts.length + ")");
ok(mainScripts.every((t) => /\sdefer\b/.test(t)), "about.html loads js/main.js with defer: " + mainScripts.join(" "));
ok(/document\.addEventListener\(\s*"DOMContentLoaded"/.test(MAIN_JS),
  "js/main.js starts on DOMContentLoaded, so deferring it does not change when it runs");

console.log("-- the content-visibility class always has an intrinsic size --");
const cvRules = rules.filter((r) => /content-visibility:\s*auto/.test(r.body));
ok(cvRules.length > 0, "css/styles.css has a content-visibility: auto rule");
ok(cvRules.some((r) => r.selector.split(",").map((s) => s.trim()).includes("." + CLASS)),
  "the content-visibility: auto rule is ." + CLASS);
for (const r of cvRules) {
  ok(INTRINSIC.test(r.body), "'" + r.selector + "' sets contain-intrinsic-size: auto <length> beside content-visibility: auto");
}
const marked = tagsWithClass(ABOUT);
ok(marked.length > 0, "about.html puts ." + CLASS + " on its sections below the first view");
for (const tag of marked) {
  const inline = (/\bstyle="([^"]*)"/.exec(tag) || [])[1] || "";
  const own = /contain-intrinsic-size/.test(inline) ? INTRINSIC.test("contain-intrinsic-size:" + inline.split("contain-intrinsic-size:")[1]) : null;
  const fromRule = cvRules.some((r) => r.selector.split(",").map((s) => s.trim()).includes("." + CLASS) && INTRINSIC.test(r.body));
  ok(own === null ? fromRule : own, "has an intrinsic size: " + tag.slice(0, 80));
  ok(/^<section\b/i.test(tag), "only <section> tags carry ." + CLASS + ": " + tag.slice(0, 80));
}

console.log("-- the first view is always drawn --");
const header = (/<header class="site-header">[\s\S]*?<\/header>/.exec(ABOUT) || [""])[0];
ok(header.length > 0, "about.html has the shared header");
ok(tagsWithClass(header).length === 0, "the header carries no ." + CLASS);
const main = (/<main\b[^>]*>([\s\S]*?)<\/main>/.exec(ABOUT) || [, ""])[1];
const sections = main.match(/<section\b[^>]*>/gi) || [];
ok(sections.length >= 2 && classesOf(sections[0]).includes("page-hero"), "the first section in <main> is the hero");
ok(sections.length > 0 && !classesOf(sections[0]).includes(CLASS), "the hero does not carry ." + CLASS + ": " + sections[0]);
ok(tagsWithClass((/<section class="page-hero[\s\S]*?<\/section>/.exec(ABOUT) || [""])[0]).length === 0,
  "nothing inside the hero carries ." + CLASS);
for (const s of sections.slice(1)) {
  ok(classesOf(s).includes(CLASS), "a section after the hero carries ." + CLASS + ": " + s.slice(0, 80));
}
const footer = (/<footer class="site-footer">[\s\S]*?<\/footer>/.exec(ABOUT) || [""])[0];
ok(tagsWithClass(footer).length === 0, "the footer carries no ." + CLASS);

console.log("-- the nav's anchors still land on their sections --");
for (const id of ["product", "how-it-works", "about-section"]) {
  const targets = (ABOUT.match(new RegExp('\\sid="' + id + '"', "g")) || []).length;
  ok(targets === 1, "about.html has exactly one id=\"" + id + "\" (found " + targets + ")");
  ok(sections.some((s) => idOf(s) === id), "#" + id + " is a <section> in <main>");
  ok(new RegExp('href="about\\.html#' + id + '"').test(header + footer), "the header or footer links to about.html#" + id);
}

// A jump worked out from 900px stand-ins landed 290-370px low (seen in a browser, 2026-12-07), so every
// section is drawn (.cv-drawn) before a jump to an anchor: on arrival with a hash, and on a same-page click.
const landing = (/function initAnchorLanding\(\) \{[\s\S]*?\n  \}/.exec(MAIN_JS) || [""])[0];
ok(/initAnchorLanding\(\);/.test(MAIN_JS) && landing.length > 0, "js/main.js runs initAnchorLanding()");
ok(/if \(location\.hash\) root\.classList\.add\("cv-drawn"\)/.test(landing), "a hash on arrival draws every section first");
ok(/addEventListener\("click"[\s\S]*link\.pathname === location\.pathname\) root\.classList\.add\("cv-drawn"\)/.test(landing),
  "a click on a link to an #id on this page draws every section first");
ok(rules.some((r) => r.selector === ".cv-drawn ." + CLASS && /content-visibility:\s*visible/.test(r.body)),
  "css/styles.css: .cv-drawn ." + CLASS + " { content-visibility: visible }");

console.log((n - failed) + "/" + n + " passed");
process.exit(failed ? 1 : 0);
