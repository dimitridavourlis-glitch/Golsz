// WCAG contrast read from the app's own theme blocks (the CSS template string's :root and
// html[data-theme="light"]), so a check measures the values the browser gets. Shared module,
// not a suite (run-all.cjs only runs test_*.cjs). Same arithmetic as test_public_passport_contrast.cjs.

function themeVars(src, selector) {
  const start = src.indexOf(selector + " {");
  if (start < 0) throw new Error("CSS block not found: " + selector);
  const css = src.slice(start, src.indexOf("\n  }", start)).replace(/\/\*[\s\S]*?\*\//g, "");
  const out = {};
  const re = /(--[\w-]+):\s*([^;]+);/g;
  let m;
  while ((m = re.exec(css))) out[m[1]] = m[2].trim();
  return out;
}
const themes = (src) => ({ dark: themeVars(src, ":root"), light: themeVars(src, 'html[data-theme="light"]') });

// [r,g,b,a] from #rrggbb or rgb()/rgba(); anything else (a gradient) is an error.
function parse(v) {
  let m = /^#([0-9a-f]{6})$/i.exec(v);
  if (m) return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)).concat(1);
  m = /^rgba?\(([^)]+)\)$/.exec(v);
  if (m) { const n = m[1].split(",").map(Number); return [n[0], n[1], n[2], n.length > 3 ? n[3] : 1]; }
  throw new Error("cannot parse colour: " + v);
}
// A translucent colour laid over an opaque one.
const blend = (fg, bg) => [0, 1, 2].map((i) => fg[i] * fg[3] + bg[i] * (1 - fg[3])).concat(1);
const lum = (c) => {
  const [r, g, b] = c.slice(0, 3).map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };

// Contrast of text var `fg` on the stack of background vars, bottom first (e.g. ["--pitch", "--amber-wash"]).
function textOn(vars, fg, layers) {
  const bg = layers.map((v) => parse(vars[v])).reduce((under, over) => blend(over, under));
  return ratio(parse(vars[fg]), bg);
}

module.exports = { themes, parse, blend, ratio, textOn };
