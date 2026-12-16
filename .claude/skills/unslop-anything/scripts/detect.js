#!/usr/bin/env node
"use strict";

// Dr. Unslopovich's static detector. Reads mobile source (SwiftUI, UIKit,
// Jetpack Compose, Android XML, React Native, Expo, Flutter, Ionic) and flags
// patterns that make an app look generated or behave like a website.
// No dependencies, no network, no model. It reads code; it never runs the app.

const fs = require("fs");
const path = require("path");

const VERSION = 1;
// The package version that --version prints. The skill folder ships on its own, without the root package.json, so
// it keeps its own copy; a test checks that it matches package.json.
const PACKAGE_VERSION = "3.4.1";

const STACK_BY_EXT = {
  ".swift": "swift",
  ".kt": "kotlin",
  ".kts": "kotlin",
  ".dart": "dart",
  ".tsx": "js",
  ".jsx": "js",
  ".ts": "js",
  ".js": "js",
  ".mjs": "js",
  ".mts": "js", // issue #416
  ".cts": "js",
  ".cjs": "js",
  ".vue": "web",
  ".svelte": "web",
  ".astro": "web",
  ".html": "web",
  ".twig": "web",
  ".njk": "web",
  ".liquid": "web",
  ".hbs": "web",
  ".handlebars": "web",
  ".ejs": "web",
  ".htm": "web", // issue #416
  ".xml": "xml",
  ".css": "css",
  ".scss": "css",
  ".less": "css",
  ".pcss": "css", // issue #416: PostCSS, plain CSS syntax
  ".postcss": "css",
};

// Server-rendered templates whose last extension is not markup on its own:
// a bare .php or .erb file may hold no HTML at all.
const STACK_BY_SUFFIX = {
  ".blade.php": "web",
  ".html.erb": "web",
};

function stackForFile(file) {
  const name = path.basename(file).toLowerCase();
  for (const [suffix, stack] of Object.entries(STACK_BY_SUFFIX)) {
    if (name.endsWith(suffix) && name.length > suffix.length) return stack;
  }
  return STACK_BY_EXT[path.extname(name)];
}

const SKIP_DIRS = new Set([
  "node_modules", ".git", "Pods", "build", "dist", ".expo", ".dart_tool",
  "DerivedData", ".gradle", ".idea", ".vscode", "coverage", "vendor", ".next",
  "www", ".unslop-anything", ".unslopovich", "Carthage", ".build", "generated", "__generated__",
]);

// A bare name such as Story.tsx or Mock.ts is a real component, so a separator is required (issue #453).
const TEST_FILE = /[./_-](test|tests|spec|stories|story|preview|previews|fixture|fixtures|mock|mocks)\.[a-z]+$|_test\.dart$|PreviewParameterProvider\.kt$/i;
const TEST_FILE_NATIVE = /(?:Tests?|Previews)\.(?:swift|kt)$/;
const TEST_DIR = /^(?:__tests__|__mocks__|__fixtures__|test|tests|testing|fixtures|mocks|androidTest|testDebug|UITests|e2e)$/;

const SEVERITY_RANK = { critical: 0, noticeable: 1, minor: 2 };

// ---------- helpers ----------

function hexToHsl(hex) {
  const n = parseInt(hex, 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
  else if (max === g) h = ((b - r) / d + 2) * 60;
  else h = ((r - g) / d + 4) * 60;
  return { h, s, l };
}

// Six-digit hex colors in a snippet: #RRGGBB, 0xFFRRGGBB, Color(0xRRGGBB),
// and #AARRGGBB in Android XML. #RRGGBBAA drops its alpha, and the short
// forms expand (#RGB -> #RRGGBB, #RGBA -> #RRGGBB) so alpha and short
// colors are read the same way as #RRGGBB. 0xRRGGBB is read too, after the
// 0xFF form, so an eight-digit 0xFFRRGGBB is never misread as 0xFFRRGG.
function hexColors(snippet, stack) {
  const out = [];
  const re = stack === "xml"
    ? /#(?:[0-9a-fA-F]{2})?([0-9a-fA-F]{6})\b|0x[fF]{2}([0-9a-fA-F]{6})\b|0x([0-9a-fA-F]{6})\b/g
    : /#([0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})\b|0x[fF]{2}([0-9a-fA-F]{6})\b|0x([0-9a-fA-F]{6})\b/g;
  let m;
  while ((m = re.exec(snippet))) {
    let hex = m[1] || m[2] || m[3];
    if (hex.length === 8) hex = hex.slice(0, 6);
    else if (hex.length === 4) hex = hex.slice(0, 3).split("").map((c) => c + c).join("");
    else if (hex.length === 3) hex = hex.split("").map((c) => c + c).join("");
    out.push(hex.toUpperCase());
  }
  return out;
}

// rgb()/rgba(), hsl()/hsla() and oklch()/oklab() colors in a snippet, as
// uppercase hex, so they can go through the same checks as hex stops. Commas or spaces both work
// (`rgb(124, 58, 237)`, `rgb(124 58 237 / 50%)`, `hsl(262 83% 58%)`, or Tailwind
// `rgb(124_58_237)`); alpha is ignored.
function cssFunctionColors(snippet) {
  const out = [];
  const num = "([+-]?(?:\\d+\\.?\\d*|\\.\\d+))";
  const sep = "(?:\\s+|\\s*[,_]\\s*)";
  const re = new RegExp(`\\b(rgba?|hsla?)\\(\\s*${num}(%|deg|grad|rad|turn)?${sep}${num}(%)?${sep}${num}(%)?`, "gi");
  const hex2 = (v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0");
  let m;
  while ((m = re.exec(snippet))) {
    const [, fn, a, aUnit, b, bPct, c, cPct] = m;
    let r, g, bl;
    if (fn[0].toLowerCase() === "r") {
      const channel = (v, pct) => (pct ? (parseFloat(v) * 255) / 100 : parseFloat(v));
      [r, g, bl] = [channel(a, aUnit === "%"), channel(b, bPct), channel(c, cPct)];
    } else {
      const toDeg = { turn: 360, rad: 180 / Math.PI, grad: 0.9 }[(aUnit || "").toLowerCase()] || 1;
      const h = ((((parseFloat(a) * toDeg) % 360) + 360) % 360) / 360;
      const sat = Math.min(1, Math.max(0, parseFloat(b) / 100));
      const lig = Math.min(1, Math.max(0, parseFloat(c) / 100));
      const q = lig < 0.5 ? lig * (1 + sat) : lig + sat - lig * sat;
      const p = 2 * lig - q;
      const hue = (t) => {
        t = (t + 1) % 1;
        if (t < 1 / 6) return p + (q - p) * 6 * t;
        if (t < 1 / 2) return q;
        if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
        return p;
      };
      [r, g, bl] = [hue(h + 1 / 3) * 255, hue(h) * 255, hue(h - 1 / 3) * 255];
    }
    out.push((hex2(r) + hex2(g) + hex2(bl)).toUpperCase());
  }
  // oklch(L C H) and oklab(L a b), converted to sRGB and clamped to its gamut.
  // L may be a percent and is clamped to 0..1, with 0 and 1 read as black and
  // white; C, a and b may be percents of 0.4; negative C is 0; `none` is 0. A
  // color with a chroma under 0.04 is a near-gray and is skipped.
  const okNum = "([+-]?(?:\\d+\\.?\\d*|\\.\\d+)(?:e[+-]?\\d+)?|none)";
  const okSep = "(?:\\s+|\\s*_\\s*)";
  const okRe = new RegExp(`\\b(oklch|oklab)\\(\\s*${okNum}(%)?${okSep}${okNum}(%)?${okSep}${okNum}(%|deg|grad|rad|turn)?`, "gi");
  const value = (v) => (v.toLowerCase() === "none" ? 0 : parseFloat(v));
  const gamma = (v) => (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055) * 255;
  while ((m = okRe.exec(snippet))) {
    const [, fn, l, lPct, x, xPct, y, yUnit] = m;
    const L = Math.min(1, Math.max(0, lPct ? value(l) / 100 : value(l)));
    if (L === 0 || L === 1) {
      out.push(L ? "FFFFFF" : "000000");
      continue;
    }
    let a, b;
    if (fn.toLowerCase() === "oklch") {
      const chroma = Math.max(0, xPct ? (value(x) * 0.4) / 100 : value(x));
      if (yUnit === "%") continue;
      const toRad = ({ turn: 360, rad: 180 / Math.PI, grad: 0.9 }[(yUnit || "").toLowerCase()] || 1) * (Math.PI / 180);
      [a, b] = [chroma * Math.cos(value(y) * toRad), chroma * Math.sin(value(y) * toRad)];
    } else {
      if (yUnit && yUnit !== "%") continue;
      [a, b] = [xPct ? (value(x) * 0.4) / 100 : value(x), yUnit ? (value(y) * 0.4) / 100 : value(y)];
    }
    if (Math.hypot(a, b) < 0.04) continue;
    const lc = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const mc = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const sc = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
    const rgb = [
      4.0767416621 * lc - 3.3077115913 * mc + 0.2309699292 * sc,
      -1.2684380046 * lc + 2.6097574011 * mc - 0.3413193965 * sc,
      -0.0041960863 * lc - 0.7034186147 * mc + 1.707614701 * sc,
    ].map((v) => hex2(gamma(Math.min(1, Math.max(0, v)))));
    out.push(rgb.join("").toUpperCase());
  }
  return out;
}

// Flutter's Color.fromARGB(a, r, g, b) and Color.fromRGBO(r, g, b, opacity) in a
// snippet, as uppercase hex, so they go through the same checks as
// Color(0xFFRRGGBB). Alpha and opacity are dropped, as they are for hex, and
// may be any expression. A channel that is not a literal (a variable, an
// expression) skips the color. Flutter keeps the low eight bits of a channel.
function flutterColors(snippet) {
  const out = [];
  const re = /\bColor\.from(ARGB|RGBO)\(/g;
  let m;
  while ((m = re.exec(snippet))) {
    const open = m.index + m[0].length - 1;
    const end = closeIndex(snippet.slice(0, open + 500), open);
    if (end < 0) continue;
    const close = end - 1;
    // Split on top-level commas only: the opacity may be a call of its own.
    const args = [];
    let depth = 0;
    let start = open + 1;
    for (let i = start; i <= close; i++) {
      const c = snippet[i];
      if ("([{".includes(c)) depth++;
      else if (i === close || (c === "," && depth === 0)) {
        args.push(snippet.slice(start, i).trim());
        start = i + 1;
      } else if (")]}".includes(c)) depth--;
    }
    const rgb = m[1] === "ARGB" ? args.slice(1, 4) : args.slice(0, 3);
    if (args.length < 4 || !rgb.every((c) => /^(?:0x[0-9a-fA-F]+|\d+)$/.test(c))) continue;
    out.push(rgb.map((c) => (Number(c) & 0xff).toString(16).padStart(2, "0")).join("").toUpperCase());
  }
  return out;
}

// SwiftUI's Color(red:green:blue:) in a snippet, as uppercase hex, so it goes
// through the same checks as Color(hex: 0x7C3AED). Components run from 0 to 1
// and are often written as a fraction (124 / 255). A leading color space
// (.sRGB) and a trailing opacity are skipped; a component that is not a
// number skips the color.
function swiftRgbColors(snippet) {
  const out = [];
  const number = "\\d+(?:\\.\\d+)?(?:[eE][+-]?\\d+)?";
  const component = `(${number})(?:\\s*\\/\\s*(${number}))?`;
  const re = new RegExp(`\\bColor\\(\\s*(?:\\.\\w+\\s*,\\s*)?red\\s*:\\s*${component}\\s*,\\s*green\\s*:\\s*${component}\\s*,\\s*blue\\s*:\\s*${component}\\s*[,)]`, "g");
  const hex2 = (value, divisor) => {
    const unit = divisor === undefined ? Number(value) : Number(value) / Number(divisor);
    return Math.round(Math.min(1, Math.max(0, unit)) * 255).toString(16).padStart(2, "0");
  };
  let m;
  while ((m = re.exec(snippet))) {
    if ([m[2], m[4], m[6]].some((divisor) => Number(divisor) === 0)) continue;
    out.push((hex2(m[1], m[2]) + hex2(m[3], m[4]) + hex2(m[5], m[6])).toUpperCase());
  }
  return out;
}

// Jetpack Compose's Color(red = ..., green = ..., blue = ...) in a snippet,
// as uppercase hex, so it goes through the same checks as Color(0xFF7C3AED).
// Components may be ints (0 to 255) or floats (0 to 1, typically ending in f).
// A trailing alpha is skipped; a component that is not a number skips the color.
function composeColors(snippet) {
  const out = [];
  const number = "(?:\\d+(?:\\.\\d+)?|\\.\\d+)(?:[eE][+-]?\\d+)?[fF]?";
  const re = new RegExp(`\\bColor\\(\\s*red\\s*=\\s*(${number})\\s*,\\s*green\\s*=\\s*(${number})\\s*,\\s*blue\\s*=\\s*(${number})\\s*[,)]`, "g");
  let m;
  while ((m = re.exec(snippet))) {
    const raw = [m[1], m[2], m[3]];
    const isFloat = raw.some((c) => /[.fF]/.test(c));
    const hex = raw.map((c) => {
      const num = parseFloat(c);
      if (Number.isNaN(num)) return null;
      if (isFloat) {
        return Math.round(Math.min(1, Math.max(0, num)) * 255).toString(16).padStart(2, "0");
      }
      return Math.round(Math.min(255, Math.max(0, num))).toString(16).padStart(2, "0");
    });
    if (hex.every(Boolean)) out.push(hex.join("").toUpperCase());
  }
  return out;
}

// The purple, indigo, violet and hot-pink band that default AI palettes live in.
function isSlopHue(hex) {
  const { h, s, l } = hexToHsl(hex);
  return s >= 0.35 && l >= 0.2 && l <= 0.85 && h >= 235 && h <= 340;
}

function isSaturated(hex) {
  const { s, l } = hexToHsl(hex);
  return s >= 0.35 && l >= 0.15 && l <= 0.9;
}

// Also the CSS named colors in that band (rebeccapurple, hotpink, ...), which a
// plain \bpurple\b or \bpink\b does not reach, UIKit system colors (.systemPurple, ...)
// and Flutter accent swatches (Colors.purpleAccent, ...).
const SLOP_COLOR_NAME = /(?:\.|Colors\.|Color\.|\b)(?:system)?(purple|deepPurple|indigo|violet|pink|magenta|fuchsia|rebeccapurple|mediumpurple|blueviolet|darkviolet|darkorchid|mediumorchid|hotpink|deeppink|mediumvioletred)(?:Accent)?\b/i;

// Replace comments with spaces, keeping offsets and newlines, so rules never
// match commented-out code. Strings are kept.
function blankComments(text, stack) {
  const out = text.split("");
  const blank = (from, to) => {
    for (let i = from; i < to; i++) if (out[i] !== "\n") out[i] = " ";
  };
  if (stack === "xml") return blankPairs(text, "<!--", "-->");
  let htmlCommentOpen = stack === "web";
  const web = htmlCommentOpen;
  const frontmatter = web ? /^---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/.exec(text) : null;
  const frontmatterEnd = frontmatter ? frontmatter[0].length : 0;
  let rawTag = false;
  let inRaw = false;
  let inTag = false;
  let braces = 0;
  let i = 0;
  let quote = null;
  while (i < text.length) {
    const c = text[i];
    const next = text[i + 1];
    if (quote) {
      if (c === "\\") { i += 2; continue; }
      if (c === quote || (c === "\n" && quote !== "`")) quote = null;
      i++;
      continue;
    }
    if (htmlCommentOpen && c === "<" && text.startsWith("<!--", i)) {
      const close = text.indexOf("-->", i + 4);
      if (close === -1) htmlCommentOpen = false;
      else {
        blank(i, close + 3);
        i = close + 3;
        continue;
      }
    }
    if (c === "/" && next === "/") {
      // Skip URLs such as https:// outside quotes. CSS also permits
      // protocol-relative URLs in url(...); skip the whole unquoted URL so
      // slashes in its path are not mistaken for a line comment.
      if (text[i - 1] === ":") { i += 2; continue; }
      if ((stack === "css" || stack === "web") && /\burl\(\s*$/i.test(text.slice(0, i))) {
        const end = text.indexOf(")", i + 2);
        i = end === -1 ? text.length : end + 1;
        continue;
      }
      const end = text.indexOf("\n", i);
      const stop = end === -1 ? text.length : end;
      blank(i, stop);
      i = stop;
      continue;
    }
    if (c === "/" && next === "*") {
      const end = text.indexOf("*/", i + 2);
      const stop = end === -1 ? text.length : end + 2;
      blank(i, stop);
      i = stop;
      continue;
    }
    if (c === "/" && stack === "js" && isRegexStart(text, i)) {
      i = skipRegex(text, i);
      continue;
    }
    if (stack === "swift" && c === '"' && text[i - 1] === "#") {
      i = skipSwiftRawString(text, i);
      continue;
    }
    if ((c === '"' && TRIPLE_QUOTE_STACKS.has(stack) && text.startsWith('"""', i)) || (c === "'" && stack === "dart" && text.startsWith("'''", i))) {
      i = skipTripleQuoted(text, i, stack === "kotlin" || (stack === "dart" && dartRawQuote(text, i)));
      continue;
    }
    if (web && i >= frontmatterEnd) {
      if (inRaw) {
        if (c === "<" && /^<\/(?:script|style)\b/i.test(text.slice(i, i + 9))) inRaw = false;
      } else if (c === "{") braces++;
      else if (c === "}" && braces > 0) braces--;
      else if (braces === 0) {
        if (!inTag && c === "<" && /[A-Za-z]/.test(next || "")) {
          inTag = true;
          rawTag = /^<(?:script|style)\b/i.test(text.slice(i, i + 8));
        } else if (inTag && c === ">") {
          inTag = false;
          inRaw = rawTag && text[i - 1] !== "/";
        }
      }
      if (c === "`" && !inRaw && !inTag && braces === 0) { i++; continue; }
    }
    if (stack === "dart" && dartRawQuote(text, i)) {
      let k = i + 1;
      while (k < text.length && text[k] !== c && text[k] !== "\n") k++;
      i = text[k] === c ? k + 1 : k;
      continue;
    }
    if (c === '"' || c === "`" || (c === "'" && stack !== "swift")) {
      // An apostrophe between letters is prose (JSX text such as Don't), not a string.
      if (proseApostrophe(text, i)) { i++; continue; }
      quote = c;
    }
    i++;
  }
  return out.join("");
}

// Issue #472: each template language's own comment syntax, picked by file name.
const TEMPLATE_COMMENTS = [
  [[".blade.php"], [["{{--", "--}}"]]],
  [[".twig", ".njk"], [["{#", "#}"]]],
  [[".hbs", ".handlebars"], [["{{!--", "--}}"], ["{{!", "}}"]]],
  [[".ejs", ".html.erb"], [["<%#", "%>"]]],
];

function blankTemplateComments(text, file) {
  const name = path.basename(file).toLowerCase();
  const entry = TEMPLATE_COMMENTS.find(([suffixes]) => suffixes.some((suffix) => name.endsWith(suffix)));
  if (!entry) return text;
  let out = text;
  for (const [open, close] of entry[1]) out = blankPairs(out, open, close);
  return out;
}

// Blanks every open...close pair, keeping offsets and newlines.
function blankPairs(text, open, close) {
  const out = text.split("");
  for (let i = text.indexOf(open); i !== -1; ) {
    const end = text.indexOf(close, i + open.length);
    if (end === -1) break;
    const stop = end + close.length;
    for (let j = i; j < stop; j++) if (out[j] !== "\n") out[j] = " ";
    i = text.indexOf(open, stop);
  }
  return out.join("");
}

const TRIPLE_QUOTE_STACKS = new Set(["swift", "kotlin", "dart"]);

function dartRawQuote(text, i) {
  return (text[i] === "'" || text[i] === '"') && text[i - 1] === "r" && !/[\w$]/.test(text[i - 2] || "");
}

function skipTripleQuoted(text, i, raw) {
  const closer = text.slice(i, i + 3);
  for (let k = i + 3; k < text.length; k++) {
    if (!raw && text[k] === "\\") k++;
    else if (text.startsWith(closer, k)) return k + 3;
  }
  return text.length;
}

// Swift raw strings use #"..."# (or more hashes), including multiline forms.
function skipSwiftRawString(text, i) {
  let hashes = 1;
  while (text[i - 1 - hashes] === "#") hashes++;
  const quote = text.startsWith('"""', i) ? '"""' : '"';
  const marker = "#".repeat(hashes);
  const closing = quote + marker;
  for (let k = i + quote.length; k < text.length; k++) {
    if (text.startsWith(closing, k)) return k + closing.length;
    if (text[k] === "\\" && text.startsWith(marker, k + 1)) k += marker.length + 1;
  }
  return text.length;
}

// Collect string literal contents with their starting offsets. This is used by
// rules that care about a whole literal rather than text inside it. It keeps
// JSX prose apostrophes, Swift interpolation and Swift raw strings from being
// mistaken for ordinary quote delimiters.
function stringLiterals(code, stack) {
  const literals = [];
  const quoteStart = (i) =>
    (stack === "dart" && dartRawQuote(code, i)) || (!proseApostrophe(code, i) && (code[i] === '"' || code[i] === "'" || code[i] === "`"));

  const rawHashes = (i) => {
    if (stack !== "swift" || code[i] !== '"') return 0;
    let count = 0;
    while (code[i - 1 - count] === "#") count++;
    return count;
  };

  const isTriple = (i) =>
    TRIPLE_QUOTE_STACKS.has(stack) && (code[i] === '"' || (code[i] === "'" && stack === "dart")) && code.startsWith(code[i].repeat(3), i);

  const openLiteral = (i, xmlAttributeValue) => {
    const quote = code[i];
    const hashes = rawHashes(i);
    const triple = isTriple(i);
    const delimiter = triple ? quote.repeat(3) : quote;
    return {
      start: i,
      from: i + delimiter.length,
      closer: delimiter + "#".repeat(hashes),
      escapes: stack !== "xml" && hashes === 0 && !(triple && stack === "kotlin") && !(stack === "dart" && dartRawQuote(code, i)),
      interpolates: stack === "swift" && quote === '"' && hashes === 0,
      lineBound: !triple && hashes === 0 && quote !== "`" && !xmlAttributeValue,
    };
  };

  const frames = [];
  // Keep XML attribute detection in this pass so large files stay linear.
  let xmlInTag = false;
  let xmlAwaitingAttributeValue = false;
  let i = 0;
  while (i < code.length) {
    const top = frames[frames.length - 1];
    const c = code[i];
    if (!top) {
      if (stack === "xml" && c === "<") {
        xmlInTag = true;
        xmlAwaitingAttributeValue = false;
      } else if (stack === "xml" && xmlInTag && c === ">") {
        xmlInTag = false;
        xmlAwaitingAttributeValue = false;
      } else if (stack === "xml" && xmlInTag && c === "=") {
        xmlAwaitingAttributeValue = true;
      } else if (
        stack === "xml"
        && xmlAwaitingAttributeValue
        && !/\s/.test(c)
        && c !== '"'
        && c !== "'"
      ) {
        xmlAwaitingAttributeValue = false;
      }
      if (quoteStart(i)) {
        const xmlAttributeValue = stack === "xml" && xmlInTag && xmlAwaitingAttributeValue;
        frames.push(openLiteral(i, xmlAttributeValue));
        if (xmlAttributeValue) xmlAwaitingAttributeValue = false;
        i = frames[frames.length - 1].from;
      } else {
        i++;
      }
    } else if (top.closer === undefined) {
      if (c === "\\" && code[i + 1] === "(") {
        frames.push({ depth: 0 });
        i += 2;
      } else if (quoteStart(i)) {
        frames.push(openLiteral(i));
        i = frames[frames.length - 1].from;
      } else {
        if (c === "(") top.depth++;
        else if (c === ")") {
          if (top.depth === 0) frames.pop();
          else top.depth--;
        }
        i++;
      }
    } else if (top.escapes && c === "\\") {
      if (top.interpolates && code[i + 1] === "(") {
        frames.push({ depth: 0 });
        i += 2;
      } else {
        i += 2;
      }
    } else if (code.startsWith(top.closer, i)) {
      literals.push({ start: top.start, from: top.from, contents: code.slice(top.from, i), closed: true });
      frames.pop();
      i += top.closer.length;
    } else if (top.lineBound && c === "\n") {
      literals.push({ start: top.start, from: top.from, contents: code.slice(top.from, i) });
      frames.pop();
    } else {
      i++;
    }
  }
  while (frames.length) {
    const frame = frames.pop();
    if (frame.closer !== undefined) literals.push({ start: frame.start, from: frame.from, contents: code.slice(frame.from) });
  }
  return literals;
}

// A slash starts a regex literal when it follows an operator, an opening
// bracket, a keyword such as return, or the start of the text.
function isRegexStart(text, i) {
  let j = i - 1;
  while (j >= 0 && (text[j] === " " || text[j] === "\t")) j--;
  if (j < 0 || text[j] === "\n") return text[i + 1] !== ">";
  // Not after <, > or }: those are JSX closing tags and text such as {a}/{b}.
  if ((text[j] === "+" || text[j] === "-") && text[j - 1] === text[j]) return false;
  if ("(,=:[!&|?{;+-*%~^".includes(text[j])) return true;
  const tail = text.slice(Math.max(0, j - 6), j + 1);
  if (/\b(?:return|typeof|case|do|else|in|void|yield|await)$/.test(tail)) return true;
  if (!/(?<![\w$.])of$/.test(tail)) return false;
  let k = j - 2;
  while (k >= 0 && (text[k] === " " || text[k] === "\t" || text[k] === "\n")) k--;
  return k >= 0 && /[\w$)\]}]/.test(text[k]);
}

// Index just past a regex literal starting at i (flags included). Stops at
// the end of the line if the literal is not closed.
function skipRegex(text, i) {
  let inClass = false;
  for (let k = i + 1; k < text.length; k++) {
    const c = text[k];
    if (c === "\n") return k;
    if (c === "\\") { k++; continue; }
    if (c === "[") inClass = true;
    else if (c === "]") inClass = false;
    else if (c === "/" && !inClass) {
      k++;
      while (k < text.length && /[a-z]/i.test(text[k])) k++;
      return k;
    }
  }
  return text.length;
}

function lineStarts(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === "\n") starts.push(i + 1);
  return starts;
}

function lineAt(starts, index) {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= index) lo = mid;
    else hi = mid - 1;
  }
  return lo + 1;
}

function proseApostrophe(text, i) {
  return text[i] === "'" && /[\p{L}\p{M}]$/u.test(text.slice(Math.max(0, i - 2), i)) && /^\p{L}/u.test(text.slice(i + 1, i + 3));
}

// Index of the ">" that closes the tag, skipping any "{...}" attribute expression so an arrow
// function (=>) or a comparison inside it does not end the tag early. -1 when nothing closes it.
function tagEnd(text, from, onExpression) {
  const end = walkTag(text, from, undefined, onExpression);
  return end === -1 ? text.indexOf(">", from) : end;
}

// An element whose class string makes it a card: Bootstrap's "card", or Tailwind's
// rounded + border (or ring-1) + shadow (or bg-card). Variants such as hover: are ignored.
function isClassCard(name, attributes) {
  if (/^(?:input|button|select|textarea|img|picture|video|iframe|hr|label|option)$/i.test(name)) return false;
  // Walk the attributes one by one, so a class="card" inside another attribute's value or a
  // JSX expression is not read as this element's class.
  let value;
  for (const m of attributes.matchAll(/([^\s=/>{}]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|\{\s*(["'`])([^"'`]*)\4\s*\}|\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\}|[^\s>]+))?/g)) {
    if (m[1] === "class" || m[1] === "className") {
      value = m[2] ?? m[3] ?? m[5];
      break;
    }
  }
  if (value === undefined) return false;
  const classes = value.split(/\s+/).filter((c) => c && !c.includes(":"));
  if (classes.includes("card")) return true;
  return classes.some((c) => /^rounded(?:-|$)/.test(c) && c !== "rounded-full" && c !== "rounded-none")
    && classes.some((c) => c === "border" || c === "ring-1")
    && classes.some((c) => c === "bg-card" || (/^shadow(?:-|$)/.test(c) && c !== "shadow-none"));
}

// Find a nested element while skipping attribute values and stopping at the
// outer element's matching close tag.
// tagNames may also be a function (name, attributes) => boolean, to match on a class.
function containsNestedTag(text, from, outerTag, tagNames, rangeEnd = text.length, inExpression = false, nesting = 0) {
  if (nesting > 200) return false;
  const expected = typeof tagNames === "function" ? null : new Set(tagNames);
  const anyTag = /^<(\/?)\s*([A-Za-z][\w:.-]*)(?=[\s/>])/;
  let depth = 1;
  let offset = from;
  let budget = 4 * (rangeEnd - from) + 10000;
  while (offset < rangeEnd) {
    if (inExpression) {
      const skipped = skipExpressionLiteral(text, offset, rangeEnd);
      if (skipped !== offset) {
        offset = skipped;
        continue;
      }
    }
    const start = text.indexOf("<", offset);
    if (start === -1 || start >= rangeEnd) return false;
    const remaining = text.slice(start);
    const tag = anyTag.exec(remaining);
    if (!tag) {
      offset = start + 1;
      continue;
    }
    const expressions = [];
    const end = tagEnd(text, start + tag[0].length, (open, close) => expressions.push([open, close]));
    budget -= (end === -1 ? text.length : end) - start;
    if (budget < 0) return false;
    if (end === -1 || end >= rangeEnd) {
      offset = start + 1;
      continue;
    }
    // A comparison such as `count < limit && <Card />` can look like an
    // opening tag until the later JSX element. Reject that candidate so the
    // scanner can continue at the real `<Card />`.
    if (hasUnexpectedOpenAngle(text, start + tag[0].length, end, expressions)) {
      offset = start + 1;
      continue;
    }
    for (const [open, close] of expressions) {
      if (containsNestedTag(text, open, outerTag, tagNames, close, true, nesting + 1)) return true;
    }
    const closing = tag[1] === "/";
    const name = tag[2];
    const selfClosing = /\/\s*$/.test(text.slice(start + tag[0].length, end));
    if (!closing && (expected ? expected.has(name) : tagNames(name, text.slice(start + tag[0].length, end)))) return true;
    if (name === outerTag) {
      if (closing && --depth === 0) return false;
      if (!closing && !selfClosing) depth++;
    }
    offset = end + 1;
  }
  return false;
}

function hasUnexpectedOpenAngle(text, from, to, expressions) {
  let expressionIndex = 0;
  let quote = null;
  for (let i = from; i < to; i++) {
    const expression = expressions[expressionIndex];
    if (expression && i === expression[0]) {
      i = expression[1];
      expressionIndex++;
      continue;
    }
    const c = text[i];
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = null;
    } else if (c === "'" || c === '"' || c === "`") quote = c;
    else if (c === "<") return true;
  }
  return false;
}

function skipExpressionLiteral(text, at, end) {
  const c = text[at];
  if ((c === "'" || c === '"' || c === "`") && !proseApostrophe(text, at)) {
    for (let i = at + 1; i < end; i++) {
      if (text[i] === "\\") i++;
      else if (text[i] === c) return i + 1;
    }
    return end;
  }
  if (c === "/" && text[at + 1] === "/") {
    const newline = text.indexOf("\n", at + 2);
    return newline === -1 || newline >= end ? end : newline + 1;
  }
  if (c === "/" && text[at + 1] === "*") {
    const close = text.indexOf("*/", at + 2);
    return close === -1 || close >= end ? end : close + 2;
  }
  return at;
}

// Walks an opening tag from `from` and returns the index of its closing ">", or -1. A > inside a
// quoted attribute value (title="a > b") does not end the tag, and a brace inside a string or a
// regex literal in an expression (onLoad={() => f("}")}) does not close it. `own(i, quote)`
// is called for each character outside {...} expressions, with the active quote if any.
function walkTag(text, from, own, onExpression) {
  let depth = 0;
  let quote = null;
  let expressionStart = -1;
  for (let i = from; i < text.length; i++) {
    const c = text[i];
    if (own && depth === 0) own(i, quote);
    if (quote) {
      if (c === "\\" && depth > 0) i++;
      else if (c === quote) quote = null;
    } else if ((c === '"' || c === "'" || (depth > 0 && c === "`")) && !(depth > 0 && proseApostrophe(text, i))) quote = c;
    else if (c === "/" && depth > 0 && regexInExpression(text, i)) i = skipRegex(text, i) - 1;
    else if (c === "{") {
      if (depth === 0) expressionStart = i + 1;
      depth++;
    }
    else if (c === "}" && depth > 0) {
      depth--;
      if (depth === 0 && expressionStart !== -1) {
        onExpression?.(expressionStart, i);
        expressionStart = -1;
      }
    }
    else if (c === ">" && depth === 0) return i;
  }
  return -1;
}

// Like tagEnd, but JSX inside an attribute expression is read as JSX, so an
// apostrophe in its text (<p>Don't stop</p>) is not taken for a quote. -1 when
// nothing closes the tag.
function jsxTagEnd(text, from, onExpression) {
  let quote = null;
  for (let i = from; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === quote) quote = null;
    } else if (c === '"' || c === "'") quote = c;
    else if (c === "{") {
      const close = jsxExpressionEnd(text, i + 1);
      if (close === -1) return -1;
      onExpression?.(i + 1, close);
      i = close;
    } else if (c === ">") return i;
  }
  return -1;
}

// Index of the "}" closing a JSX expression that starts at `from`, or -1.
function jsxExpressionEnd(text, from) {
  let depth = 0;
  for (let i = from; i < text.length; i++) {
    const skipped = skipExpressionLiteral(text, i, text.length);
    if (skipped !== i) {
      i = skipped - 1;
      continue;
    }
    const c = text[i];
    if (c === "/" && regexInExpression(text, i)) i = skipRegex(text, i) - 1;
    else if (c === "{") depth++;
    else if (c === "}") {
      if (depth === 0) return i;
      depth--;
    } else if (c === "<" && /[A-Za-z>]/.test(text[i + 1] ?? "") && jsxCanStart(text, i)) {
      const end = jsxElementEnd(text, i);
      if (end === -1) return -1;
      i = end - 1;
    }
  }
  return -1;
}

// A "<" starts JSX after an operator, an opening bracket, an arrow or
// return; after a value it is a comparison (a <b).
function jsxCanStart(text, i) {
  let j = i - 1;
  while (j >= 0 && /\s/.test(text[j])) j--;
  if (j < 0 || "(,=:?&|{[!".includes(text[j])) return true;
  if (text[j] === ">" && text[j - 1] === "=") return true;
  return /\breturn$/.test(text.slice(Math.max(0, j - 6), j + 1));
}

// Index just past the JSX element starting at `at`, children included, or -1.
function jsxElementEnd(text, at) {
  const name = /^<([A-Za-z][\w:.-]*)?/.exec(text.slice(at, at + 200))[0];
  const open = jsxTagEnd(text, at + name.length);
  if (open === -1) return -1;
  if (text[open - 1] === "/") return open + 1;
  for (let i = open + 1; i < text.length; i++) {
    const c = text[i];
    if (c === "{") {
      i = jsxExpressionEnd(text, i + 1);
      if (i === -1) return -1;
    } else if (c === "<" && text[i + 1] === "/") {
      const close = text.indexOf(">", i);
      return close === -1 ? -1 : close + 1;
    } else if (c === "<" && /[A-Za-z>]/.test(text[i + 1] ?? "")) {
      const end = jsxElementEnd(text, i);
      if (end === -1) return -1;
      i = end - 1;
    }
  }
  return -1;
}

function exactIoniconSparkleValue(value, isAngularBinding = false) {
  // Material's sparkle in React Native's MaterialIcons set is name="auto-awesome" (#728).
  const variants = /^(?:sparkles(?:-outline|-sharp)?|sparkles(?:Outline|Sharp)|auto-awesome|auto-fix-(?:high|normal|off))$/;
  let candidate = value.trim();
  if (candidate.startsWith("{") && candidate.endsWith("}")) {
    candidate = candidate.slice(1, -1).trim();
    if (variants.test(candidate)) return true;
  }
  const quoted = /^(?:"([^"\\]*)"|'([^'\\]*)'|`([^`\\]*)`)$/;
  const inner = quoted.exec(candidate);
  if (inner) candidate = inner[1] ?? inner[2] ?? inner[3];
  // Angular bindings are themselves quoted in templates, so unwrap one
  // additional exact string literal (for example [icon]="'sparkles-outline'").
  // Plain name attributes treat those apostrophes as part of the literal value.
  if (isAngularBinding) {
    const nested = quoted.exec(candidate);
    if (nested) candidate = nested[1] ?? nested[2] ?? nested[3];
  }
  return variants.test(candidate);
}

function isOwnTagAttribute(text, from, index) {
  return ownTagAttributeScanner(text, from)(index);
}

// isOwnTagAttribute for one tag and rising indexes: each call carries on from
// where the last one stopped, so the tag is read once however many are asked.
function ownTagAttributeScanner(text, from) {
  let depth = 0;
  let quote = null;
  let i = from;
  return (index) => {
    for (; i < index; i++) {
      const c = text[i];
      if (quote) {
        if (c === "\\" && depth > 0) i++;
        else if (c === quote) quote = null;
      } else if (c === "/" && depth > 0 && regexInExpression(text, i)) {
        i = skipRegex(text, i) - 1;
      } else if ((c === '"' || c === "'" || (depth > 0 && c === "`")) && !(depth > 0 && proseApostrophe(text, i))) quote = c;
      else if (c === "{") depth++;
      else if (c === "}" && depth > 0) depth--;
    }
    return depth === 0 && quote === null;
  };
}

const ARIA_ATTRIBUTE_ENTITIES = new Map(Object.entries({
  amp: "&", AMP: "&", apos: "'", quot: '"', QUOT: '"',
  bsol: "\\", grave: "`", DiacriticalGrave: "`",
  Tab: "\t", NewLine: "\n", nbsp: "\u00a0", NonBreakingSpace: "\u00a0",
  ensp: "\u2002", emsp: "\u2003", emsp13: "\u2004", emsp14: "\u2005",
  numsp: "\u2007", puncsp: "\u2008", thinsp: "\u2009", ThinSpace: "\u2009",
  hairsp: "\u200a", VeryThinSpace: "\u200a", MediumSpace: "\u205f", ThickSpace: "\u205f\u200a",
}));

// Decode numeric references and named characters that affect blank values or
// string syntax. A label containing &amp;#32; still has text after one pass.
function decodeAriaAttribute(value, stack) {
  const references = /&#(?:[xX]([\da-fA-F]+)|(\d+))(;?)|&([A-Za-z][\dA-Za-z]*);|&(AMP|amp|QUOT|quot|nbsp)(?![\dA-Za-z=;])/g;
  return value.replace(references, (reference, hex, decimal, semicolon, named, legacy) => {
    if (named) return ARIA_ATTRIBUTE_ENTITIES.get(named) ?? reference;
    if (stack !== "web" && !semicolon) return reference;
    if (legacy) {
      return ARIA_ATTRIBUTE_ENTITIES.get(legacy);
    }
    const code = hex === undefined ? Number(decimal) : Number.parseInt(hex, 16);
    return code <= 0x10ffff ? String.fromCodePoint(code) : reference;
  });
}

function decodeAriaString(value, angularBinding) {
  const escapes = { b: "\b", f: "\f", n: "\n", r: "\r", t: "\t", v: "\v", 0: "\0" };
  return value.replace(/\\(?:u\{([\da-fA-F]+)\}|u([\da-fA-F]{4})|x([\da-fA-F]{2})|(\r\n|[\n\r\u2028\u2029])|([\s\S]))/g,
    (escape, point, unicode, byte, newline, character) => {
      // Angular uses its own expression lexer. For example, \x20 becomes "x20".
      if (angularBinding && (point || byte || character === "b" || character === "0")) return escape.slice(1);
      if (newline) return angularBinding ? newline : "";
      if (character !== undefined) return escapes[character] ?? character;
      const code = Number.parseInt(point ?? unicode ?? byte, 16);
      return code <= 0x10ffff ? String.fromCodePoint(code) : escape;
    });
}

// An accessible name or a hidden image satisfies the image-alt check (#585).
function hasImageAriaAlternative(tag, from, stack) {
  if (!/aria-label|aria-hidden/i.test(tag)) return false;
  const attribute = /(?:(v-bind:|:)?(aria-label(?:ledby)?|aria-hidden)|\[attr\.(aria-label(?:ledby)?|aria-hidden)\])(?=[\s=/>]|$)(\s*=\s*)?/iy;
  const textValue = /"([^"]*)"|'([^']*)'|([^\s"'{}=<>]+)/y;
  let previous = "";
  let found = false;
  walkTag(tag, from, (i, quote) => {
    if (found || /\s/.test(tag[i])) return;
    const afterEquals = previous === "=";
    previous = tag[i];
    if (quote || afterEquals || !/\s/.test(tag[i - 1])) return;
    attribute.lastIndex = i;
    const match = attribute.exec(tag);
    if (!match) return;

    const hidden = (match[2] ?? match[3]).toLowerCase() === "aria-hidden";
    const angularBinding = Boolean(match[3]);
    const binding = Boolean(match[1]) || angularBinding;
    if (!match[4]) {
      found = hidden && !binding;
      return;
    }

    const start = attribute.lastIndex;
    const braces = tag[start] === "{";
    let value;
    if (braces) {
      const end = jsxExpressionEnd(tag, start + 1);
      if (end === -1) return;
      value = tag.slice(start + 1, end).trim();
    } else {
      textValue.lastIndex = start;
      const literal = textValue.exec(tag);
      if (!literal) return;
      // Vue and Angular decode the attribute before parsing the expression.
      value = decodeAriaAttribute(literal[1] ?? literal[2] ?? literal[3], stack).trim();
    }
    if (braces || binding) {
      const quote = value[0];
      if ((quote === '"' || quote === "'" || quote === "`") && value.length > 1 &&
          value.endsWith(quote) && skipExpressionLiteral(value, 0, value.length) === value.length) {
        value = decodeAriaString(value.slice(1, -1), angularBinding).trim();
      } else if (/^(?:null|undefined|false)$/.test(value)) return;
    }
    found = hidden ? value === "true" : value.length > 0;
  });
  return found;
}

function containingTagName(text, index) {
  const starts = /<([A-Za-z][\w:.-]*)(?=[\s/>])/g;
  let owner = null;
  let match;
  let budget = 4 * index + 10000;
  while ((match = starts.exec(text)) && match.index < index) {
    const from = match.index + match[0].length;
    const expressions = [];
    const end = walkTag(text, from, undefined, (open, close) => expressions.push([open, close]));
    budget -= (end === -1 ? text.length : end) - from;
    if (budget < 0) break;
    if (end <= index || end === -1) continue;
    if (!isOwnTagAttribute(text, from, index)) continue;
    if (hasUnexpectedOpenAngle(text, from, end, expressions)) continue;
    // The last still-open candidate owns the attribute. An inner tag in an
    // earlier JSX expression has already ended and therefore cannot own it.
    owner = match[1];
  }
  return owner;
}

// Returns a function that gives the innermost element still open at
// `index` as { name, tag, parent }, or null when none is: `tag` is the
// opening tag and `parent` the element around it. Entries are never
// changed and nothing is copied per call, so the same entry comes back for
// every position it encloses and callers may keep what they work out about
// a tag, or about a tag and the ones around it, on it.
// Void elements never contain content, and
// self-closing tags do not either. A tag whose ">" is at or after `index`
// does not count, since `index` is then inside the tag itself.
// Positions usually come in increasing order (the matches of one rule), so
// the open elements are carried forward from one call to the next instead
// of being rebuilt from the start of the file every time (#617). Only the
// tags after one that `index` sits inside are read again. The walk a closing
// tag makes up the open elements counts toward the budget too. Past
// SCAN_BUDGET, the tags read so far are returned.
function enclosingElementTracker(text) {
  const voids = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
  const tagRe = /<(\/?)([A-Za-z][\w:.-]*)(?=[\s/>])/g;
  let stack = null;
  let next = null;
  let done = false;
  let last = 0;
  let spent = 0;
  // The ">" of the opening tag at match m (-1 when nothing closes it),
  // memoized on the match so it is read once.
  const opening = (m) => {
    if (m.end === undefined) {
      const from = m.index + m[0].length;
      m.end = tagEnd(text, from);
      spent += (m.end === -1 ? text.length : m.end) - from;
    }
    return m.end;
  };
  // The innermost open element after the tag at match m, given `top`
  // before it, or undefined when the tag's ">" is not before `index`.
  const apply = (top, m, index) => {
    const name = m[2];
    if (m[1] === "/") {
      for (let entry = top; entry; entry = entry.parent) {
        spent++;
        if (entry.name === name) return entry.parent;
      }
      return top;
    }
    const end = opening(m);
    if (end !== -1 && end >= index) return undefined;
    if (end === -1 || voids.has(name.toLowerCase())) return top;
    if (/\/\s*$/.test(text.slice(m.index + m[0].length, end))) return top;
    return { name, tag: text.slice(m.index, end + 1), parent: top };
  };
  return (index) => {
    if (index < last) {
      stack = null;
      next = null;
      done = false;
      tagRe.lastIndex = 0;
    }
    last = index;
    // Settle every tag before index whose ">" is also before it: later
    // positions read it the same way.
    while (spent <= SCAN_BUDGET) {
      // exec starts over from 0 after a failed search, so remember it.
      if (!next && !done) {
        next = tagRe.exec(text);
        done = !next;
      }
      if (!next || next.index >= index) break;
      const top = apply(stack, next, index);
      if (top === undefined) break;
      stack = top;
      next = null;
    }
    if (!next || next.index >= index || spent > SCAN_BUDGET) return stack;
    // index is inside the tag at `next`: read the rest up to index without
    // settling it, since a later position may be past that tag's ">".
    let open = stack;
    const rest = new RegExp(tagRe.source, "g");
    rest.lastIndex = next.index + 1;
    spent += index - next.index;
    let m;
    while (spent <= SCAN_BUDGET && (m = rest.exec(text)) && m.index < index) {
      const top = apply(open, m, index);
      if (top !== undefined) open = top;
    }
    return open;
  };
}

// True when the element `entry` (from enclosingElementTracker) or one
// around it is a rating input. The answer is kept on each entry, so a tag
// is read once and the elements around it are not walked again for the
// next position inside them (#617).
function insideRatingInput(entry) {
  const path = [];
  let e = entry;
  for (; e && e.ratingInside === undefined; e = e.parent) path.push(e);
  let inside = e ? e.ratingInside : false;
  for (let i = path.length - 1; i >= 0; i--) {
    inside = inside || isRatingInputTag(path[i].tag);
    path[i].ratingInside = inside;
  }
  return inside;
}

// True when an opening tag's own attributes mark it as a rating input
// control: a handler that sets the rating, or a "rate this" label. A
// class like "rating-stars" on a display element is deliberately not
// enough: literal stars shown as a rating are still a claim.
function isRatingInputTag(tag) {
  // A handler that sets the rating, e.g. onClick={() => setRating(4)}
  // (React on*, Vue @click/v-on:, Svelte on:, Angular (click)). The
  // camelCase-hump branch keeps words like "generate" quiet.
  if (/(?:on\w+|@\w+|v-on:\w+|x-on:\w+|on:\w+|\(click\))\s*=\s*["'{][^"'}`]*?(?:\b(?:set|update|handle|change|on)?[Rr]at(?:ing|e)\b|(?<=[a-z])Rat(?:ing|e))/.test(tag)) return true;
  // An accessible label or tooltip that says what the control does.
  if (/(?:aria-label|title)\s*=\s*["'][^"']*\b[Rr]at(?:e|ing)\b/i.test(tag)) return true;
  return false;
}

// The string literal holding the run at [start, end): its opening quote
// must sit on the same line before the run with no unescaped same quote
// between it and the run, and its closing quote on the same line after
// it. Of the quote kinds that fit, the one opening nearest the run wins
// (a line can hold an earlier string of another kind).
// Returns a function of (start, end) for one file. Runs usually come in
// increasing order, so the last quote and newline before a run are carried
// forward, and the closing quote found for one run is reused for the next
// run on the same line, instead of walking the line, or the whole file, for
// every run (#617).
function stringLiteralFinder(code) {
  const quotes = ['"', "'", "`"];
  let cursor = 0;
  let lastNewline = -1;
  const lastQuote = { '"': -1, "'": -1, "`": -1 };
  // Per quote kind: the scan from `from` stopped at `stop`, the first
  // newline or unescaped quote of that kind (or the end of the file).
  const ahead = {};
  return (start, end) => {
    if (start < cursor) {
      cursor = 0;
      lastNewline = -1;
      for (const q of quotes) { lastQuote[q] = -1; ahead[q] = null; }
    }
    for (; cursor < start; cursor++) {
      const c = code[cursor];
      if (c === "\n") lastNewline = cursor;
      else if (c === '"' || c === "'" || c === "`") lastQuote[c] = cursor;
    }
    let best = null;
    for (const q of quotes) {
      // The nearest quote before the run, so no other quote of its kind
      // sits between it and the run.
      const open = lastQuote[q];
      if (open === -1 || lastNewline > open) continue;
      // A scan that started earlier on the line passes through `end` in the
      // same state, since the character before `end` is a star, not a
      // backslash, so its stop is also this run's stop.
      let a = ahead[q];
      if (!a || end < a.from || end > a.stop || code[end - 1] === "\\") {
        let stop = end;
        let escaped = false;
        for (; stop < code.length; stop++) {
          if (code[stop] === "\n") break;
          if (escaped) { escaped = false; continue; }
          if (code[stop] === "\\") { escaped = true; continue; }
          if (code[stop] === q) break;
        }
        a = ahead[q] = { from: end, stop };
      }
      if (code[a.stop] !== q) continue;
      if (!best || open > best.open) best = { open, close: a.stop };
    }
    return best;
  };
}

// True when a star run is a template for a data-driven rating rather
// than a rating shown as-is: the literal itself is sliced by the rating,
// or it is assigned to a name that is later sliced or indexed by a
// variable (an array of star strings indexed by the rating counts too).
// A constant slice, e.g. slice(0, 3), still shows a fixed number of
// stars and stays a claim.
// `str` is the string literal around the run, from stringLiteralFinder.
// No declaration match can start before `from` (see starTemplateChecker).
// The text read for the declaration check is added to budget.spent, and
// past SCAN_BUDGET that check is skipped: the answer is then false.
function isStarTemplate(code, str, from, budget, uses) {
  if (!str) return false;
  // "★★★★★".slice(0, rating): the literal is rendered from data. A letter
  // must come before the first ")", so the read stops at the first letter
  // or ")", which is at the latest the next literal's own call. It needs
  // no budget and runs past it too.
  const direct = /\s*\.\s*(?:slice|substring)\s*\([^)A-Za-z]*[A-Za-z]/y;
  direct.lastIndex = str.close + 1;
  if (direct.test(code)) return true;
  if (budget.spent > SCAN_BUDGET) return false;
  budget.spent += str.open - from;
  const before = code.slice(from, str.open);
  const decl = /(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:\[[^\]]*|[^;"']*)$/.exec(before)
    || /([A-Za-z_$][\w$]*)\s*=\s*(?:\[[^\]]*|[^;"']*)$/.exec(before)
    || /([A-Za-z_$][\w$]*)\s*:\s*[^;"']*$/.exec(before);
  if (!decl) return false;
  const name = decl[1].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // The first use after the literal is kept per name: it is still the first
  // use for a later literal until one closes past it. The search starts
  // right after a closing quote either way, so \b reads the same.
  let use = uses.get(name);
  if (!use || (use.at !== -1 && use.at <= str.close)) {
    const re = new RegExp(`\\b${name}\\s*(?:\\.\\s*(?:slice|substring)\\s*\\([^)A-Za-z]*[A-Za-z]|\\[\\s*[A-Za-z_$])`, "g");
    re.lastIndex = str.close + 1;
    const m = re.exec(code);
    budget.spent += (m ? m.index : code.length) - str.close;
    use = { at: m ? m.index : -1 };
    uses.set(name, use);
  }
  return use.at !== -1;
}

// Returns a function that runs isStarTemplate on a star run's string
// literal (from stringLiteralFinder) with a narrow look-back (#617). A
// declaration match ends at the literal. Its name and "=" or ":" hold no
// ";", quote or bracket, and the value after them is either an array with
// no "]" or a value with no ";" or quote. So the match starts after the last
// ";", '"' or "'", or, when a "[" is still open, after the last "]".
// Literals come in increasing order, so those positions are carried forward.
function starTemplateChecker(code, budget) {
  let cursor = 0;
  let lastStop = -1;
  let lastOpen = -1;
  let lastClose = -1;
  const uses = new Map();
  return (str) => {
    if (str.open < cursor) {
      cursor = 0;
      lastStop = lastOpen = lastClose = -1;
      uses.clear();
    }
    for (; cursor < str.open; cursor++) {
      const c = code[cursor];
      if (c === ";" || c === '"' || c === "'") lastStop = cursor;
      else if (c === "[") lastOpen = cursor;
      else if (c === "]") lastClose = cursor;
    }
    const from = lastOpen > lastClose ? Math.min(lastStop, lastClose) + 1 : lastStop + 1;
    return isStarTemplate(code, str, from, budget, uses);
  };
}

// isRegexStart, plus the slash right after an arrow (() => /x/.test(v)).
function regexInExpression(text, i) {
  let j = i - 1;
  while (j >= 0 && (text[j] === " " || text[j] === "\t")) j--;
  return (text[j] === ">" && text[j - 1] === "=") || isRegexStart(text, i);
}

function* matches(re, text) {
  const g = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g");
  let m;
  while ((m = g.exec(text))) {
    yield m;
    if (m[0] === "") g.lastIndex++;
  }
}

// The CSS to read, with its offset in code. A stylesheet is all CSS. A web
// file (html, vue, svelte, astro) only counts inside <style> blocks, so an
// object literal in a script is not read as a rule.
function stylesheets(code, stack) {
  if (stack === "css") return [{ text: code, offset: 0 }];
  if (stack !== "web") return [];
  return [...matches(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/i, code)].map((m) => ({
    text: m[1],
    offset: m.index + m[0].indexOf(">") + 1,
  }));
}

// Preserve offsets while making interpolated CSS values fail static value checks.
function readCssTemplate(code, from, to) {
  const parts = [];
  const interpolations = [];
  let start = from;
  for (let i = from; i < to; i++) {
    if (code[i] === "`") {
      parts.push(code.slice(start, i));
      return { text: parts.join(""), end: i + 1, interpolations };
    }
    if (code[i] === "\\") { i++; continue; }
    if (!code.startsWith("${", i)) continue;
    const end = closeIndex(code, i + 1, true);
    if (end === -1 || end > to) return null;
    parts.push(code.slice(start, i + 1), code.slice(i + 1, end).replace(/[^\n]/g, " "));
    interpolations.push([i + 2, end - 1]);
    start = end;
    i = end - 1;
  }
  return null;
}

// The element a focus selector styles: `.btn:focus`, `.btn:hover:focus` and
// `.btn:focus-visible::after` all style `.btn`. With `keepStates` the other
// states stay, since `.btn:hover:focus-visible` only styles a hovered `.btn`.
// Spacing around combinators does not count, and a compound that starts with
// a pseudo-class gets its implied `*`: `.nav :focus` styles `.nav *`.
function focusTarget(selector, keepStates = false) {
  return selector
    .trim()
    .replace(/\s*([>+~])\s*/g, "$1")
    .replace(/\s+/g, " ")
    .replace(/(^|[ >+~])(?=:)/g, "$1*")
    .replace(keepStates ? /:not\([^()]*\)|::[\w-]+|:focus-visible(?![\w-])/g : /:not\([^()]*\)|::?[\w-]+(?![\w(-])/g, "")
    .replace(/:(?:is|where)\(\s*\)/g, "");
}

// Whether a stylesheet nests style rules (SCSS, Less, CSS nesting). Rules
// inside @media, @supports and other at-rules do not count.
function nestsRules(css) {
  const open = [];
  let inRule = 0;
  let from = 0;
  for (const m of matches(/[{};]/, css)) {
    if (m[0] === "{") {
      if (inRule > 0) return true;
      const isRule = !css.slice(from, m.index).trim().startsWith("@");
      open.push(isRule);
      if (isRule) inRule++;
    } else if (m[0] === "}" && open.pop()) {
      inRule--;
    }
    from = m.index + 1;
  }
  return false;
}

// The innermost rules of a stylesheet, each with the @media and @container
// conditions around it. `@media screen` is no condition for a focus ring.
function styleRules(css) {
  const rules = [];
  const open = [];
  let from = 0;
  for (const m of matches(/[{};]/, css)) {
    if (m[0] === "{") {
      if (open.length) open[open.length - 1].leaf = false;
      open.push({ prelude: css.slice(from, m.index).trim(), start: m.index + 1, leaf: true });
    } else if (m[0] === "}") {
      const rule = open.pop();
      if (rule && rule.leaf) {
        const conditions = open
          .map((block) => block.prelude.replace(/\s+/g, " "))
          // A container name and the text of a style query are case-sensitive.
          .map((prelude) => prelude.replace(/((?<=^@container )(?!not )[\w-]+(?= |$)|(?<=\bstyle)\([^()]*\))|[A-Z]+/gi, (text, keep) => keep || text.toLowerCase()))
          .filter((prelude) => /^@(?:media|container)\b/.test(prelude) && !/^@media (?:only )?(?:screen|all)$/.test(prelude));
        rules.push({ prelude: rule.prelude, start: rule.start, end: m.index, conditions });
      }
    }
    from = m.index + 1;
  }
  return rules;
}

// Whether a focus rule draws something in place of the outline: a ring, a
// border color, or a mixin or utility for one. A mixin defined in the same
// file is judged by its body, one from another file by its name.
function drawsFocusIndicator(body, mixins) {
  const draws = (css) => /\bbox-shadow\s*:\s*(?!none\b)(?![^;]*\btransparent\b)[^;\s]|\bborder-color\s*:\s*(?!transparent\b)[^;\s]/i.test(css);
  const names = (name) =>
    /focus|outline|shadow|border|(?<![a-z])ring(?![a-z])/i.test(name) && !/none|reset|remove|transparent|(?<![a-z])no(?![a-z])|-0$/i.test(name);
  if (draws(body)) return true;
  for (const m of matches(/@(include|extend|apply)\s+([^;{}]+)|(?:^|;)\s*([.#][\w-]+)\s*\(/i, body)) {
    if (m[1] && m[1].toLowerCase() === "apply") {
      if (m[2].split(/\s+/).some(names)) return true;
      continue;
    }
    const name = (m[3] || m[2].replace(/\s*\([\s\S]*$/, "")).trim();
    const local = mixins.get(name);
    if (local === undefined) {
      if (names(name)) return true;
    } else if (draws(local) || /\boutline\s*:[^;]*\b(?:solid|dashed|dotted|double|auto)\b|@include\b/i.test(local)) {
      return true;
    }
  }
  return false;
}

function splitCssValue(value, separator) {
  const parts = [];
  let start = 0;
  let depth = 0;
  let quote = "";
  let escaped = false;
  for (let i = 0; i < value.length; i++) {
    const char = value[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (char === "\\") {
      escaped = true;
      continue;
    }
    if (quote) {
      if (char === quote) quote = "";
      continue;
    }
    if (char === "\"" || char === "'") quote = char;
    else if (char === "(") depth++;
    else if (char === ")" && depth > 0) depth--;
    else if (char === separator && depth === 0) {
      parts.push(value.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(value.slice(start).trim());
  return parts;
}

function cssTokens(value) {
  const tokens = [];
  let token = "";
  let depth = 0;
  let quote = "";
  let escaped = false;
  for (const char of value) {
    if (escaped) {
      token += char;
      escaped = false;
      continue;
    }
    if (char === "\\") {
      token += char;
      escaped = true;
      continue;
    }
    if (quote) {
      token += char;
      if (char === quote) quote = "";
      continue;
    }
    if (char === "\"" || char === "'") {
      quote = char;
      token += char;
    } else if (char === "(") {
      depth++;
      token += char;
    } else if (char === ")") {
      depth = Math.max(0, depth - 1);
      token += char;
    } else if (/\s/.test(char) && depth === 0) {
      if (token) tokens.push(token);
      token = "";
    } else token += char;
  }
  if (token) tokens.push(token);
  return tokens;
}

const DECORATIVE_ANIMATION_NAME = /(?:^|[-_])(?:pulse|ping|bounce|glow|breathe)(?:$|[-_])/i;
const LOADING_ANIMATION_NAME = /(?:^|[-_])(?:spin|loader|loading|skeleton|shimmer)(?:$|[-_])/i;

// A Tailwind animate-pulse class string that is a loading skeleton, for decorative-pulse and
// reduced-motion. shadcn/ui's Skeleton (#497) pulses on a theme token (bg-accent, or bg-primary/10
// in older versions) and says "skeleton" in its tag, its data-slot or its file name instead.
function isSkeletonPulse(code, m, file) {
  if (!/\banimate-pulse\b/.test(m[0])) return false;
  // Only the pulse is a loading state: another animation in the same string (hover:animate-ping)
  // still counts. animate-spin and animate-none are not flagged by either rule anyway.
  if (/\banimate-(?:\[|(?!(?:pulse|spin|none)\b)[\w-])/.test(m[0])) return false;
  if (/\bbg-(?:gray|slate|zinc|neutral|stone|muted|accent)\b|\bbg-primary\/\d+|skeleton/i.test(m[0])) return true;
  if (/(?:^|[\\/])skeleton\.[\w.]+$/i.test(file || "")) return true;
  // Otherwise, the opening tag that owns the class string: the nearest "<Name" before it whose
  // tag, read by walkTag, is still open at the string. walkTag skips quoted values and {...}
  // expressions, so count > 0, () => x and a nested icon={<Icon />} do not end the tag early,
  // and a tag that closed before the string (an unrelated <Skeleton />) is passed over. Only the
  // tag name, data-slot and class or className count, so title="skeleton" does not.
  const owner = ownerTag(code, m.index);
  if (owner === null) return false;
  if (/^<[\w.:-]*skeleton/i.test(owner)) return true;
  // In a {...} value only its string literals are values: n < skeletonCount ? ... is a condition,
  // and so is a literal compared with ===, !==, == or != (page === "skeleton" ? ...).
  for (const a of matches(/(?:^|\s)(?:data-slot|className|class)\s*=\s*("[^"]*"|'[^']*'|\{[^}]*\})/i, owner)) {
    if (a[1][0] !== "{") {
      if (/skeleton/i.test(a[1])) return true;
      continue;
    }
    for (const v of matches(/"[^"]*"|'[^']*'|`[^`]*`/, a[1])) {
      const before = a[1].slice(0, v.index);
      const after = a[1].slice(v.index + v[0].length);
      if (/[=!]==?\s*$/.test(before) || /^\s*[=!]==?/.test(after)) continue;
      if (/skeleton/i.test(v[0])) return true;
    }
  }
  return false;
}

// The text of the opening tag that holds the string at `index`, or null. A candidate must look
// like a tag: "<", a name, then an attribute, "{", "/>" or ">" (not ">="), so a comparison such as
// n <skeletonCount ? ... is not one. Reads stay inside a window, and the walks share a budget of
// characters read. Tags that closed before the string (icons={[<I />, <I />]}) do not overlap, so
// together they fit in the window and cannot use the budget up; only overlapping or unclosed
// candidates can, and the budget keeps a file full of class strings linear.
function ownerTag(code, index) {
  const start = Math.max(0, index - 1000);
  const win = code.slice(start, index + 1000);
  const at = index - start;
  let open = win.lastIndexOf("<", at);
  for (let budget = 4 * 1000; open !== -1 && budget > 0; open = open > 0 ? win.lastIndexOf("<", open - 1) : -1) {
    if (!/^<[A-Za-z][\w.:-]*(?![\w.:-])\s*(?:[A-Za-z_:@{]|\/>|>(?!=)|$)/.test(win.slice(open, open + 80))) continue;
    const expressions = [];
    const end = walkTag(win, open + 1, undefined, (s, e) => expressions.push([s, e]));
    if (end !== -1 && end > at) {
      // The tag's own attributes only: every {...} expression except a data-slot, class or
      // className value is blanked, so a nested icon={<Icon data-slot="skeleton" />} says nothing
      // about this tag.
      let own = win.slice(open, end + 1);
      for (const [s, e] of expressions) {
        if (/(?:^|\s)(?:data-slot|className|class)\s*=\s*\{$/.test(win.slice(Math.max(open, s - 40), s))) continue;
        own = own.slice(0, s - open) + " ".repeat(e - s) + own.slice(e - open);
      }
      return own;
    }
    budget -= (end === -1 ? win.length : end) - open;
  }
  return null;
}

// A function that says whether an index sits inside a table header element: the nearest <thead>
// or <TableHeader> tag before it is an opening one. A generic cell component (TableCell) is a
// column header only in this context (#500). The tags are listed once, then looked up by binary
// search, so a file full of cells stays linear.
function tableHeaderLookup(code, headerTag = "TableHeader") {
  let marks = null;
  const tagPattern = new RegExp(`<(\\/?)(?:thead|${headerTag})(?![\\w.:-])`, "g");
  return (index) => {
    if (!marks) marks = [...code.matchAll(tagPattern)].map((m) => [m.index, !m[1]]);
    let lo = 0;
    let hi = marks.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (marks[mid][0] < index) lo = mid + 1;
      else hi = mid;
    }
    return lo > 0 && marks[lo - 1][1];
  };
}

function decorativeAnimationName(value) {
  const name = value.trim().replace(/^(?:"([\s\S]*)"|'([\s\S]*)')$/, "$1$2");
  return DECORATIVE_ANIMATION_NAME.test(name) ? name : null;
}

function animationShorthand(value) {
  return splitCssValue(value, ",").map((item) => {
    const tokens = cssTokens(item);
    const name = tokens.map(decorativeAnimationName).find(Boolean) || null;
    const infinite = tokens.some((token) => token.toLowerCase() === "infinite");
    return { name, infinite };
  });
}

// Selectors that look like loading UI, same test decorative-pulse uses (#383 / #580):
// `.spinner`, `.loader`, `.loading-dots`, `.skeleton`, `.shimmer`. Every comma-separated
// member must match; a mixed list (`.spinner, .card`) still counts as motion to report.
function isLoadingCssSelector(selector) {
  const parts = splitCssValue(selector, ",").filter(Boolean);
  return parts.length > 0 && parts.every((part) => /\b(?:spin|loader|loading|skeleton|shimmer)/i.test(part));
}

// Keyframe names a rule's animation: / animation-name: points at. Used so reduced-motion
// can skip a loading rule and the @keyframes it names the same way animate-spin is skipped.
function cssAnimationNames(body) {
  const names = [];
  const nonName = /^(?:none|infinite|alternate(?:-reverse)?|backwards|forwards|both|normal|reverse|running|paused|ease(?:-in(?:-out)?|-out)?|linear|step-(?:start|end)|steps?\([^)]*\)|cubic-bezier\([^)]*\))$/i;
  const uncommented = body.replace(/\/\*[\s\S]*?\*\//g, " ");
  for (const declaration of splitCssValue(uncommented, ";")) {
    const named = /^\s*animation-name\s*:\s*([\s\S]*?)\s*$/i.exec(declaration);
    if (named) {
      for (const part of splitCssValue(named[1].replace(/!\s*important\s*$/i, ""), ",")) {
        const name = part.trim().replace(/^(?:"([\s\S]*)"|'([\s\S]*)')$/, "$1$2");
        if (name && !/^none$/i.test(name)) names.push(name);
      }
      continue;
    }
    const short = /^\s*animation\s*:\s*([\s\S]*?)\s*$/i.exec(declaration);
    if (!short) continue;
    const value = short[1].replace(/!\s*important\s*$/i, "").trim();
    if (/^none\b/i.test(value)) continue;
    for (const item of splitCssValue(value, ",")) {
      for (const token of cssTokens(item)) {
        if (/^-?(?:\d*\.)?\d+m?s$/i.test(token) || nonName.test(token)) continue;
        const name = token.replace(/^(?:"([\s\S]*)"|'([\s\S]*)')$/, "$1$2");
        if (name) names.push(name);
        break;
      }
    }
  }
  return names;
}

// Loading-only animation: declarations and the @keyframes names they use (#580).
function loadingCssMotion(code, stack) {
  const keyframes = new Set();
  const animations = new Set();
  for (const sheet of stylesheets(code, stack)) {
    for (const m of matches(/(?<![^{};])[^{};]*\{([^{}]*)\}/, sheet.text)) {
      const body = m[1];
      const selector = m[0].slice(0, m[0].indexOf("{"));
      if (!isLoadingCssSelector(selector)) continue;
      const bodyAt = sheet.offset + m.index + m[0].indexOf("{") + 1;
      for (const a of matches(/\banimation\s*:\s*["'`]?(?!none\b)[^;"'`\n]{0,500}?\d*\.?\d+m?s\b/, body)) {
        animations.add(bodyAt + a.index);
      }
      for (const a of matches(/\banimation-name\s*:/, body)) animations.add(bodyAt + a.index);
      for (const name of cssAnimationNames(body)) keyframes.add(name);
    }
  }
  return { keyframes, animations };
}

function longhandAnimationPlays(code, at) {
  let open = at;
  for (let depth = 0; --open >= 0; ) {
    if (code[open] === "}") depth++;
    else if (code[open] === "{" && depth-- === 0) break;
  }
  let close = at;
  for (let depth = 0; close < code.length; close++) {
    if (code[close] === "{") depth++;
    else if (code[close] === "}" && depth-- === 0) break;
  }
  let own = code.slice(open + 1, close);
  const from = Math.max(0, at - 1000);
  const attribute = /\bstyle\s*=\s*(["'])[^"'<>{}]*$/i.exec(code.slice(from, at));
  if (attribute) {
    const start = from + attribute.index + attribute[0].indexOf(attribute[1]) + 1;
    const end = code.indexOf(attribute[1], at);
    own = code.slice(start, end < 0 ? code.length : end);
  }
  while (/\{[^{}]*\}/.test(own)) own = own.replace(/\{[^{}]*\}/g, ";");
  let names;
  let durations;
  for (const declaration of splitCssValue(blankComments(own, "css"), ";")) {
    const property = /^\s*([\w-]+)\s*:\s*([\s\S]*?)\s*$/.exec(declaration);
    if (!property) continue;
    const value = property[2].replace(/!\s*important\s*$/i, "").trim();
    if (property[1].toLowerCase() === "animation-name") names = value;
    else if (property[1].toLowerCase() === "animation-duration") durations = value;
  }
  if (names === undefined || durations === undefined) return false;
  const nameList = splitCssValue(names, ",").map((name) =>
    name.trim().replace(/^(?:"([\s\S]*)"|'([\s\S]*)')$/, "$1$2").trim());
  const durationList = splitCssValue(durations, ",").map((item) => {
    const match = /^((?:\d+(?:\.\d*)?|\.\d+))(ms|s)?$/i.exec(item.trim());
    if (!match) return null;
    const value = Number(match[1]);
    const unit = (match[2] || "").toLowerCase();
    if (!unit && value !== 0) return null;
    return unit === "ms" ? value / 1000 : value;
  });
  return nameList.some((name, index) => !/^none$/i.test(name) &&
    durationList[index % durationList.length] !== null && durationList[index % durationList.length] > 0);
}

function hasDecorativeLoop(selector, body) {
  if (isLoadingCssSelector(selector)) return false;

  const effective = {
    name: null,
    count: null,
  };
  let order = 0;
  const set = (key, value, important) => {
    const current = effective[key];
    if (!current || Number(important) > Number(current.important) ||
        (important === current.important && order >= current.order)) {
      effective[key] = { value, important, order };
    }
  };

  const uncommentedBody = body.replace(/\/\*[\s\S]*?\*\//g, " ");
  for (const declaration of splitCssValue(uncommentedBody, ";")) {
    const match = /^\s*(animation(?:-name|-iteration-count)?)\s*:\s*([\s\S]*?)\s*$/i.exec(declaration);
    order++;
    if (!match) continue;

    const property = match[1].toLowerCase();
    let value = match[2].trim();
    const important = /!\s*important\s*$/i.test(value);
    value = value.replace(/!\s*important\s*$/i, "").trim();

    if (property === "animation") {
      const items = animationShorthand(value);
      set("name", items.map((item) => item.name), important);
      set("count", items.map((item) => item.infinite), important);
    } else if (property === "animation-name") {
      set("name", splitCssValue(value, ",").map(decorativeAnimationName), important);
    } else {
      set("count", splitCssValue(value, ",").map((item) => item.toLowerCase() === "infinite"), important);
    }
  }

  const names = effective.name?.value || [];
  const counts = effective.count?.value || [];
  if (!names.length || !counts.length) return false;
  return names.some((name, index) => Boolean(
    name && !LOADING_ANIMATION_NAME.test(name) && counts[index % counts.length],
  ));
}

// Returns isTextBrush(index): true when the `brush =` at `index` sits inside a TextStyle(...),
// SpanStyle(...) or .copy(...) call, judged by the callee name in front of the innermost
// still-open `(`. Indexes must come in increasing order: one forward pass keeps the stack of
// open parens, and only the few characters before that `(` are read, so a file full of brushes
// is read once instead of once per brush (issue #612).
function textBrushes(code) {
  const open = [];
  const answers = new Map();
  let pos = 0;
  return (index) => {
    for (; pos < index; pos++) {
      if (code[pos] === "(") open.push(pos);
      else if (code[pos] === ")") open.pop();
    }
    if (!open.length) return false;
    const paren = open[open.length - 1];
    if (!answers.has(paren)) {
      let end = paren;
      while (end > 0 && /\s/.test(code[end - 1])) end--;
      answers.set(paren, /(?:(?:^|[^\w.])(?:TextStyle|SpanStyle)|\.copy)$/.test(code.slice(Math.max(0, end - 10), end)));
    }
    return answers.get(paren);
  };
}

function hasGradientBindingAt(code, variable, index) {
  const declaration = new RegExp(
    `\\bval\\s+${variable}(?:\\s*:\\s*[^=\\n]{1,100})?\\s*=\\s*(?:remember\\s*\\{\\s*)?Brush\\.\\w+Gradient\\b`,
    "g",
  );
  const beforeUse = code.slice(0, index);
  for (const match of matches(declaration, beforeUse)) {
    let from = match.index + match[0].length;
    if (code[from] === "(") from = closeOf(code, from);
    if (/remember\s*\{/.test(match[0])) {
      while (/\s/.test(code[from] || "")) from++;
      if (code[from] === "}") from++;
    }
    const region = bindingRegion(code.slice(from), variable);
    const use = index - from;
    if (use >= 0 && use < region.length && region.slice(use, use + variable.length) === variable) return true;
  }
  return false;
}

// Match messages inside log calls or error constructors still open at `index`.
// Issue #473: a returned or rejected Error can carry an internal message too. Issue #457: Kotlin throw has no "new"; Timber is Android's logger.
// A closed call leaves any following UI copy visible to the rule.
// Issue #640: println and Swift's fatalError family never reach the user. A bare
// error() throws only in Kotlin and a bare log() logs only in Dart; in JS both can be UI.
const STACK_LOG_CALLS = {
  kotlin: /(?<![\w$.])error\s*$/,
  dart: /(?<![\w$.])(?:developer\.)?log\s*$/,
};
function insideLogCall(code, index, stack) {
  const lineStart = code.lastIndexOf("\n", index) + 1;
  let start = lineStart;
  for (let lines = 0; lines < 20 && start > 0; lines++) start = code.lastIndexOf("\n", start - 2) + 1;
  start = Math.max(start, Math.min(lineStart, index - 4000));
  const calls = /(?:\b(?:console|logger|log|Log|Timber)\.\w+|\b(?:print|println|debugPrint|NSLog|fatalError|preconditionFailure|assertionFailure)|throw\s+(?:new\s+)?[\w$]+(?:\.[\w$]+)*|\bnew\s+[\w$]*Error)\s*$/;
  const open = [];
  let quote = null;
  let escapes = true;
  for (let i = start; i < index; i++) {
    const c = code[i];
    if (quote) {
      if (escapes && c === "\\") i++;
      else if (c === quote || (c === "\n" && quote !== "`")) quote = null;
    } else if (stack === "swift" && c === '"' && code[i - 1] === "#") {
      i = skipSwiftRawString(code, i) - 1;
    } else if ((c === '"' && TRIPLE_QUOTE_STACKS.has(stack) && code.startsWith('"""', i)) || (c === "'" && stack === "dart" && code.startsWith("'''", i))) {
      i = skipTripleQuoted(code, i, stack === "kotlin" || (stack === "dart" && dartRawQuote(code, i))) - 1;
    } else if ((c === '"' || c === "'" || c === "`") && !proseApostrophe(code, i)) {
      quote = c;
      escapes = stack !== "dart" || !dartRawQuote(code, i);
    }
    else if (c === "/" && isRegexStart(code, i)) i = skipRegex(code, i) - 1;
    else if (c === "(") {
      const before = code.slice(Math.max(start, i - 60), i);
      open.push(calls.test(before) || Boolean(STACK_LOG_CALLS[stack]?.test(before)));
    }
    else if (c === ")") open.pop();
  }
  return open.includes(true);
}

// Index just past the bracket that closes the one at `open`.
function closeIndex(text, open, regexes = false) {
  const pairs = { "(": ")", "{": "}", "[": "]" };
  const opener = text[open];
  const closer = pairs[opener];
  let depth = 0;
  let quote = null;
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote || (c === "\n" && quote !== "`")) quote = null;
    } else if ((c === '"' || c === "'" || c === "`") && !proseApostrophe(text, i)) quote = c;
    else if (regexes && c === "/" && isRegexStart(text, i)) i = skipRegex(text, i) - 1;
    else if (c === opener) depth++;
    else if (c === closer && --depth === 0) return i + 1;
  }
  return -1;
}

function closeOf(text, open) {
  const end = closeIndex(text, open);
  return end < 0 ? text.length : end;
}

// Split expressions at top-level separators, skipping nested groups and literals.
function* expressionItems(code, from, to, separator = /,/y) {
  let start = from;
  for (let i = from; i < to; i++) {
    separator.lastIndex = i;
    if (separator.test(code)) {
      yield code.slice(start, i);
      start = separator.lastIndex;
      i = start - 1;
      continue;
    }
    const literalEnd = skipExpressionLiteral(code, i, to);
    if (literalEnd !== i) {
      i = literalEnd - 1;
    } else if ("([{".includes(code[i])) {
      const end = closeIndex(code, i);
      if (end === -1 || end > to) return;
      i = end - 1;
    }
  }
  if (start < to) yield code.slice(start, to);
}

// Read a named argument, or the first positional one even if named options precede it.
function namedCallArgument(code, from, to, name) {
  for (const item of expressionItems(code, from, to)) {
    if (name) {
      name.lastIndex = 0;
      if (name.test(item)) return item.slice(name.lastIndex);
    } else if (item.trim() && !/^\s*[A-Za-z_$][\w$]*\s*:/.test(item)) {
      return item;
    }
  }
  return "";
}

// The width: of the nearest call around index that sets one, like the Container
// holding a BoxDecoration. null when it is missing or not a plain number.
function enclosingDartWidth(dart, index, budget) {
  const from = Math.max(0, index - 600);
  const calls = [...dart.slice(from, index).matchAll(/\b[A-Z]\w*\s*\(/g)];
  for (let idx = calls.length - 1; idx >= 0; idx--) {
    const open = from + calls[idx].index + calls[idx][0].length - 1;
    const close = closeIndex(dart, open);
    budget.spent += (close >= 0 ? close : dart.length) - open;
    if(close !== -1 && close <= index) {
      continue;
    }

    const end = close === -1 ? dart.length : close - 1;
    const width = namedCallArgument(dart, open + 1, end, /\s*width\s*:\s*/y).trim();
    if(width) {
      return /^\d+(?:\.\d+)?$/.test(width) ? +width : null;
    }
  }

  return null;
}

// `text` with every nested { ... } blanked (newlines kept), so a scan of an
// object body sees only its top-level keys. Pass "(" to blank argument lists instead.
function topLevelOnly(text, opener = "{") {
  const parts = [];
  let from = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== opener) continue;
    const end = closeOf(text, i);
    parts.push(text.slice(from, i), text.slice(i, end).replace(/[^\n]/g, " "));
    from = end;
    i = end - 1;
  }
  parts.push(text.slice(from));
  return parts.join("");
}

function callEnd(text, open, from = open, budget) {
  const end = closeIndex(text, open, true);
  if (budget) budget.spent += (end >= 0 ? end : text.length) - open;
  if (end >= 0) return end;
  const eol = text.indexOf("\n", from);
  return eol < 0 ? text.length : eol;
}

/**
 * The `cn(...)` / `clsx(...)` calls of a file as `[open, end]` pairs, outermost only: a Tailwind class string can
 * carry its gradient stops, its focus style or its motion variant in another string of the same call. One pass
 * per rule, so a file of such strings no longer pays for the prefix before every match (#616, #615).
 */
function tailwindCallScopes(code) {
  const calls = [];
  const budget = { spent: 0 };
  for (const c of matches(/\b(?:cn|cx|clsx|classnames|classNames|twMerge|twJoin)\s*\(/, code)) {
    if (calls.length && c.index < calls[calls.length - 1][1]) continue;
    if (budget.spent > SCAN_BUDGET) break;
    const open = c.index + c[0].length - 1;
    calls.push([open, callEnd(code, open, open, budget)]);
  }
  return calls;
}

/** The call in `scopes` that holds `index`, or null. `state.next` walks forward as the matches ascend. */
function callHolding(scopes, index, state) {
  while (state.next < scopes.length && scopes[state.next][1] <= index) state.next++;
  return state.next < scopes.length && scopes[state.next][0] < index ? scopes[state.next] : null;
}

// The part of `rest` (the text after a gradient's constructor) during which
// `variable` still holds that gradient: up to the end of the enclosing block,
// or up to the variable's next assignment. A declaration of the same name in a
// nested block (a helper's own `const g`) or a parameter of that name (`g => ...`)
// shadows it and does not end it; the shadowed text is blanked.
function bindingRegion(rest, variable) {
  let depth = 0;
  let blockEnd = rest.length;
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === "{") depth++;
    else if (rest[i] === "}" && --depth < 0) { blockEnd = i; break; }
  }
  const region = rest.slice(0, blockEnd);
  const closeAt = new Map();
  const open = [];
  for (let i = 0; i < region.length; i++) {
    if (region[i] === "{") open.push(i);
    else if (region[i] === "}") closeAt.set(open.pop(), i);
  }
  const blockEndOf = (brace) => closeAt.get(brace) ?? region.length;

  const events = [];
  const write = new RegExp(`(?<![\\w$.])(?:(const|let|var|val)\\s+)?${variable}(?:\\s*:\\s*[^=;\\n]{1,100})?\\s*=(?![=>])`, "g");
  for (const m of matches(write, region)) {
    events.push({ index: m.index, declares: Boolean(m[1]), shadows: null });
  }
  const bodyEnd = (from) => {
    let body = from;
    while (/\s/.test(region[body] ?? "")) body++;
    return region[body] === "{" ? blockEndOf(body) : expressionEnd(region, body);
  };
  const arrow = new RegExp(`(?<![\\w$.])${variable}\\s*=>`, "g");
  for (const m of matches(arrow, region)) {
    events.push({ index: m.index, shadows: () => bodyEnd(m.index + m[0].length) });
  }
  const arrowParams = /\(([^()]*)\)\s*(?::[^=;{}()]+)?=>/g;
  for (const m of matches(arrowParams, region)) {
    if (declaresParameter(m[1], variable)) events.push({ index: m.index, shadows: () => bodyEnd(m.index + m[0].length) });
  }
  const functionParams = /\b(?:function\b\s*[\w$]*|fun\s+[\w$.]+|func\s+[\w$]+)\s*(?:<[^>()]*>)?\s*\(([^()]*)\)/g;
  for (const m of matches(functionParams, region)) {
    if (!declaresParameter(m[1], variable)) continue;
    const body = /^[^;{}=()]*\{/.exec(region.slice(m.index + m[0].length));
    if (body) events.push({ index: m.index, shadows: () => blockEndOf(m.index + m[0].length + body[0].length - 1) });
  }
  const lambdaParams = new RegExp(`\\{\\s*(?:[\\w$]+\\s*,\\s*)*(?<![\\w$.])${variable}\\s*(?:,\\s*[\\w$]+\\s*)*(?:->|\\bin\\b)`, "g");
  for (const m of matches(lambdaParams, region)) {
    events.push({ index: m.index, shadows: () => blockEndOf(m.index) });
  }
  events.sort((a, b) => a.index - b.index);

  const enclosing = [];
  let scanned = 0;
  let shadowedUntil = 0;
  let end = region.length;
  const shadowed = [];
  for (const event of events) {
    if (event.index < shadowedUntil) continue;
    for (; scanned < event.index; scanned++) {
      if (region[scanned] === "{") enclosing.push(scanned);
      else if (region[scanned] === "}") enclosing.pop();
    }
    let shadowEnd;
    if (event.shadows) shadowEnd = event.shadows();
    else if (enclosing.length === 0 || !event.declares) { end = event.index; break; }
    else shadowEnd = blockEndOf(enclosing[enclosing.length - 1]);
    shadowed.push([event.index, shadowEnd]);
    shadowedUntil = Math.max(shadowedUntil, shadowEnd);
  }
  if (shadowed.length === 0) return region.slice(0, end);
  const chars = region.slice(0, end).split("");
  for (const [from, to] of shadowed) {
    for (let i = from; i < Math.min(to, end); i++) if (chars[i] !== "\n") chars[i] = " ";
  }
  return chars.join("");
}

function declaresParameter(params, variable) {
  const name = new RegExp(`(?<![\\w$])${variable}\\??$`);
  return params.split(",").some((part) => name.test(part.replace(/=[\s\S]*$/, "").replace(/:[\s\S]*$/, "").trim()));
}

function expressionEnd(text, from) {
  let depth = 0;
  for (let i = from; i < text.length; i++) {
    const c = text[i];
    if ("([{".includes(c)) depth++;
    else if (")]}".includes(c)) {
      if (depth === 0) return i;
      depth--;
    } else if (depth === 0 && (c === "," || c === ";" || (c === "\n" && !continuesLine(text, i)))) return i;
  }
  return text.length;
}

function continuesLine(text, newline) {
  const before = text.slice(Math.max(0, newline - 80), newline).trimEnd();
  if (/(?:&&|\|\||\?\?|[?:+\-*\/%=])$/.test(before)) return true;
  return /^\s*(?:[?:.]|&&|\|\||[+\-*\/%]\s)/.test(text.slice(newline + 1, newline + 80));
}

const COLOR_SIGN =/#[0-9a-fA-F]{3,8}\b|0x[0-9a-fA-F]{6,8}\b|\b(?:rgba?|hsla?|oklch|oklab)\(|\bColors?\.\w|\.(?:purple|indigo|pink|blue|red|green|orange|yellow|white|black|gray|grey)\b/;

// The text that holds the colors of the gradient named at `start`, so a color
// after it (the next CSS rule, a child element's style, the next statement)
// is never read as one of its stops (issue #67). Empty when the name is not a
// gradient definition, e.g. a type like GradientDrawable.Orientation.
function gradientScope(text, start, name) {
  // An element: <LinearGradient colors={...}>, <gradient android:startColor=.../>,
  // or an SVG <linearGradient> whose colors sit on its <stop> children. Other
  // children (an expo-linear-gradient's <Text>) are content, not stops.
  if (name.startsWith("<") || text[start - 1] === "<") {
    const end = tagEnd(text, start);
    if (end === -1) return text.slice(start, text.indexOf("\n", start) >>> 0);
    let scope = text.slice(start, end + 1);
    if (text[end - 1] !== "/") {
      const close = text.indexOf(`</${name.replace(/^</, "")}`, end);
      const body = text.slice(end + 1, close === -1 ? text.length : close);
      // tagEnd() skips "{...}", so a ">" in a JSX expression (offset={i > 0 ...})
      // does not cut the tag before its stopColor.
      for (const stop of matches(/<stop\b/i, body)) {
        const stopEnd = tagEnd(body, stop.index);
        scope += body.slice(stop.index, stopEnd === -1 ? body.length : stopEnd + 1);
      }
    }
    return scope;
  }
  // A call: linear-gradient(...), LinearGradient(colors: ...), Brush.linearGradient(...).
  const paren = start + name.length + (text.slice(start + name.length).match(/^\s*/)?.[0].length ?? 0);
  if (text[paren] !== "(") return "";
  const end = closeOf(text, paren);
  let scope = text.slice(start, end);
  if (COLOR_SIGN.test(scope.slice(name.length))) return scope;
  // A constructor that takes no colors (canvas createLinearGradient, Android
  // GradientDrawable()): they come in a Kotlin .apply { } block right after,
  // or in calls on the variable it is assigned to, for as long as that
  // variable holds it (until it is assigned again).
  const apply = /^\s*\.apply\s*\{/.exec(text.slice(end));
  if (apply) scope += text.slice(end, closeOf(text, end + apply[0].length - 1));
  // The assignment may sit on the line above: "const g =\n  ctx.create...".
  const assigned = /([A-Za-z_$][\w$]*)\s*(?::\s*[\w$.]+[?!]?\s*)?=\s*(?:new\s+)?[\w$.]*$/.exec(text.slice(Math.max(0, start - 200), start));
  if (assigned) {
    // Identifier characters only, so "$" is the one character to escape. The
    // lookbehind is the identifier boundary: \b fails before "$g", and a
    // preceding "." would make it another object's member (other.g).
    const variable = assigned[1].replace(/\$/g, "\\$");
    const region = bindingRegion(text.slice(end), variable);
    // A self./this. receiver is the same variable (a Swift or JS property).
    const recv = "(?<![\\w$.])(?:(?:self|this)\\.)?";
    for (const call of matches(new RegExp(`${recv}${variable}\\.(?:addColorStop|setColors)\\s*\\(|${recv}${variable}\\.colors\\s*=(?!=)`), region)) {
      const after = call.index + call[0].length;
      let tail;
      if (call[0].endsWith("(")) {
        tail = closeOf(region, after - 1);
      } else {
        // `.colors = intArrayOf(...)` may span lines: read the value through
        // its closing bracket, or to the end of the line for a plain value.
        const at = after + /^\s*(?:new\s+)?[\w$.]*\s*/.exec(region.slice(after))[0].length;
        tail = "([{".includes(region[at]) ? closeOf(region, at) : region.indexOf("\n", call.index) >>> 0;
      }
      scope += region.slice(call.index, tail);
    }
  }
  return scope;
}

// ---------- rules ----------
// Each rule gets ctx { code, stack, file } and returns indexes into code.

// A Swift file that imports AppKit or Cocoa outside any #if, and never imports
// UIKit, builds for macOS only: AppKit does not exist on iOS. macOS does not
// support Dynamic Type for third-party apps, so a fixed size there is not a
// tell. An import inside #if os(macOS) says nothing, since the rest of the
// file may build for iOS.
function macOnlySwift(code) {
  const imports = /^[ \t]*(?:@\w+[ \t]+)*(?:(?:public|package|internal|fileprivate|private)[ \t]+)?import[ \t]+(?:(?:class|struct|enum|protocol|typealias|func|var|let)[ \t]+)?(\w+)/;
  let depth = 0;
  let appKit = false;
  for (const line of code.split("\n")) {
    if (/^[ \t]*#if\b/.test(line)) depth++;
    else if (/^[ \t]*#endif\b/.test(line)) depth = Math.max(0, depth - 1);
    const m = imports.exec(line);
    if (!m) continue;
    if (m[1] === "UIKit") return false;
    if (depth === 0 && (m[1] === "AppKit" || m[1] === "Cocoa")) appKit = true;
  }
  return appKit;
}

function matchOpenBackward(code, closeIdx, openCh, closeCh) {
  let depth = 0;
  for (let i = closeIdx; i >= 0; i--) {
    const c = code[i];
    if (c === '"') {
      i--;
      while (i >= 0) {
        if (code[i] === '"') {
          let slashes = 0;
          while (i - 1 - slashes >= 0 && code[i - 1 - slashes] === "\\") slashes++;
          if (slashes % 2 === 0) break;
        }
        i--;
      }
      continue;
    }
    if (c === closeCh) depth++;
    else if (c === openCh && --depth === 0) return i;
  }
  return -1;
}

// True when the `.ignoresSafeArea` / `.edgesIgnoringSafeArea` at `index` sits
// on a background/decorative view (even across a multi-line call or modifier
// chain) or directly inside a `.background(...)` / `.background { ... }`.
function isBackgroundSafeArea(code, index) {
  const BG_CONSTRUCTOR = /^(?:Color|\w*Image|Rectangle|Divider|\w*Gradient)$/;
  // 1) Directly inside a still-open `.background(` or `.background {`.
  const limit = Math.max(0, index - 4000);
  let pDepth = 0;
  let bDepth = 0;
  for (let i = index - 1; i >= limit; i--) {
    const c = code[i];
    if (c === '"') {
      i--;
      while (i >= limit) {
        if (code[i] === '"') {
          let slashes = 0;
          while (i - 1 - slashes >= 0 && code[i - 1 - slashes] === "\\") slashes++;
          if (slashes % 2 === 0) break;
        }
        i--;
      }
      continue;
    }
    if (c === ")") pDepth++;
    else if (c === "(") {
      if (pDepth > 0) pDepth--;
      else {
        if (/\.background\s*$/.test(code.slice(Math.max(0, i - 32), i))) return true;
        break;
      }
    } else if (c === "}") bDepth++;
    else if (c === "{") {
      if (bDepth > 0) bDepth--;
      else {
        let head = i - 1;
        while (head >= 0 && /\s/.test(code[head])) head--;
        if (head >= 0 && code[head] === ")") {
          const open = matchOpenBackward(code, head, "(", ")");
          if (open !== -1) head = open - 1;
        }
        if (/\.background\s*$/.test(code.slice(Math.max(0, head - 31), head + 1))) return true;
        break;
      }
    }
  }
  // 2) Walk backwards through the receiver's modifier chain to its root view.
  let i = index - 1;
  let links = 0;
  while (i >= 0 && links++ < 64) {
    while (i >= 0 && /[\s?!]/.test(code[i])) i--;
    if (i < 0) return false;
    if (code[i] === ")") {
      const open = matchOpenBackward(code, i, "(", ")");
      if (open === -1) return false;
      let end = open - 1;
      while (end >= 0 && /\s/.test(code[end])) end--;
      let start = end;
      while (start >= 0 && /\w/.test(code[start])) start--;
      const name = code.slice(start + 1, end + 1);
      if (BG_CONSTRUCTOR.test(name)) return true;
      let dot = start;
      while (dot >= 0 && /\s/.test(code[dot])) dot--;
      if (dot >= 0 && code[dot] === ".") {
        i = dot - 1;
        continue;
      }
      return /background|Gradient/.test(name);
    }
    if (code[i] === "}") {
      const open = matchOpenBackward(code, i, "{", "}");
      if (open === -1) return false;
      let head = open - 1;
      while (head >= 0 && /\s/.test(code[head])) head--;
      if (head >= 0 && code[head] === ")") {
        const pOpen = matchOpenBackward(code, head, "(", ")");
        if (pOpen === -1) return false;
        head = pOpen - 1;
        while (head >= 0 && /\s/.test(code[head])) head--;
      }
      let start = head;
      while (start >= 0 && /\w/.test(code[start])) start--;
      let dot = start;
      while (dot >= 0 && /\s/.test(code[dot])) dot--;
      if (dot >= 0 && code[dot] === ".") {
        i = dot - 1;
        continue;
      }
      return false;
    }
    if (/\w/.test(code[i])) {
      let cur = i;
      while (cur >= 0 && /\w/.test(code[cur])) {
        let start = cur;
        while (start >= 0 && /\w/.test(code[start])) start--;
        const name = code.slice(start + 1, cur + 1);
        if (BG_CONSTRUCTOR.test(name) || /background|Gradient/.test(name)) return true;
        let dot = start;
        while (dot >= 0 && /\s/.test(code[dot])) dot--;
        if (dot < 0 || code[dot] !== ".") break;
        cur = dot - 1;
        while (cur >= 0 && /[\s?!]/.test(code[cur])) cur--;
      }
      return false;
    }
    return false;
  }
  return false;
}

const CSS_LENGTH_UNIT = "(?:px|rem|em|ex|ch|cap|ic|lh|rlh|vh|vw|vi|vb|vmin|vmax|svh|svw|svi|svb|svmin|svmax|lvh|lvw|lvi|lvb|lvmin|lvmax|dvh|dvw|dvi|dvb|dvmin|dvmax|cqw|cqh|cqi|cqb|cqmin|cqmax|cm|mm|q|in|pt|pc)";
const CSS_NUM_LENGTH = new RegExp(`^[+-]?(?:\\d+\\.?\\d*|\\.\\d+)(?:e[+-]?\\d+)?${CSS_LENGTH_UNIT}?$`, "i");
const CSS_TPL_LENGTH = new RegExp(`^\\$\\{.+\\}${CSS_LENGTH_UNIT}?$`, "i");
const CSS_MATH_FN = /^(?:calc|min|max|clamp|abs|sign|round|mod|rem|env)\(/i;
const CSS_SHADOW_KW = /^(?:inset|!important|none|inherit|initial|unset|revert|revert-layer)$/i;

function shadowTokens(layer) {
  const tokens = [];
  let paren = 0;
  let brace = 0;
  let start = -1;
  for (let i = 0; i <= layer.length; i++) {
    const c = layer[i];
    if (c === "(") {
      if (start === -1) start = i;
      paren++;
    } else if (c === ")" && paren > 0) {
      paren--;
    } else if (c === "$" && layer[i + 1] === "{") {
      if (start === -1) start = i;
      brace++;
      i++;
    } else if (c === "{" && brace > 0) {
      brace++;
    } else if (c === "}" && brace > 0) {
      brace--;
    } else if ((i === layer.length || /\s/.test(c)) && paren === 0 && brace === 0) {
      if (start !== -1) {
        tokens.push(layer.slice(start, i));
        start = -1;
      }
    } else if (start === -1 && i < layer.length && !/\s/.test(c)) {
      start = i;
    }
  }
  return tokens;
}

function glowLayers(list, stack) {
  const layers = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i <= list.length; i++) {
    const c = list[i];
    if (c === "(") depth++;
    else if (c === ")") depth--;
    else if ((c === "," && depth === 0) || i === list.length) {
      layers.push(list.slice(start, i));
      start = i + 1;
    }
  }
  return layers.filter((layer) => {
    const tokens = shadowTokens(layer);
    const isFixedLength = (t) => CSS_NUM_LENGTH.test(t) || CSS_TPL_LENGTH.test(t) || CSS_MATH_FN.test(t);
    const hasNonVarColor = tokens.some((t) => !isFixedLength(t) && !CSS_SHADOW_KW.test(t) && !/^var\(/i.test(t));
    let colorVarIdx = -1;
    if (!hasNonVarColor) {
      colorVarIdx = tokens.findIndex((t) => /^var\(/i.test(t) && isGlowValue(t, stack));
      if (colorVarIdx === -1) {
        for (let i = tokens.length - 1; i >= 0; i--) {
          if (/^var\(/i.test(tokens[i])) { colorVarIdx = i; break; }
        }
      }
    }
    const lengths = tokens.filter((t, i) => isFixedLength(t) || (/^var\(/i.test(t) && i !== colorVarIdx));
    return lengths.length === 0 || (lengths.length >= 3 && (!CSS_NUM_LENGTH.test(lengths[2]) || parseFloat(lengths[2]) > 0));
  });
}

function isGlowValue(value, stack) {
  if (!value) return false;
  if (/black|gray|grey|shadow|\.primary\b|label|0x[0-9a-f]{2}000000|#000(?:000)?(?:[0-9a-f]{2})?\b|#000[0-9a-f]\b|rgba?\([\s_]*0(?:[\s_]*,[\s_]*|[\s_]+)0(?:[\s_]*,[\s_]*|[\s_]+)0/i.test(value)) return false;
  const named = /(?:\.|Colors\.|Color\.|\b)(?:system)?(purple|deepPurple|indigo|violet|pink|magenta|fuchsia|blue|cyan|teal|mint|sky|accentColor|accent)\b/i.test(value.replace(/\b(?:red|green|blue|alpha)\s*[:=]/g, ""));
  const hex = hexColors(value, stack).some(isSaturated);
  const rgbRe = /rgba?\([\s_]*(\d+(?:\.\d+)?)(%?)(?:[\s_]*,[\s_]*|[\s_]+)(\d+(?:\.\d+)?)(%?)(?:[\s_]*,[\s_]*|[\s_]+)(\d+(?:\.\d+)?)(%?)/g;
  let rgbSat = false;
  let rgb;
  while ((rgb = rgbRe.exec(value))) {
    const channels = [[rgb[1], rgb[2]], [rgb[3], rgb[4]], [rgb[5], rgb[6]]].map(([n, pct]) => (pct ? +n * 2.55 : +n));
    if (Math.max(...channels) - Math.min(...channels) > 60) { rgbSat = true; break; }
  }
  const spaces = [
    ...cssFunctionColors(value.replace(/\brgba?\([^)]*\)/gi, "")),
    ...swiftRgbColors(value.replace(/\bUIColor\(/g, "Color(")),
    ...composeColors(value),
    ...flutterColors(value),
  ].some(isSaturated);
  return named || hex || rgbSat || spaces;
}

const SCAN_BUDGET = 10_000_000;

function budgetedTagEnd(code, from, budget, onExpression) {
  const end = walkTag(code, from, undefined, onExpression);
  budget.spent += (end === -1 ? code.length : end) - from;
  return end === -1 ? code.indexOf(">", from) : end;
}

// A .map( builds a list unless .join( follows it: that is one string (issue #729).
function mapsToList(text, regexes = false) {
  const call = /\.map\(/g;
  while (call.exec(text)) {
    const end = closeIndex(text, call.lastIndex - 1, regexes);
    if (end === -1 || !/^\s*\.join\s*\(/.test(text.slice(end, end + 200))) return true;
    call.lastIndex = end;
  }
  return false;
}

function ownScrollViewMaps(code, from, budget) {
  // KeyboardAwareScrollView is a plain ScrollView underneath (issue #620).
  const tag = /(?<![\w.])<(?:Animated\.)?(?:KeyboardAware)?ScrollView\b|<\/(?:Animated\.)?(?:KeyboardAware)?ScrollView>/g;
  tag.lastIndex = from;
  let depth = 1;
  let skipDepth = 0;
  let ownFrom = from;
  let mapped = false;
  let m;
  while ((m = tag.exec(code))) {
    if (m[0][1] === "/") {
      if (skipDepth === depth) {
        skipDepth = 0;
        ownFrom = m.index + m[0].length;
      } else if (depth === 1) {
        budget.spent += m.index - from;
        return mapped || mapsToList(code.slice(ownFrom, m.index), true);
      }
      depth--;
      continue;
    }
    const end = budgetedTagEnd(code, m.index + m[0].length, budget);
    if (end === -1) continue;
    if (/\/\s*$/.test(code.slice(m.index + m[0].length, end))) continue;
    depth++;
    if (skipDepth === 0 && /\bhorizontal\b(?!\s*=\s*\{\s*false\s*\})/.test(code.slice(m.index, end + 1))) {
      if (mapsToList(code.slice(ownFrom, m.index), true)) mapped = true;
      skipDepth = depth;
    }
  }
  budget.spent += code.length - from;
  return false;
}

function hasHorizontalArg(call) {
  let depth = 0;
  let at = 0;
  for (const m of matches(/\bscrollDirection\s*:\s*Axis\.horizontal\b/, call)) {
    for (; at < m.index; at++) {
      if ("([{".includes(call[at])) depth++;
      else if (")]}".includes(call[at])) depth--;
    }
    if (depth === 1) return true;
  }
  return false;
}

// List.generate and collection-for eagerly build rows just like .map (issue #470).
function eagerDartChildren(children) {
  return mapsToList(children) || /\bList\.generate\(|(?:[\[,]|\belse)\s*for\s*\(/.test(children);
}

// Keep the expression's outer syntax while skipping the arguments of each call.
function dartCollectionSyntax(text) {
  let outer = "";
  for (let i = 0; i < text.length; i++) {
    const literalEnd = skipExpressionLiteral(text, i, text.length);
    if (literalEnd !== i) {
      outer += " ";
      i = literalEnd - 1;
    } else if ("([{".includes(text[i])) {
      const end = closeIndex(text, i);
      if (end === -1) return "";
      outer += text[i] + text[end - 1];
      i = end - 1;
    } else {
      outer += text[i];
    }
  }
  return outer;
}

function eagerDartSliverItem(item, depth) {
  if (depth > 16) return false;
  const child = item.trim();
  if (/^for\s*\(/.test(child)) return true;
  const spread = /^\.\.\.\??\s*/.exec(child);
  if (spread) return eagerDartSliverChildren(child.slice(spread[0].length), depth + 1);

  // Keep the original arms so parentheses and list constructors in a spread are visible.
  const condition = /^if\s*\(/.exec(child);
  if (!condition) return false;
  const end = closeIndex(child, condition[0].length - 1);
  if (end === -1) return false;
  for (const arm of expressionItems(child, end, child.length, /(?<![\w$.])else(?![\w$])/y)) {
    if (eagerDartSliverItem(arm, depth + 1)) return true;
  }
  return false;
}

// A fixed widget may map data internally. Inspect the sliver's child collection and spreads (#793).
function eagerDartSliverChildren(children, depth = 0) {
  if (depth > 16) return false;
  const text = children.trim().replace(/^const\s+/, "");
  const typeEnd = skipTypeArguments(text, 0);
  if (typeEnd === -1) return false;
  const collection = text.slice(typeEnd).trimStart();
  if (collection[0] === "(" && closeIndex(collection, 0) === collection.length) {
    return eagerDartSliverChildren(collection.slice(1, -1), depth + 1);
  }
  if (collection[0] === "[" && closeIndex(collection, 0) === collection.length) {
    for (const item of expressionItems(collection, 1, collection.length - 1)) {
      if (eagerDartSliverItem(item, depth)) return true;
    }
    return false;
  }

  // List.of copies its first positional argument; named options do not build rows.
  const list = /^List\s*(?=[<.])/.exec(text);
  if (list) {
    const end = skipTypeArguments(text, list[0].length);
    const of = /\s*\.\s*of\s*\(/y;
    of.lastIndex = end;
    if (end !== -1 && of.test(text) && closeIndex(text, of.lastIndex - 1) === text.length) {
      return eagerDartSliverChildren(namedCallArgument(text, of.lastIndex, text.length - 1), depth + 1);
    }
  }
  const outer = dartCollectionSyntax(text);
  return mapsToList(outer) || /\bList\.generate\(/.test(outer);
}

function eagerCustomScrollSliver(body) {
  const slivers = namedCallArgument(body, 1, body.length - 1, /\s*slivers\s*:\s*/y);
  const calls = /\b([A-Za-z_]\w*(?:\.\w+)?)\s*\(/g;
  for (let call; (call = calls.exec(slivers)); ) {
    const open = calls.lastIndex - 1;
    const close = closeOf(slivers, open);
    calls.lastIndex = close;
    let children = "";
    if (call[1] === "SliverToBoxAdapter") {
      const child = namedCallArgument(slivers, open + 1, close - 1, /\s*child\s*:\s*/y).trim();
      const widget = /^(?:const\s+)?(?:Column|Wrap)\s*\(/.exec(child);
      if (widget) {
        const start = widget[0].length;
        children = namedCallArgument(child, start, closeOf(child, start - 1) - 1, /\s*children\s*:\s*/y);
      }
    } else if (call[1] === "SliverList.list") {
      children = namedCallArgument(slivers, open + 1, close - 1, /\s*children\s*:\s*/y);
    } else if (call[1] === "SliverList") {
      const delegate = namedCallArgument(slivers, open + 1, close - 1, /\s*delegate\s*:\s*/y).trim();
      const list = /^(?:const\s+)?SliverChildListDelegate(?:\.fixed)?\s*\(/.exec(delegate);
      if (list) {
        const start = list[0].length;
        children = namedCallArgument(delegate, start, closeOf(delegate, start - 1) - 1);
      }
    }
    if (eagerDartSliverChildren(children)) return true;
  }
  return false;
}

function projectRelative(file) {
  const absolute = path.resolve(file);
  for (let dir = path.dirname(absolute); ; dir = path.dirname(dir)) {
    if (fs.existsSync(path.join(dir, "package.json"))) return path.relative(dir, absolute);
    if (path.dirname(dir) === dir) return file;
  }
}

function maskStrings(code, stack) {
  if (stack === "js" || stack === "web") {
    return code.replace(/(\{\s*)(?:"[^"\n]*"|'[^'\n]*'|`[^`]*`)(?=\s*\})/g, (m, open) => open + m.slice(open.length).replace(/[^\n]/g, " "));
  }
  return blankLiterals(code, stack);
}

function blankLiterals(code, stack, closedOnly = false) {
  const masked = code.split("");
  for (const literal of stringLiterals(code, stack)) {
    if (closedOnly && !literal.closed) continue;
    for (let i = literal.from; i < literal.from + literal.contents.length; i++) if (masked[i] !== "\n") masked[i] = " ";
  }
  return masked.join("");
}

function tailwindSlopStops(scope, stack) {
  if (/\b(?:from|via|to)-(?:purple|violet|indigo|fuchsia|pink)-\d{2,3}\b/.test(scope)) return true;
  // Arbitrary stops carry the color itself: from-[#7c3aed], from-[rgb(...)], from-[hsl(...)].
  const arbitrary = [...scope.matchAll(/\b(?:from|via|to)-\[([^\]]+)\]/g)].map((s) => s[1].replace(/_/g, " ")).join(" ");
  return [...hexColors(arbitrary, stack), ...cssFunctionColors(arbitrary)].some(isSlopHue);
}

function ownerTagName(code, index) {
  const from = Math.max(0, index - 2000);
  return containingTagName(code.slice(from, index + 4000), index - from);
}

const rules = [
  {
    id: "slop-gradient",
    family: "looks-generated",
    severity: "noticeable",
    stacks: null,
    message: "Purple, indigo, or pink gradient: the default AI palette.",
    fix: "Use a flat surface from the theme. Keep a gradient only if it comes from the brand (logo, icon) and record that as a Keep line under Brand in .unslop-anything/chart.md.",
    find({ code, stack, file }) {
      const stem = path.basename(file).replace(/\.[^.]+$/, "");
      const lastWord = stem.replace(/([a-z\d])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2").split(/[^A-Za-z\d]+/).filter(Boolean).pop();
      if (/^(?:icons?|logos?|brands?)$/i.test(lastWord || "")) return [];
      const hits = [];
      let spent = 0;
      // .angularGradient and .conicGradient are the SwiftUI shape style forms (#718).
      // CAGradientLayer is UIKit's gradient; its colors come from layer.colors (issue #468).
      for (const m of matches(/(?<!<\/)(?:LinearGradient|linearGradient|RadialGradient|radialGradient|SweepGradient|AngularGradient|angularGradient|ConicGradient|conicGradient|EllipticalGradient|ellipticalGradient|MeshGradient|Brush\.(?:linear|radial|horizontal|vertical|sweep)Gradient|linear-gradient|radial-gradient|conic-gradient|GradientDrawable|CAGradientLayer|<gradient\b)/, code)) {
        const lineStart = code.lastIndexOf("\n", m.index) + 1;
        if (/^\s*(?:import|export\s+\{|from)\b/.test(code.slice(lineStart, m.index))) continue;
        // Only the gradient's own stops count, not whatever follows it.
        const stops = gradientScope(code, m.index, m[0]);
        spent += stops.length;
        if (spent > SCAN_BUDGET) break;
        if ([...hexColors(stops, stack), ...cssFunctionColors(stops), ...flutterColors(stops), ...swiftRgbColors(stops), ...composeColors(stops)].some(isSlopHue) || SLOP_COLOR_NAME.test(stops)) hits.push(m.index);
      }
      // SwiftUI's shortest gradient (iOS 16+) is a color's .gradient property:
      // .fill(Color.purple.gradient) or .background(.indigo.gradient) (#559).
      // The color must be a whole slop name, so .blue.gradient,
      // Color.accentColor.gradient and Color("Brand").gradient stay quiet.
      if (/\.swift$/i.test(file)) {
        for (const m of matches(/(?<![\w.])(?:Color)?\.(?:purple|indigo|violet|pink|magenta|fuchsia)\.gradient\b/, code)) hits.push(m.index);
      }
      // Tailwind: bg-gradient-to-r from-violet-600 to-fuchsia-500, and v4's bare bg-radial / bg-conic.
      // The stops may sit in another string of the same cn(...) / clsx(...) call, so the calls are found once
      // for the whole file and the outermost one that holds the string is taken (#616).
      let twCalls = null;
      const twState = { next: 0 };
      for (const m of matches(/["'`][^"'`\n]*\bbg-(?:(?:gradient|linear)-|(?:radial|conic)(?=[-/!\s"'`]))[^"'`\n]*["'`]/, code)) {
        twCalls ??= tailwindCallScopes(code);
        const call = callHolding(twCalls, m.index, twState);
        // Every string in one call has the same stops, so the call is read once
        // and its answer kept on it, as reduced-motion does (#739).
        if (call && call[2] === undefined) call[2] = tailwindSlopStops(code.slice(call[0], call[1]), stack);
        if (call ? call[2] : tailwindSlopStops(m[0], stack)) hits.push(m.index);
      }
      // The same classes in a stylesheet's @apply, or in a <style> block (issue #707).
      // Only CSS is read (markup text and attributes are not), and only one declaration: up to ; or } or the line end.
      for (const sheet of stylesheets(code, stack)) {
        for (const m of matches(/@apply\b[^;}\n]*/, sheet.text)) {
          if (/\bbg-(?:(?:gradient|linear)-|(?:radial|conic)(?=[-/!\s]|$))/.test(m[0]) && tailwindSlopStops(m[0], stack)) hits.push(sheet.offset + m.index);
        }
      }
      return hits;
    },
  },
  {
    id: "gradient-text",
    family: "looks-generated",
    severity: "noticeable",
    stacks: null,
    message: "Gradient-filled text.",
    fix: "Emphasize with weight or size from the type scale, in a solid theme color.",
    find({ code, stack }) {
      const hits = [];
      // A color's .gradient property fills text too: .foregroundStyle(.blue.gradient) (#788).
      const re = /<MaskedView|\bShaderMask\s*\(|\.foregroundStyle\(\s*(?:LinearGradient|\.linearGradient)|\.foregroundStyle\([^)]*Gradient|\.foregroundStyle\((?:[^()]|\([^()]*\))*?\.gradient\b|background-clip:\s*text|-webkit-background-clip:\s*text|(?<![\w$-])["']?(?:WebkitBackgroundClip|backgroundClip|-webkit-background-clip)["']?\s*:\s*["'`]text["'`]|\bbg-clip-text\b|\bforeground\s*:\s*\(?\s*Paint\(\s*\)(?:\s*\.\.(?!shader\b)\w+\s*=(?:[ \t]*\r?\n\s*(?=\S))?(?:[^;\n(),.\s]|[ \t]+(?!\s|\.\.)|\.(?!\.))*?(?:\((?:[^()]|\([^()]*\))*\)(?:[^;\n(),.\s]|[ \t]+(?!\s|\.\.)|\.(?!\.))*?)*?)*?\s*\.\.shader\s*=\s*\(?\s*(?:const\s+)?(?:\w+\.)?(?:(?:Linear|Radial|Sweep)Gradient\b|Gradient\.(?:linear|radial|sweep)\b)/;
      for (const m of matches(re, code)) hits.push(m.index);
      // Issue #558: a gradient masked by text fills the text with the gradient.
      const maskBudget = { spent: 0 };
      for (const m of matches(/\b(?:LinearGradient|RadialGradient|AngularGradient|EllipticalGradient)\s*\(/, code)) {
        if (maskBudget.spent > SCAN_BUDGET) break;
        const open = m.index + m[0].length - 1;
        const close = callEnd(code, open, open, maskBudget);
        if (close <= open || code[close - 1] !== ")") continue;
        let i = close;
        while (/\s/.test(code[i])) i++;
        if (code.slice(i, i + 5) !== ".mask") continue;
        i += 5;
        while (/\s/.test(code[i])) i++;
        if (code[i] === "{") {
          let j = i + 1;
          while (/\s/.test(code[j])) j++;
          if (code.slice(j, j + 5) === "Text(") hits.push(m.index);
          continue;
        }
        if (code[i] !== "(") continue;
        const maskClose = callEnd(code, i, i, maskBudget);
        if (maskClose <= i || code[maskClose - 1] !== ")") continue;
        let j = i + 1;
        while (/\s/.test(code[j])) j++;
        if (code.slice(j, j + 5) === "Text(") {
          hits.push(m.index);
          continue;
        }
        // Trailing closure with arguments: .mask(alignment: .center) { Text(...) }.
        let k = maskClose;
        while (/\s/.test(code[k])) k++;
        if (code[k] !== "{") continue;
        k++;
        while (/\s/.test(code[k])) k++;
        if (code.slice(k, k + 5) === "Text(") hits.push(m.index);
      }
      // Compose: only a brush passed to TextStyle/SpanStyle is gradient text.
      // Modifier.background(brush = ...) and Modifier.border(..., brush = ...)
      // are plain gradient surfaces, not text, so they stay with slop-gradient.
      const isTextBrush = textBrushes(code);
      for (const m of matches(/brush\s*=\s*Brush\.\w+Gradient/, code)) {
        if (isTextBrush(m.index)) hits.push(m.index);
      }
      // Android Views (#623): a gradient shader set on a TextView's paint,
      // titleView.paint.shader = LinearGradient(...). A custom View's own
      // paint.shader (no receiver, or this.) draws a surface, not text.
      if (stack === "kotlin") {
        for (const m of matches(/(?<![\w$@]|\.\s*)(?:\w+(?:\?|!!)?\s*\.\s*)*?(?!this\b)\w+(?:\?|!!)?\s*\.\s*paint\s*\.\s*shader\s*=\s*(?:\w+\.)*(?:Linear|Radial|Sweep)Gradient\s*\(/, code)) hits.push(m.index);
      }
      // Issue #577: a gradient brush kept in a val (often inside remember { }) and passed by name.
      const gradientVals = [...matches(/\bval\s+(\w+)(?:\s*:\s*[^=\n]{1,100})?\s*=\s*(?:remember\s*\{\s*)?Brush\.\w+Gradient\b/, code)];
      const declared = new Map();
      let next = 0;
      let spent = 0;
      const isNamedTextBrush = textBrushes(code);
      for (const m of matches(/brush\s*=\s*(\w+)(?![\w.(])/, code)) {
        for (; next < gradientVals.length && gradientVals[next].index < m.index; next++) {
          const name = gradientVals[next][1];
          declared.set(name, (declared.get(name) ?? 0) + 1);
        }
        const count = declared.get(m[1]);
        if (!count) continue;
        spent += count * code.length;
        if (spent > SCAN_BUDGET) break;
        const variableAt = m.index + m[0].lastIndexOf(m[1]);
        if (isNamedTextBrush(m.index) && hasGradientBindingAt(code, m[1], variableAt)) hits.push(m.index);
      }
      return hits;
    },
  },
  {
    id: "template-theme",
    family: "looks-generated",
    severity: "noticeable",
    stacks: null,
    message: "The project template's default color is still the theme.",
    fix: "Pick the brand's own accent and define semantic roles (background, surface, text, accent, destructive). Ask first if that purple has become the brand.",
    find({ code, stack, file }) {
      const re = stack === "xml"
        ? /#(?:[fF]{2})?(?:6200[eE][eE]|3700[bB]3|[bB][bB]86[fF][cC])\b/
        : /seedColor:\s*Colors\.deepPurple|0x[fF]{2}(?:6650[aA]4|[dD]0[bB][cC][fF][fF]|6200[eE][eE]|3700[bB]3|[bB][bB]86[fF][cC])\b|#(?:6200[eE][eE]|3700[bB]3|[bB][bB]86[fF][cC]|0[aA]7[eE][aA]4|2[fF]95[dD][cC]|646[cC][fF]{2}|535[bB][fF]2|[aA][aA]3[bB][fF]{2})\b|<HelloWave\b|<ParallaxScrollView\b|<(?:NuxtWelcome|nuxt-welcome)(?![\w-])|--color-theme-1\s*:\s*#[fF]{2}3[eE]00\b|Get started by editing|To get started, edit the|src\s*=\s*["']\/(?:next|vercel)\.svg["']|App-logo-spin|Edit\s*<code>\s*src\/App\.js\s*<\/code>\s*and save to reload|Edit\s*<code>\s*src\/[^<]+\s*<\/code>\s*and save to test\s*<code>\s*HMR\s*<\/code>/;
      // <NuxtWelcome> is Nuxt's starter screen and --color-theme-1: #ff3e00 is
      // SvelteKit's demo theme (#397); #ff3e00 alone is Svelte's brand orange.
      // #646cff / #535bf2 were create-vite's starter link and hover colors, and
      // #aa3bff is the accent its 2026 templates set instead (vitejs/vite#21432),
      // #61dafb is Create React App's (App.css), fine in a React logo file.
      // One finding per file, like drawer-nav: the default tint and the
      // starter-screen components are the same leftover.
      const cra = stack === "css" && !/icon|logo|brand/i.test(path.basename(file || "")) ? /#61[dD][aA][fF][bB]\b/ : null;
      const hits = [matches(re, code).next(), cra && matches(cra, code).next()].filter((h) => h && !h.done).map((h) => h.value.index);
      return hits.length ? [Math.min(...hits)] : [];
    },
  },
  {
    id: "default-font",
    family: "looks-generated",
    severity: "minor",
    stacks: ["js", "web", "css"],
    message: "Inter is the only font: the default of generated websites.",
    fix: "Pick a type system for this product, or use the platform's system stack. Keep it if the brand chose it, and record that in .unslop-anything/chart.md.",
    find({ code }) {
      // Every family the file loads or sets first, with where Inter shows up.
      // One finding per file, on the first Inter, and none when a second
      // family is loaded too: a display face plus Inter for UI is a pairing.
      const inter = [];
      const others = new Set();
      const add = (name, index) => {
        const family = name.trim().replace(/^(["'])(.*)\1$/, "$2").trim().toLowerCase();
        if (!family || /^var\(|^(?:-apple-system|blinkmacsystemfont|system-ui|ui-[a-z-]+|serif|sans-serif|monospace|cursive|fantasy|math|emoji|inherit|initial|unset|revert|revert-layer)$/.test(family)) return;
        // Inter var, Inter Variable (@fontsource-variable/inter) and
        // InterVariable (Inter 4) name the same variable font (#575).
        if (/^inter(?: var| ?variable)?$/.test(family)) inter.push(index);
        else others.add(family);
      };
      for (const m of matches(/\bimport\s*\{([^}]*)\}\s*from\s*["']next\/font\/google["']/, code)) {
        for (const name of m[1].split(",")) add(name.replace(/^\s*type\s+/, "").replace(/\s+as\s+\w+\s*$/, "").replace(/_/g, " "), m.index);
      }
      for (const m of matches(/["']next\/font\/local["']/, code)) others.add("next/font/local");
      for (const m of matches(/["']@fontsource(?:-variable)?\/([\w-]+)(?:\/[^"'\n]*)?["']/, code)) add(m[1].replace(/-/g, " "), m.index);
      // Google Fonts: css2 repeats family=, the old css API joins families with |. Bunny Fonts
      // copies the old API with lowercase, hyphenated names: family=inter:400|instrument-serif:400 (#786).
      for (const m of matches(/fonts\.(?:googleapis\.com|bunny\.net)\/css2?\?[^"')\s]*/, code)) {
        for (const f of m[0].matchAll(/(?:[?&]|&amp;)family=([^&]*)/g)) {
          for (const name of f[1].split(/\||%7C/i)) add(name.split(":")[0].replace(/\+|%20/g, " "), m.index);
        }
      }
      // The first family only: a quoted name, or plain text up to a comma or
      // the end of the declaration. Quotes and < > also end it, so an inline
      // style="font-family: Inter" stops at its own closing quote. An unquoted
      // name can span lines (Inter\n Tight is Inter Tight), so its whitespace
      // is collapsed. --font-family is a custom property, not a declaration.
      for (const m of matches(/(?<![\w-])font-family\s*:\s*("[^"\n]*"|'[^'\n]*'|[^,;{}"'<>]*)/, code)) add(m[1].replace(/!\s*important\s*$/i, "").replace(/\s+/g, " "), m.index);
      // The `font` shorthand carries the family after the size and the optional
      // line-height: `font: italic 600 1rem/1.4 "Inter Variable", sans-serif` (#715).
      // Without a size (`font: inherit`, `font: var(--font-body)`) it names no family.
      // font-family, font-size and --font are not this declaration.
      const sizeToken = "(?:[\\d.]+(?:px|pt|pc|em|rem|ex|ch|vw|vh|vmin|vmax|%|cm|mm|in|q)|xx-small|x-small|small|medium|large|x-large|xx-large|xxx-large|smaller|larger)";
      // The line-height may be a function: font: 16px/calc(1 + .2) Inter.
      const shorthandFamily = new RegExp(`(?:^|\\s)${sizeToken}(?:\\s*\\/\\s*(?:[^\\s,(]+(?:\\([^)]*\\))?))?\\s+([^\\n]+)`, "i");
      for (const m of matches(/(?<![\w-])font\s*:\s*((?:[^;{}<>"']|"[^"\n]*"|'[^'\n]*')*)/, code)) {
        const value = m[1].replace(/!\s*important\s*$/i, "").trim();
        if (/^var\(/i.test(value)) continue;
        const size = shorthandFamily.exec(value);
        if (!size) continue;
        // The first family only: a quoted name ends at its own quote, and an unquoted one
        // at a comma or at the quote that closes an inline style. Runs of spaces collapse,
        // so `Inter   Variable` is the same family as `Inter Variable`.
        const rest = size[1].trim();
        const quote = rest[0] === '"' || rest[0] === "'" ? rest[0] : "";
        const close = quote ? rest.indexOf(quote, 1) : -1;
        // A quoted name keeps its own spacing: "Inter   Variable" is not "Inter Variable".
        const family = (quote && close !== -1
          ? rest.slice(0, close + 1)
          : (quote ? rest : rest.split(",")[0].split('"')[0].split("'")[0]).replace(/\s+/g, " ")).trim();
        if (family) add(family, m.index);
      }
      // A --font-* custom property (--font-display: "Fraunces") names a family the
      // page uses through var(). --font-family is excluded, as above, and so are
      // size, weight and similar tokens (--font-size-base: 16px) (#477).
      for (const m of matches(/(?<![\w-])--font-(?!family\s*:)(?![\w-]*?\b(?:size|weight|style|leading|line|spacing|scale|variant|stretch)\b[\w-]*\s*:)[\w-]*\s*:\s*(?![\d.])("[^"\n]*"|'[^'\n]*'|[^,;{}"'<>]*)/, code)) add(m[1].replace(/!\s*important\s*$/i, "").replace(/\s+/g, " "), m.index);
      for (const m of matches(/\bfontFamily\s*:\s*\[?\s*(?:"([^"\n]*)"|'([^'\n]*)'|`([^`\n]*)`)/, code)) add((m[1] ?? m[2] ?? m[3]).split(",")[0], m.index);
      // Tailwind v3 keeps the families in an object: fontFamily: { sans: ["Inter",
      // ...defaultTheme.fontFamily.sans] }. The first family of each top-level key
      // counts, as --font-sans does in v4. A nested { fontFeatureSettings } is
      // not a key of its own (#564). The key may be quoted: "fontFamily": { ... }.
      let objectEnd = 0;
      for (const m of matches(/(?<![\w$])(["']?)fontFamily\1\s*:\s*\{/, code)) {
        if (m.index < objectEnd) continue;
        const open = m.index + m[0].length - 1;
        objectEnd = closeOf(code, open);
        const body = topLevelOnly(code.slice(open + 1, objectEnd - 1));
        for (const k of body.matchAll(/(?<![\w$.-])(["']?)[\w$-]+\1\s*:\s*(?:\[\s*)*(?:"([^"\n]*)"|'([^'\n]*)'|`([^`\n]*)`)/g)) add((k[2] ?? k[3] ?? k[4]).split(",")[0], open + 1 + k.index);
      }
      return inter.length && !others.size ? [Math.min(...inter)] : [];
    },
  },
  {
    id: "glow-shadow",
    family: "looks-generated",
    severity: "minor",
    stacks: null,
    message: "Colored glow shadow.",
    fix: "Shadows carry depth, not color: use the platform elevation or a soft neutral shadow, or remove it.",
    find({ code, stack }) {
      const hits = [];
      // text-shadow is layered like box-shadow (#200); textShadowColor is React
      // Native's text glow (#201); a filter drop-shadow() is one shadow (#199).
      for (const m of matches(/\.shadow\(\s*color:\s*((?:[^,()]|\((?:[^()]|\([^()]*\))*\))+)|(?:shadowColor|textShadowColor|outlineSpotShadowColor|outlineAmbientShadowColor)\s*[:=]\s*["']?((?:[^"',;\n}()]|\((?:[^()\n]|\([^()\n]*\))*\))+)|(?:ambientColor|spotColor)\s*=\s*((?:[^,()\n]|\((?:[^()\n]|\([^()\n]*\))*\))+)|\b(?:BoxShadow|Shadow)\(\s*color:\s*((?:[^,()\n]|\((?:[^()\n]|\([^()\n]*\))*\))+)|(?:box|text)-shadow:\s*((?:[^;\n]|(?<=,[ \t\r]*)\n)+)|(?<![\w-])(?:drop-|text-|inset-)?shadow-((?:red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})(?![\w-])|\bshadow-\[([^\]\n]+)\]|\bdrop-shadow\(((?:[^()\n]|\([^()\n]*\))*)\)|\b(?:box|text)Shadow\s*:\s*(?:"([^"\n]*)"|'([^'\n]*)'|`([^`]*)`)/, code)) {
        // Every chromatic Tailwind palette is a colored shadow; the grays never match (#708).
        if (m[6]) { hits.push(m.index); continue; }
        const raw = m.slice(1).find(Boolean) || "";
        const layers = m[5] || m[7] || m[9] || m[10] || m[11] ? glowLayers(raw.replace(/_/g, " "), stack) : raw ? [raw] : [];
        if (layers.some((value) => isGlowValue(value, stack))) hits.push(m.index);
      }
      // Dart arguments are named, so color: may follow blurRadius or offset. Only the call's own
      // top-level color: counts; a first-argument color: is read by the pattern above (#725).
      if (stack === "dart") {
        const dart = maskStrings(code, "dart");
        const colorArg = /\s*color\s*:\s*/y;
        const colorFirst = /\(\s*color:/y;
        let spent = 0;
        for (const m of matches(/\b(?:BoxShadow|Shadow)\(/, dart)) {
          if (spent > SCAN_BUDGET) break;
          const open = m.index + m[0].length - 1;
          const close = closeIndex(dart, open);
          spent += (close >= 0 ? close : dart.length) - open;
          colorFirst.lastIndex = open;
          if (close < 0 || colorFirst.test(dart)) continue;
          if (isGlowValue(namedCallArgument(dart, open + 1, close - 1, colorArg).trim(), stack)) hits.push(m.index);
        }
      }
      return hits;
    },
  },
  {
    id: "status-dot",
    family: "looks-generated",
    severity: "minor",
    stacks: null,
    message: "Small colored dot. Decorative dots next to labels are a common generated tell.",
    fix: "Keep it only if it shows a real status the user acts on, with a text label or shape, never color alone. Otherwise delete it.",
    find({ code, stack }) {
      const hits = [];
      const small = (n) => n >= 3 && n <= 12;
      if (stack === "js" || stack === "web") {
        // JS style / MUI sx / Vue :style: bare numbers and quoted lengths (issue #578).
        const jsNum = "(?:\\d+(?:\\.\\d+)?|\\.\\d+)";
        const jsDimTok = `(?:["'\`](${jsNum})(px|rem)?["'\`]|(${jsNum}))`;
        const jsRadTok = `(?:["'\`](${jsNum})(px|rem|%)["'\`]|(${jsNum}))`;
        const jsPx = (n, unit) => (unit === "rem" ? n * 16 : n);
        const parseJsDim = (m) => (m ? jsPx(+(m[1] || m[3]), (m[2] || "").toLowerCase()) : NaN);
        const jsRound = (m, w) => {
          if (!m) return false;
          const n = +(m[1] || m[3]);
          const unit = (m[2] || "").toLowerCase();
          return unit === "%" ? n >= 50 : jsPx(n, unit) >= w / 2;
        };
        const heightRe = new RegExp(`\\bheight\\s*:\\s*${jsDimTok}`, "gi");
        const radiusRe = new RegExp(`\\bborderRadius\\s*:\\s*${jsRadTok}`, "i");
        for (const m of matches(new RegExp(`\\bwidth\\s*:\\s*${jsDimTok}`, "g"), code)) {
          const w = parseJsDim(m);
          if (!small(w)) continue;
          const around = code.slice(Math.max(0, m.index - 120), m.index + 200);
          if (!jsRound(radiusRe.exec(around), w)) continue;
          if ([...around.matchAll(heightRe)].some((h) => parseJsDim(h) === w)) hits.push(m.index);
        }
        for (const m of matches(/["'`][^"'`\n]*\b(?:[wh]|size)-(?:1|1\.5|2|2\.5|3)\b[^"'`\n]*["'`]/, code)) {
          const dim = "(?:1|1\\.5|2|2\\.5|3)\\b";
          const both = new RegExp(`\\bw-${dim}`).test(m[0]) && new RegExp(`\\bh-${dim}`).test(m[0]);
          // A spinner is small and round too, but it is a loading indicator, not a status dot.
          if (/\banimate-spin\b/.test(m[0])) continue;
          if (/\brounded-full\b/.test(m[0]) && (both || new RegExp(`\\bsize-${dim}`).test(m[0]))) hits.push(m.index);
        }
        // Arbitrary Tailwind sizes: w-[6px] h-[6px] and size-[8px] with rounded-full.
        // The lookbehind keeps min-w-[8px] and max-h-[8px] from supplying a dimension.
        const tailwindSize = (name) => new RegExp(`(?<![-\\w])${name}-\\[(\\d+(?:\\.\\d+)?)px\\]`);
        for (const m of matches(/["'`][^"'`\n]*\b(?:[wh]|size)-\[\d+(?:\.\d+)?px\][^"'`\n]*["'`]/, code)) {
          if (!/\brounded-full\b/.test(m[0]) || /\banimate-spin\b/.test(m[0])) continue;
          const w = tailwindSize("w").exec(m[0]);
          const h = tailwindSize("h").exec(m[0]);
          const s = tailwindSize("size").exec(m[0]);
          const width = w ? +w[1] : s ? +s[1] : NaN;
          const height = h ? +h[1] : s ? +s[1] : NaN;
          if (small(width) && width === height) hits.push(m.index);
        }
      }
      const hasCssTemplates = stack === "js" && code.includes("`") && /\b(?:css|styled)\b/.test(code);
      if (stack === "css" || stack === "web" || hasCssTemplates) {
        // Plain CSS declarations in one rule or one inline style attribute.
        // Resolve overrides by source order and !important before measuring, so
        // min-/max- prefixes and nested rules cannot supply a dimension or radius.
        const num = "(?:\\d+(?:\\.\\d+)?|\\.\\d+)";
        const valueRx = new RegExp(`^(${num})(px|rem|%)$`, "i");
        const parse = (v) => {
          const m = valueRx.exec(v.trim());
          return m ? { n: +m[1], unit: m[2].toLowerCase() } : null;
        };
        const px = (v, unit) => (unit === "rem" ? v * 16 : v);
        const effective = (text, prop) => {
          const re = new RegExp(`(?:^|[;{])\\s*(?<![-\\w])${prop}\\s*:\\s*([^;}]+)`, "gi");
          let best = null;
          for (const m of matches(re, text)) {
            const important = /!\s*important\b/i.test(m[1]);
            const d = { raw: m[1].replace(/!\s*important\b/i, "").trim(), important };
            if (!best || (d.important && !best.important) || d.important === best.important) best = d;
          }
          return best;
        };
        const measure = (d) => {
          if (!d) return NaN;
          const p = parse(d.raw);
          if (!p || p.unit === "%") return NaN;
          return px(p.n, p.unit);
        };
        const scope = (css, index, seen) => {
          const open = css.lastIndexOf("{", index);
          if (open === -1 || css.lastIndexOf("}", index) > open) {
            const a = css.lastIndexOf("style=", index);
            if (a === -1) return null;
            const q = css[a + 6];
            if (q !== '"' && q !== "'") return null;
            const to = css.indexOf(q, a + 7);
            if (to === -1 || to < index) return null;
            return { text: css.slice(a + 7, to), key: "s" + a };
          }
          const key = "b" + open;
          if (seen.has(key)) return { key };
          let stop = open + 1;
          while (stop < css.length && css[stop] !== "{" && css[stop] !== "}") stop++;
          return { text: css.slice(open + 1, stop), key };
        };
        const round = (d, w) => {
          if (!d) return false;
          const groups = d.raw.split("/").map((g) => g.trim().split(/\s+/).filter(Boolean));
          if (!groups.length || groups.some((g) => !g.length)) return false;
          return groups.every((g) => {
            const corners = g.length === 1 ? [g[0], g[0], g[0], g[0]]
              : g.length === 2 ? [g[0], g[1], g[0], g[1]]
              : g.length === 3 ? [g[0], g[1], g[2], g[1]]
              : g.length === 4 ? g : null;
            return corners && corners.every((c) => {
              const p = parse(c);
              if (!p) return false;
              return p.unit === "%" ? p.n >= 50 : px(p.n, p.unit) >= w / 2;
            });
          });
        };
        const widthRx = new RegExp(`(?:^|[;{"'])\\s*(?<![-\\w])width\\s*:\\s*[^;}]+`, "gi");
        const scanCss = (css, offset) => {
          const seen = new Set();
          for (const m of matches(widthRx, css)) {
            const r = scope(css, m.index, seen);
            if (!r || seen.has(r.key)) continue;
            seen.add(r.key);
            const w = measure(effective(r.text, "width"));
            if (!small(w)) continue;
            if (measure(effective(r.text, "height")) !== w) continue;
            if (round(effective(r.text, "border-radius"), w)) hits.push(offset + m.index + m[0].search(/width/i));
          }
        };
        if (stack === "css" || stack === "web") {
          scanCss(code, 0);
        } else {
          // styled-components and Emotion tagged templates form a CSS rule (issue #621).
          const templateTag = /(?<![\w$.])(?:css|styled(?:\.[\w$]+|\s*\([^()\n]*\)))(?=[\s<]|$)/;
          const scanTaggedCss = (from, to, depth) => {
            const delimiters = /["'`/]/g;
            delimiters.lastIndex = from;
            let token;
            while ((token = delimiters.exec(code)) && token.index < to) {
              const start = token.index;
              if (token[0] !== "`") {
                const lineEnd = code.indexOf("\n", start);
                const stop = token[0] === "/" || lineEnd === -1 || lineEnd > to ? to : lineEnd;
                const end = token[0] === "/" && isRegexStart(code, start)
                  ? skipRegex(code, start)
                  : skipExpressionLiteral(code, start, stop);
                if (end > start) delimiters.lastIndex = end;
                continue;
              }
              const template = readCssTemplate(code, start + 1, to);
              if (!template) break;
              delimiters.lastIndex = template.end;
              const prefix = code.slice(Math.max(from, start - 256), start);
              const tagged = [...matches(templateTag, prefix)].some((m) => {
                const suffix = prefix.slice(m.index + m[0].length).trimEnd();
                return !suffix || (suffix.startsWith("<") && !topLevelOnly(suffix).includes(";") &&
                  skipTypeArguments(suffix, 0) === suffix.length);
              });
              if (!tagged) continue;
              scanCss(`{${template.text}}`, start);
              // Conditional css fragments are rules of their own. Keep their source offsets.
              if (depth < 8) {
                for (const [open, close] of template.interpolations) scanTaggedCss(open, close, depth + 1);
              }
            }
          };
          scanTaggedCss(0, code.length, 0);
        }
      }
      if (stack === "swift") {
        for (const m of matches(/\bCircle\(\)/, code)) {
          const f = /^[\s\S]{0,200}?\.frame\(\s*width:\s*(\d+(?:\.\d+)?)\s*,\s*height:\s*(\d+(?:\.\d+)?)/.exec(code.slice(m.index, m.index + 260));
          if (f && small(+f[1]) && +f[1] === +f[2]) hits.push(m.index);
        }
      }
      if (stack === "kotlin") {
        for (const m of matches(/\.size\(\s*(\d+)\.dp\s*\)/, code)) {
          const around = code.slice(Math.max(0, m.index - 160), m.index + 160);
          if (small(+m[1]) && /CircleShape/.test(around)) hits.push(m.index);
        }
      }
      if (stack === "dart") {
        const dart = maskStrings(code, "dart");
        const budget = { spent: 0 };
        for (const m of matches(/BoxShape\.circle/, code)) {
          if(budget.spent > SCAN_BUDGET) {
            break;
          }

          // the size comes from the widget holding the decoration, not a spacer next to it (issue #726)
          const w = enclosingDartWidth(dart, m.index, budget);
          if(w !== null && small(w)) {
            hits.push(m.index);
          }
        }

        if (code.includes("CircleAvatar")) {
          // Small CircleAvatar with no image or child draws the same status dot (issue #560).
          const radiusArg = /\s*radius\s*:\s*/y;
          const avatarContent = /\s*(?:backgroundImage|foregroundImage|child)\s*:\s*/y;
          let spent = 0;
          for (const m of matches(/\bCircleAvatar\s*\(/, dart)) {
            if (spent > SCAN_BUDGET) break;
            const open = m.index + m[0].length - 1;
            const close = closeIndex(dart, open);
            spent += (close >= 0 ? close : dart.length) - open;
            if (close < 0) continue;
            const r = namedCallArgument(dart, open + 1, close - 1, radiusArg).trim();
            if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(r) || !small(+r * 2)) continue;
            if (namedCallArgument(dart, open + 1, close - 1, avatarContent).trim()) continue;
            hits.push(m.index);
          }
        }
      }
      return hits;
    },
  },
  {
    id: "nested-cards",
    family: "looks-generated",
    severity: "noticeable",
    stacks: ["js", "kotlin", "dart", "web", "xml"],
    message: "A card inside a card.",
    fix: "Keep one container level. Group inner content with spacing, a divider, or a list section instead.",
    find({ code: source, stack }) {
      const hits = [];
      const budget = { spent: 0 };
      const code = maskStrings(source, stack);
      if (stack === "js" || stack === "web") {
        // Vuetify's v-card, Angular Material's mat-card, Quasar's q-card and Element Plus's el-card nest like ion-card (#202, #228).
        // Naive UI's n-card and Ant Design Vue's a-card nest like ion-card too (#266).
        // So does PrimeNG's p-card (#280).
        // NG-ZORRO's nz-card nests the same way (#326).
        // Shoelace's sl-card web component too (#342).
        // TDesign's t-card / TCard nest the same way (#343).
        // Chakra UI v3's Card.Root is the card itself; its Card.Header/Body/Footer parts are not (#305).
        for (const m of matches(/<(Card\.Root|Card|IonCard|ion-card|VCard|v-card|mat-card|QCard|q-card|ElCard|el-card|NCard|n-card|ACard|a-card|p-card|nz-card|sl-card|TCard|t-card)(?=[\s/>])/, code)) {
          if (budget.spent > SCAN_BUDGET) break;
          const end = budgetedTagEnd(code, m.index + m[0].length, budget);
          if (end === -1) continue;
          if (/\/\s*$/.test(code.slice(m.index + m[0].length, end))) continue;
          const tag = m[1];
          const innerTags = tag === "t-card" || tag === "TCard" ? ["t-card", "TCard"] : [tag];
          if (containsNestedTag(code, end + 1, tag, innerTags)) hits.push(m.index);
        }
        // Plain HTML and Tailwind write the card as a class (#414): Bootstrap's card, or
        // rounded + border/ring-1 + shadow/bg-card, the soft bordered box of tells.md section 6.
        for (const m of matches(/<([A-Za-z][\w:.-]*)(?=\s)/, code)) {
          if (budget.spent > SCAN_BUDGET) break;
          const end = budgetedTagEnd(code, m.index + m[0].length, budget);
          if (end === -1) continue;
          const attributes = code.slice(m.index + m[0].length, end);
          if (/\/\s*$/.test(attributes) || !isClassCard(m[1], attributes)) continue;
          if (containsNestedTag(code, end + 1, m[1], isClassCard)) hits.push(m.index);
        }
      } else if (stack === "xml") {
        // Android View cards: MaterialCardView and CardView, bare or fully qualified (#561).
        const isViewCard = (name) => /(?:^|\.)(?:MaterialCardView|CardView)$/.test(name);
        for (const m of matches(/<((?:[A-Za-z]\w*\.)*(?:MaterialCardView|CardView))(?=[\s/>])/, code)) {
          if (budget.spent > SCAN_BUDGET) break;
          const end = budgetedTagEnd(code, m.index + m[0].length, budget);
          if (end === -1) continue;
          if (/\/\s*$/.test(code.slice(m.index + m[0].length, end))) continue;
          if (containsNestedTag(code, end + 1, m[1], isViewCard)) hits.push(m.index);
        }
      } else {
        // Flutter's Material 3 named constructors Card.filled( and Card.outlined( are cards too (#356).
        const card = /\b(?:Elevated|Outlined|Filled)?Card(?:\.(?:filled|outlined))?\s*[({]/;
        for (const m of matches(card, code)) {
          if (budget.spent > SCAN_BUDGET) break;
          const open = m.index + m[0].length - 1;
          let end = closeOf(code, open);
          const lambda = /^\s*\{/.exec(code.slice(end));
          if (code[open] === "(" && lambda) end = closeOf(code, end + lambda[0].length - 1);
          budget.spent += end - open;
          if (card.test(code.slice(open + 1, end - 1))) hits.push(m.index);
        }
      }
      return hits;
    },
  },
  {
    id: "glass-everywhere",
    family: "looks-generated",
    severity: "minor",
    stacks: null,
    message: "Blur and glass used on several surfaces in one file.",
    fix: "Keep system materials behind bars and sheets. Make content surfaces opaque.",
    find({ code, stack }) {
      // Tailwind: backdrop-blur, backdrop-blur-<size> and backdrop-blur-[...]
      // count as blur surfaces. backdrop-blur-none removes the blur, so it
      // does not count. backdropFilter in a JS style object counts the same
      // way, except backdropFilter: "none". CSS `backdrop-filter: none` (and the
      // -webkit- form) removes the blur as well.
      // UIKit's UIBlurEffect( counts as one surface (#466).
      // So does each <GlassView> from expo-glass-effect, but not a generic like
      // useRef<GlassView>, nor the <GlassContainer> that groups them (#747).
      const base = [...matches(/\.(?:ultraThin|thin|regular|thick|ultraThick)Material\b|<BlurView\b|(?<![\w$])<GlassView\b|\bUIBlurEffect\(|backdrop-filter(?!\s*:\s*none\b)|BackdropFilter\(|ImageFilter\.blur|\.glassEffect\(|\bbackdrop-blur(?!-none\b)|\bbackdropFilter\b(?!\s*:\s*["'`]none["'`])/, code)];
      let all = base;
      if (stack === "swift") {
        const blanked = blankLiterals(code, stack);
        const inString = (idx) => blanked[idx] !== code[idx];
        const swiftMaterials = [...matches(/\bMaterial\.(?:ultraThin|thin|regular|thick|ultraThick)\b/, code)]
          .filter((m) => !inString(m.index));
        all = [...base.filter((m) => !(m[0].endsWith("Material") && inString(m.index))), ...swiftMaterials]
          .sort((a, b) => a.index - b.index);
      }
      // A `-webkit-backdrop-filter` written next to the standard property is
      // the same blur surface, not a second one (#298): the `backdrop-filter`
      // inside `-webkit-backdrop-filter` already matches, so a standard
      // `backdrop-filter` that follows the prefixed declaration in the same
      // rule is dropped, and likewise a prefixed declaration that follows the
      // standard one, so the pair counts once in either order. A lone
      // prefixed declaration still counts.
      // Flutter's `BackdropFilter(filter: ImageFilter.blur(...))` is one
      // surface (#465): the blur that is a BackdropFilter's filter is dropped.
      const backdrops = all
        .filter((m) => m[0] === "BackdropFilter(")
        .map((m) => [m.index, closeOf(code, m.index + m[0].length - 1)]);
      const surfaces = all.filter((m) => {
        if (
          m[0] === "ImageFilter.blur" &&
          /\bfilter:\s*(?:\w+\.)?$/.test(code.slice(Math.max(0, m.index - 100), m.index)) &&
          backdrops.some(([start, end]) => m.index > start && m.index < end)
        ) return false;
        if (/supports-\[$|@supports\b[^{};]*$/.test(code.slice(Math.max(0, m.index - 300), m.index))) return false;
        if (code.slice(m.index - 8, m.index) === "-webkit-") {
          return !/(?<!-webkit-)backdrop-filter\s*:(?!\s*none\b)[^{}<]*$/.test(code.slice(0, m.index - 8));
        }
        return !/-webkit-backdrop-filter\s*:(?!\s*none\b)[^{}<]*$/.test(code.slice(0, m.index));
      });
      return surfaces.length >= 3 ? [surfaces[0].index] : [];
    },
  },
  {
    id: "sparkle-icon",
    family: "looks-generated",
    severity: "minor",
    stacks: null,
    message: "Sparkle icon. It usually marks an AI feature or stands in for meaning.",
    fix: "Use an icon that names the action, or a text label. If it marks an AI feature, make sure that feature is not in the way of the core task.",
    find({ code, stack }) {
      // SF Symbols are often derived from "sparkle"/"sparkles" or
      // "wand.and.stars"/"wand.and.sparkles", for example
      // "sparkles.rectangle.stack" and "wand.and.stars.inverse". Iconify
      // names take the form "<set>:sparkles?" or the Nuxt "i-<set>-sparkles?".
      // Check the complete string literal so a quoted symbol is only flagged
      // when the literal is exactly that symbol; substrings and apostrophes
      // inside longer text stay quiet.
      // An Iconify name may carry a style word before or after it, and a size: "ph:sparkle-fill",
      // "heroicons:sparkles-20-solid", "ic:outline-auto-awesome" (#652).
      const iconifyStyle = "(?:baseline|solid|outline|outlined|fill|filled|bold|duotone|light|thin|line|sharp|round|rounded|twotone)";
      const iconifyName = `(?:${iconifyStyle}-)?(?:sparkles?|wand-sparkles|auto-awesome)(?:-\\d+)?(?:-${iconifyStyle})?`;
      const symbol = new RegExp(`^(?:sparkles?(?:\\.[a-z0-9._-]+)?|wand\\.and\\.(?:stars|sparkles)(?:\\.[a-z0-9._-]+)?|[a-z0-9-]+:${iconifyName}|i-[a-z0-9-]+-${iconifyName}|wand-magic-sparkles)$`);
      // Fluent UI names its sparkle SparkleRegular, SparkleFilled, or sized like Sparkle24Regular (#324).
      // Material Design Icons (@mdi/font, @mdi/js, Vuetify, MaterialCommunityIcons) call it
      // creation (#357). That is an ordinary word, so only mdi-creation, mdiCreation and an
      // icon or name attribute count, as drawer-nav does for name="menu". A name attribute
      // counts only on an icon component (MaterialCommunityIcons, ion-icon), since
      // <input name="creation"> names a form field.
      // A value in braces must be the whole expression: {"creation"}, not {"creation" + "Date"}.
      const mdi = /(?<![\w-])mdi-creation(?:-outline)?(?![\w-])|\bmdiCreation(?:Outline)?\b|\b(name|icon)\s*=\s*(?:["']creation(?:-outline)?["']|\{\s*["']creation(?:-outline)?["']\s*\})/;
      // Ionicons names its variants sparkles, sparkles-outline and sparkles-sharp (#376). The
      // hyphen suffix is only a name on an icon, so a name or icon attribute needs an icon tag,
      // as with mdi. A React import from "ionicons/icons" names the camelCase variants.
      const ionicons = /(?<![\w:-])(\[(?:name|icon)\]|(?:name|icon))(?![\w:-])\s*=\s*(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`|\{[^{}]*\})/;
      const ioniconsImport = /\bimport\s*\{([^}]*)\}\s*from\s*["']ionicons\/icons["']/;
      const re = /\bauto_awesome(?:_(?:rounded|outlined|sharp))?\b|\bAutoAwesome(?:Outlined|Rounded|Sharp|TwoTone)?(?:Icon)?\b|\bSparkles\b|\bCupertinoIcons\.sparkles\b|\bSparklesIcon\b|\bSparkle\b|\bSparkleIcon\b|\bSparkles?FillIcon\b|\bSparks(?:Solid)?\b|\bIconSparkles\b|\bWandSparkles\b|\bWandSparklesIcon\b|✨|\b(?:Hi(?:Outline|Mini)?|Lu|Tb|Pi|Ph|Bs|Io|Ri|Gi)Sparkles?(?:Fill|Line|Outline|Sharp|Bold|Duotone|Light|Thin)?\b|\bRiSparkling(?:2)?(?:Fill|Line)?\b|\bMd(?:Outline|Round|Sharp|TwoTone)?AutoAwesome\b|\b[Ff]a(?:WandMagic)?Sparkles\b|(?<![\w-])fa-(?:wand-magic-)?sparkles(?![\w-])|(?<![\w-])ph-sparkle(?![\w-])|(?<![\w-])ri-sparkling(?:-2)?-(?:line|fill)(?![\w-])|\bBsStars\b|(?<![\w-])bi-stars(?![\w-])|\bSparkle(?:\d{2})?(?:Regular|Filled)\b|\bWand2(?:Icon)?\b|\bStarsIcon\b|\bLucideStars\b|\bAutoFix(?:High|Normal|Off)(?:Outlined|Rounded|Sharp|TwoTone)?(?:Icon)?\b|\bMd(?:Outline|Round|Sharp|TwoTone)?AutoFix(?:High|Normal|Off)\b|(?<!\b(?:const|let|var|final)\s+)\bauto_fix_(?:high|normal|off)(?:_(?:rounded|outlined|sharp))?\b(?!\??\s*(?::|=(?!=)))/;
      // Flutter's Icons has each one in _rounded, _outlined and _sharp too (#727).
      // Flutter's Cupertino set has the SF Symbol as CupertinoIcons.sparkles (#759).
      // react-icons spells Font Awesome's wand FaWandMagicSparkles, and Game Icons has GiSparkles (#780).
      const hits = [...matches(re, code)].map((m) => m.index);
      // Android Studio names the drawable ic_auto_awesome_24 or baseline_auto_awesome_24, where \b
      // does not match, so these names count only as a drawable reference (#572).
      const drawable = /(?<=@drawable\/|\bR\.drawable\.)(?:ic_)?(?:(?:baseline|outline|round|sharp|twotone)_)?auto_(?:awesome|fix_(?:high|normal|off))(?:_\d+)?\b/;
      for (const m of matches(drawable, code)) if (!hits.includes(m.index)) hits.push(m.index);
      // Lucide's Stars is an alias of Sparkles (#408), but "Stars" is also a plain word and a
      // common rating component. It counts in a Lucide import, and as a <Stars> tag only in a
      // file that imports it from Lucide.
      const lucideImport = /\bimport\s*\{([^}]*)\}\s*from\s*["'](?:lucide-react|lucide-react-native|lucide-vue-next|lucide-svelte|@lucide\/[\w-]+)["']/;
      let lucideStars = false;
      for (const m of matches(lucideImport, code)) {
        let offset = m[0].indexOf("{") + 1;
        for (const specifier of m[1].split(",")) {
          const star = /^\s*Stars(?:\s+as\s+([\w$]+))?\s*$/.exec(specifier);
          if (star) {
            hits.push(m.index + offset + specifier.search(/\S/));
            // Only an unaliased import binds the local name Stars.
            if (!star[1]) lucideStars = true;
          }
          offset += specifier.length + 1;
        }
      }
      if (lucideStars) for (const m of matches(/<Stars\b/, code)) hits.push(m.index);
      let owners = 0;
      for (const pattern of [mdi, ionicons]) {
        for (const m of matches(pattern, code)) {
          if (pattern === ionicons && !exactIoniconSparkleValue(
            m[0].slice(m[0].indexOf("=") + 1), m[1].startsWith("[")
          )) continue;
          if (pattern === mdi ? m[1] === "name" : pattern === ionicons) {
            // `name` and Ionicons attributes only count on icon components.
            if (pattern === ionicons && ++owners > 100) continue;
            const tagName = pattern === ionicons
              ? ownerTagName(code, m.index)
              : [...code.slice(Math.max(0, m.index - 2000), m.index).matchAll(/<([A-Za-z][\w.:-]*)/g)].pop()?.[1];
            if (!/icon/i.test(tagName ?? "")) continue;
          }
          hits.push(m.index);
        }
      }
      for (const m of matches(ioniconsImport, code)) {
        let offset = m[0].indexOf("{") + 1;
        for (const specifier of m[1].split(",")) {
          if (/^\s*sparkles(?:Outline|Sharp)?(?:\s+as\s+[\w$]+)?\s*$/.test(specifier)) {
            hits.push(m.index + offset + specifier.search(/\S/));
          }
          offset += specifier.length + 1;
        }
      }

      for (const literal of stringLiterals(code, stack)) {
        if (symbol.test(literal.contents)) hits.push(literal.start);
      }

      return hits.sort((a, b) => a - b);
    },
  },
  {
    id: "default-lucide",
    family: "looks-generated",
    severity: "minor",
    stacks: ["js", "web"],
    message: "Lucide's generic feature icons (Zap, Rocket, Shield...) at the default stroke (first use in this file).",
    fix: "Pick icons that name the action, not the mood. If the set should stay, give it a house style (stroke width, size) instead of the defaults. If the stroke is already set globally on .lucide in CSS, add default-lucide to ignoreRules in .unslop-anything/config.json.",
    find({ code, stack }) {
      // Reported once per file, like transition-all: the tell is a grid of
      // three or more stock feature icons, not one icon. Sparkles is left
      // to sparkle-icon. A name counts only as a whole name, with Lucide's
      // `...Icon` and `Lucide...` aliases, so ShieldOff or Stars stay quiet.
      // A stroke set on the file's own hand-drawn <svg> or <path> says
      // nothing about the Lucide icons, so those tags are blanked first.
      // An attribute expression holding JSX (children={<Zap ... />}) is
      // kept, since the icons inside it carry their own stroke.
      // The tag reads share SCAN_BUDGET, and the blanked ranges are marked
      // first and applied in one pass, so many tags stay linear (#613).
      const plainSvg = /<(?:svg|g|path|circle|rect|line|polyline|polygon|ellipse|use|image|text|tspan|textPath|symbol|marker|defs|clipPath|mask|pattern)(?=[\s/>])/;
      const budget = { spent: 0 };
      let blanked = null;
      for (const m of matches(plainSvg, code)) {
        if (budget.spent > SCAN_BUDGET) break;
        let kept = [];
        const keep = (open, close) => {
          if (/<[A-Za-z]/.test(code.slice(open, close))) kept.push([open, close]);
        };
        let end = jsxTagEnd(code, m.index + 1, keep);
        budget.spent += (end === -1 ? code.length : end) - m.index;
        if (end === -1) {
          kept = [];
          end = budgetedTagEnd(code, m.index + 1, budget, keep);
        }
        // No ">" is left in the file, so no later tag closes either.
        if (end === -1) break;
        // A later tag overrides an earlier one where they overlap, as when
        // each tag was blanked in turn: 1 is blanked, 0 is kept.
        blanked ??= new Uint8Array(code.length);
        blanked.fill(1, m.index, end);
        for (const [open, close] of kept) blanked.fill(0, open, close);
      }
      let strokes = code;
      if (blanked) {
        const parts = [];
        let last = 0;
        for (let i = 0; i < code.length; i++) {
          if (!blanked[i]) continue;
          let j = i;
          while (j < code.length && blanked[j]) j++;
          parts.push(code.slice(last, i), " ".repeat(j - i));
          last = i = j;
        }
        parts.push(code.slice(last));
        strokes = parts.join("");
      }
      if (/(?<![\w-])(?:strokeWidth|stroke-width|absoluteStrokeWidth)(?![\w-])/.test(strokes)) return [];
      // Nuxt UI and Iconify name the same icons as strings: "i-lucide-zap", "lucide:shield-check" (#653).
      const iconify = /^(?:i-lucide-|lucide:)(zap|rocket|shield|shield-check|trending-up|target|award|layers|cpu)$/;
      const feature = /^(?:Lucide)?(Zap|Rocket|Shield|ShieldCheck|TrendingUp|Target|Award|Layers|Cpu)(?:Icon)?$/;
      const re = /\bimport\s+(?:type\s+)?(?:[\w$]+\s*,\s*)?\{([^}]*)\}\s*from\s*["'](?:lucide-(?:react|react-native|vue-next|svelte|angular|preact|solid)|@lucide\/(?:vue|svelte|astro))["']/;
      const names = new Set();
      let first = -1;
      for (const m of matches(re, code)) {
        if (first === -1) first = m.index;
        for (const specifier of m[1].split(",")) {
          const name = /^\s*(?:type\s+)?([\w$]+)/.exec(specifier)?.[1];
          const base = name && feature.exec(name)?.[1];
          if (base) names.add(base);
        }
      }
      for (const literal of stringLiterals(code, stack)) {
        const name = iconify.exec(literal.contents)?.[1];
        if (!name) continue;
        names.add(name.replace(/(?:^|-)([a-z])/g, (_, c) => c.toUpperCase()));
        if (first === -1 || literal.start < first) first = literal.start;
      }
      return names.size >= 3 ? [first] : [];
    },
  },
  {
    id: "emoji-icon",
    family: "looks-generated",
    severity: "minor",
    stacks: ["swift", "kotlin", "dart", "js", "web", "xml"],
    message: "Emoji in interface text, often standing in for an icon.",
    fix: "Use the platform icon set (SF Symbols, Material Symbols) with an accessibility label, or drop it.",
    find({ code, stack }) {
      // Only emoji sitting beside a word, as in "🚀 Fast" or "Video 📺". Emoji
      // pickers, reactions and user content are left alone.
      // A number or an interpolated value counts as the label too when a word
      // follows it, as in "🔥 0-day streak" and `🔥 ${streak}-day streak`.
      const value = String.raw`(?:\d[\d,.]*|\$\{[^}\n]{1,40}\}|\{[^{}\n]{1,40}\})[-\s]?\p{L}{2,}`;
      const emoji = String.raw`(\p{Emoji_Presentation}|\p{Extended_Pictographic}️)`;
      const re = new RegExp(
        String.raw`(?<!\p{L})${emoji}\s?(?:\p{L}{2,}|${value})|\p{L}{2,}\s?${emoji}`,
        "u",
      );
      const hits = [];
      for (const m of matches(re, code)) {
        if ((m[1] || m[2]) === "✨") continue; // reported by sparkle-icon
        // Native and multiline log messages are not visible copy (issue #636).
        if (insideLogCall(code, m.index, stack)) continue;
        const lineStart = code.lastIndexOf("\n", m.index) + 1;
        if (/new Response\s*\(/.test(code.slice(lineStart, m.index))) continue;
        hits.push(m.index);
      }
      return hits;
    },
  },
  {
    id: "unvirtualized-list",
    family: "performance",
    severity: "noticeable",
    stacks: ["js", "swift", "kotlin", "dart"],
    message: "A list built by mapping items inside a plain scroll container. Every row renders up front, which matters once the list can grow past a screen or two.",
    fix: "Use the virtualized list: FlatList or FlashList, List or LazyVStack, LazyColumn, ListView.builder. Then profile scrolling on a real device.",
    find({ code, stack }) {
      const hits = [];
      if (stack === "js" && /ScrollView/.test(code)) {
        const budget = { spent: 0 };
        code = blankLiterals(code, stack);
        // KeyboardAwareScrollView from either keyboard package renders every row too (issue #620).
        for (const m of matches(/(?<![\w.])<(?:Animated\.)?(?:KeyboardAware)?ScrollView\b/, code)) {
          if (budget.spent > SCAN_BUDGET) break;
          const openEnd = budgetedTagEnd(code, m.index + m[0].length, budget);
          if (openEnd === -1) continue;
          if (/\/\s*$/.test(code.slice(m.index + m[0].length, openEnd))) continue;
          // Horizontal scrollers are usually short chip rows and carousels.
          const props = code.slice(m.index, openEnd + 1);
          if (/\bhorizontal\b(?!\s*=\s*\{\s*false\s*\})/.test(props)) continue;
          if (ownScrollViewMaps(code, openEnd + 1, budget)) hits.push(m.index);
        }
      }
      let spent = 0;
      if (stack === "swift") {
        // A ForEach straight inside ScrollView lays out in an implicit stack (issue #555).
        // A head runs to the first `{` or newline, and every `ScrollView` before that stop gets the same
        // answer, so the search resumes at the stop instead of rereading the line from each one (#611).
        const head = /\bScrollView\b/g;
        const stop = /[{\n]/g;
        const body = /\{\s*(VStack|ForEach)\b/y;
        for (let h; (h = head.exec(code)); ) {
          if (spent > SCAN_BUDGET) break;
          stop.lastIndex = head.lastIndex;
          const s = stop.exec(code);
          if (!s) break;
          head.lastIndex = s.index;
          if (s[0] !== "{") continue;
          body.lastIndex = s.index;
          const b = body.exec(code);
          if (!b) continue;
          head.lastIndex = body.lastIndex;
          if (b[1] === "ForEach" && /\.horizontal\b/.test(code.slice(h.index, body.lastIndex))) continue;
          const open = s.index;
          const close = closeOf(code, open);
          spent += close - open;
          if (/\bForEach\b/.test(code.slice(open, close))) hits.push(h.index);
        }
      }
      if (stack === "kotlin") {
        for (const m of matches(/\bColumn\s*\(/, code)) {
          if (spent > SCAN_BUDGET) break;
          const headEnd = closeOf(code, m.index + m[0].length - 1);
          spent += headEnd - m.index;
          const head = code.slice(m.index, headEnd);
          if (!/verticalScroll/.test(head)) continue;
          const bodyOpen = code.indexOf("{", m.index + head.length);
          if (bodyOpen === -1 || bodyOpen - (m.index + head.length) > 5) continue;
          const bodyEnd = closeOf(code, bodyOpen);
          spent += bodyEnd - bodyOpen;
          // a loop in an argument list, like onClick = { ... }, draws no rows (issue #721)
          const rows = topLevelOnly(blankLiterals(code.slice(bodyOpen, bodyEnd), stack), "(");
          // forEachIndexed is the same loop with an index (issue #469).
          if (/\.forEach(?:Indexed)?\b|\bfor\s/.test(rows)) hits.push(m.index);
        }
      }
      if (stack === "dart") {
        // GridView.count and GridView.extent take a children list too; .builder and .custom are lazy (issue #758).
        const scroller = /\bSingleChildScrollView\s*\(|\bListView\s*\(|\bGridView(?:\.(?:count|extent))?\s*\(/g;
        const dartScrollers = new RegExp(`\\bCustomScrollView\\s*\\(|${scroller.source}`, "g");
        for (const m of matches(dartScrollers, code)) {
          if (spent > SCAN_BUDGET) break;
          const open = m.index + m[0].length - 1;
          const close = closeOf(code, open);
          spent += close - open;
          let body = code.slice(open, close);
          if (hasHorizontalArg(body)) continue;
          for (const inner of [...matches(dartScrollers, body)].reverse()) {
            const innerOpen = inner.index + inner[0].length - 1;
            const innerEnd = closeOf(body, innerOpen);
            spent += innerEnd - inner.index;
            if (spent > SCAN_BUDGET) break;
            if (hasHorizontalArg(body.slice(innerOpen, innerEnd))) {
              body = body.slice(0, inner.index) + body.slice(inner.index, innerEnd).replace(/[^\n]/g, " ") + body.slice(innerEnd);
            }
          }
          // CustomScrollView builds row lists in eager slivers, not in its own children (issue #793).
          if (m[0].startsWith("CustomScrollView")) {
            if (eagerCustomScrollSliver(body)) hits.push(m.index);
            continue;
          }
          if (/children:/.test(body) && eagerDartChildren(body)) hits.push(m.index);
        }
      }
      return hits;
    },
  },
  {
    id: "fixed-text-size",
    family: "accessibility",
    severity: "noticeable",
    stacks: ["swift", "js", "dart", "xml", "kotlin"],
    message: "Text that ignores the user's text size setting.",
    fix: "Use platform text styles (.body, MaterialTheme.typography, textTheme) or scale custom sizes (relativeTo:, UIFontMetrics, sp). Then check the screen at the largest size.",
    find({ code, stack }) {
      if (stack === "swift") {
        if (macOnlySwift(code)) return [];
        const hits = [...matches(/\.system\(\s*size:|\.custom\(\s*"[^"]*"\s*,\s*(?:size:\s*[\d.]+\s*\)|fixedSize:)/, code)].map((m) => m.index);
        if (!/UIFontMetrics|adjustsFontForContentSizeCategory/.test(code)) {
          // Issue #459: italic and monospaced system fonts take a fixed size too.
          // Issue #792: `UIFont` may be dropped when the type is known (`.systemFont(ofSize:`), but not after NSFont.
          for (const m of matches(/(?:UIFont|(?<![\w)\]]))\.(?:systemFont|boldSystemFont|italicSystemFont|monospacedSystemFont|monospacedDigitSystemFont)\(\s*ofSize:|UIFont\(\s*name:/, code)) hits.push(m.index);
        }
        // Issue #579: SwiftUI pin/cap of Dynamic Type at the default size or below.
        // `.dynamicTypeSize(.large)` pins; `...DynamicTypeSize.large` caps like maxScaleFactor: 1.0.
        // A cap above `.large` (e.g. accessibility2) still lets text grow and stays quiet.
        const DYN_RANK = {
          xSmall: 0, small: 1, medium: 2, large: 3,
          xLarge: 4, xxLarge: 5, xxxLarge: 6,
          accessibility1: 7, accessibility2: 8, accessibility3: 9,
          accessibility4: 10, accessibility5: 11,
        };
        const dynSize = "(?:DynamicTypeSize\\s*\\.\\s*|\\.)(xSmall|small|medium|large|xLarge|xxLarge|xxxLarge|accessibility[1-5])\\b";
        const previews = [];
        const preview = /#Preview\b[^{\n]{0,200}\{|:\s*PreviewProvider\b[^{\n]{0,200}\{/g;
        for (let p; (p = preview.exec(code)); ) {
          const end = closeOf(code, p.index + p[0].length - 1);
          previews.push([p.index, end]);
          preview.lastIndex = end;
        }
        const inPreview = (i) => previews.some(([a, b]) => i > a && i < b);
        for (const m of matches(/\.dynamicTypeSize\s*\(([^()\n]{0,200})\)/, code)) {
          if (inPreview(m.index)) continue;
          const args = m[1].trim();
          const rangeOp = /\.\.\.|\.\.</.exec(args);
          if (!rangeOp) {
            if (new RegExp(`^${dynSize}$`).test(args)) hits.push(m.index);
            continue;
          }
          const after = args.slice(rangeOp.index + rangeOp[0].length).trim();
          const upper = new RegExp(`^${dynSize}$`).exec(after);
          if (!upper) continue; // `Lower...` with no upper still allows growth.
          const rank = DYN_RANK[upper[1]];
          const effective = rangeOp[0] === "..<" ? rank - 1 : rank;
          if (effective <= DYN_RANK.large) hits.push(m.index);
        }
        // Older spellings of the same pin: `.environment(\.sizeCategory, .large)` and
        // `.environment(\.dynamicTypeSize, .large)`.
        for (const m of matches(
          /\.environment\s*\(\s*\\\.sizeCategory\s*,\s*(?:ContentSizeCategory\s*\.\s*|\.)(?:extraSmall|small|medium|large|extraLarge|extraExtraLarge|extraExtraExtraLarge|accessibilityMedium|accessibilityLarge|accessibilityExtraLarge|accessibilityExtraExtraLarge|accessibilityExtraExtraExtraLarge)\s*\)|\.environment\s*\(\s*\\\.dynamicTypeSize\s*,\s*(?:DynamicTypeSize\s*\.\s*|\.)(?:xSmall|small|medium|large|xLarge|xxLarge|xxxLarge|accessibility[1-5])\s*\)/,
          code,
        )) if (!inPreview(m.index)) hits.push(m.index);
        return hits;
      }
      const re = {
        js: /allowFontScaling\s*[=:]\s*\{?\s*false|maxFontSizeMultiplier\s*[=:]\s*\{?\s*1(?:\.0+)?(?![\d.])/,
        dart: /textScaleFactor:\s*1(?:\.0+)?(?![\d.])|MediaQuery\.withNoTextScaling\s*\(|TextScaler\.noScaling|textScaler:\s*(?:const\s+)?TextScaler\.linear\(\s*1(?:\.0)?\s*\)/,
        // Issue #460: styles set the same size through <item name="android:textSize">12dp</item>.
        xml: /android:textSize(?:=["']|["'][^<>]{0,200}>\s*)\d+(?:\.\d+)?(?:dp|px|dip)\s*["'<]/,
        // Issue #554: Kotlin pins text size with fontScale = 1f, .dp.toSp(), and
        // setTextSize in DIP/PX. COMPLEX_UNIT_SP and textSize = 14f (sp by default)
        // still follow the user's setting and stay quiet.
        // CodeRabbit follow-up on PR #701: setTextSize also runs with an implicit
        // receiver (inside apply) and with imported, unqualified COMPLEX_UNIT_*
        // constants; .dp.toSp() also runs on variables and expressions, not only
        // on literals, so the conversion suffix is matched on its own.
        kotlin: /\bfontScale(?<!@\w*Preview\s*\([^()]{0,300}fontScale)\s*=\s*1(?:\.0+)?f\b|(?:\.|(?<![\w.]))dp\s*\.\s*toSp\s*\(|(?:\.|(?<![\w.]))setTextSize\s*\(\s*(?:TypedValue\s*\.\s*)?COMPLEX_UNIT_(?:DIP|PX)\b/,
      }[stack];
      // CodeRabbit follow-up on PR #701: blankComments keeps strings, so the
      // Kotlin patterns must not read string contents ("fontScale = 1f" inside
      // a literal is not an assignment). blankLiterals keeps offsets, so hit
      // lines are unchanged.
      const source = stack === "kotlin" ? blankLiterals(code, stack) : code;
      const hits = [...matches(re, source)].map((m) => m.index);
      if (stack === "dart") {
        // Issue #516: withClampedTextScaling only turns scaling off when maxScaleFactor is 1.
        // Issue #749: TextScaler.clamp(maxScaleFactor: 1.0) caps scaling the same way.
        const dartSource = blankLiterals(code, stack);
        let spent = 0;
        for (const m of matches(/(?:MediaQuery\.withClampedTextScaling|\.clamp)\s*\(/, dartSource)) {
          if (spent > SCAN_BUDGET) break;
          const open = m.index + m[0].length - 1;
          const close = closeOf(dartSource, open);
          spent += close - open;
          const args = dartSource.slice(open + 1, close);
          if (/\bmaxScaleFactor\s*:\s*1(?:\.0+)?(?![\d.])/.test(args)) hits.push(m.index);
        }
      }
      return hits;
    },
  },
  {
    id: "back-gesture",
    family: "native-fit",
    severity: "noticeable",
    stacks: ["swift", "js", "kotlin", "dart", "xml", "web"],
    message: "System back gesture disabled, hidden, or handled the deprecated way.",
    fix: "Keep edge-swipe back on iOS and predictive back on Android. Guard only real data loss (PopScope, OnBackPressedCallback, usePreventRemove) and say why.",
    find({ code, stack }) {
      const re = {
        // Issue #461: the receiver can be force-unwrapped (!.) as well as optional-chained (?.).
        // Issue #517: UIKit also hides the Back button through navigationItem.
        // Issue #569: fullScreenGestureEnabled defaults to false; only gestureEnabled: false turns swipe back off.
        swift: /interactivePopGestureRecognizer[?!]?\.isEnabled\s*=\s*false\b|\.navigationBarBackButtonHidden\(\s*(?:true)?\s*\)|(?:\bnavigationItem\s*\.\s*|(?<![\w.]))(?:hidesBackButton\s*=\s*true\b|setHidesBackButton\(\s*true\s*,)/,
        // Issue #639: Ionic turns iOS swipe back off app-wide with swipeBackEnabled.
        // Issue #743: a React Native BackHandler listener that always returns true swallows Back.
        js: /\bgestureEnabled\s*[:=]\s*\{?\s*false\b|(?:(["'])(?:swipeBackEnabled|headerBackVisible)\1|\b(?:swipeBackEnabled|headerBackVisible))\s*:\s*false\b|\bBackHandler\s*\.\s*addEventListener\s*\(\s*(["'])hardwareBackPress\2\s*,\s*\(\s*\)\s*=>\s*(?:true|\{\s*return[ \t]+true\s*;?\s*\})\s*,?\s*\)/,
        kotlin: /override\s+fun\s+onBackPressed\s*\(/,
        dart: /\bWillPopScope\s*\(/,
        xml: /android:enableOnBackInvokedCallback="false"/,
        web: /\bswipeBackEnabled\s*:\s*false\b/,
      }[stack];
      const hits = [...matches(re, code)].map((m) => m.index);
      // Issue #720: catching KEYCODE_BACK in onKeyDown/onKeyUp is the same deprecated Back takeover.
      if (stack === "kotlin") {
        const keyHandler = /\boverride\s+fun\s+onKey(?:Down|Up)\s*\([^(){}]*\)\s*:\s*Boolean\s*(?:=[^{}=;\n]*)?\{/g;
        let m;
        while ((m = keyHandler.exec(code))) {
          const end = closeOf(code, m.index + m[0].length - 1);
          if (/\bKEYCODE_BACK\b/.test(code.slice(m.index, end))) hits.push(m.index);
          keyHandler.lastIndex = Math.max(keyHandler.lastIndex, end);
        }
        // Issue #791: an empty Compose BackHandler or OnBackPressedCallback body also blocks Back (comments are already blanked).
        const empty = /\bBackHandler\s*(\([^(){}]*\))?\s*\{|\bfun\s+handleOnBackPressed\s*\(\s*\)\s*(?::\s*Unit\s*)?\{|\baddCallback\s*\([^(){}]*\)\s*\{|\baddCallback\s*\{/g;
        while ((m = empty.exec(code))) {
          const open = m.index + m[0].length - 1;
          if (/^\s*$/.test(code.slice(open + 1, closeOf(code, open) - 1)) && !/\benabled\s*=\s*false\b/.test(m[1] ?? "")) hits.push(m.index);
        }
        hits.sort((a, b) => a - b);
      }
      // Issue #639: per outlet, swipeGesture false in JSX, Angular (also inline templates in .ts)
      // and Vue/HTML. Only on Ionic's router outlet and nav; other components may share the name.
      if (stack === "js" || stack === "web") {
        const attribute = /(?<![\w-])(?:swipeGesture\s*=\s*\{\s*false\s*\}|\[swipeGesture\]\s*=\s*["']\s*false\s*["']|(?::|v-bind:)?swipe-gesture\s*=\s*["']\s*false\s*["'])/;
        for (const m of matches(attribute, code)) {
          if (/^(?:ion-router-outlet|ion-nav|IonRouterOutlet|IonNav)$/.test(ownerTagName(code, m.index) ?? "")) hits.push(m.index);
        }
        hits.sort((a, b) => a - b);
      }
      return hits;
    },
  },
  {
    id: "drawer-nav",
    family: "native-fit",
    severity: "noticeable",
    stacks: null,
    platforms: ["mobile", "universal"],
    message: "Hamburger menu or navigation drawer. It hides the top destinations behind a tap.",
    fix: "Ask first. Use tabs for three to five peer destinations; keep a drawer only for many destinations or a large-screen rail.",
    find({ code }) {
      // Font Awesome's hamburger is also the faBars object and the fa-bars class (#557).
      // Issue #463: match JSX <DrawerLayoutAndroid tags while skipping TypeScript generics like useRef<DrawerLayoutAndroid>(null).
      // Issue #745: react-native-drawer-layout's Drawer, only from its import, since Vaul, MUI and shadcn/ui have a Drawer too.
      const re = /["']line\.(?:3\.horizontal|horizontal\.3)["']|\bIcons\.(?:Default\.|Filled\.|Outlined\.|Rounded\.|Sharp\.)?Menu\b|\b(?:Icons|Symbols)\.menu(?:_open)?(?:_rounded|_outlined|_sharp)?\b|\bCupertinoIcons\.(?:bars|line_horizontal_3)\b|\b(?:name|icon)=["'](?:menu(?:-outline|-sharp)?|bars)["']|\bfaBars\b|(?<![\w-])fa-bars(?![\w-])|\bcreateDrawerNavigator\b|from\s+["'](?:expo-router\/drawer|react-native-drawer-layout)["']|\b(?:(?:Modal|Dismissible)NavigationDrawer|ModalDrawer)\s*\(|\b(?:drawer|endDrawer):\s*(?:const\s+)?\w*Drawer\b|<ion-menu\b|<IonMenu(?:Button|Toggle)?\b|<(?:q-drawer|QDrawer)(?![\w-])|<(?:mat-sidenav|mat-drawer)(?![\w-])|<(?:v-navigation-drawer|VNavigationDrawer)(?![\w-])|\bBars3(?:BottomLeft|BottomRight|CenterLeft)?Icon\b|\bIconMenu2\b|<(?:androidx\.drawerlayout\.widget|android\.support\.v4\.widget)\.DrawerLayout\b|<DrawerLayoutAndroid(?=\s+[A-Za-z_{]|\s*\/|\s*>(?!\s*[(\[,;|&=?)>]))/;
      const formField = /^(?:input|select|textarea|option|form|button|fieldset|output|meta|iframe|object|param|map|slot|details)$/i;
      for (const m of matches(re, code)) {
        if (/^(?:name|icon)=/.test(m[0]) && formField.test(ownerTagName(code, m.index) ?? "")) continue;
        return [m.index];
      }
      // A View-based toolbar takes Material's menu icon as a drawable: ic_menu_24,
      // baseline_menu_24, ic_baseline_menu_24 (#724), as sparkle-icon reads them (#572).
      const drawable = /(?<=@drawable\/|\bR\.drawable\.)(?:ic_)?(?:(?:baseline|outline|round|sharp|twotone)_)?menu(?:_\d+)?\b/.exec(code);
      if (drawable) return [drawable.index];
      // Compose Material 2 passes the drawer as a Scaffold argument (issue #462).
      let spent = 0;
      for (const m of matches(/\bScaffold\s*\(/g, code)) {
        if (spent > SCAN_BUDGET) break;
        const open = m.index + m[0].length - 1;
        const close = closeOf(code, open);
        spent += close - open;
        const arg = /\bdrawerContent\s*=/.exec(code.slice(open, close));
        if (arg) return [open + arg.index];
      }
      // Lucide calls the hamburger Menu (#518). "Menu" is also a plain word and a dropdown
      // component (MUI, React Native Paper), so it only counts in a Lucide import, aliased or
      // not, as sparkle-icon does for Lucide's Stars.
      const lucideImport = /\bimport\s*\{([^}]*)\}\s*from\s*["'](?:lucide-react|lucide-react-native|lucide-vue-next|lucide-svelte|@lucide\/[\w-]+)["']/;
      for (const m of matches(lucideImport, code)) {
        let offset = m[0].indexOf("{") + 1;
        for (const specifier of m[1].split(",")) {
          if (/^\s*(?:Menu|MenuIcon|LucideMenu)(?:\s+as\s+[\w$]+)?\s*$/.test(specifier)) {
            return [m.index + offset + specifier.search(/\S/)];
          }
          offset += specifier.length + 1;
        }
      }
      return [];
    },
  },
  {
    id: "hover-only",
    family: "native-fit",
    severity: "minor",
    stacks: ["js", "web", "css"],
    platforms: ["mobile"],
    message: "Hover behavior in a touch app. Nobody hovers on a phone.",
    fix: "Make the information or control visible without hover, or guard it with @media (hover: hover) for pointer devices only.",
    find({ code }) {
      if (/hover:\s*hover/.test(code)) return [];
      // Issue #515: also Vue @mouseenter, Svelte on:mouseenter / onmouseenter, Angular (mouseenter).
      // Issue #562: and their Pointer Events twins, onPointerEnter, @pointerenter, (pointerover) and so on.
      const found = [...matches(/\bonHoverIn\b|\bon(?:[Mm]ouse|[Pp]ointer)(?:[Ee]nter|[Oo]ver)\b|[@:](?:mouse|pointer)(?:enter|over)\b|\((?:mouse|pointer)(?:enter|over)\)|:hover\b/, code)].map((m) => m.index);
      const hidden = /(?:^|\s)(?:opacity-0|hidden|invisible)(?=\s|$)/;
      const revealed = /(?:^|\s)(?:(?:group|peer)-)?hover(?:\/[\w-]+)?:(?:opacity-100|block|flex|visible)(?=\s|$)/;
      for (const m of matches(/\b(?:className|class)\s*=\s*(?:"([^"]*)"|'([^']*)')/, code)) {
        const classes = m[1] ?? m[2];
        if (hidden.test(classes) && revealed.test(classes)) found.push(m.index);
      }
      return found;
    },
  },
  {
    id: "keyboard-cover",
    family: "interaction",
    severity: "minor",
    stacks: ["js", "dart"],
    platforms: ["mobile", "universal"],
    message: "Screen with a text input and no keyboard handling. The keyboard may cover the field.",
    fix: "Use KeyboardAvoidingView, automaticallyAdjustKeyboardInsets, or the project's keyboard library, and set keyboardShouldPersistTaps on the scroll view. In Flutter, leave Scaffold's resizeToAvoidBottomInset on, or pad the body by MediaQuery.viewInsetsOf(context).bottom. Check it on a small phone.",
    find({ code, stack, file }) {
      // Flutter (#566): Scaffold moves its body above the keyboard unless a screen sets
      // resizeToAvoidBottomInset: false. Report the flag when the file has a text field and
      // does not pad by the keyboard inset itself (viewInsets.bottom or viewInsetsOf).
      if (stack === "dart") {
        if (!/\b(?:Cupertino)?TextField\s*\(|\bTextFormField\s*\(/.test(code)) return [];
        if (/\bviewInsets\s*\.\s*bottom\b|\bviewInsetsOf\s*\(/.test(code)) return [];
        return [...matches(/\bresizeToAvoidBottomInset\s*:\s*false\b/, code)].map((m) => m.index);
      }
      const input = /<TextInput\b/.exec(code);
      if (!input) return [];
      const where = projectRelative(file).replace(/\\/g, "/");
      const name = path.basename(where).replace(/\.[^.]+$/, "");
      const screenPath = /(?:^|\/)screens\//.test(where) || /Screen$/.test(name) || (/(?:^|\/)app\//.test(where) && !name.startsWith("_"));
      if (!screenPath && !/<(?:ScrollView|FlatList|FlashList|SafeAreaView|KeyboardAwareScrollView)\b/.test(code)) return [];
      if (/KeyboardAvoidingView|KeyboardAware|KeyboardProvider|KeyboardStickyView|KeyboardController|automaticallyAdjustKeyboardInsets|keyboardShouldPersistTaps/.test(code)) return [];
      // A screen can also move itself with the keyboard through a hook: Reanimated's
      // useAnimatedKeyboard, or useKeyboardHandler / useReanimatedKeyboardAnimation from
      // react-native-keyboard-controller (#286). The hook has to be called, not just imported.
      if (/\b(?:useAnimatedKeyboard|useKeyboardHandler|useReanimatedKeyboardAnimation)\s*\(/.test(code)) return [];
      // react-native-avoid-softinput (#306): an opening <AvoidSoftInputView> tag or an app-wide
      // AvoidSoftInput.setEnabled(true) call handles the keyboard. A bare import does not count.
      if (/<AvoidSoftInputView\b/.test(code) || /\bAvoidSoftInput\.setEnabled\s*\(\s*true\s*,?\s*\)/.test(code)) return [];
      return [input.index];
    },
  },
  {
    id: "safe-area-off",
    family: "native-fit",
    severity: "minor",
    stacks: ["swift"],
    message: "Safe area ignored. Content may sit under the notch or home indicator.",
    fix: "Ignore the safe area for backgrounds only, e.g. .background(Color.surface.ignoresSafeArea()).",
    find({ code }) {
      const hits = [];
      const fullEdges = "(?:\\.(?:all|vertical)\\b|\\[(?:[^\\]]{0,200}\\.top\\b[^\\]]{0,200}\\.bottom\\b|[^\\]]{0,200}\\.bottom\\b[^\\]]{0,200}\\.top\\b)[^\\]]{0,200}\\])";
      const safeAreaRe = new RegExp(`\\.ignoresSafeArea\\(\\s*(?:\\.(?:all|container)\\s*)?(?:,?\\s*edges:\\s*${fullEdges}\\s*)?\\)|\\.edgesIgnoringSafeArea\\(\\s*${fullEdges}\\s*\\)`);
      for (const m of matches(safeAreaRe, code)) {
        if (isBackgroundSafeArea(code, m.index)) continue;
        hits.push(m.index);
      }
      return hits;
    },
  },
  {
    id: "tracked-caps-label",
    family: "looks-generated",
    severity: "minor",
    stacks: ["js", "web", "css", "swift", "kotlin", "xml", "dart"],
    message: "Small label in tracked capitals, the eyebrow above every section.",
    fix: "Use sentence case in the body face, one step smaller, without letter spacing. Or delete the label and let the heading carry the section.",
    find({ code, stack }) {
      const hits = [];
      const insideTableHeader = tableHeaderLookup(code);
      let insideMuiTableHead = null;
      for (const m of matches(/["'`][^"'`\n]*\buppercase\b[^"'`\n]*["'`]/, code)) {
        if (/\btracking-(?:wide|wider|widest|\[(?:\d|\.\d))/.test(m[0])) {
          // Small tracked capitals are the standard style for table column
          // headers, not a section eyebrow (#500). The opening tag that owns
          // the class string: ownerTag reads the tag with walkTag, so a
          // comparison inside a className expression (n < 1 ? ...) is not
          // mistaken for the tag start, while a paragraph class and a string
          // after </th> still report.
          const owner = ownerTag(code, m.index);
          const name = owner ? /^<([A-Za-z][\w:.-]*)/.exec(owner)?.[1] : null;
          if (name && /^(?:th|TableHead)$/.test(name)) continue;
          // A TableCell is a column header only inside a header context
          // (<thead> or <TableHeader>); anywhere else it stays reportable.
          if (name === "TableCell" && insideTableHeader(m.index)) continue;
          hits.push(m.index);
        }
      }
      if (stack === "js") {
        for (const m of matches(/textTransform:\s*["']uppercase["']/, code)) {
          const around = code.slice(Math.max(0, m.index - 160), m.index + 160);
          const ls = /letterSpacing:\s*(\d+(?:\.\d+)?)/.exec(around);
          if (ls && +ls[1] >= 0.8) hits.push(m.index);
        }
        // MUI's Typography variant="overline" is the built-in tracked-caps eyebrow (#789). The
        // same tag may turn the style off with sx textTransform none or letterSpacing 0.
        const budget = { spent: 0 };
        for (const m of matches(/<Typography(?![\w.:-])/, code)) {
          if (budget.spent > SCAN_BUDGET) break;
          const end = budgetedTagEnd(code, m.index + 1, budget);
          const tag = code.slice(m.index, end === -1 ? undefined : end + 1);
          const variant = /(?<![\w-])variant\s*=\s*(?:"overline"|'overline'|\{\s*(["'])overline\1\s*\})/.exec(tag);
          if (!variant) continue;
          if (/\btextTransform:\s*["']none["']|\bletterSpacing:\s*0(?![\d.])/.test(tag)) continue;
          insideMuiTableHead ??= tableHeaderLookup(code, "TableHead(?:er)?");
          if (insideMuiTableHead(m.index)) continue;
          hits.push(m.index + variant.index);
        }
      }
      if (stack === "css" || stack === "web") {
        for (const m of matches(/text-transform:\s*uppercase/, code)) {
          const open = code.lastIndexOf("{", m.index);
          const close = code.indexOf("}", m.index);
          const block = code.slice(open, close === -1 ? undefined : close);
          // A rule targeting a table header cell is not a section eyebrow (#500).
          // The selector is only the current rule's prelude: in a web file the
          // first rule of a <style> block would otherwise inherit the preceding
          // HTML (a <thead> table above the style block) as its selector.
          const prevClose = code.lastIndexOf("}", open - 1);
          let selStart = prevClose + 1;
          const lastStyle = [...code.slice(selStart, open).matchAll(/<style\b[^>]*>/gi)].pop();
          if (lastStyle) selStart += lastStyle.index + lastStyle[0].length;
          const selector = code.slice(selStart, open);
          // A selector-list member targets a table header only when it has a
          // th or thead *type* selector: a bare identifier at a compound
          // selector start, not a fragment of a class (.thead-label), an id
          // (#thead) or an attribute value. The rule is skipped only when
          // every member qualifies, so a mixed list such as ".eyebrow, th"
          // keeps its eyebrow finding whatever the member order.
          // A negated thead is not a header restriction: :not(thead) matches
          // elements outside a thead, so it must not suppress findings. Only a
          // positive thead restriction (bare thead, thead th, :is(thead)) excludes.
          // A relational :has(thead) is not a restriction either: it describes
          // a descendant of the selected element, not the element or an ancestor.
          const stripNotArgs = (s) => {
            let out = "";
            let i = 0;
            const lower = s.toLowerCase();
            while (i < s.length) {
              const notAt = lower.indexOf(":not(", i);
              const hasAt = lower.indexOf(":has(", i);
              const at = notAt === -1 ? hasAt : hasAt === -1 ? notAt : Math.min(notAt, hasAt);
              if (at === -1) {
                out += s.slice(i);
                break;
              }
              out += s.slice(i, at) + (lower.startsWith(":not(", at) ? ":not()" : ":has()");
              let depth = 1;
              let quote = "";
              let j = at + 5;
              while (j < s.length && depth > 0) {
                const c = s[j];
                if (quote) {
                  if (c === quote) quote = "";
                } else if (c === '"' || c === "'") quote = c;
                else if (c === "(") depth++;
                else if (c === ")") depth--;
                j++;
              }
              i = j;
            }
            return out;
          };
          const hasTheadType = (s) => /(?:^|[\s>+~,(])thead(?![\w-])/.test(stripNotArgs(s));
          const lastSegmentIsTh = (s) => {
            // Split on combinators only at the top level: inside :nth-child(2n + 1)
            // the "+" is arithmetic, not a combinator, so th:nth-child(2n + 1) stays
            // a single compound selector while th .eyebrow still resolves to .eyebrow.
            let depth = 0;
            let quote = "";
            let start = 0;
            let last = "";
            for (let i = 0; i <= s.length; i++) {
              const c = s[i] ?? "";
              if (i === s.length || (depth === 0 && !quote && /[\s>+~]/.test(c))) {
                const seg = s.slice(start, i).trim();
                if (seg) last = seg;
                start = i + 1;
              } else if (quote) {
                if (c === quote) quote = "";
              } else if (c === '"' || c === "'") quote = c;
              else if (c === "(" || c === "[") depth++;
              else if ((c === ")" || c === "]") && depth > 0) depth--;
            }
            return /^th(?![\w-])/.test(last);
          };
          const isHeaderMember = (member) => hasTheadType(member) || lastSegmentIsTh(member);
          const members = splitCssValue(selector, ",").filter(Boolean);
          if (members.length > 0 && members.every(isHeaderMember)) continue;
          if (/letter-spacing:\s*(?:(?:0?\.(?:0[5-9]|[1-9])\d*|[1-9][\d.]*)r?em|[1-9][\d.]*px)/.test(block)) hits.push(m.index);
        }
      }
      if (stack === "swift") {
        for (const m of matches(/\.textCase\(\s*\.uppercase\s*\)/, code)) {
          const around = code.slice(Math.max(0, m.index - 160), m.index + 160);
          if (/\.(?:tracking|kerning)\(\s*[1-9]/.test(around)) hits.push(m.index);
        }
        // A literal already in capitals, or .uppercased(), with .tracking or
        // .kerning in the modifier chain (#551). SwiftUI puts the spacing in
        // modifiers after the Text call, so capsText cannot be reused here:
        // it expects the spacing inside the Text(...) call and reads
        // .toUpperCase( / .uppercase(, not Swift's .uppercased(). The bar
        // stays the same: three or more capitals, no lower-case letters.
        // A sibling view on the same line ends this Text's chain at the
        // statement separator (#702): `Text("OVERVIEW"); Text("x")
        // .tracking(2)` must stay quiet. A `;` inside a string, a call,
        // or a closure body is not a separator.
        const cutAtSibling = (line) => {
          let depth = 0;
          let quote = "";
          for (let i = 0; i < line.length; i++) {
            const c = line[i];
            if (quote) {
              if (c === "\\") i++;
              else if (c === quote) quote = "";
              continue;
            }
            if (c === '"' || c === "'") quote = c;
            else if (c === "(" || c === "[" || c === "{") depth++;
            else if ((c === ")" || c === "]" || c === "}") && depth > 0) depth--;
            else if (c === ";" && depth === 0) return line.slice(0, i);
          }
          return line;
        };
        // Parenthesis depth outside string literals, so a modifier argument
        // spanning lines is consumed through its closing delimiter (#702).
        const parenDepth = (s) => {
          let depth = 0;
          let quote = "";
          for (let i = 0; i < s.length; i++) {
            const c = s[i];
            if (quote) {
              if (c === "\\") i++;
              else if (c === quote) quote = "";
              continue;
            }
            if (c === '"' || c === "'") quote = c;
            else if (c === "(") depth++;
            else if (c === ")" && depth > 0) depth--;
          }
          return depth;
        };
        for (const m of matches(/Text\(\s*"([^"\n]*)"(\.uppercased\(\s*\))?\s*\)/, code)) {
          const text = m[2] ? m[1].toUpperCase() : m[1];
          if (/[a-z]/.test(text) || (text.match(/[A-Z]/g) || []).length < 3) continue;
          // The modifier chain is the rest of the Text line plus the lines
          // that follow it starting with a dot; it stops at the first line
          // that is not a modifier, so a later view cannot lend its spacing.
          const rest = code.slice(m.index + m[0].length, m.index + m[0].length + 600);
          const lines = rest.split("\n");
          let chain = cutAtSibling(lines[0]);
          let depth = parenDepth(chain);
          for (let i = 1; i < lines.length; i++) {
            // A modifier argument can span lines: while its parentheses are
            // open, keep consuming lines through the closing delimiter
            // before asking whether the next line starts a modifier, so
            // `.tracking(\n 2\n)` still counts.
            if (depth > 0 || /^\s*\./.test(lines[i])) {
              chain += `\n${lines[i]}`;
              depth = parenDepth(chain);
            } else break;
          }
          // A chain that also has .textCase(.uppercase) is already reported
          // once by the loop above; reporting here too would double-count.
          if (/\.textCase\(\s*\.uppercase\s*\)/.test(chain)) continue;
          // Every spacing call in the chain counts, not just the first, and
          // only a complete numeric argument counts: `tracking(0.5)
          // .kerning(2)` flags, while `tracking(2 * 0)` is an expression,
          // not a value of 2 (#702).
          const spacings = [...chain.matchAll(/\.(?:tracking|kerning)\(\s*(\d+(?:\.\d+)?)\s*\)/g)];
          if (spacings.some((s) => +s[1] >= 1)) hits.push(m.index);
        }
      }
      const capsText = (m) => {
        const open = code.lastIndexOf("Text(", m.index);
        if (open === -1 || m.index - open > 300) return false;
        const window = code.slice(open, m.index + 400);
        const close = closeIndex(window, 4);
        if (close !== -1 && close < m.index - open) return false;
        const lit = /^Text\(\s*(?:text\s*=\s*)?(["'])([^"'\n]*)\1\s*(\.(?:toUpperCase|uppercase)\s*\()?/.exec(window.slice(0, close === -1 ? undefined : close));
        return !!lit && (!!lit[3] || (!/[a-z]/.test(lit[2]) && (lit[2].match(/[A-Z]/g) || []).length >= 3));
      };
      if (stack === "dart") {
        for (const m of matches(/\bletterSpacing:\s*(\d+(?:\.\d+)?)/, code)) {
          if (+m[1] >= 1 && capsText(m)) hits.push(m.index);
        }
      }
      if (stack === "kotlin") {
        // Compose tracking is written in sp or em, and em is relative to the font
        // size, so it needs its own threshold, the 0.05 the CSS and Android XML
        // branches use (#552). sp keeps its threshold of 1.
        for (const m of matches(/letterSpacing\s*=\s*(\d+(?:\.\d+)?)\.(sp|em)\b/, code)) {
          if ((m[2] === "em" ? +m[1] >= 0.05 : +m[1] >= 1) && capsText(m)) hits.push(m.index);
        }
      }
      if (stack === "xml") {
        for (const m of matches(/android:textAllCaps\s*=\s*["']true["']/, code)) {
          const open = code.lastIndexOf("<", m.index);
          const close = code.indexOf(">", m.index);
          const block = code.slice(open === -1 ? Math.max(0, m.index - 200) : open, close === -1 ? m.index + 200 : close);
          const ls = /android:letterSpacing\s*=\s*["'](\d+(?:\.\d+)?)["']/.exec(block);
          if (ls && +ls[1] >= 0.05) hits.push(m.index);
        }
        // Android text appearances can set both properties as <item>s in values styles.
        // Pair only within one <style>, and report the textAllCaps item itself.
        const styleOpen = /<style\b[^<>]*>/gi;
        const styleEnd = /<\/style\s*>/gi;
        for (let style; (style = styleOpen.exec(code)); ) {
          const bodyOffset = style.index + style[0].length;
          styleEnd.lastIndex = bodyOffset;
          const end = styleEnd.exec(code);
          if (!end) break;
          styleOpen.lastIndex = styleEnd.lastIndex;
          const capsItems = [];
          let hasLetterSpacing = false;
          for (const item of matches(/<item\b([^<>]*)>([^<]*)<\/item\s*>/i, code.slice(bodyOffset, end.index))) {
            const name = /\bname\s*=\s*["']([^"']+)["']/.exec(item[1])?.[1];
            const value = item[2].trim();
            if ((name === "android:textAllCaps" || name === "textAllCaps") && value === "true") {
              capsItems.push(item.index);
            }
            if (name === "android:letterSpacing" && Number(value) >= 0.05) hasLetterSpacing = true;
          }
          if (hasLetterSpacing) for (const index of capsItems) hits.push(bodyOffset + index);
        }
      }
      return hits;
    },
  },
  {
    id: "icon-tile",
    family: "looks-generated",
    severity: "minor",
    stacks: ["js", "web", "swift", "kotlin", "dart"],
    message: "Icon in a tinted rounded square, the generated default for every row and feature card.",
    fix: "Put the icon inline in the text color, or drop it. Keep a tile only where the shape carries meaning, like an app icon.",
    find({ code, stack }) {
      const hits = [];
      if (stack === "dart") {
        const flat = (s) => {
          let depth = 0;
          let out = "";
          for (const ch of s) {
            if ("([{".includes(ch)) depth++;
            out += depth > 1 ? " " : ch;
            if (")]}".includes(ch)) depth--;
          }
          return out;
        };
        const inRange = (n, lo, hi) => n >= lo && n <= hi;
        for (const m of matches(/\bContainer\s*\(/, code)) {
          const open = m.index + m[0].length - 1;
          const window = code.slice(open, open + 1500);
          const close = closeIndex(window, 0);
          if (close === -1) continue;
          const args = window.slice(0, close);
          const top = flat(args);
          const width = /(?<![\w.])width:\s*(\d+(?:\.\d+)?)/.exec(top);
          const height = /(?<![\w.])height:\s*(\d+(?:\.\d+)?)/.exec(top);
          if (!width || !height || !inRange(+width[1], 28, 56) || !inRange(+height[1], 28, 56)) continue;
          const child = /(?<![\w.])child:/.exec(top);
          if (!child || !/^child:\s*(?:const\s+)?(?:Center\s*\(\s*child:\s*(?:const\s+)?)?Icon\s*\(/.test(args.slice(child.index))) continue;
          const deco = /(?<![\w.])decoration:\s*(?:const\s+)?BoxDecoration\b/.exec(top);
          const dOpen = deco ? args.indexOf("(", deco.index) : -1;
          if (dOpen === -1) continue;
          const d = args.slice(dOpen, closeIndex(args, dOpen));
          const dTop = flat(d);
          if (/\bshape:\s*BoxShape\.circle/.test(dTop) || !/(?<![\w.])borderRadius:/.test(dTop)) continue;
          const color = /(?<![\w.])color:/.exec(dTop);
          if (!color) continue;
          const comma = dTop.indexOf(",", color.index);
          const c = d.slice(color.index, comma === -1 ? undefined : comma);
          const opacity = /\.withOpacity\(\s*(\d*\.?\d+)\s*\)/.exec(c);
          const values = /\.withValues\([^)]*?\balpha:\s*(\d*\.?\d+)/.exec(c);
          const alpha = /\.withAlpha\(\s*(\d+)\s*\)/.exec(c);
          if ((opacity && inRange(+opacity[1], 0.05, 0.2)) || (values && inRange(+values[1], 0.05, 0.2)) || (alpha && inRange(+alpha[1], 13, 51))) hits.push(m.index);
        }
        return hits;
      }
      if (stack === "kotlin") {
        for (const m of matches(/\b(?:Box|Surface)\s*\(/, code)) {
          const window = code.slice(m.index + m[0].length - 1, m.index + 800);
          const close = closeIndex(window, 0);
          if (close === -1 || !/^\s*\{\s*Icon\s*\(/.test(window.slice(close))) continue;
          const around = window.slice(0, close);
          if (!/\.size\s*\(\s*(?:2[89]|[34]\d|5[0-6])(?:\.\d+)?\.dp\s*\)/.test(around)) continue;
          if (!/(?:\.copy\s*\(\s*(?:alpha\s*=\s*)?0?\.(?:0[5-9]|1\d?|20?)f?\s*\)|\b(?:primary|secondary|tertiary)Container\b)/.test(around)) continue;
          if (!/\bRoundedCornerShape\s*\(/.test(around)) continue;
          hits.push(m.index);
        }
        return hits;
      }
      if (stack === "swift") {
        const isFaintAlpha = (raw) => { const v = Number(raw); return v >= 0.05 && v <= 0.2; };
        const isFaint = (s) => /\.(?:tertiary|quaternary)\b/.test(s) || [...matches(/\.opacity\s*\(\s*(\d*\.?\d+)\s*\)/, s)].some((x) => isFaintAlpha(x[1]));
        const hasTileFrame = (arg) => {
          const fm = /^\s*\(\s*width:\s*(\d+(?:\.\d+)?)\s*,\s*height:\s*(\d+(?:\.\d+)?)\s*\)/.exec(arg);
          if (!fm) return false;
          const w = Number(fm[1]), h = Number(fm[2]);
          return w >= 28 && w <= 56 && h >= 28 && h <= 56;
        };
        let spent = 0;
        // Walk balanced modifiers so multi-line and trailing-closure .background(...) stay in scope (issue #659).
        for (const m of matches(/\bImage\s*\(\s*systemName:/, code)) {
          if (spent > SCAN_BUDGET) break;
          const window = code.slice(m.index, m.index + 1500);
          let pos = closeIndex(window, window.indexOf("("));
          spent += pos < 0 ? window.length : pos;
          if (pos === -1) continue;
          let hasFrame = false, hasShape = false;
          const bgs = [];
          for (let step = 0; step < 12; step++) {
            const mod = /^\s*\.(\w+)/.exec(window.slice(pos));
            if (!mod) break;
            const argStart = pos + mod[0].length;
            let end = argStart;
            for (const open of [/^[ \t]*\(/, /^[ \t]*\{/]) {
              const hit = open.exec(window.slice(end));
              if (!hit) continue;
              end = closeIndex(window, end + hit[0].length - 1);
              spent += end < 0 ? window.length - argStart : end - argStart;
              if (end === -1) break;
            }
            if (end === -1) break;
            const arg = window.slice(argStart, end);
            if (mod[1] === "frame" && hasTileFrame(arg)) hasFrame = true;
            else if (mod[1] === "cornerRadius" && /^\s*\(/.test(arg)) hasShape = true;
            else if (mod[1] === "clipShape" && /^\s*\(\s*(?:RoundedRectangle\s*\(|\.rect\s*\(\s*cornerRadius:)/.test(arg)) hasShape = true;
            else if (mod[1] === "background" && arg) bgs.push(arg);
            pos = end;
          }
          if (!hasFrame || !bgs.length) continue;
          const isTileBg = (bg) => {
            for (const rr of matches(/\bRoundedRectangle\s*\(/, bg)) {
              const rrEnd = closeIndex(bg, rr.index + rr[0].length - 1);
              const fill = rrEnd !== -1 && /^\s*\.fill\s*\(/.exec(bg.slice(rrEnd));
              const fillEnd = fill ? closeIndex(bg, rrEnd + fill[0].length - 1) : -1;
              const postOp = fillEnd !== -1 ? /^\s*\.opacity\s*\(\s*(\d*\.?\d+)\s*\)/.exec(bg.slice(fillEnd)) : null;
              if (fillEnd !== -1 && (isFaint(bg.slice(rrEnd + fill[0].length - 1, fillEnd)) || (postOp && isFaintAlpha(postOp[1])))) return true;
            }
            return isFaint(bg) && (hasShape || /\bin:\s*(?:RoundedRectangle\s*\(|\.rect\s*\(\s*cornerRadius:)/.test(bg));
          };
          if (bgs.some(isTileBg)) hits.push(m.index);
        }
        return hits;
      }
      for (const m of matches(/["'`][^"'`\n]{0,300}["'`]/, code)) {
        const c = m[0];
        if (!/\brounded-(?:md|lg|xl|2xl|3xl|full)\b/.test(c)) continue;
        if (!/\bbg-(?:[a-z]+-(?:50|100)|[a-z]+(?:-\d{3})?\/(?:5|10|15|20)|primary\/\d+|accent)\b/.test(c)) continue;
        if (!/\b(?:size|h|w)-(?:8|9|10|11|12|14)\b/.test(c)) continue;
        if (!/\b(?:items-center|place-items-center|justify-center)\b/.test(c)) continue;
        hits.push(m.index);
      }
      return hits;
    },
  },
  {
    // Blurred colored blob behind a hero (#393). A Tailwind class string with
    // an absolute or fixed, fully rounded, heavily blurred, colored element.
    // backdrop-blur-* is glass-everywhere, and gray-family blobs are neutral.
    // Plain CSS (#574): the same four parts in one stylesheet rule.
    id: "decorative-blob",
    family: "looks-generated",
    severity: "minor",
    stacks: ["js", "web", "css"],
    message: "Blurred colored blob behind a hero, the old default decoration.",
    fix: "Remove the blob. If the page needs depth, use a real image or a plain gradient that says something about the product.",
    find({ code, stack }) {
      const hits = [];
      for (const m of matches(/["'`][^"'`\n]{0,300}["'`]/, code)) {
        const c = m[0];
        if (!/(?<![\w-])(?:absolute|fixed)(?![\w-])/.test(c)) continue;
        if (!/(?<![\w-])rounded-full(?![\w-])/.test(c)) continue;
        const arbitrary = /(?<![\w-])blur-\[(\d+)px\](?![\w-])/.exec(c);
        const largeBlur = /(?<![\w-])blur-(?:2xl|3xl)(?![\w-])/.test(c) || (arbitrary && +arbitrary[1] >= 40);
        if (!largeBlur) continue;
        // shadcn/ui colors a blob with a theme token, bg-primary/20 (#712). The surface tokens
        // (background, muted, card, secondary...) are neutral and stay quiet.
        if (!/(?<![\w-])bg-(?:(?!(?:gray|slate|zinc|neutral|stone|opacity)-)[a-z]+-\d{2,3}|primary|destructive)(?:\/\d+)?(?![\w-])/.test(c)) continue;
        hits.push(m.index);
      }
      // Plain CSS (#574): position absolute/fixed, full radius, filter:blur >= 40px,
      // and a non-gray background. backdrop-filter is glass-everywhere.
      for (const sheet of stylesheets(code, stack)) {
        for (const m of matches(/(?<![^{};])[^{};]*\{([^{}]*)\}/, sheet.text)) {
          const body = m[1];
          if (!/(?<![\w-])position\s*:\s*(?:absolute|fixed)\b/i.test(body)) continue;
          // Full circle: 50%/100%, or a large px radius (Tailwind rounded-full is 9999px).
          if (!/(?<![\w-])border-radius\s*:\s*(?:50%|100%|(?:\d{3,}(?:\.\d+)?px)\b)/i.test(body)) continue;
          const blur = /(?<![\w-])filter\s*:\s*[^;{}]*?\bblur\(\s*(\d+(?:\.\d+)?)px\s*\)/i.exec(body);
          if (!blur || +blur[1] < 40) continue;
          const bg = /(?<![\w-])background(?:-color)?\s*:\s*([^;{}]+)/i.exec(body);
          if (!bg) continue;
          const colors = [...hexColors(bg[1], "css"), ...cssFunctionColors(bg[1])];
          if (!colors.some(isSaturated) && !SLOP_COLOR_NAME.test(bg[1])) continue;
          hits.push(sheet.offset + m.index + m[0].length - m[0].trimStart().length);
        }
      }
      return hits;
    },
  },
  {
    id: "transition-all",
    family: "motion",
    severity: "minor",
    stacks: ["js", "web", "css"],
    message: "Transition on every property (first use in this file).",
    fix: "Name the properties: transition-colors, or transition-[transform,opacity]. Never animate width, height, top, or left.",
    find({ code }) {
      // Reported once per file: it is usually a habit, not a one-off.
      // `all` may sit anywhere in the list, not just first:
      // `transition: color .2s, all .3s` counts, but a property name that
      // merely starts with `all` (e.g. `all-sorts`) does not.
      // In a CSS-in-JS value the scan stops at the closing quote, so
      // `pointerEvents: "all"` later in the same style object is not read
      // as part of `transition: "opacity .2s"`.
      // A shorthand whose first layer names no property (`transition: .3s
      // ease`, `transition: ease-in 200ms`) defaults to `all` as well; the
      // whole layer must be timing values, so `.2s opacity` stays quiet.
      // MUI's `theme.transitions.create(...)` defaults to `["all"]` when called
      // with no properties, and also animates everything when passed `"all"` or
      // an array containing `"all"` (#650).
      const first = matches(/\btransition-all\b|transition(?:-property|Property)?:(?:\s*["'`])?[^;{}"'`<>]{0,1000}?(?<![\w-])all(?![\w-])|(?<![\w-])transition:\s*["'`]?\s*(?:(?:ease(?:-in-out|-in|-out)?|linear(?:\([^)]*\))?|step-start|step-end|(?:cubic-bezier|steps)\([^)]*\)|allow-discrete|normal)\s+)*\d*\.?\d+m?s\b(?:\s+(?:(?:ease(?:-in-out|-in|-out)?|linear(?:\([^)]*\))?|step-start|step-end|(?:cubic-bezier|steps)\([^)]*\)|allow-discrete|normal)|\d*\.?\d+m?s\b))*\s*(?=[,;}"'`\n]|$)|\btransitions\s*\.\s*create\s*\(\s*(?:\)|(["'`])all\1(?=\s*[,)])|\[(?:[^\]]{0,500}?,)?\s*(["'`])all\2(?=\s*[,\]])[^\]]{0,500}?\](?=\s*[,)]))/, code).next();
      return first.done ? [] : [first.value.index];
    },
  },
  {
    id: "hover-scale",
    family: "motion",
    severity: "minor",
    stacks: ["js", "web", "css"],
    message: "Cards that grow on hover.",
    fix: "Show hover with a quick color or surface change. Keep scale for a small press-down on buttons.",
    find({ code }) {
      // `group-hover/card:` is a Tailwind named group (3.2 and later, #287).
      // `-translate-y-0` moves by zero, so only `0.5` and up count as a lift (#322).
      return [...matches(/\b(?:group-hover(?:\/[\w-]+)?|hover):(?:-translate-y-(?:0\.\d*[1-9]|[1-9]|px|\[[^\]]+\])|translate-y-\[-[^\]]+\]|scale-1(?:0[2-9]|[1-9]\d)\b|scale-\[(?:1\.(?:0[2-9]\d*|[1-9]\d*)|[2-9]\d*(?:\.\d+)?)\])|(?:&?:hover(?::[\w-]+(?:\([^()]{0,200}\))?){0,8}(?:\s*,[^{};<]{1,300})?\s*|["']&?:hover["']\s*:\s*)\{[^}]{0,1500}?transform:[^;}]{0,200}?\b(?:scale(?:3d)?\(\s*(?:1\.(?:0[2-9]\d*|[1-9]\d*)|[2-9]\d*(?:\.\d+)?)\b|translateY\(\s*-\s*(?:\d*\.)?\d+|translate(?:3d)?\((?:[^,;()]|\([^()]*\))+,\s*-\s*(?:\d*\.)?\d+)|:hover(?::[\w-]+(?:\([^()]{0,200}\))?){0,8}(?:\s*,[^{};<]{1,300})?\s*\{[^}]{0,1500}?(?<![\w-])scale\s*:\s*(?:1\.0[2-9]\d*|1\.[1-9]\d*)\b|:hover(?::[\w-]+(?:\([^()]{0,200}\))?){0,8}(?:\s*,[^{};<]{1,300})?\s*\{[^}]{0,1500}?(?<![\w-])translate\s*:\s*(?:[^\s;}()]|\([^()]*\))+\s+-\s*(?:\d*\.)?\d+|\bwhileHover=\{\s*\{[^}]{0,1000}?(?:\bscale\s*:\s*(?:1\.(?:0[2-9]\d*|[1-9]\d*)|[2-9]\d*(?:\.\d+)?)\b|(?:(["'])(?:translateY|y)\1|\b(?:translateY|y))\s*:\s*(?:-\s*(?:0*[1-9]\d*(?:\.\d+)?|0*\.\d*[1-9]\d*)\b|(["'`])\s*-\s*(?:0*[1-9]\d*(?:\.\d+)?|0*\.\d*[1-9]\d*)(?:[a-zA-Z%]+)?\s*\2))/, code)].map((m) => m.index);
    },
  },
  {
    id: "decorative-pulse",
    family: "motion",
    severity: "minor",
    stacks: ["js", "web", "css"],
    message: "Pulsing or pinging element that is not a loading skeleton.",
    fix: "Animate only what is live or loading. Remove looping motion from badges, dots, and buttons.",
    find({ code, stack, file }) {
      const hits = [];
      if (stack !== "css") for (const m of matches(/["'`][^"'`\n]*\banimate-(?:pulse|ping|bounce)\b[^"'`\n]*["'`]/, code)) {
        if (isSkeletonPulse(code, m, file)) continue;
        hits.push(m.index);
      }
      // Plain CSS (#383): a rule whose animation loops forever on a decorative
      // keyframe name. Spinners and loaders are left alone. Guards do not matter here.
      // The lookbehind keeps a match from starting mid-rule, so a long line with no
      // braces is read once instead of once per character (#609).
      for (const sheet of stylesheets(code, stack)) {
        for (const m of matches(/(?<![^{};])[^{};]*\{([^{}]*)\}/, sheet.text)) {
          const body = m[1];
          const selector = m[0].slice(0, m[0].indexOf("{"));
          if (!hasDecorativeLoop(selector, body)) continue;
          hits.push(sheet.offset + m.index + m[0].length - m[0].trimStart().length);
        }
      }
      return hits;
    },
  },
  {
    id: "reduced-motion",
    family: "motion",
    severity: "minor",
    stacks: ["js", "web", "css"],
    message: "Animation with no prefers-reduced-motion fallback (first use in this file).",
    fix: "Add a @media (prefers-reduced-motion: reduce) fallback, guard the class with a motion-reduce: variant, or check useReducedMotion() / AccessibilityInfo in JS.",
    find({ code, stack, file }) {
      // Reported once per file, like transition-all: a missing fallback
      // is usually a habit, not a one-off. A fallback anywhere in the
      // file covers it, so the check is file-wide.
      if (/prefers-reduced-motion|\breduceMotionChanged\b/.test(code)) return [];
      const unquoted = blankLiterals(code, stack, true);
      if (/\buseReducedMotion(?:Config)?\s*\(|\bAccessibilityInfo\.isReduceMotionEnabled\b|\bReduceMotion\./.test(unquoted)) return [];
      const hits = [];
      // Plain CSS: the first @keyframes block or animation: declaration.
      // Loading spinners are skipped like Tailwind animate-spin (#580): a rule
      // whose selectors all look like loading, and the @keyframes it names.
      const loading = loadingCssMotion(code, stack);
      // The animation-name longhand counts when its rule sets a non-zero duration (#783).
      for (const m of matches(/@keyframes\b|\banimation\s*:\s*["'`]?(?!none\b)[^;"'`\n]{0,500}?\d*\.?\d+m?s\b|\banimation-name\s*:\s*[^;{}]+/, code)) {
        if (/^@keyframes\b/.test(m[0])) {
          const name = /^@keyframes\s+([^\s{]+)/i.exec(code.slice(m.index))?.[1];
          if (name && loading.keyframes.has(name)) continue;
        } else if (/^animation-name/.test(m[0])) {
          if (loading.animations.has(m.index)) continue;
          if (!longhandAnimationPlays(code, m.index)) continue;
        } else if (loading.animations.has(m.index)) {
          continue;
        }
        hits.push(m.index);
        break;
      }
      // Tailwind: an animate-* class with no motion-safe: or
      // motion-reduce: variant in the same class string. animate-spin is
      // a spinner and animate-none turns motion off, so neither counts;
      // skeleton pulses are loading states, like decorative-pulse.
      // The variant may sit in another string of the same cn(...) call, the
      // outermost one (#655). The calls are found once for all strings.
      const calls = tailwindCallScopes(code);
      const callState = { next: 0 };
      for (const m of matches(/["'`][^"'`\n]*\banimate-(?:(?!spin\b)(?!none\b)[\w-]+|\[[^\s"'`\]]+\])[^"'`\n]*["'`]/, code)) {
        const call = callHolding(calls, m.index, callState);
        if (call && call[2] === undefined) call[2] = /\bmotion-(?:safe|reduce):/.test(code.slice(call[0], call[1]));
        if (call ? call[2] : /\bmotion-(?:safe|reduce):/.test(m[0])) continue;
        if (isSkeletonPulse(code, m, file)) continue;
        hits.push(m.index);
        break;
      }
      return hits.length ? [Math.min(...hits)] : [];
    },
  },
  {
    id: "entrance-everywhere",
    family: "motion",
    severity: "minor",
    stacks: ["js", "web"],
    message: "Every section fades and slides in on mount (first one in this file).",
    fix: "Let content be there when the page loads. Keep an entrance for what really appears: a dialog, a toast, a menu, or one hero.",
    find({ code }) {
      // Reported once per file, like glass-everywhere: one entrance is a
      // choice, the same one on three or more blocks is a habit. Hits are
      // keyed by element, so one element counts once however it animates.
      const hits = new Set();
      // Children of <AnimatePresence> really appear and leave, so they do not
      // count. Nested scopes are paired by depth so the outer one covers all.
      const presence = [];
      let depth = 0;
      let open = -1;
      const presenceBudget = { spent: 0 };
      const isSelfClosing = (start, end) => {
        let i = end - 1;
        while (i >= start && /\s/.test(code[i])) i--;
        return i >= start && code[i] === "/";
      };
      for (const m of matches(/<(\/?)AnimatePresence\b/, code)) {
        if (presenceBudget.spent > SCAN_BUDGET) break;
        const end = budgetedTagEnd(code, m.index + m[0].length, presenceBudget);
        if (m[1]) {
          if (depth > 0 && --depth === 0) presence.push([open, end === -1 ? code.length : end]);
        } else if (end === -1 || !isSelfClosing(m.index, end)) {
          if (depth++ === 0) open = m.index;
        }
      }
      if (depth > 0) presence.push([open, code.length]);
      const inPresence = (i) => presence.some(([a, b]) => i > a && i < b);
      // The element a hit belongs to: the start of the tag it sits in, or the
      // hit itself when it is not inside a tag (a class string in cn() or CSS).
      // Tags are read front to back and each one is skipped whole, so a `<`
      // inside an attribute expression (a <b ? ...) never starts a tag.
      // JSX passed in an expression (content={<><motion.section ... /></>})
      // is read the same way, inside that expression only. There a tag must
      // follow an operator, a bracket or `return`, never a value, so a
      // comparison stays a comparison.
      const tags = [];
      const collect = (lo, to, inExpression) => {
        let from = lo;
        const t = /<[A-Za-z][\w:.-]*(?=[\s/>])/g;
        while (from < to) {
          t.lastIndex = from;
          const m = t.exec(code);
          if (!m || m.index >= to) break;
          if (inExpression && !/(?:^|[({[,?:=&|>!]|\breturn)\s*$/.test(code.slice(lo, m.index))) {
            from = m.index + 1;
            continue;
          }
          const expressions = [];
          const end = tagEnd(code, m.index + m[0].length, (a, b) => expressions.push([a, b]));
          if (inExpression && (end === -1 || end >= to)) {
            from = m.index + 1;
            continue;
          }
          tags.push([m.index, end === -1 ? code.length : end]);
          for (const [a, b] of expressions) collect(a, b, true);
          if (end === -1) break;
          from = end + 1;
        }
      };
      collect(0, code.length, false);
      // The innermost tag wins, so a section passed in a prop is its own element.
      const element = (i) => {
        let start = -1;
        for (const [a, b] of tags) if (i >= a && i <= b && a > start) start = a;
        return start === -1 ? i : start;
      };
      const add = (i) => {
        if (!inPresence(i)) hits.add(element(i));
      };
      // Framer Motion / Motion: <motion.div> or <m.div> whose initial={{ ... }}
      // has top-level opacity: 0 and a non-zero x or y. initial={false} and
      // variant names do not match.
      const zero = (v) => /^["'`]?-?(?:0+(?:\.0*)?|\.0+)(?:px|%|r?em|vh|vw)?["'`]?$/.test(v);
      const offset = (v) => v !== undefined && v !== "" && !zero(v);
      // An initial-state object literal that starts hidden and moved away.
      const entranceObject = (text) => {
        const object = text.trim();
        if (!object.startsWith("{") || !object.endsWith("}")) return false;
        // Split on top-level commas only, so a nested transition: { y: 0 }
        // neither hides the entrance nor supplies its values.
        const props = {};
        const pairs = [];
        let level = 0;
        let quote = null;
        let from = 1;
        for (let i = 1; i < object.length - 1; i++) {
          const c = object[i];
          if (quote) {
            if (c === "\\") i++;
            else if (c === quote) quote = null;
          } else if (c === '"' || c === "'" || c === "`") quote = c;
          else if ("{[(".includes(c)) level++;
          else if ("}])".includes(c)) level--;
          else if (c === "," && level === 0) {
            pairs.push(object.slice(from, i));
            from = i + 1;
          }
        }
        pairs.push(object.slice(from, object.length - 1));
        for (const pair of pairs) {
          const colon = pair.indexOf(":");
          if (colon > 0) props[pair.slice(0, colon).trim().replace(/^["'`]|["'`]$/g, "")] = pair.slice(colon + 1).trim();
        }
        return props.opacity !== undefined && zero(props.opacity) && (offset(props.x) || offset(props.y));
      };
      // Motion for Vue (motion-v) uses the same components with bound
      // attributes: :initial="{ ... }" or v-bind:initial="{ ... }" (#629). Only
      // a real attribute of the tag counts, not the same text in another value.
      const bound = {
        initial: /(?<=\s)(?::|v-bind:)initial\s*=\s*(?:"([^"]*)"|'([^']*)')/g,
        exit: /(?<=\s)(?::|v-bind:)exit\s*=\s*(?:"([^"]*)"|'([^']*)')/g,
      };
      const motionBudget = { spent: 0 };
      const boundAttribute = (start, tag, name) => {
        for (const b of tag.matchAll(bound[name])) {
          motionBudget.spent += b.index;
          if (motionBudget.spent > SCAN_BUDGET) return null;
          if (isOwnTagAttribute(code, start + 1, start + b.index)) return b[1] ?? b[2];
        }
        return undefined;
      };
      const hasAttrBefore = (start, end, name) => {
        let i = end - 1;
        while (i >= start && /\s/.test(code[i])) i--;
        if (i < start || code[i] !== "=") return false;
        i--;
        while (i >= start && /\s/.test(code[i])) i--;
        const nameStart = i - name.length + 1;
        if (nameStart < start || code.slice(nameStart, i + 1) !== name) return false;
        return nameStart === start || /\s/.test(code[nameStart - 1]);
      };
      for (const m of matches(/<(?:motion|m)\.\w+\b/, code)) {
        if (motionBudget.spent > SCAN_BUDGET) break;
        const expressions = [];
        const end = budgetedTagEnd(code, m.index + m[0].length, motionBudget, (a, b) => expressions.push([a, b]));
        const initial = expressions.find(([a]) => hasAttrBefore(m.index, a - 1, "initial"));
        if (initial) {
          if (!expressions.some(([a]) => hasAttrBefore(m.index, a - 1, "exit")) && entranceObject(code.slice(initial[0], initial[1]))) add(m.index);
          continue;
        }
        if (end === -1) continue;
        if (motionBudget.spent > SCAN_BUDGET) break;
        const tag = code.slice(m.index, end);
        motionBudget.spent += tag.length;
        const object = boundAttribute(m.index, tag, "initial");
        if (typeof object === "string" && boundAttribute(m.index, tag, "exit") === undefined && entranceObject(object)) add(m.index);
      }
      // Vue's @vueuse/motion (#587): a v-motion directive whose :initial (or
      // v-bind:initial) object is an entrance as above, or a v-motion-slide-*
      // preset. Fade and pop presets do not move the block, so they do not
      // count. Only a real attribute of its tag counts.
      let spent = 0;
      for (const m of matches(/(?<![\w:.-])v-motion(?:-slide-[\w-]+)?(?![\w-])/, code)) {
        if (spent > SCAN_BUDGET) break;
        const start = element(m.index);
        spent += m.index - start;
        if (start === m.index || !isOwnTagAttribute(code, start + 1, m.index)) continue;
        if (m[0] !== "v-motion") {
          add(m.index);
          continue;
        }
        const tag = code.slice(start, tags.find(([a]) => a === start)[1]);
        spent += tag.length;
        const initial = /(?<=\s)(?::|v-bind:)initial\s*=\s*(?:"([^"]*)"|'([^']*)')/.exec(tag);
        if (initial && entranceObject(initial[1] ?? initial[2])) add(m.index);
      }
      // AOS: data-aos="fade-*" or data-aos="slide-*", quoted, in braces, or
      // unquoted as HTML allows (data-aos=fade-up). Only a real attribute of
      // its tag counts, not the same text inside another value like title.
      const aos = /(?<![\w-])data-aos\s*=\s*(?:\{\s*(["'`])(?:fade|slide)-[\w-]*\1|(["'`])(?:fade|slide)-[\w-]*\2|(?:fade|slide)-[\w-]*(?=[\s/>]))/;
      // Many matches can share one tag (an unclosed one, or a title holding
      // the text many times), so each tag is read once, not once per match.
      let aosTag = -1;
      let ownAttribute;
      for (const m of matches(aos, code)) {
        const start = element(m.index);
        if (start === m.index) continue;
        if (start !== aosTag) {
          aosTag = start;
          ownAttribute = ownTagAttributeScanner(code, start + 1);
        }
        if (ownAttribute(m.index)) add(m.index);
      }
      // React Native Reanimated (#754): entering={FadeInDown.delay(100)} and the
      // other fade, slide and zoom entrances, with or without modifiers. exiting=
      // and layout= do not count, and only a real attribute of its tag does.
      const reanimated = /(?<![\w-])entering\s*=\s*\{\s*(?:[A-Za-z_$][\w$]*\.)?(?:FadeIn(?:Up|Down|Left|Right)?|SlideIn(?:Up|Down|Left|Right)|ZoomIn(?:Up|Down|Left|Right|Rotate|EasyUp|EasyDown)?)\b/;
      let reanimatedTag = -1;
      let reanimatedOwn;
      let reanimatedSpent = 0;
      for (const m of matches(reanimated, code)) {
        // element() reads the tag list, so the cost of each hit is counted.
        reanimatedSpent += tags.length;
        if (reanimatedSpent > SCAN_BUDGET) break;
        const start = element(m.index);
        if (start === m.index) continue;
        if (start !== reanimatedTag) {
          reanimatedTag = start;
          reanimatedOwn = ownTagAttributeScanner(code, start + 1);
        }
        if (reanimatedOwn(m.index) && !inPresence(m.index)) hits.add(start);
      }
      // tailwindcss-animate / tw-animate-css: animate-in with fade-in and
      // slide-in-from-* in one class string. Only unprefixed classes count,
      // so data-[state=open]:animate-in on dialog and menu parts stays quiet.
      // The class string runs between the nearest quote before animate-in and
      // the same quote after it, across lines, as long as it holds only
      // classes. Otherwise (an apostrophe in JSX text, @apply in CSS) it is
      // the run of text between any quote marks or line ends around it.
      let animateSpent = 0;
      const scanBack = (from, chars) => {
        for (let i = from - 1; i >= 0; i--) {
          animateSpent++;
          if (chars.includes(code[i])) return i;
          if (animateSpent > SCAN_BUDGET) return -2;
        }
        return -1;
      };
      const scanForward = (from, chars) => {
        for (let i = from; i < code.length; i++) {
          animateSpent++;
          if (chars.includes(code[i])) return i;
          if (animateSpent > SCAN_BUDGET) return -2;
        }
        return code.length;
      };
      const fadeInRe = /(?<![^\s])fade-in(?:-\d+)?(?![^\s])/;
      const slideInRe = /(?<![^\s])slide-in-from-(?:top|bottom|left|right|start|end)(?:-[\w.]+|-\[[^\]\s]+\])?(?![^\s])/;
      for (const m of matches(/(?<![^\s"'`])animate-in(?![^\s"'`])/, code)) {
        if (animateSpent > SCAN_BUDGET) break;
        const q = scanBack(m.index, "\"'`");
        if (q === -2) break;
        let close = -1;
        if (q !== -1) {
          close = code.indexOf(code[q], m.index);
          animateSpent += (close === -1 ? code.length : close) - m.index;
          if (animateSpent > SCAN_BUDGET) break;
        }
        let start = q;
        let str = close === -1 ? null : code.slice(q + 1, close);
        if (str === null || /[<>{};]/.test(str)) {
          start = scanBack(m.index, "\"'`\n");
          if (start === -2) break;
          const end = scanForward(m.index, "\"'`\n");
          if (end === -2) break;
          str = code.slice(start + 1, end);
        }
        animateSpent += str.length;
        if (animateSpent > SCAN_BUDGET) break;
        if (fadeInRe.test(str) && slideInRe.test(str)) add(start + 1);
      }

      // Animate.css: detect repeated directional entrance animations.
      const animateCssClass = /\bclass(?:Name)?\s*=\s*\{?\s*(["'`])([^"'`]*?)\1/g;
      for (const m of matches(animateCssClass, code)) {
        const classes = m[2];
        // Animate.css v4
        const v4 =
          /(?:^|\s)animate__animated(?:\s|$)/.test(classes) &&
          /(?:^|\s)animate__(?:fadeIn|slideIn)(?:Up|Down|Left|Right)(?:\s|$)/.test(classes);
        // Animate.css v3, including WOW.js
        const v3 =
          /(?:^|\s)(?:animated|wow)(?:\s|$)/.test(classes) &&
          /(?:^|\s)(?:fadeIn|slideIn)(?:Up|Down|Left|Right)(?:\s|$)/.test(classes);
        if (v4 || v3) add(m.index);
      }
      return hits.size >= 3 ? [Math.min(...hits)] : [];
    },
  },
  {
    id: "unverified-claim",
    family: "truthfulness",
    severity: "noticeable",
    stacks: null,
    message: "Social proof or speed claim that the page does not back up.",
    fix: "Use a real, sourced number with what it compares to, or remove it. Never ship invented customer counts, logo walls, or testimonials.",
    find({ code }) {
      // A star may carry an emoji variation selector (U+FE0F), so a run of
      // five "⭐️" counts as five stars. The numeric forms take an integer
      // numerator and any number of decimal digits.
      // A hyphen range like "5-40% faster" counts too (#778); "-40% faster" stays
      // quiet, also on a new line after a number, so the range stays on one line.
      // Social proof without a number is just as unverifiable (#402): "Trusted
      // by the world's best teams", "Join thousands of happy customers", "Used
      // by teams at Google, Meta and Stripe", "Loved by developers everywhere".
      // "teams at" only counts when an organization name follows, so "Used
      // by teams at the start of each sprint" and "Used by teams at the same
      // time" stay quiet (checked after the match, since the pattern is
      // case-insensitive). A lowercase name still counts ("at npm"), and the
      // name may wrap onto the next line ("teams\nat Google"). A phrase with
      // no audience word after it, like "Used by the build step" or "Trusted
      // by default", still stays quiet, and the
      // join branch needs thousands, millions or hundreds, so "Join the
      // waitlist" and "Join our Discord" stay quiet. "world's" accepts a plain,
      // curly or backslash-escaped apostrophe, and every audience word needs a
      // word boundary after it, so "userspace" stays quiet.
      const re = /\b(?:trusted|loved|used) by (?:over |more than )?[\d,.]+\s*[kKM]?\+?\s*(?:[A-Za-z]+\s+)?(?:teams|companies|developers|users|customers|people|businesses|engineers|startups|founders|organi[sz]ations|brands|designers|makers|members|students|marketers)\b|\bjoin (?:over |more than )?[\d,.]+\s*[kKM]?\+?\s+(?:[A-Za-z]+\s+)?(?:teams|companies|developers|users|customers|people|businesses|others|creators|engineers|startups|founders|organi[sz]ations|brands|designers|makers|members|students|marketers)\b|\b(?:trusted|loved|used) by (?:the world(?:\\?['\u2019])s (?:best|leading|top)\s+(?:teams|companies|developers|users|customers|people|businesses|creators)\b|(?:thousands|millions) of (?:[A-Za-z]+\s+)?(?:teams|companies|developers|users|customers|people|businesses|creators)\b|teams\s+at\b|developers everywhere\b)|\bjoin (?:thousands|millions|hundreds) of (?:[A-Za-z]+\s+)?(?:teams|companies|developers|users|customers|people|businesses|creators)\b|\b\d+\s?[x×] (?:faster|better|more productive|cheaper)\b|(?:\bup\s+to\s+|(?<![\w.-])(?:(?:\d+(?:\.\d+)?|\.\d+)[ \t]*-[ \t]*)?)(?:0*[1-9]\d*(?:\.\d+)?|0*\.0*[1-9]\d*)\s*%\s+(?:faster|better|more\s+productive|cheaper)\b|\brated\s+\d+(?:\.\d+)?\s*\/\s*5\b|\b\d\.\d+\s+out of 5\b|\b[1-5]\s+out of 5 stars\b|(?<![★⭐]\uFE0F?)(?:[★⭐]\uFE0F?){4,5}(?![★⭐])/i;
      const hits = [];
      // Built on the first star run and carried forward to the next ones,
      // so many runs do not each read the file from the start (#617).
      let enclosingTags = null;
      let stringAround = null;
      let starTemplate = null;
      // One string literal can hold many runs: its answer is kept.
      let template = { open: -1, result: false };
      const budget = { spent: 0 };
      for (const m of matches(re, code)) {
        // Only the star branch has carve-outs; the numeric claims always count.
        if (/^[★⭐]/.test(m[0])) {
          if (!enclosingTags) {
            enclosingTags = enclosingElementTracker(code);
            stringAround = stringLiteralFinder(code);
            starTemplate = starTemplateChecker(code, budget);
          }
          // A star-rating input (a button whose handler sets the rating) is
          // an input, not a claim (#403). Any enclosing element may be the
          // input, e.g. a button wrapping the stars in a span.
          // A carried tag is read once, however many runs it encloses.
          if (insideRatingInput(enclosingTags(m.index))) continue;
          // A star string sliced or indexed by the rating renders a
          // data-driven rating; it is not itself a claim. Past SCAN_BUDGET
          // only the declaration check stops: a literal sliced directly is
          // still quiet, any other run counts, and the scan goes on, so
          // later claims are still found.
          const str = stringAround(m.index, m.index + m[0].length);
          if (str && str.open !== template.open) {
            template = { open: str.open, result: starTemplate(str) };
          }
          if (str && template.result) continue;
        }
        // "Used by teams at ..." only counts with an organization name after
        // it; "at the start of each sprint" and "at the same time" are
        // ordinary usage, not a claim. The pattern is case-insensitive, so
        // this check runs on the source. A lowercase name still counts
        // ("at npm"), so the check is a stopword list, not a capital
        // letter: only words that can never be an organization name are
        // out. The name may wrap onto the next line ("teams\nat Google").
        if (/teams\s+at$/i.test(m[0])) {
          const after = code.slice(m.index + m[0].length);
          const next = /^\s*([A-Za-z][\w-]*(?:\.[\w-]+)*)/.exec(after);
          const stopwords =
            /^(?:the|a|an|each|every|all|any|some|no|this|that|these|those|same|such|other|another|its|it|our|their|his|her|my|your|one|first|last|next|new|own|more|most|less|least|few|many|much|several|both|either|neither|what|which|who|whom|whose|when|where|why|how|and|or|but|if|then|than|so|as|at|by|for|from|in|into|of|on|to|with|without)$/i;
          if (!next || stopwords.test(next[1])) continue;
        }
        hits.push(m.index);
      }
      return hits;
    },
  },
  {
    id: "clickable-div",
    family: "accessibility",
    severity: "noticeable",
    stacks: ["js", "web"],
    message: "Click handler on a non-interactive element such as a div, span or article. Keyboard and screen reader users cannot reach it.",
    fix: "Use a <button> for actions and an <a href> for navigation. They come with focus, Enter and Space, and the right role.",
    find({ code }) {
      const hits = [];
      // Each opening tag is read to its real end first, so an arrow function in an earlier
      // attribute (`onKeyDown={(e) => ...}`) does not hide the click handler after it.
      // An icon written as <i> (Font Awesome, Bootstrap Icons) or an inline <svg> with a click
      // handler is just as unreachable by keyboard (#358); <input>, <iframe> and <svgIcon> are other tags.
      const budget = { spent: 0 };
      const quoted = [];
      let quotedIdx = 0;
      // MUI and Chakra layout components (Box, Stack, Flex, Grid, Typography) render a div, p or span (#713).
      for (const m of matches(/<(?:div|span|li|td|th|tr|img|a|article|section|h[1-6]|p|header|footer|figure|i|svg|Box|Stack|Flex|Grid|Typography)(?=[\s/>])/, code)) {
        while (quotedIdx < quoted.length && quoted[quotedIdx][1] <= m.index) quotedIdx++;
        if (quotedIdx < quoted.length && m.index >= quoted[quotedIdx][0]) continue;
        if (budget.spent > SCAN_BUDGET) break;
        const end = budgetedTagEnd(code, m.index + m[0].length, budget);
        const tag = code.slice(m.index, end === -1 ? undefined : end);
        // Only this element's own attributes: a nested element inside {...} is checked on its own.
        let top = m[0];
        let quoteStart = -1;
        walkTag(code, m.index + m[0].length, (i, quote) => {
          if (quote) {
            if (quoteStart === -1) quoteStart = i;
          } else {
            if (quoteStart !== -1) {
              quoted.push([quoteStart, i]);
              quoteStart = -1;
            }
            top += code[i];
          }
        });
        if (quoteStart !== -1) quoted.push([quoteStart, end === -1 ? code.length : end]);
        // onClick/onclick (React, HTML), onClick$ (Qwik), @click/v-on:click (Vue, Alpine),
        // x-on:click (Alpine), on:click (Svelte), wire:click (Livewire) and (click) (Angular).
        const handlers = [...top.matchAll(/\s(?:(on[cC]lick\$?|@click|v-on:click|x-on:click|on:click|wire:click)((?:\.[\w-]+|\|\w+)*)|\(click\))\s*=/g)];
        if (handlers.length === 0) continue;
        // Alpine's `.outside` (`.away` in Alpine 2) runs the handler on a click anywhere else,
        // to close a menu or modal: the element itself is not a click target (#637).
        const clickedElsewhere = ([, name, modifiers]) =>
          (name === "@click" || name === "x-on:click") && /\.(?:outside|away)(?![\w-])/.test(modifiers);
        if (handlers.every(clickedElsewhere)) continue;
        // Angular's routerLink / [routerLink] sets href on the anchor when it renders (#464).
        // The attribute names come from `top`, so an `href=` written inside another attribute's
        // quoted text (`title="Use href=/plans"`) does not exempt the anchor.
        if (/^<a\b/.test(tag) && /(?:^|[\s{:[])(?:href|routerLink)\]?\s*=/.test(top)) continue;
        // MUI `component` and Chakra `as` pick the element rendered: a button, or an anchor with href, is a real control (#713).
        if (
          /^<(?:Box|Stack|Flex|Grid|Typography)\b/.test(tag) &&
          /\s(?:component|as)\s*=/.test(top) &&
          (/\s(?:component|as)\s*=\s*(?:\{\s*)?["'`]button["'`]/.test(tag) ||
            /\s(?:component|as)\s*=\s*\{\s*(?:\w*(?:Button|ButtonBase|Link)|CardActionArea|\w+\.button)\s*\}/.test(tag) ||
            (/\s(?:component|as)\s*=\s*(?:\{\s*)?["'`]a["'`]/.test(tag) && /\shref\s*=/.test(top)))
        ) {
          continue;
        }
        // A non-semantic clickable element (or href-less anchor) is only
        // keyboard- and screen-reader-accessible when it has both an
        // interactive ARIA role and a tabIndex.
        // `data-role` and `data-tabindex` are neither, so a hyphen before the name does not count (#323).
        if (
          /(?<![\w-])role\s*=\s*["'{`]*\s*(?:button|link|checkbox|menuitem(?:checkbox|radio)?|option|radio|switch|tab|textbox|combobox|gridcell|searchbox|slider|spinbutton|treeitem)\b/.test(tag) &&
          /(?<![\w-])tab[iI]ndex\s*=/.test(tag)
        ) {
          continue;
        }
        hits.push(m.index);
      }
      return hits;
    },
  },
  {
    id: "focus-removed",
    family: "accessibility",
    severity: "noticeable",
    stacks: ["js", "web", "css"],
    message: "Focus outline removed with nothing in its place.",
    fix: "Keep a visible :focus-visible style in the palette: a 2px outline or ring with an offset.",
    find({ code, stack }) {
      const hits = [];
      const calls = tailwindCallScopes(code);
      const callState = { next: 0 };
      // Whether `around` (the text a removal is judged by) still has a focus style once every removal token in it
      // is stripped. It does not depend on which string of `around` matched, so it is kept per call and per tag.
      const keepsFocusStyle = (around) => {
        // The removal token itself, with any variants (`focus:outline-none`,
        // Tailwind v4's `focus-visible:outline-hidden`), must not count as the
        // replacement focus style it is missing.
        const withoutMatch = around.replace(/(?<![\w:-])(?:[\w-]+:)*outline-(?:none|hidden|0)\b/g, "");
        // `focus:ring-0`, `focus:shadow-none` and friends remove the focus
        // indicator just like `outline-none` does, so they are not the
        // replacement focus style either (#398). Variants may stack before
        // the focus variant (`sm:focus:ring-0`), so those are stripped too.
        const withoutRemovals = withoutMatch.replace(/(?<![\w:-])(?:[\w-]+:)*(?:focus|focus-visible):(?:ring-(?:0|transparent)|shadow-none|border-(?:transparent|0)|outline-0)\b/g, "");
        return /\b(?:focus|focus-visible|focus-within|group-focus-visible|peer-focus-visible):|data-\[(?:highlighted|selected|focus|focused)|aria-selected:|data-\[state=/.test(withoutRemovals);
      };
      // The last `<` before the match, walked forward as the matches ascend, and the tag it opens. A long call
      // or tag holding many matched strings is read once, not once per string (#738).
      let lt = -1;
      let nextLt = code.indexOf("<");
      let tag = null;
      // Tailwind's `outline-0` sets `outline-width: 0px`, which hides the ring
      // like `outline-none` does (#283).
      for (const m of matches(/["'`][^"'`\n]*\b(?:focus:)?outline-(?:none|hidden|0)\b[^"'`\n]*["'`]/, code)) {
        // Focus styles often sit in another string of the same cn(...) call,
        // but a replacement on a different element is not one (#398).
        // No distance cap: a long cn(...) call may start far before the matched string. A call closed before
        // the match is a separate call, so the end check keeps its classes out (#615).
        const call = callHolding(calls, m.index, callState);
        let kept;
        if (call) {
          if (call[2] === undefined) call[2] = keepsFocusStyle(code.slice(call[0], call[1]));
          kept = call[2];
        } else {
          while (nextLt !== -1 && nextLt < m.index) {
            lt = nextLt;
            nextLt = code.indexOf("<", lt + 1);
          }
          if (!tag || tag.at !== lt) {
            const name = lt === -1 ? null : /^<[A-Za-z][\w:.-]*/.exec(code.slice(lt, lt + 80));
            tag = { at: lt, close: name ? tagEnd(code, lt + name[0].length) : -1, kept: undefined };
          }
          if (tag.close > m.index) {
            if (tag.kept === undefined) tag.kept = keepsFocusStyle(code.slice(lt, tag.close + 1));
            kept = tag.kept;
          } else {
            kept = keepsFocusStyle(code.slice(Math.max(0, m.index - 400), m.index + m[0].length + 400));
          }
        }
        if (!kept) hits.push(m.index);
      }
      const removals = [];
      // `0\b` alone also matches the 0 of a decimal width (`outline: 0.125rem solid`,
      // a visible ring), so the width must be zero to its end (`0`, `0px`, `0.0rem`, `.0em`),
      // in any unit, with no dot, digit or letter after it (#359).
      for (const m of matches(/outline:\s*(?:["']?none["']?|(?:0+(?:\.0*)?|\.0+)(?:[a-z]+)?(?![\w.]))/i, code)) removals.push(m.index);
      // The longhand: `outline-style: none` in CSS and `outlineStyle: "none"`
      // in a JS style object (#250) remove the focus outline just the same.
      for (const m of matches(/outline-style\s*:\s*["']?none\b["']?|outlineStyle\s*:\s*["']?none\b["']?/, code)) removals.push(m.index);
      // Setting the width to zero (`outline-width: 0` in CSS, `outlineWidth: 0`
      // in a JS style object, #263) hides the focus ring just the same.
      for (const m of matches(/(?:outline-width|outlineWidth)\s*:\s*["']?0(?:px)?(?![.\d])\b["']?/, code)) removals.push(m.index);
      // A removal in a stylesheet rule is judged by that rule, not by the
      // file (#496): a focus rule may draw its own ring, and a :focus-visible
      // rule only covers the element it styles. A removal anywhere else
      // (a JS style object, a styled template) keeps the file-wide check.
      // So does a file that nests rules (SCSS, Less, CSS nesting), where a
      // rule's own selector does not say which element it styles.
      const sheets = stylesheets(code, stack);
      const cssRules = [];
      if (!sheets.some((sheet) => nestsRules(sheet.text))) {
        for (const sheet of sheets) {
          for (const r of styleRules(sheet.text)) {
            cssRules.push({ ...r, parts: splitCssValue(r.prelude, ","), body: sheet.text.slice(r.start, r.end), start: sheet.offset + r.start, end: sheet.offset + r.end });
          }
        }
      }
      const mixins = new Map();
      for (const r of cssRules) {
        const name = r.prelude.replace(/^@mixin\s+/, "").replace(/\s*\([\s\S]*$/, "").trim();
        if (!mixins.has(name)) mixins.set(name, r.body);
      }
      // Innermost rules do not overlap and come in source order, so the rule
      // around a removal is found by binary search, keeping a long sheet linear.
      const ruleAt = (at) => {
        let lo = 0;
        let hi = cssRules.length;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (cssRules[mid].start <= at) lo = mid + 1;
          else hi = mid;
        }
        const r = cssRules[lo - 1];
        return r && at < r.end ? r : undefined;
      };
      // An outline set again after the removal wins in every state, when it
      // names a style: `outline: 2px` alone resets the style to none.
      const restoresOutline = (at, end) => {
        const tail = code.slice(at + 1, end);
        const later = /\boutline\s*:\s*([^;]*)/i.exec(tail);
        if (later && /\b(?:solid|dashed|dotted|double|groove|ridge|inset|outset|auto)\b/i.test(later[1]) && !/^(?:0+(?:\.0*)?|\.0+)(?:[a-z]+)?(?![\w.])|\btransparent\b/i.test(later[1])) return true;
        const last = (re) => [...tail.matchAll(re)].pop();
        const style = last(/\boutline-style\s*:\s*([^;]*)/gi);
        if (!style || !/\b(?:solid|dashed|dotted|double|groove|ridge|inset|outset|auto)\b/i.test(style[1])) return false;
        const width = last(/\boutline-width\s*:\s*([^;]*)/gi);
        const zeroWidth = /outline\s*:\s*[0.]|outline-?width/iy;
        zeroWidth.lastIndex = at;
        if (width ? /^(?:0+(?:\.0*)?|\.0+)(?:[a-z]+)?(?![\w.])/.test(width[1].trim()) : zeroWidth.test(code)) return false;
        const color = last(/\boutline-color\s*:\s*([^;]*)/gi);
        if (color && /\btransparent\b/i.test(color[1])) return false;
        return true;
      };
      // A rule that only removes the outline does not provide a replacement
      // :focus-visible style for itself or another rule (#618).
      const unreplacedRemovalRules = new Set();
      for (const at of removals) {
        const rule = ruleAt(at);
        if (!rule) continue;
        if (rule.parts.every((s) => s.includes(":focus")) && drawsFocusIndicator(rule.body, mixins)) continue;
        if (restoresOutline(at, rule.end)) continue;
        unreplacedRemovalRules.add(rule);
      }
      // Each element a :focus-visible rule covers, with the conditions it needs.
      const visibleFor = new Map();
      for (const r of cssRules) {
        if (unreplacedRemovalRules.has(r)) continue;
        for (const s of r.parts) {
          if (!/(?<!:not\():focus-visible/.test(s)) continue;
          // `:focus-visible`, `*:focus-visible`, `body :focus-visible` and
          // `:where(:focus-visible)` style every element, `.nav :focus-visible`
          // only the elements inside `.nav`, `body:focus-visible` only the body.
          const target = focusTarget(s, true);
          const key = /^(?:(?:html|body|\*:root) )?\*$/.test(target) ? "*" : target;
          if (!visibleFor.has(key)) visibleFor.set(key, new Map());
          visibleFor.get(key).set(r.conditions.join("\n"), r.conditions);
        }
      }
      // A rule inside `@media print` does not cover a removal on screen.
      const covers = (key, rule) => visibleFor.has(key) && [...visibleFor.get(key).values()].some((conditions) => conditions.every((c) => rule.conditions.includes(c)));
      const fileHasFocusVisible = /focus-visible/.test(code);
      for (const at of removals) {
        const rule = ruleAt(at);
        if (!rule) {
          if (!fileHasFocusVisible) hits.push(at);
          continue;
        }
        // A ring or border drawn by a focus rule replaces the outline, and so
        // may a mixin it applies (`@include`, `@apply`, a Less `.ring()`). In a
        // rule for the resting state they are only the element's look.
        if (rule.parts.every((s) => s.includes(":focus")) && drawsFocusIndicator(rule.body, mixins)) continue;
        if (restoresOutline(at, rule.end)) continue;
        // Each selector of a list needs its own replacement; only `:not(:focus-visible)` exempts itself (#618).
        if (covers("*", rule) || rule.parts.every((s) => /:not\((?:[^)]*,)?\s*:focus-visible\s*(?:,[^)]*)?\)/.test(s) || covers(focusTarget(s), rule))) continue;
        hits.push(at);
      }
      return hits;
    },
  },
  {
    id: "img-no-alt",
    family: "accessibility",
    severity: "noticeable",
    stacks: ["js", "web"],
    message: "Image without alt text.",
    fix: "Describe what the image shows, or use alt=\"\" for pure decoration.",
    find({ code, stack }) {
      const hits = [];
      // Nuxt Image renders <NuxtImg> / <NuxtPicture>, also written kebab-case (#203).
      // Vuetify renders <v-img> / <VImg> as an <img> too (#229).
      // Ionic renders <ion-img> / <IonImg> as an <img> too (#235).
      // Quasar renders <q-img> / <QImg> and Element Plus <el-image> / <ElImage> as <img> too (#249).
      // Astro renders <Picture> as an <img> too (#268).
      // So do Gatsby's <StaticImage> and <GatsbyImage> from gatsby-plugin-image (#285).
      // SvelteKit's <enhanced:img> from @sveltejs/enhanced-img renders an <img> too (#304).
      // Naive UI's <n-image> / <NImage> and Ant Design Vue's <a-image> / <AImage> render an <img> too (#325).
      // TDesign's <t-image> / <TImage> (#341) and Vant's <van-image> / <VanImage> (#340) render an
      // <img> too. shadcn/ui and Radix <AvatarImage> / <AvatarPrimitive.Image> / <Avatar.Image> (#400)
      // render a plain <img> too.
      // MUI's <CardMedia component="img"> renders a plain <img> too (#714).
      // <input type="image"> is an image submit button and needs alt the same way (#784).
      const budget = { spent: 0 };
      for (const m of matches(/<(?:img|enhanced:img|Image|Picture|NuxtImg|NuxtPicture|nuxt-img|nuxt-picture|v-img|VImg|ion-img|IonImg|q-img|QImg|el-image|ElImage|StaticImage|GatsbyImage|p-image|n-image|NImage|a-image|AImage|t-image|TImage|van-image|VanImage|AvatarImage|AvatarPrimitive\.Image|Avatar\.Image|CardMedia|input)(?=[\s/>])/, code)) {
        if (budget.spent > SCAN_BUDGET) break;
        const end = budgetedTagEnd(code, m.index, budget);
        const tag = code.slice(m.index, end === -1 ? undefined : end);
        if ((tag.startsWith("<Image") || tag.startsWith("<Picture")) && !/\ssrc\s*=/.test(tag)) continue;
        if (tag.startsWith("<Avatar.Image") && /\ssource\s*=/.test(tag) && !/\ssrc\s*=/.test(tag)) continue;
        if (tag.startsWith("<CardMedia") && !/\scomponent\s*=\s*(?:"img"|'img'|\{\s*["'`]img["'`]\s*\})/.test(tag)) continue;
        if (tag.startsWith("<input") && !/\stype\s*=\s*(?:"image"|'image'|image(?![\w-]))/i.test(tag)) continue;
        const stripped = tag.replace(/=\s*(?:"[^"]*"|'[^']*')/g, '=""');
        let hasAltShorthand = false;
        let hasSpread = false;
        walkTag(tag, m[0].length, undefined, (open, close) => {
          const expression = tag.slice(open, close).trim();
          const before = tag.slice(0, open - 1).trimEnd();
          if (expression === "alt" && !before.endsWith("=")) hasAltShorthand = true;
          if (expression.startsWith("...")) hasSpread = true;
        });
        const hasAlt = /[\s:\[.]alt\]?\s*=/.test(stripped)
          || hasAltShorthand
          || hasSpread
          || (stack === "web" && /\bv-bind\s*=\s*(?:"[^"]*\{\s*[^"]*\balt\s*(?::|[,}])[^"]*"|'[^']*\{\s*[^']*\balt\s*(?::|[,}])[^']*')/.test(tag))
          || (stack === "web" && /\s:?alt(?=[\s/>]|$)/.test(stripped));
        // role="presentation" or role="none" is explicitly decorative (axe
        // image-alt agrees). Leading whitespace keeps data-role and a role=
        // buried inside another attribute value from counting; the value must
        // be a static string: quoted, unquoted HTML, or a JSX {"..."} /
        // {'...'} / {`...`} literal (#399).
        const roleAttr = /(?<=\s)role\s*=\s*("[^"]*"|'[^']*'|\{[^}]*\}|[^\s/>"'{=]+)/i.exec(tag);
        const decorative =
          roleAttr &&
          /^\s*(?:"\s*(?:presentation|none)\s*"|'\s*(?:presentation|none)\s*'|\{\s*["'`]\s*(?:presentation|none)\s*["'`]\s*\}|(?:presentation|none))\s*$/i.test(
            roleAttr[1],
          );
        if (!hasAlt && !decorative && !hasImageAriaAlternative(tag, m[0].length, stack)) hits.push(m.index);
      }
      return hits;
    },
  },
  {
    id: "placeholder-label",
    family: "accessibility",
    severity: "noticeable",
    stacks: ["js", "web"],
    message: "Input uses a placeholder as its only label.",
    fix: "Give the field a real label: wrap it in <label>, point a <label htmlFor> at its id, or add aria-label. Placeholders disappear while typing and are not read as labels.",
    find({ code }) {
      // Ids a <label for/htmlFor> in this file points to (static strings only).
      const labelledBy = new Set();
      const attrValue = (v) => v.replace(/^[{"'\s]+|[}"'\s]+$/g, "");
      // shadcn/ui's <Label> renders a <label> (issue #495).
      for (const m of matches(/<[lL]abel\b[^<>]*?\s:?(?:htmlFor|for)\s*=\s*("[^"]+"|'[^']+'|\{[^{}]+\})/, code)) {
        labelledBy.add(attrValue(m[1]));
      }
      // Ranges wrapped in a <label>...</label> (or <Label>...</Label>) pair.
      const wrapped = [];
      // The opening tag is read to its real end, so `className={n < 1 ? ...}` does not cut it.
      for (const m of matches(/<([lL]abel)(?=[\s/>])/, code)) {
        const tagClose = tagEnd(code, m.index + m[0].length);
        if (tagClose === -1 || code[tagClose - 1] === "/") continue;
        const close = code.indexOf(`</${m[1]}>`, tagClose + 1);
        if (close !== -1) wrapped.push([m.index, close]);
      }
      // Angular Material's <mat-form-field> wires a <mat-label> to the control
      // the same way (issue #563).
      const fieldBudget = { spent: 0 };
      for (const m of matches(/<(FormControl|FormItem|Field\.Root|mat-form-field)(?=[\s/>])/, code)) {
        if (fieldBudget.spent > SCAN_BUDGET) break;
        const tagClose = budgetedTagEnd(code, m.index + m[0].length, fieldBudget);
        if (tagClose === -1 || code[tagClose - 1] === "/") continue;
        let depth = 1;
        let close = -1;
        for (const t of matches(new RegExp(`<(/?)${m[1].replace(".", "\\.")}(?=[\\s/>])`), code.slice(tagClose))) {
          if (fieldBudget.spent > SCAN_BUDGET) break;
          if (t[1]) {
            if (--depth === 0) { close = tagClose + t.index; break; }
          } else {
            const end = budgetedTagEnd(code, tagClose + t.index + t[0].length, fieldBudget);
            if (end !== -1 && code[end - 1] !== "/") depth++;
          }
        }
        fieldBudget.spent += (close === -1 ? code.length : close) - tagClose;
        if (close === -1) continue;
        const body = code.slice(tagClose, close);
        if (!/<(?:FormLabel|Field\.Label|mat-label)(?=[\s/>])/.test(body)) continue;
        const fields = [...matches(/<(?:input|textarea|Input|Textarea)(?=[\s/>])/, body)].filter((f) => /[\s:]placeholder\s*=/.test(body.slice(f.index, tagEnd(body, f.index + f[0].length))));
        if (fields.length === 1) wrapped.push([m.index, close]);
      }
      const hits = [];
      const budget = { spent: 0 };
      // Include Angular ARIA bindings (issue #638) and label props on UI components.
      const labelAttr = /(?:(?:v-bind:|:)?aria-label(?:ledby)?|\[attr\.aria-label(?:ledby)?\]|(label))\s*=/y;
      // shadcn/ui's <Input> and <Textarea> render a bare <input>/<textarea> (issue #495).
      for (const m of matches(/<(?:input|textarea|Input|Textarea)(?=[\s/>])/, code)) {
        if (budget.spent > SCAN_BUDGET) break;
        const end = budgetedTagEnd(code, m.index, budget);
        const tag = code.slice(m.index, end === -1 ? undefined : end);
        if (!/[\s:]placeholder\s*=/.test(tag)) continue;
        const component = /^<[IT]/.test(tag);
        let labelled = false;
        let previous = "";
        walkTag(tag, m[0].length, (i, quote) => {
          if (labelled || /\s/.test(tag[i])) return;
          const afterEquals = previous === "=";
          previous = tag[i];
          if (quote || afterEquals || !/\s/.test(tag[i - 1])) return;
          labelAttr.lastIndex = i;
          const attr = labelAttr.exec(tag);
          if (attr && (!attr[1] || component)) labelled = true;
        });
        if (labelled) continue;
        const type = /[\s:]type\s*=\s*(?:"([^"]*)"|'([^']*)'|\{\s*"([^"]*)"\s*\}|\{\s*'([^']*)'\s*\})/.exec(tag);
        const typeVal = (type?.[1] ?? type?.[2] ?? type?.[3] ?? type?.[4] ?? "").toLowerCase();
        // Hidden and submit inputs need no label; a search input with
        // aria-label is already exempt above.
        if (typeVal === "hidden" || typeVal === "submit") continue;
        if (/\{\s*\.\.\./.test(tag)) continue;
        const id = /[\s:]id\s*=\s*("[^"]+"|'[^']+'|\{[^{}]+\})/.exec(tag);
        if (id && labelledBy.has(attrValue(id[1]))) continue;
        if (wrapped.some(([start, close]) => m.index > start && m.index < close)) continue;
        hits.push(m.index);
      }
      return hits;
    },
  },
  {
    id: "zoom-disabled",
    family: "accessibility",
    severity: "noticeable",
    stacks: ["js", "web"],
    message: "Pinch zoom disabled in the viewport settings.",
    fix: "Remove maximum-scale and user-scalable from the viewport. If inputs zoom on focus in iOS, give them a 16px font size instead.",
    find({ code }) {
      // Viewport keys and values ignore case, and browsers read user-scalable=false as no (issue #514).
      const viewport = matches(/(?<![\w-])(?:user-scalable\s*=\s*(?:no|false|0(?!\d))|maximum-scale\s*=\s*1(?:\.0+)?(?![\d.e]))/i, code);
      const props = matches(/userScalable:\s*false|maximumScale:\s*1(?:\.0+)?(?![\d.])/, code);
      return [...viewport, ...props].map((m) => m.index).sort((a, b) => a - b);
    },
  },
  {
    id: "oops-error",
    family: "copy",
    severity: "noticeable",
    stacks: null,
    message: "\"Oops\" or \"Something went wrong\": no cause, no next step.",
    fix: "Say what failed in the product's words and what the user can do: retry, check the connection, contact support.",
    find({ code, stack }) {
      const hits = [];
      const edge = (i) => /[<>"`{}]/.test(code[i]) || (code[i] === "'" && !proseApostrophe(code, i));
      const answered = /\b(?:check(?:ing)?|contact|reach out|reload|refresh|restart|reconnect|(?:sign|log) (?:back in|in again)|go back|your (?:changes|work|data|draft|files?|progress) (?:is|are|was|were|has|have|will)|nothing (?:was|is|has been) lost|because|server|connection|offline|network|internet|timed out|expired|maintenance)\b/i;
      for (const m of matches(/\b(?:wh)?oops\b|something went wrong|\boh no\b|\buh[- ]?oh\b|\ban (?:unexpected |unknown )?error (?:has )?occurred\b/i, code)) {
        // Skip internal messages in log calls and error constructors.
        if (insideLogCall(code, m.index, stack)) continue;
        let start = m.index;
        while (start > 0 && m.index - start < 300 && !edge(start - 1)) start--;
        let end = m.index + m[0].length;
        while (end < code.length && end - m.index < 300 && !edge(end)) end++;
        if (answered.test(`${code.slice(start, m.index)} ${code.slice(m.index + m[0].length, end)}`)) continue;
        hits.push(m.index);
      }
      return hits;
    },
  },
  {
    id: "buzzword-copy",
    family: "copy",
    severity: "minor",
    stacks: null,
    message: "Marketing filler in the interface.",
    fix: "Say what the screen does in plain words, or delete the line.",
    find({ code }) {
      // game-changing and game-changers are as common as game-changer (#717). The plural needs
      // the hyphen or space, so the one-word "Gamechangers" stays a name.
      // unleash and elevate your are read in every form: unleashed, unleashing, elevating your (#785).
      const re = /unlock (?:your|the) (?:full )?potential|\bseamless(?:ly)?\b|\beffortless(?:ly)?\b|\bsupercharg(?:e|es|ed|ing)\b|all in one place|\bnext[- ]level\b|\belevat(?:e|es|ed|ing) your\b|\bgame(?:[- ]?chang(?:er|ing)|[- ]changers)\b|\brevolutioni[sz](?:e|es|ed|ing)\b|\bunleash(?:es|ed|ing)?\b|\bempower(?:s|ing)? you|\bstreamline your\b|\bcutting[- ]edge\b|\bharness the power\b|\bfast[- ]paced world\b|\bsay goodbye to\b|\ball[- ]in[- ]one\b|\bboost your productivity\b|\btransform the way you\b/i;
      const hits = [];
      for (const m of matches(re, code)) {
        // The line up to the match, at most 300 characters back.
        const back = code.slice(Math.max(0, m.index - 300), m.index);
        const before = back.slice(back.lastIndexOf("\n") + 1);
        const after = code.slice(m.index + m[0].length, m.index + m[0].length + 3);
        // A package name in a module string (`from "@unleash/..."`, `require("unleash-client")`, also
        // with the string on the next line), a name on an import line, or a name inside a multi-line
        // `import { ... }` clause is not copy.
        if (/\b(?:import|export)\b[^;"'`]*\bfrom\s*["'`][^"'`\n]*$/.test(back)) continue;
        if (/\b(?:import|require)\s*\(\s*["'`][^"'`\n]*$/.test(back)) continue;
        // a side-effect import: `import "unleash-client";`
        if (/(?:^|[\n;])\s*import\s+["'`][^"'`\n]*$/.test(back)) continue;
        if (/^\s*import\b[^"'`;]*$/.test(before)) continue;
        if (/(?:^|[\n;])\s*(?:import|export)\s+(?:type\s+)?(?:\w+\s*,\s*)?\{[^};`]*$/.test(code.slice(Math.max(0, m.index - 2000), m.index))) continue;
        // Nor is unleash used as code: `const unleash = ...`, `new Unleash(...)`,
        // `unleash.isEnabled(...)`, `{ unleash }`, `{ unleash: cfg }`.
        if (/^unleash(?:es|ed|ing)?$/i.test(m[0]) && /\b(?:const|let|var|new)\s+$/.test(before)) continue;
        if (/^all[- ]in[- ]one$/i.test(m[0]) && /^\s+(?:apps|tools|suites|platforms)\b/i.test(code.slice(m.index + m[0].length, m.index + m[0].length + 12))) continue;
        // An object key or destructured name needs a brace or a key colon, so `Dream, unleash, create.` is copy.
        if (/^unleash(?:es|ed|ing)?$/.test(m[0]) && (/^\.[A-Za-z_$]/.test(after) || (/\{[^{}]*$/.test(before) && /[{,]\s*$/.test(before) && /^\s*[:,}]/.test(after)))) continue;
        // A phrase without a space that sits inside a URL slug, a file path, a class
        // name, an i18n key or a CSS selector (`/images/seamless-bg.png`,
        // `.cutting-edge {`, `cutting-edge-banner`) is an identifier, not copy (#475,
        // #656). A leading `.` only makes it an identifier when a selector, a quoted
        // key or a declaration follows, and a dot after the phrase is an identifier only
        // before a lower-case name, so `Fast.Secure.Seamless.Simple.` stays copy.
        // Phrases with a space ("all in one", "say goodbye to") cannot sit inside an
        // identifier and are left alone.
        if (
          !/\s/.test(m[0]) &&
          (/[/\-_A-Za-z0-9]$/.test(before) ||
            /[_\d]|[a-z][A-Z]/.test(m[0]) ||
            (/\.$/.test(before) && (/^\s*(?:$|[{"'`)\]])/.test(after) || (/^[a-z]/.test(m[0]) && /^\s*[,:;]/.test(after)))) ||
            /^(?:[/\-_A-Za-z0-9]|\.[a-z_$0-9])/.test(after))
        ) continue;
        hits.push(m.index);
      }
      return hits;
    },
  },
  {
    id: "welcome-back",
    family: "copy",
    severity: "minor",
    stacks: null,
    message: "A greeting spending prime screen space.",
    fix: "Use that space for what a returning user came to do.",
    find({ code, file, stack }) {
      // Flag the greeting with or without "!": "Welcome back", "Welcome back,
      // Sarah", "Welcome back, {name}", "Welcome back!". Time-of-day greetings
      // ("Good morning", "Good afternoon", "Good evening", "Good ${timeOfDay}")
      // and "Welcome", "Hello", "Hi", "Hey" count too, but only with a name
      // after the comma, so a bare "Good morning" or "Hello world" stays quiet.
      // Without a comma, "Welcome", "Hello", "Hi" and "Hey" count only before
      // an interpolated name ("Hi {name}", "Hey ${name}", "Hello \(name)",
      // "Hi $name"), so "Hi there" and "Hi Sarah" stay quiet (#568). The
      // comma branch only accepts a name (one or two words, or a {expression},
      // ${expression}, Swift \(expression), Kotlin or Dart $name, or an
      // Android %1$s placeholder), so prose after the comma ("Welcome back, we have
      // updated the team page.") stays quiet. The greeting must start at a
      // word boundary, so "hi" inside "Sushi" or "Delhi" ("Sushi, Sam",
      // "Delhi, Sarah") stays quiet. The lookahead is the guard
      // against prose: the greeting must end at punctuation, a string/JSX
      // boundary (including a closing backtick), or the end of the line, so
      // "Welcome back to the team page" stays quiet. A trailing emoji
      // ("Hello, {name} 👋"), including a skin-tone modifier ("👋🏽"), is
      // allowed before that boundary.
      // The name may also be an ERB or EJS output tag.
      const hits = [];
      for (const m of matches(/\b(?:welcome back\s*(?:,\s*(?:\$?\{[^}\n]{0,200}\}|\\\((?:[^()\n]|\([^()\n]*\))*\)|\$[A-Za-z_]\w*|%(?:\d+\$)?[sd@]|<%[=-][^%\n]*%>|[A-Za-z][A-Za-z'’\-]*(?:\s+[A-Za-z][A-Za-z'’\-]*)?))?|(?:welcome|good (?:morning|afternoon|evening)|good \$\{\w+\}|hello|hi|hey)\s*,\s*(?:\$?\{[^}\n]{0,200}\}|\\\((?:[^()\n]|\([^()\n]*\))*\)|\$[A-Za-z_]\w*|%(?:\d+\$)?[sd@]|<%[=-][^%\n]*%>|[A-Za-z][A-Za-z'’\-]*(?:\s+[A-Za-z][A-Za-z'’\-]*)?)|(?:welcome|hello|hi|hey)\s+(?:\$?\{[^}\n]{0,200}\}|\\\((?:[^()\n]|\([^()\n]*\))*\)|\$[A-Za-z_]\w*|%(?:\d+\$)?[sd@]|<%[=-][^%\n]*%>))(?=(?:\s*[\p{Extended_Pictographic}\p{Emoji_Modifier}\uFE0F\u200D]+)?\s*(?:[!?.]|["'`}]|<|$))/iu, code)) {
        // "World", "there", "everyone" and "all" after the comma are not names,
        // and neither is a self-introduction ("Hi, I'm ...", "Hi, I am ...") (#474).
        const comma = m[0].indexOf(",");
        if (comma !== -1) {
          const after = m[0].slice(comma + 1).trim();
          if (/^I(?:['’]m| am)\b/i.test(after)) continue;
          const word = /^[A-Za-z][A-Za-z'’\-]*/.exec(after);
          if (word && ["world", "there", "everyone", "all"].includes(word[0].toLowerCase())) continue;
        }
        // In ERB, `<%-` is a trimmed control tag.
        if (m[0].includes("<%-") && !/\.ejs$/i.test(file)) continue;
        // A greeting inside a log call is not shown to a returning user (#474).
        if (insideLogCall(code, m.index, stack)) continue;
        hits.push(m.index);
      }
      return hits;
    },
  },
  {
    id: "vague-button",
    family: "copy",
    severity: "minor",
    stacks: null,
    message: "Button label that does not say what happens.",
    fix: "Use a verb and an object: \"Save address\", \"Send invoice\", \"Book table\".",
    find({ code }) {
      // headerLabel.text = "Submit" and Compose's Text(text = "Submit") are plain
      // text, so an assignment counts only on a button (issue #619).
      // A UIKit label set through a UIButton.Configuration counts too: the button's
      // `configuration?.title` and a variable declared from `UIButton.Configuration.<style>()`
      // in the same file (issue #846).
      const configVars = new Set([...code.matchAll(/\b(?:let|var)\s+(\w+)[^=\n]*=\s*UIButton\.Configuration\.\w+\s*\(/g)].map((c) => c[1]));
      const hits = [...matches(/(?:title|label|text)\s*[=:]\s*\{?\s*["'](?:Submit|Click here|Tap here)["']/i, code)]
        .filter((m) => {
          const before = code.slice(Math.max(0, m.index - 80), m.index);
          const receiver = /(\w+)\s*[?!]*\s*\.\s*$/.exec(before);
          if (receiver) {
            if (receiver[1] === "configuration") {
              const owner = /(\w+)\s*[?!]*\s*\.\s*configuration\s*[?!]*\s*\.\s*$/.exec(before);
              return !!owner && /(?:button|btn)$/i.test(owner[1]);
            }
            return /(?:button|btn)$/i.test(receiver[1]) || configVars.has(receiver[1]);
          }
          // title on an HTML element is a tooltip, not the label (issue #779)
          if (/^title\s*=/i.test(m[0]) && /\s$/.test(before) && /^<[a-z][a-z\d]*(?![\w.:-])/.test(ownerTag(code, m.index) ?? "")) return false;
          return !/\b(?:Text|Label)\s*\(\s*$/.test(before);
        })
        .map((m) => m.index);
      // Element text counts only inside a button or link, so a "Submit" page
      // heading or a <Text> outside a button stays quiet (issue #501), as the
      // native branches below already do.
      // The button tags are read once, front to back, with a stack of open elements
      // per tag name (issue #614). An opening tag counts from its ">", and a closing
      // tag ends the innermost open one of the same name, so a nested
      // <Pressable>...</Pressable> does not close the outer one. The text match starts
      // at a ">", which may end a closing tag, so that tag is read before the label.
      // This walk has its own budget, so unclosed tags here cannot stop the
      // <input> and native branches below.
      const tagBudget = { spent: 0 };
      const labels = [...matches(/>\s*(?:Submit|Click here|Tap here)\s*</i, code)];
      if (labels.length) {
        const buttonTag = /<(\/?)(a|button|Link|NavLink|RouterLink|router-link|Pressable|Touchable\w*|[A-Za-z][\w.:-]*?(?:button|btn))(?=[\s/>])/gi;
        const events = [];
        let readTo = code.length;
        for (const t of matches(buttonTag, code)) {
          if (tagBudget.spent > SCAN_BUDGET) {
            readTo = t.index;
            break;
          }
          const name = t[2].toLowerCase();
          if (t[1]) {
            events.push({ at: t.index + t[0].length, name, open: false });
            continue;
          }
          const close = budgetedTagEnd(code, t.index + t[0].length, tagBudget);
          if (close === -1 || code[close - 1] === "/") continue;
          // A <link> is never a button, but it still nests with a <Link>.
          events.push({ at: close, name, open: true, button: t[2] !== "link" });
        }
        events.sort((a, b) => a.at - b.at);
        const open = new Map();
        let openButtons = 0;
        let next = 0;
        for (const m of labels) {
          if (m.index >= readTo) break;
          for (; next < events.length && events[next].at <= m.index; next++) {
            const e = events[next];
            const stack = open.get(e.name) ?? open.set(e.name, []).get(e.name);
            if (e.open) {
              stack.push(e.button);
              if (e.button) openButtons++;
            } else if (stack.length && stack.pop()) {
              openButtons--;
            }
          }
          if (openButtons > 0) hits.push(m.index);
        }
      }
      // An <input type="submit|button"> carries its label in value=. The tag is read to
      // its real end, so `onClick={() => go()}` or `disabled={n > 0}` does not cut it, and
      // other attributes' quoted values (`title="type=submit"`) are left out.
      const budget = { spent: 0 };
      for (const m of matches(/<input\b/i, code)) {
        if (budget.spent > SCAN_BUDGET) break;
        const end = budgetedTagEnd(code, m.index + m[0].length, budget);
        const raw = code.slice(m.index, end === -1 ? undefined : end);
        // Quoted text is cut before the attributes are read, so a placeholder that says
        // "value" is not one, and a placeholder holding "{...props}" is not a spread.
        const bare = raw.replace(/"[^"]*"|'[^']*'/g, '""');
        const tag = raw
          .replace(/(?<![\w-])(?!type\b|value\b)[\w:@.-]+\s*=\s*(?:"[^"]*"|'[^']*')/gi, "");
        // A whole static type counts, not the first literal in an expression:
        // `type={"submit" === mode ? "submit" : "button"}` may render a blank button.
        const type = /(?<![\w-])type\s*=\s*(?:"(submit|button)"|'(submit|button)'|(submit|button)|\{\s*(?:"(submit|button)"|'(submit|button)'|`(submit|button)`)\s*\})(?![\w-])/i.exec(tag);
        const typeValue = type ? (type[1] ?? type[2] ?? type[3] ?? type[4] ?? type[5] ?? type[6]) : null;
        if (
          typeValue &&
          /(?<![\w-])value\s*=\s*(?:\{\s*(["'`])(?:Submit|Click here|Tap here)\1\s*\}|(["'])(?:Submit|Click here|Tap here)\2|Submit(?=\s|\/?$))/i.test(tag)
        ) {
          hits.push(m.index);
          continue;
        }
        // With no value at all, the browser draws its own "Submit" label, which is the
        // same vague button as value="Submit" (issue #709). A value that is written or
        // bound, Svelte's {value} shorthand, a spread or a v-bind object that may carry
        // one, and type="button" (drawn blank) are not this element's default label.
        const suppliesValue =
          /(?<![\w-])(?:\[(?:attr\.)?value\]|v-bind:value|:value|value|\{value\})(?=[\s=/>]|$)/i.test(bare) ||
          /(?<![\w-])v-bind(?=\s*=)/i.test(bare);
        if (typeValue && /^submit$/i.test(typeValue) && !suppliesValue && !/\{\s*\.\.\./.test(bare)) {
          hits.push(m.index);
        }
      }
      // Native buttons: the label only counts inside a button call, so a
      // bare Text("Submit") used as a heading or field label stays quiet.
      // Button("Submit") { save() } or Button { save() } label: { Text("Submit") } (Swift),
      // Button(onClick = {}) { Text("Submit") } (Compose trailing lambda), ElevatedButton(...,
      // child: Text("Submit")) (Flutter). Only the first argument or a
      // Text(...)/Label(...) label counts, so a vague string in the action code does not.
      const isVagueText = (s) => /^(?:submit|click here|tap here)$/i.test(s);
      const hasVagueLabel = (slice) => {
        const first = /^\(\s*["']([^"']+)["']/.exec(slice);
        if (first && isVagueText(first[1])) return true;
        for (const t of matches(/\b(?:Text|Label)\s*\(\s*(?:text\s*=\s*)?["']([^"']+)["']/, slice)) {
          if (isVagueText(t[1])) return true;
        }
        return false;
      };
      // CupertinoButton, FilledTonalButton and named constructors such as
      // ElevatedButton.icon are buttons too (#471).
      // Compose and Flutter extended floating action buttons carry text (issue #622).
      const nativeButton = /\b(?:(ExtendedFloatingActionButton|FloatingActionButton\.extended)|(?:ElevatedButton|TextButton|OutlinedButton|FilledTonalButton|FilledButton|CupertinoButton|Button)(?:\.\w+)?)\s*\(/;
      const flutterLabel = /\s*label\s*:\s*/y;
      const composeText = /\s*text\s*=\s*/y;
      for (const m of matches(nativeButton, code)) {
        if (budget.spent > SCAN_BUDGET) break;
        const open = m.index + m[0].length - 1;
        const argsEnd = closeOf(code, open);
        const lambda = /^\s*\{/.exec(code.slice(argsEnd));
        const end = lambda ? closeOf(code, argsEnd + lambda[0].length - 1) : argsEnd;
        budget.spent += end - m.index;
        if (m[1]) {
          const label = m[1] === "FloatingActionButton.extended"
            ? namedCallArgument(code, open + 1, argsEnd - 1, flutterLabel)
            : namedCallArgument(code, open + 1, argsEnd - 1, composeText) || code.slice(argsEnd, end);
          if (hasVagueLabel(label)) hits.push(m.index);
          continue;
        }
        const trailingLabel = /^\s*label\s*:\s*\{/.exec(code.slice(end));
        if (trailingLabel) {
          const labelOpen = end + trailingLabel[0].length - 1;
          const labelEnd = closeOf(code, labelOpen);
          if (hasVagueLabel(code.slice(labelOpen, labelEnd))) hits.push(m.index);
        } else if (hasVagueLabel(code.slice(open, end))) {
          hits.push(m.index);
        }
      }
      // SwiftUI multiple-trailing-closure form: Button { save() } label: { Text("Submit") }.
      for (const m of matches(/\bButton\s*\{/, code)) {
        if (budget.spent > SCAN_BUDGET) break;
        const actionOpen = m.index + m[0].length - 1;
        const actionEnd = closeOf(code, actionOpen);
        budget.spent += actionEnd - m.index;
        const trailingLabel = /^\s*label\s*:\s*\{/.exec(code.slice(actionEnd));
        if (!trailingLabel) continue;
        const labelOpen = actionEnd + trailingLabel[0].length - 1;
        const labelEnd = closeOf(code, labelOpen);
        if (hasVagueLabel(code.slice(labelOpen, labelEnd))) hits.push(m.index);
      }
      // UIKit (#567): button.setTitle("Submit", for: .normal) is only ever a
      // button title. As with Button("..."), only a whole vague string counts,
      // so "Submit order", NSLocalizedString(...) or a variable stays quiet.
      for (const m of matches(/\bsetTitle\s*\(\s*"([^"\\]*)"\s*,\s*for\s*:/, code)) {
        if (isVagueText(m[1])) hits.push(m.index);
      }
      // Repeated vague link labels (issue #407): a row of "Learn more" /
      // "Read more" links says nothing about where each one goes (WCAG 2.4.4,
      // Link Purpose). One on its own under a clear heading is fine, so the
      // whole family is counted per file and every occurrence is flagged only
      // when the family appears 2 or more times. A link whose
      // aria-label/aria-labelledby gives the real purpose, or whose label is
      // followed by visually hidden text (Learn more<span className="sr-only">
      // about sync</span>), does not count and is never flagged.
      const vagueLabels = [];
      // Link tags, closing tags and hidden-text classes are read once and followed
      // alongside the labels, so many labels in one link do not each re-read it
      // (issue #614).
      const linkTags = [...matches(/<(a|button|Link|NavLink|RouterLink|router-link)(?=[\s/>])/gi, code)];
      const closeTags = [...matches(/<\/(?:a|button|Link|NavLink|RouterLink|router-link)\b/i, code)];
      const fullCloseTags = [...matches(/<\/(?:a|button|Link|NavLink|RouterLink|router-link)\s*>/i, code)];
      const hiddenText = /(?:class|className)\s*=\s*(?:"[^"]*|'[^']*|\{[^}]*)?(?:sr-only|visually-hidden)/y;
      const hiddenOpen = /(?:class|className)\s*=\s*(["'{])?/y;
      const classAt = [...matches(/class/, code)].map((c) => c.index);
      let nextClass = 0;
      const linkBudget = { spent: 0 };
      let nextLink = 0;
      let enclosing = null;
      let enclosingEnd = null;
      let enclosingLabelled = false;
      let nextClose = 0;
      let lastClose = null;
      let nextFullClose = 0;
      let hiddenEnd = -1;
      let hiddenFrom = -1;
      for (const m of matches(/>\s*(Learn more|Read more|See more|Details|More)\s*</gi, code)) {
        if (linkBudget.spent > SCAN_BUDGET) break;
        // The nearest enclosing <a> or <button> opening tag: either the tag
        // whose closing ">" this match starts at, or an outer link/button
        // when the label sits in a nested element.
        for (; nextLink < linkTags.length && linkTags[nextLink].index + linkTags[nextLink][0].length <= m.index; nextLink++) {
          enclosing = linkTags[nextLink];
          enclosingEnd = null;
        }
        if (!enclosing) continue;
        if (enclosingEnd === null) {
          // Read once per tag, however many labels it holds.
          enclosingEnd = budgetedTagEnd(code, enclosing.index + enclosing[0].length, linkBudget);
          const tag = code.slice(enclosing.index, enclosingEnd === -1 ? undefined : enclosingEnd + 1);
          enclosingLabelled = /[\s:]aria-label\s*=|[\s:]aria-labelledby\s*=/.test(tag);
        }
        // A </a> or </button> between the tag and the label means it is
        // not the enclosing element after all.
        for (; nextClose < closeTags.length && closeTags[nextClose].index + closeTags[nextClose][0].length <= m.index; nextClose++) {
          lastClose = closeTags[nextClose];
        }
        if (enclosingEnd !== -1 && lastClose && lastClose.index >= enclosingEnd) continue;
        if (enclosingLabelled) continue;
        // Visually hidden text after the label gives the link its purpose.
        // Read up to the enclosing link/button's close tag, so hidden text in a
        // following sibling element does not exempt the link.
        const labelEnd = m.index + m[0].length - 1;
        while (nextFullClose < fullCloseTags.length && fullCloseTags[nextFullClose].index < labelEnd) nextFullClose++;
        if (nextFullClose === fullCloseTags.length) {
          if (/(?:class|className)\s*=\s*(?:"[^"]*|'[^']*|\{[^}]*)?(?:sr-only|visually-hidden)/.test(code.slice(labelEnd, labelEnd + 200))) continue;
        } else {
          // Every label before one close tag shares the same tail end, so find once
          // the last place hidden text starts before it. A label is exempt when
          // that place is after the label.
          const end = fullCloseTags[nextFullClose].index;
          if (end !== hiddenEnd) {
            hiddenEnd = end;
            hiddenFrom = -1;
            const text = code.slice(0, end);
            while (nextClass < classAt.length && classAt[nextClass] < labelEnd) nextClass++;
            for (let i = nextClass; i < classAt.length && classAt[i] < end; i++) {
              const x = classAt[i];
              // Charge what the match reads: up to the closing quote or brace.
              hiddenOpen.lastIndex = x;
              const open = hiddenOpen.exec(text);
              if (!open) continue;
              const stop = open[1] ? text.indexOf(open[1] === "{" ? "}" : open[1], hiddenOpen.lastIndex) : hiddenOpen.lastIndex;
              linkBudget.spent += (stop === -1 ? end : stop) - x + 1;
              if (linkBudget.spent > SCAN_BUDGET) break;
              hiddenText.lastIndex = x;
              if (hiddenText.test(text)) hiddenFrom = x;
            }
            if (linkBudget.spent > SCAN_BUDGET) break;
          }
          if (hiddenFrom >= labelEnd) continue;
        }
        vagueLabels.push(m.index);
      }
      if (vagueLabels.length >= 2) hits.push(...vagueLabels);
      return hits;
    },
  },
  {
    id: "invented-stat",
    family: "truthfulness",
    severity: "minor",
    stacks: ["swift", "kotlin", "dart", "js", "web", "xml"],
    message: "Hard-coded statistic in the interface.",
    fix: "Compute it from real data, or mark it as placeholder content. Stat tiles with invented numbers mislead users.",
    find({ code, stack }) {
      // A number with %, k, M or + shown as text: JSX text, Text("..."), or a
      // value/stat field in a data literal. Widths and other style values are not text.
      // Issue #641: allow currency prefixes ($, €, £, or escaped \$ in Kotlin/Dart).
      const stat = String.raw`(?:[$€£]|\\\$|[+↑↓])?\d{1,3}(?:[.,]\d{1,3})*\s*(?:%|[kKM]\+?|\+)`;
      // Issue #586: in Android XML only android:text is shown text; a >98%< match
      // would also read strings.xml values, and tools:text is preview-only.
      if (stack === "xml") {
        const xmlRe = new RegExp(String.raw`\bandroid:text\s*=\s*["']${stat}["']`, "g");
        return [...matches(xmlRe, code)].map((m) => m.index);
      }
      const re = new RegExp(
        String.raw`>\s*${stat}\s*<|\bText\(\s*(?:text\s*=\s*)?["']${stat}["']|\b(?:value|stat|metric|count|total|number|figure)\s*:\s*["']${stat}["']`,
        "g",
      );
      const hits = [];
      for (const m of matches(re, code)) {
        if (m[0][0] === ">") {
          const open = code.lastIndexOf("<", m.index);
          if (
            open !== -1 &&
            /^<\s*(?:option|button)(?=[\s/>])/i.test(code.slice(open, m.index + 1)) &&
            walkTag(code, open + 1) === m.index
          ) {
            continue;
          }
        }
        hits.push(m.index);
      }
      return hits;
    },
  },
];

// ---------- scanning ----------

function unknownRuleIds(ids) {
  const known = new Set(rules.map((r) => r.id));
  return ids.filter((id) => !known.has(id));
}

const MAX_FILE_CHARS = 1_000_000;
const stripBom = (text) => (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
const byCode = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// A path with its symlinks resolved, or the path as given when it does not
// exist. On macOS the temp folder is under /var, a symlink to /private/var, and
// process.cwd() gives the /private form, so paths are also compared resolved
// (issue #452).
function realPath(p) {
  try {
    return fs.realpathSync(p);
  } catch {
    return p;
  }
}

function relativeWithin(dir, file) {
  const rel = path.relative(dir, file);
  return rel === ".." || rel.startsWith(".." + path.sep) || path.isAbsolute(rel) ? null : rel;
}

function compileIgnorePath(entry, base) {
  const segments = entry.replace(/\\/g, "/").split("/").filter((s) => s && s !== ".");
  if (path.isAbsolute(entry) || segments.includes("..")) {
    const anchor = path.resolve(base, entry);
    return { anchor, realAnchor: realPath(anchor) };
  }
  if (!segments.length) return null;
  return { segments: segments.map((s) => (s === "**" ? s : /[*?]/.test(s) ? new RegExp(`^${s.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]*").replace(/\?/g, "[^/]")}$`) : s)) };
}

function segmentsMatch(pattern, segments, p, s) {
  if (p === pattern.length) return true;
  if (pattern[p] === "**") {
    for (let k = s; k <= segments.length; k++) if (segmentsMatch(pattern, segments, p + 1, k)) return true;
    return false;
  }
  if (s === segments.length) return false;
  const want = pattern[p];
  const ok = typeof want === "string" ? segments[s] === want : want.test(segments[s]);
  return ok && segmentsMatch(pattern, segments, p + 1, s + 1);
}

function ignoredPath(file, config, real = file) {
  const rel = relativeWithin(config.dir, file);
  const segments = (rel === null ? file : rel).split(/[\\/]/).filter(Boolean);
  return config.ignorePaths.some((p) => {
    if (p.anchor) return relativeWithin(p.anchor, file) !== null || relativeWithin(p.realAnchor, real) !== null;
    for (let i = 0; i < segments.length; i++) {
      if (segmentsMatch(p.segments, segments, 0, i)) return true;
    }
    return false;
  });
}

function loadConfig(root) {
  // The nearest project config above the scan target wins; the current
  // directory's config is the last fallback.
  const candidates = [];
  for (let dir = path.resolve(root); ; dir = path.dirname(dir)) {
    candidates.push(path.join(dir, ".unslop-anything", "config.json"), path.join(dir, ".unslopovich", "config.json"));
    if (path.dirname(dir) === dir) break;
  }
  candidates.push(path.join(process.cwd(), ".unslop-anything", "config.json"), path.join(process.cwd(), ".unslopovich", "config.json"));
  for (const file of candidates) {
    let source;
    try {
      source = fs.readFileSync(file, "utf8");
    } catch (err) {
      if (err.code === "ENOENT" || err.code === "ENOTDIR") continue;
      throw new Error(`Could not read config ${file}: ${err.message}`);
    }
    let raw;
    try {
      raw = JSON.parse(stripBom(source));
    } catch (err) {
      throw new Error(`Could not parse config ${file}: ${err.message}`);
    }
    if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
      throw new Error(`Config ${file}: expected a JSON object with ignoreRules and ignorePaths.`);
    }
    const ignoreRules = raw.ignoreRules == null ? [] : raw.ignoreRules;
    const ignorePaths = raw.ignorePaths == null ? [] : raw.ignorePaths;
    if (!Array.isArray(ignoreRules) || !ignoreRules.every((id) => typeof id === "string")) {
      throw new Error(`Config ${file}: ignoreRules must be a list of rule ids.`);
    }
    if (!Array.isArray(ignorePaths) || !ignorePaths.every((p) => typeof p === "string")) {
      throw new Error(`Config ${file}: ignorePaths must be a list of paths.`);
    }
    const unknown = unknownRuleIds(ignoreRules);
    if (unknown.length) {
      throw new Error(`Config ${file}: Unknown rule: ${unknown.join(", ")}. See --list-rules.`);
    }
    const dir = path.dirname(path.dirname(file));
    const compiled = ignorePaths.map((p) => compileIgnorePath(p, dir));
    const bad = compiled.indexOf(null);
    if (bad !== -1) {
      throw new Error(`Config ${file}: ignorePaths entry ${JSON.stringify(ignorePaths[bad])} does not name a path.`);
    }
    return { ignoreRules, ignorePaths: compiled, dir };
  }
  return { ignoreRules: [], ignorePaths: [], dir: process.cwd() };
}

// What the nearest package.json says the code ships to: "mobile", "universal"
// (mobile and web), "web", or "unknown". Some rules only apply to one of them.
function projectKind(dir, kindCache) {
  if (kindCache.has(dir)) return kindCache.get(dir);
  let kind = "unknown";
  let pkg = null;
  try {
    pkg = fs.readFileSync(path.join(dir, "package.json"), "utf8");
  } catch {
    // No package.json here.
  }
  if (pkg !== null) {
    const deps = (() => {
      try {
        const j = JSON.parse(stripBom(pkg));
        return Object.keys({ ...j.dependencies, ...j.devDependencies, ...j.peerDependencies });
      } catch {
        return [];
      }
    })();
    const has = (re) => deps.some((d) => re.test(d));
    // Match "expo" / "react-native" exactly or as a prefix with "-" (#565), so
    // exponential-backoff and export-to-csv don't make a website a phone app.
    const mobile = has(/^(?:react-native(?:-|$)|expo(?:-|$)|@capacitor\/|@ionic\/|nativescript|@nativescript\/)/);
    const universal = has(/^(?:react-native-web|@expo\/metro-runtime)$/);
    const web = has(/^(?:react-dom|next|vue|nuxt|svelte|@sveltejs\/kit|astro|@angular\/core|solid-js|@remix-run\/.+|vite|preact|gatsby)$/);
    kind = mobile ? (universal ? "universal" : "mobile") : web ? "web" : "unknown";
  }
  // A package.json that names no platform (a tooling or workspace package)
  // says nothing, so keep looking upward.
  if (kind === "unknown" && path.dirname(dir) !== dir) kind = projectKind(path.dirname(dir), kindCache);
  kindCache.set(dir, kind);
  return kind;
}

function walk(target, opts, out = [], unreadableDirs = []) {
  let stat;
  try {
    stat = fs.statSync(target);
  } catch {
    throw new Error(`Cannot read ${target}`);
  }
  if (stat.isFile()) {
    if (stackForFile(target)) out.push(target);
    return out;
  }
  let entries;
  try {
    entries = fs.readdirSync(target, { withFileTypes: true });
  } catch {
    unreadableDirs.push(target);
    return out;
  }
  for (const entry of entries) {
    const full = path.join(target, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name) || entry.name.startsWith(".")) continue;
      if (!opts.includeTests && TEST_DIR.test(entry.name)) continue;
      walk(full, opts, out, unreadableDirs);
    } else if (entry.isFile()) {
      if (!stackForFile(entry.name)) continue;
      if (!opts.includeTests && (TEST_FILE.test(entry.name) || TEST_FILE_NATIVE.test(entry.name))) continue;
      if (/\.(?:min|d)\.[cm]?[jt]s$/i.test(entry.name)) continue; // .d.mts, .min.cjs, .MIN.JS, ... too (issue #416)
      out.push(full);
    }
  }
  return out;
}

const IGNORE_DIRECTIVE_RE = /(?:unslop-anything|unslopovich)-ignore(?:\s+([A-Za-z](?:[\w-]*\w)?(?:(?:\s*,\s*|\s+)[A-Za-z](?:[\w-]*\w)?)*))?/;
// Template comment openers too (issue #502): {{--, {{!, {#, <%#.
// A line that is ONLY a comment: the comment must close on the line with
// only whitespace after it (CodeRabbit #537). Content after the closer
// (e.g. `{# ... #}<p>x</p>`) means the line is not a standalone comment
// line and must not silence the next line. `//`, `#` and `*` lines have no
// closer, so the rest of the line is comment by definition.
const OWN_COMMENT_ONLY_LINE_RE = /^\s*(?:\/\/.*|\/\*.*\*\/|\{\s*\/\*.*\*\/\s*\}|\{\{--.*--\}\}|\{\{!.*\}\}|\{#.*#\}|<%#.*%>|\*.*|<!--.*-->|#.*)\s*$/;
const OPENING_TAG_LINE_RE = /^\s*<([A-Za-z][\w:.-]*)(?=[\s/<>]|$)/;

// True when the text before a directive ends inside a template comment
// opened by `opener` and not yet closed by `closer` (CodeRabbit #537).
function insideTemplateComment(before, opener, closer) {
  const openAt = before.lastIndexOf(opener);
  return openAt !== -1 && !before.slice(openAt + opener.length).includes(closer);
}

function lineMatchesIgnoreDirective(lineText, ruleId) {
  if (!lineText) return false;
  const m = IGNORE_DIRECTIVE_RE.exec(lineText);
  if (!m) return false;
  if (m[1]) return m[1].split(/\s*,\s*|\s+/).includes(ruleId);
  const rest = lineText.slice(m.index + m[0].length);
  // A bare directive silences the line only when the comment closes right
  // after it (issue #502): --> and */ join --, : and end-of-line as closers.
  if (/^\s*(?:$|-->|\*\/|--?(?=\s|$)|:)/.test(rest)) return true;
  // Template closers (--}}, }}, #}, %>) only count when the directive sits
  // inside a matching template comment: a bare {{ }} expression is not a
  // comment, so its }} must not silence the line (CodeRabbit #537). The long
  // Handlebars comment {{!-- ... --}} needs its own check: an interpolation
  // example such as {{name}} inside it contains }} which would end the
  // short {{! test early, even though the comment is still open.
  const before = lineText.slice(0, m.index);
  if (/^\s*(?:--}}|}})/.test(rest) && (insideTemplateComment(before, "{{!", "}}") || insideTemplateComment(before, "{{!--", "--}}") || insideTemplateComment(before, "{{--", "--}}"))) return true;
  if (/^\s*#\}/.test(rest) && insideTemplateComment(before, "{#", "#}")) return true;
  if (/^\s*%>/.test(rest) && insideTemplateComment(before, "<%#", "%>")) return true;
  return false;
}

function skipTypeArguments(text, at) {
  if (text[at] !== "<") return at;
  let depth = 0;
  let quote = null;
  for (let i = at; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = null;
    } else if (c === "'" || c === '"' || c === "`") {
      quote = c;
    } else if (c === "=" && text[i + 1] === ">") {
      i++;
    } else if (c === "<") {
      depth++;
    } else if (c === ">") {
      if (--depth === 0) return i + 1;
    }
  }
  return -1;
}

// Record [start, end) offsets of opening tags whose immediately preceding
// line is a comment-only ignore directive, using `skipTypeArguments` and
// `tagEnd` so generic TSX components and arrow functions (`=>`) work and child
// text matches anchored at the closing `>` remain reportable.
function collectIgnoredTagRanges(code, lines, starts) {
  const ranges = [];
  for (let i = 1; i < lines.length; i++) {
    const commentLine = lines[i - 1];
    if (!OWN_COMMENT_ONLY_LINE_RE.test(commentLine) || !IGNORE_DIRECTIVE_RE.test(commentLine)) continue;
    const codeLine = code.slice(starts[i], starts[i] + lines[i].length);
    const tagMatch = OPENING_TAG_LINE_RE.exec(codeLine);
    if (!tagMatch) continue;
    const openIdx = starts[i] + tagMatch[0].indexOf("<");
    const afterName = starts[i] + tagMatch[0].length;
    const afterTypeArgs = skipTypeArguments(code, afterName);
    if (afterTypeArgs === -1 || (afterTypeArgs > afterName && !/^[\s/>]/.test(code.slice(afterTypeArgs)))) {
      continue;
    }
    const expressions = [];
    const closeIdx = tagEnd(code, afterTypeArgs, (open, close) => expressions.push([open, close]));
    if (closeIdx !== -1 && !hasUnexpectedOpenAngle(code, afterTypeArgs, closeIdx, expressions)) {
      ranges.push({ start: openIdx, end: closeIdx, commentLine });
    }
  }
  return ranges;
}

// A trailing comment silences its own line; a comment on a line of its own
// silences the next line, or an opening tag starting on the next line.
function ignoredByComment(lines, line, ruleId, index = -1, tagRanges = null) {
  if (lineMatchesIgnoreDirective(lines[line - 1], ruleId)) return true;
  const previous = lines[line - 2];
  if (OWN_COMMENT_ONLY_LINE_RE.test(previous || "") && lineMatchesIgnoreDirective(previous, ruleId)) {
    return true;
  }
  if (index >= 0 && tagRanges) {
    for (const range of tagRanges) {
      if (index >= range.start && index < range.end && lineMatchesIgnoreDirective(range.commentLine, ruleId)) {
        return true;
      }
    }
  }
  return false;
}

function clipSnippet(text) {
  const head = text.slice(0, 120);
  return text.length > 120 && /[\ud800-\udbff]$/.test(head) ? head.slice(0, -1) : head;
}

function scanSource(text, file, options = {}) {
  const stack = options.stack || stackForFile(file);
  if (!stack) return [];
  const code = blankComments(blankTemplateComments(text, file), stack);
  // Issue #752: a file that declares the android namespace is Android whatever its root tag, read with comments blanked.
  if (stack === "xml" && !/<(?:LinearLayout|ConstraintLayout|TextView|FrameLayout|RelativeLayout|MaterialCardView|CardView|manifest|application|shape|gradient|resources|androidx\.|android\.support\.|com\.google\.android\.material\.)/.test(text) && !/xmlns:android\s*=\s*["']http:\/\/schemas\.android\.com\/apk\/res\/android["']/.test(code)) return [];
  const starts = lineStarts(text);
  const lines = text.split("\n");
  const ignoreRules = new Set(options.ignoreRules || []);
  const kind = options.kind || "unknown";
  let tagRanges;
  const getTagRanges = () => {
    if (tagRanges === undefined) {
      tagRanges = IGNORE_DIRECTIVE_RE.test(text) ? collectIgnoredTagRanges(code, lines, starts) : null;
    }
    return tagRanges;
  };
  const findings = [];
  for (const rule of rules) {
    if (ignoreRules.has(rule.id)) continue;
    if (rule.stacks && !rule.stacks.includes(stack)) continue;
    if (rule.platforms && kind !== "unknown" && !rule.platforms.includes(kind)) continue;
    const seen = new Set();
    for (const index of rule.find({ code, stack, file })) {
      const line = lineAt(starts, index);
      if (seen.has(line) || ignoredByComment(lines, line, rule.id, index, getTagRanges())) continue;
      seen.add(line);
      findings.push({
        rule: rule.id,
        family: rule.family,
        severity: rule.severity,
        file,
        line,
        snippet: clipSnippet(lines[line - 1].trim()),
        message: rule.message,
        fix: rule.fix,
      });
    }
  }
  return findings;
}

function scan(targets, opts = {}) {
  const findings = [];
  const unreadable = [];
  const skipped = [];
  const kindCache = new Map();
  const counted = new Set();
  const reported = new Set();
  const cwd = process.cwd();
  const realCwd = realPath(cwd);
  // The path as given, unless it leaves the current folder only because one
  // side went through a symlink (issue #452).
  const display = (file, real) => (relativeWithin(cwd, file) ?? relativeWithin(realCwd, real) ?? path.relative(cwd, file)) || file;
  let filesScanned = 0;
  for (const target of targets) {
    const root = path.resolve(target);
    const realRoot = realPath(root);
    const resolved = (file) => realRoot + file.slice(root.length);
    let isDirectory;
    try {
      isDirectory = fs.statSync(root).isDirectory();
    } catch {
      throw new Error(`Cannot read ${target}`);
    }
    const config = loadConfig(isDirectory ? root : path.dirname(root));
    const ignoreRules = [...config.ignoreRules, ...(opts.ignoreRules || [])];
    const unreadableDirs = [];
    for (const file of walk(root, opts, [], unreadableDirs)) {
      const real = resolved(file);
      if (ignoredPath(file, config, real)) continue;
      const rel = display(file, real);
      let text;
      try {
        text = fs.readFileSync(file, "utf8");
      } catch {
        if (!unreadable.includes(rel)) unreadable.push(rel);
        continue;
      }
      if (text.length > MAX_FILE_CHARS) {
        if (!skipped.includes(rel)) skipped.push(rel);
        continue;
      }
      if (!counted.has(rel)) {
        counted.add(rel);
        filesScanned++;
      }
      const kind = opts.platform || projectKind(path.dirname(file), kindCache);
      for (const finding of scanSource(text, rel, { ignoreRules, kind })) {
        const key = JSON.stringify([finding.file, finding.rule, finding.line, finding.message]);
        if (reported.has(key)) continue;
        reported.add(key);
        findings.push(finding);
      }
    }
    for (const dir of unreadableDirs) {
      const rel = display(dir, resolved(dir));
      if (!unreadable.includes(rel)) unreadable.push(rel);
    }
  }
  findings.sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || byCode(a.file, b.file) || a.line - b.line);
  // A scan that read zero files is not a clean scan: a typo'd folder, an
  // Objective-C/Java-only folder, or the wrong subdirectory would otherwise
  // print a clean result and exit 0, reading as a pass in CI when nothing
  // was checked. Flag it the same way unreadable files make a scan incomplete.
  const where = targets.length ? targets.join(", ") : ".";
  const message = filesScanned === 0
    ? skipped.length
      ? `No source files under ${where} could be scanned: ${skippedText(skipped)}. The scan checked nothing.`
      : `No supported source files under ${where} (${[...Object.keys(STACK_BY_EXT), ...Object.keys(STACK_BY_SUFFIX)].join(", ")}). The scan checked nothing.`
    : undefined;
  return { version: VERSION, filesScanned, unreadable, skipped, findings, ...(message ? { message } : {}) };
}

function skippedText(skipped) {
  const limit = MAX_FILE_CHARS.toLocaleString("en-US");
  return skipped.length === 1
    ? `1 file over ${limit} characters was skipped (${skipped[0]})`
    : `${skipped.length} files over ${limit} characters were skipped (${skipped.join(", ")})`;
}

// ---------- output ----------

function formatText(result) {
  const { findings, filesScanned } = result;
  const out = [];
  if (findings.length === 0) {
    out.push(filesScanned === 0 && result.message
      ? result.message
      : `Dr. Unslopovich found nothing in ${filesScanned} files. Suspicious, but fine.`);
  } else {
    const count = (s) => findings.filter((f) => f.severity === s).length;
    const files = new Set(findings.map((f) => f.file)).size;
    const parts = ["critical", "noticeable", "minor"].filter((s) => count(s)).map((s) => `${count(s)} ${s}`);
    out.push(`${findings.length} findings in ${files} of ${filesScanned} files (${parts.join(", ")})`);
    const sorted = findings.slice().sort((a, b) => byCode(a.file, b.file) || a.line - b.line);
    const longestLine = new Map();
    for (const f of sorted) longestLine.set(f.file, Math.max(longestLine.get(f.file) || 0, String(f.line).length));
    let current = null;
    for (const f of sorted) {
      if (f.file !== current) {
        current = f.file;
        out.push("");
      }
      const where = `${f.file}:${f.line}`.padEnd(f.file.length + 1 + longestLine.get(f.file));
      out.push(`${where}  ${f.severity.padEnd(10)}  ${f.rule.padEnd(18)}  ${f.message}`);
    }
    out.push("", "Fixes: npx unslop-anything detect --list-rules");
  }
  if (result.skipped.length && filesScanned > 0) {
    const n = result.skipped.length;
    out.push(`Skipped ${n} ${n === 1 ? "file" : "files"} over ${MAX_FILE_CHARS.toLocaleString("en-US")} characters: ${result.skipped.join(", ")}`);
  }
  out.push("Static checks only. Nothing was run, profiled, or tapped. A clean scan is not a clean bill of health.");
  return out.join("\n");
}

function listRules() {
  // A rule with no stacks or platforms restriction applies everywhere;
  // --list-rules shows that as "all" instead of hiding the field.
  const show = (v) => (v ? v.join(", ") : "all");
  return rules
    .map((r) => `${r.id.padEnd(18)}  ${r.severity.padEnd(10)}  ${r.family.padEnd(15)}  ${r.message}\n${" ".repeat(20)}Fix: ${r.fix}\n${" ".repeat(20)}Stacks: ${show(r.stacks)} | Platforms: ${show(r.platforms)}`)
    .join("\n");
}

function listRulesJson() {
  return JSON.stringify(rules.map((r) => ({
    id: r.id,
    severity: r.severity,
    family: r.family,
    message: r.message,
    fix: r.fix,
    stacks: r.stacks ? [...r.stacks] : "all",
    platforms: r.platforms ? [...r.platforms] : "all",
  })), null, 2);
}

// SARIF 2.1.0 for GitHub code scanning (github/codeql-action/upload-sarif): one rule per detector
// rule and one result per finding. Plain JSON, so it needs no SDK. A relative path stays a relative
// URI (GitHub resolves it against the repository root), each segment percent-encoded so a space or
// a "#" in a folder name stays part of the path; an absolute path becomes a file: URL.
const SARIF_LEVEL = { critical: "error", noticeable: "warning", minor: "note" };

function sarifUri(file) {
  if (path.isAbsolute(file)) return require("url").pathToFileURL(file).href;
  return file.split(path.sep).map(encodeURIComponent).join("/");
}

function toSarif(result) {
  const index = new Map(rules.map((r, i) => [r.id, i]));
  const notifications = result.unreadable.map((file) => ({
    level: "error",
    message: { text: "Could not read this file. The scan is incomplete." },
    locations: [{ physicalLocation: { artifactLocation: { uri: sarifUri(file) } } }],
  }));
  if (result.filesScanned === 0 && !result.unreadable.length) {
    notifications.push({ level: "error", message: { text: result.message } });
  }
  const invocation = { executionSuccessful: !notifications.length };
  const skippedNotes = result.skipped.map((file) => ({
    level: "warning",
    message: { text: `Skipped: over ${MAX_FILE_CHARS.toLocaleString("en-US")} characters.` },
    locations: [{ physicalLocation: { artifactLocation: { uri: sarifUri(file) } } }],
  }));
  if (notifications.length || skippedNotes.length) invocation.toolExecutionNotifications = [...notifications, ...skippedNotes];
  return JSON.stringify({
    $schema: "https://json.schemastore.org/sarif-2.1.0.json",
    version: "2.1.0",
    runs: [{
      tool: {
        driver: {
          name: "unslop-anything",
          informationUri: "https://github.com/erkamyaman/unslop-anything",
          rules: rules.map((r) => ({
            id: r.id,
            shortDescription: { text: r.message },
            fullDescription: { text: `${r.message} ${r.fix}` },
            help: { text: r.fix },
            defaultConfiguration: { level: SARIF_LEVEL[r.severity] },
            properties: { family: r.family, severity: r.severity },
          })),
        },
      },
      invocations: [invocation],
      results: result.findings.map((f) => ({
        ruleId: f.rule,
        ruleIndex: index.get(f.rule),
        level: SARIF_LEVEL[f.severity],
        message: { text: f.message },
        locations: [{
          physicalLocation: {
            artifactLocation: { uri: sarifUri(f.file) },
            region: { startLine: f.line, snippet: { text: f.snippet } },
          },
        }],
      })),
    }],
  }, null, 2);
}

const USAGE = `Usage: unslop-anything detect [paths...] [--json | --sarif [file.sarif]] [--platform mobile|web|universal] [--fail-on critical|noticeable|minor] [--ignore rule,rule] [--include-tests] [--list-rules] [-v | --version]

Scans mobile and web source for generated-looking UI, website-in-a-phone patterns,
and accessibility and motion defaults. The platform comes from the nearest
package.json; --platform overrides it.
--sarif prints SARIF 2.1.0 for GitHub code scanning, or writes it to the .sarif or .json file named after it.
Exit code: 0 clean, 2 findings at or above --fail-on (default minor), 1 error.
Silence one line with a comment: unslop-anything-ignore <rule-id>
Project config: .unslop-anything/config.json  { "ignoreRules": [], "ignorePaths": [] }`;

function main(argv) {
  const args = argv.slice();
  if (args.includes("--help") || args.includes("-h")) {
    console.log(USAGE);
    return 0;
  }
  // -v is the short form of --version, as in the installer (issue #478), unless it is the value of an option.
  if (args.some((arg, i) => (arg === "--version" || arg === "-v") && !["--platform", "--fail-on", "--ignore"].includes(args[i - 1]))) {
    console.log(PACKAGE_VERSION);
    return 0;
  }
  if (args.includes("--list-rules")) {
    console.log(args.includes("--json") ? listRulesJson() : listRules());
    return 0;
  }
  const json = args.includes("--json");
  const sarif = args.includes("--sarif");
  let sarifFile = null;
  let sarifSeen = false;
  if (json && sarif) {
    console.error("Choose one of --json and --sarif.");
    return 1;
  }
  const includeTests = args.includes("--include-tests");
  let platform = null;
  let failOn = "minor";
  const ignoreRules = [];
  const targets = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--platform") {
      platform = args[++i];
      if (platform === undefined) {
        console.error("Missing value for --platform. Choose from mobile, web, universal.");
        return 1;
      }
      if (!["mobile", "web", "universal"].includes(platform)) {
        console.error(`Unknown platform: ${platform}. Choose from mobile, web, universal.`);
        return 1;
      }
    } else if (a === "--fail-on") {
      failOn = args[++i];
      if (failOn === undefined) {
        console.error("Missing value for --fail-on. Choose from critical, noticeable, minor.");
        return 1;
      }
      if (!Object.prototype.hasOwnProperty.call(SEVERITY_RANK, failOn)) {
        console.error(`Unknown severity: ${failOn}. Choose from critical, noticeable, minor.`);
        return 1;
      }
    } else if (a === "--ignore") {
      const value = args[i + 1];
      if (!value || value.startsWith("--")) {
        console.error(
          "Missing value for --ignore. Pass rule ids separated by commas; see --list-rules."
        );
        return 1;
      }
      i++;
      const ids = value.split(",").filter(Boolean);
      if (!ids.length) {
        console.error("Missing value for --ignore. Pass rule ids separated by commas; see --list-rules.");
        return 1;
      }
      ignoreRules.push(...ids);
    } else if (a === "--sarif") {
      // The value is a file only when it looks like one, so `--sarif src/` still scans src/.
      if (sarifSeen) {
        console.error("--sarif takes at most one file and can be given only once.");
        return 1;
      }
      sarifSeen = true;
      const value = args[i + 1];
      if (value && !value.startsWith("--") && /\.(sarif|json)$/i.test(value)) sarifFile = args[++i];
    } else if (!a.startsWith("-")) targets.push(a);
    else if (!["--json", "--include-tests"].includes(a)) {
      console.error(`Unknown option ${a}\n\n${USAGE}`);
      return 1;
    }
  }
  const unknown = unknownRuleIds(ignoreRules);
  if (unknown.length) {
    console.error(`Unknown rule: ${unknown.join(", ")}. See --list-rules.`);
    return 1;
  }
  let result;
  try {
    result = scan(targets.length ? targets : ["."], { includeTests, ignoreRules, platform });
  } catch (err) {
    console.error(err.message);
    return 1;
  }
  if (result.filesScanned === 0 && !json && !sarif && !result.unreadable.length) {
    console.error(result.message);
    return 1;
  }
  if (sarif) {
    const text = toSarif(result);
    if (sarifFile) {
      const temp = `${sarifFile}.${process.pid}.tmp`;
      try {
        fs.writeFileSync(temp, text + "\n");
        fs.renameSync(temp, sarifFile);
      } catch (err) {
        try {
          fs.rmSync(temp, { force: true });
        } catch {}
        console.error(`Could not write ${sarifFile}: ${err.message.split(temp).join(sarifFile)}`);
        return 1;
      }
    } else console.log(text);
  } else console.log(json ? JSON.stringify(result, null, 2) : formatText(result));
  if (result.unreadable.length) {
    console.error(`Could not read ${result.unreadable.length} file(s): ${result.unreadable.join(", ")}. The scan is incomplete.`);
    return 1;
  }
  if (result.filesScanned === 0) {
    console.error(result.message);
    return 1;
  }
  // Findings below --fail-on are still printed; only findings at or above
  // the threshold fail the scan. SEVERITY_RANK orders critical (0) above
  // noticeable (1) above minor (2), so a finding fails when its rank is
  // at most the threshold's rank. Default minor keeps today's behavior.
  const failing = result.findings.some((f) => SEVERITY_RANK[f.severity] <= SEVERITY_RANK[failOn]);
  return failing ? 2 : 0;
}

module.exports = { rules, scan, scanSource, blankComments, isSlopHue, main, STACK_BY_EXT };

if (require.main === module) process.exitCode = main(process.argv.slice(2));
