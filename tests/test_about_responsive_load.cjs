// /about.html must answer a tap within 300 ms while it loads on a phone (AVA job 294, t2).
//
// AVA's speed check measured 641 ms of blocking time on /about.html (390 px, 4x slower CPU). The likely
// cost (not reproduced offline) is style, layout and paint for the whole long page, done again when the
// web font arrives. Two changes keep that off the main thread, and this suite holds them:
//   1. js/main.js is loaded with `defer` (as index.html does). main.js starts on DOMContentLoaded, which
//      fires after deferred scripts run, so its behaviour is the same.
//   2. On a phone (the rule sits in a max-width media query narrower than 900 px, so desktop draws every
//      section as before), every section after the hero carries `.cv-auto` (content-visibility: auto), so
//      the browser skips it until it nears the screen. Until then it counts as its stand-in height,
//      `contain-intrinsic-size: auto var(--cv-height)`, and each section sets its own --cv-height (its
//      measured content height at 390 px): a missing one would collapse the section, and a generic 900 px
//      made the page 2,457 px longer than it is at 390 px, so the scrollbar shrank as the page was scrolled. The
//      header and the hero never carry the class: the first view must always be drawn.
// The nav's anchors (about.html#product, #how-it-works, #about-section) must still find their sections.
// Re-measure the stand-ins after changing a section: tools/check-about-anchors.cjs --scroll.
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
const INTRINSIC = /contain-intrinsic-size:\s*auto\s+var\(--cv-height\)/;
const OWN_HEIGHT = /(?:^|;)\s*--cv-height:\s*([1-9]\d*)px\s*(?:;|$)/;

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
  ok(INTRINSIC.test(r.body), "'" + r.selector + "' sets contain-intrinsic-size: auto var(--cv-height) beside content-visibility: auto");
}
// Phones only: the stand-ins are measured at 390 px, and desktop had no blocking time to save.
const phoneOnly = /@media\s*\(max-width:\s*(\d+)px\)\s*\{\s*\.cv-auto\s*\{[^}]*content-visibility:\s*auto/.exec(CSS);
ok(phoneOnly && Number(phoneOnly[1]) < 900, "the ." + CLASS + " rule sits in @media (max-width: <900px), so desktop draws every section");
ok(cvRules.length === 1, "only that one rule turns content-visibility: auto on (found " + cvRules.length + ")");
const marked = tagsWithClass(ABOUT);
ok(marked.length > 0, "about.html puts ." + CLASS + " on its sections below the first view");
for (const tag of marked) {
  const inline = (/\bstyle="([^"]*)"/.exec(tag) || [])[1] || "";
  ok(OWN_HEIGHT.test(inline), "sets its own --cv-height: <px> (its measured content height at 390 px): " + tag.slice(0, 80));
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
