#!/usr/bin/env node
"use strict";
/**
 * test-antidote-card-legibility.js — Phase 4 "card legibility" for the Antidote 10x card devices.
 *
 * Measured on the published american-psycho (audit/p4-cinema-proof/sheets/r1-3.png): explodedView, comparisonGrid
 * (fullBleedSplit + borderless) and visualEquation (borderless) rendered 100–156 px icons and 18–31 px text in a dark
 * void — 1.4–10 % active pixels; on a phone they read as empty slides. The five real card specs below are server-
 * rendered (react-dom/server, remotion stubbed) and must now carry: body ≥ 28 px, secondary ≥ 24, headings ≥ 46,
 * chips ≥ 20; a picture box ≥ 35 % of its card / column area; every readable box inside the cinemaWide band (≥ 92)
 * and above the v1 mute-test crop (≤ 795). No local render, no Chromium.
 */
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const esbuild = require(path.join(ROOT, "node_modules", "esbuild"));
const COMP = "src/engines/antidote/components";

// american-psycho (published config, scenes 16 / 73 / 87 / 120 / 142) — verbatim 10x card specs
const AP_CARDS = { "scene-16": { "device": "comparisonGrid", "spec": { "title": "Van Patten's own card", "layout": "fullBleedSplit", "columns": [ { "heading": "Bateman", "tag": "Bone", "icon": "business-card", "bullets": [ "Silian Rail" ], "customSvg": { "viewBox": "0 0 520 520", "paths": [ { "d": "M10 410 H510 V432 H10 Z M10 432 H510 V448 H10 Z", "fill": "#5A4E46" }, { "d": "M78 168 H428 V368 H78 Z", "fill": "#8A7F76" }, { "d": "M68 156 H418 V356 H68 Z", "fill": "#EFE6D2", "stroke": "ink", "strokeWidth": 4 }, { "d": "M84 172 H402 V340 H84 Z", "fill": "none", "stroke": "ink", "strokeWidth": 2 }, { "d": "M112 218 H322 V240 H112 Z", "fill": "ink" }, { "d": "M112 268 H282 V275 H112 Z", "fill": "ink" }, { "d": "M112 292 H252 V299 H112 Z", "fill": "ink" }, { "d": "M512 150 H392 Q362 150 362 172 Q362 194 392 194 H512 Z", "fill": "#C9B8A6", "stroke": "ink", "strokeWidth": 3 }, { "d": "M372 158 Q366 172 372 186 H396 Q402 172 396 158 Z", "fill": "#EFE6D2", "stroke": "ink", "strokeWidth": 2 }, { "d": "M512 340 H402 Q376 340 376 360 Q376 380 402 380 H512 Z", "fill": "#C9B8A6", "stroke": "ink", "strokeWidth": 3 } ] } }, { "heading": "Van Patten", "tag": "Eggshell", "icon": "business-card", "bullets": [ "Slapped right next to it" ], "highlight": "Eggshell", "tone": "accent", "customSvg": { "viewBox": "0 0 520 520", "paths": [ { "d": "M10 410 H510 V432 H10 Z M10 432 H510 V448 H10 Z", "fill": "#5A4E46" }, { "d": "M78 168 H428 V368 H78 Z", "fill": "#8A7F76" }, { "d": "M68 156 H418 V356 H68 Z", "fill": "#EFE6D2", "stroke": "ink", "strokeWidth": 4 }, { "d": "M84 172 H402 V340 H84 Z", "fill": "none", "stroke": "ink", "strokeWidth": 2 }, { "d": "M112 218 H322 V240 H112 Z", "fill": "ink" }, { "d": "M112 268 H282 V275 H112 Z", "fill": "ink" }, { "d": "M112 292 H252 V299 H112 Z", "fill": "ink" }, { "d": "M512 150 H392 Q362 150 362 172 Q362 194 392 194 H512 Z", "fill": "#C9B8A6", "stroke": "ink", "strokeWidth": 3 }, { "d": "M372 158 Q366 172 372 186 H396 Q402 172 396 158 Z", "fill": "#EFE6D2", "stroke": "ink", "strokeWidth": 2 }, { "d": "M512 340 H402 Q376 340 376 360 Q376 380 402 380 H512 Z", "fill": "#C9B8A6", "stroke": "ink", "strokeWidth": 3 } ] } } ] } }, "scene-73": { "device": "explodedView", "spec": { "title": "Plates of armor", "layers": [ { "label": "Clinique moisturizer", "tone": "neutral", "at": 10 }, { "label": "Mousse shaving cream", "tone": "neutral", "at": 125 }, { "label": "Badger hairbrush", "tone": "accent", "at": 240 } ], "callout": "Strapped on layer by layer", "expandAt": 149 } }, "scene-87": { "device": "visualEquation", "spec": { "title": "A man at the bar", "layout": "borderless", "operator": "versus", "nodeShape": "filmStrip", "nodes": [ { "label": "Glen plaid suit", "tone": "neutral", "customSvg": { "viewBox": "0 0 520 520", "title": "glen plaid suit jacket", "paths": [ { "d": "M190 110 L260 160 L330 110 L420 150 L405 450 L115 450 L100 150 Z", "fill": "surface", "stroke": "ink", "strokeWidth": 8 }, { "d": "M260 160 L215 290 L260 450 M260 160 L305 290 L260 450", "stroke": "ink", "strokeWidth": 6 }, { "d": "M110 220 H410 M108 290 H412 M106 360 H414 M170 130 V450 M350 130 V450", "stroke": "muted", "strokeWidth": 4, "opacity": 0.8 }, { "d": "M120 245 H405 M118 325 H408 M195 125 V450 M325 125 V450", "stroke": "accent", "strokeWidth": 2, "opacity": 0.7 } ] } }, { "label": "Checkered shirt", "tone": "accent", "customSvg": { "viewBox": "0 0 520 520", "title": "checkered shirt", "paths": [ { "d": "M200 100 L260 145 L320 100 L410 150 L385 215 L350 200 L350 450 L170 450 L170 200 L135 215 L110 150 Z", "fill": "surface", "stroke": "ink", "strokeWidth": 8 }, { "d": "M200 100 L230 170 L260 145 L290 170 L320 100", "stroke": "ink", "strokeWidth": 6 }, { "d": "M170 230 h45 v45 h-45 Z M260 230 h45 v45 h-45 Z M215 275 h45 v45 h-45 Z M305 275 h45 v45 h-45 Z M170 320 h45 v45 h-45 Z M260 320 h45 v45 h-45 Z M215 365 h45 v45 h-45 Z M305 365 h45 v45 h-45 Z", "fill": "accent", "opacity": 0.55 } ] } } ] } }, "scene-120": { "device": "comparisonGrid", "spec": { "title": "Mistaken for Halberstam", "layout": "borderless", "columns": [ { "heading": "Patrick Bateman", "icon": "business-card", "tone": "neutral", "customSvg": { "viewBox": "0 0 520 520", "paths": [ { "d": "M10 410 H510 V432 H10 Z M10 432 H510 V448 H10 Z", "fill": "#5A4E46" }, { "d": "M78 168 H428 V368 H78 Z", "fill": "#8A7F76" }, { "d": "M68 156 H418 V356 H68 Z", "fill": "#EFE6D2", "stroke": "ink", "strokeWidth": 4 }, { "d": "M84 172 H402 V340 H84 Z", "fill": "none", "stroke": "ink", "strokeWidth": 2 }, { "d": "M112 218 H322 V240 H112 Z", "fill": "ink" }, { "d": "M112 268 H282 V275 H112 Z", "fill": "ink" }, { "d": "M112 292 H252 V299 H112 Z", "fill": "ink" }, { "d": "M512 150 H392 Q362 150 362 172 Q362 194 392 194 H512 Z", "fill": "#C9B8A6", "stroke": "ink", "strokeWidth": 3 }, { "d": "M372 158 Q366 172 372 186 H396 Q402 172 396 158 Z", "fill": "#EFE6D2", "stroke": "ink", "strokeWidth": 2 }, { "d": "M512 340 H402 Q376 340 376 360 Q376 380 402 380 H512 Z", "fill": "#C9B8A6", "stroke": "ink", "strokeWidth": 3 } ] } }, { "heading": "Marcus Halberstam", "icon": "business-card", "highlight": "Constantly mistaken", "tone": "danger", "customSvg": { "viewBox": "0 0 520 520", "paths": [ { "d": "M10 410 H510 V432 H10 Z M10 432 H510 V448 H10 Z", "fill": "#5A4E46" }, { "d": "M78 168 H428 V368 H78 Z", "fill": "#8A7F76" }, { "d": "M68 156 H418 V356 H68 Z", "fill": "#EFE6D2", "stroke": "ink", "strokeWidth": 4 }, { "d": "M84 172 H402 V340 H84 Z", "fill": "none", "stroke": "ink", "strokeWidth": 2 }, { "d": "M112 218 H322 V240 H112 Z", "fill": "ink" }, { "d": "M112 268 H282 V275 H112 Z", "fill": "ink" }, { "d": "M112 292 H252 V299 H112 Z", "fill": "ink" }, { "d": "M512 150 H392 Q362 150 362 172 Q362 194 392 194 H512 Z", "fill": "#C9B8A6", "stroke": "ink", "strokeWidth": 3 }, { "d": "M372 158 Q366 172 372 186 H396 Q402 172 396 158 Z", "fill": "#EFE6D2", "stroke": "ink", "strokeWidth": 2 }, { "d": "M512 340 H402 Q376 340 376 360 Q376 380 402 380 H512 Z", "fill": "#C9B8A6", "stroke": "ink", "strokeWidth": 3 } ] } } ] } }, "scene-142": { "device": "comparisonGrid", "spec": { "layout": "fullBleedSplit", "title": "Specific questions, generic platitudes", "columns": [ { "heading": "Kimball's questions", "tag": "Specific", "icon": "notes", "bullets": [], "tone": "neutral" }, { "heading": "Bateman's answers", "tag": "Generic platitudes", "icon": "mask", "bullets": [ "Owen led an orderly life" ], "highlight": "orderly life", "tone": "danger" } ] } } };
// american-psycho meta.artDirection
const AP_AD = { stylePack: "editorialNoir", mood: "crimsonNight", polarity: "dark", typography: "condensed", annotationStyle: "spotlightMask", nodeShape: "filmStrip", layoutGrammar: "cinemaWide", transitionFamily: "cinema", captionAlign: "center", captionStyle: "editorialBar", surfaceFinish: "studioClean", castMode: "illustrated", captions: "minimal", hud: "off", motionDoctrine: true };

const results = [];
function test(name, fn) {
  try {
    fn();
    results.push({ name, ok: true });
    console.log(`  PASS  ${name}`);
  } catch (e) {
    results.push({ name, ok: false });
    console.log(`  FAIL  ${name}\n        ${e && e.stack ? e.stack.split("\n").slice(0, 4).join("\n        ") : e}`);
  }
}

/** Server-render a 10x device with a tiny `remotion` stand-in (same pattern as test-antidote-phase3-fixes.js ssrDevice). */
const bundles = new Map();
function ssrDevice(file, exportName, props, ad = null) {
  const React = require(require.resolve("react", { paths: [ROOT] }));
  const E = (x) => (typeof x === "number" ? x : (t) => t);
  const base = {
    useCurrentFrame: () => props.localFrame ?? 120,
    useVideoConfig: () => ({ fps: 30, width: 1920, height: 1080, durationInFrames: 600 }),
    interpolate: (v, i, o) => { const t = Math.max(0, Math.min(1, (v - i[0]) / ((i[i.length - 1] - i[0]) || 1))); return o[0] + (o[o.length - 1] - o[0]) * t; },
    spring: () => 1,
    random: () => 0.5,
    Easing: new Proxy({}, { get: () => E }),
    Img: (p) => React.createElement("img", { src: p.src }),
    staticFile: (x) => x,
    AbsoluteFill: (p) => React.createElement("div", null, p.children),
  };
  const remotionStub = new Proxy(base, { get: (t, k) => (k in t ? t[k] : () => null) });
  const key = `${file}:${exportName}`;
  let code = bundles.get(key);
  if (!code) {
    const res = esbuild.buildSync({
      stdin: {
        contents: `import React from "react"; import { renderToStaticMarkup } from "react-dom/server";
import { ${exportName} as C } from "./${file}"; import { ArtDirectionProvider } from "./artDirection";
export const run = (props, ad) => renderToStaticMarkup(React.createElement(ArtDirectionProvider, { value: ad }, React.createElement(C, props)));`,
        resolveDir: path.join(ROOT, COMP), loader: "tsx",
      },
      bundle: true, write: false, platform: "node", format: "cjs", jsx: "automatic",
      external: ["react", "react-dom", "remotion"], logLevel: "silent",
    });
    code = res.outputFiles[0].text;
    bundles.set(key, code);
  }
  const mod = { exports: {} };
  new Function("module", "exports", "require", code)(mod, mod.exports, (id) => (id === "remotion" ? remotionStub : require(require.resolve(id, { paths: [ROOT] }))));
  return mod.exports.run(props, ad);
}

const esc = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#x27;");
/** font sizes of every element whose own text is `text` (nearest font-size declared before it) */
function fontsOf(html, text) {
  const out = [];
  const needle = ">" + esc(text) + "<";
  let at = html.indexOf(needle);
  while (at >= 0) {
    const fs_ = html.lastIndexOf("font-size:", at);
    if (fs_ >= 0) out.push(Number(html.slice(fs_ + 10).match(/^(\d+(?:\.\d+)?)px/)[1]));
    at = html.indexOf(needle, at + 1);
  }
  assert.ok(out.length > 0, `text "${text}" rendered`);
  return out;
}
const fontOf = (html, text) => Math.max(...fontsOf(html, text));
const allFonts = (html) => [...html.matchAll(/font-size:(\d+(?:\.\d+)?)px/g)].map((m) => Number(m[1]));
const slots = (html) => [...html.matchAll(/data-slot-size="(\d+)"/g)].map((m) => Number(m[1]));
const boxes = (html) => [...html.matchAll(/data-visual-box="(\d+)x(\d+)"/g)].map((m) => ({ w: Number(m[1]), h: Number(m[2]) }));
const card = (id) => ({ localFrame: 200, spec: JSON.parse(JSON.stringify(AP_CARDS[id].spec)) });

console.log("\nAntidote 10x Phase 4 — card legibility (american-psycho 5 card specs, SSR)\n");

test("helpers: CARD_TYPE minimums and the readable bands (cinemaWide / centered)", () => {
  const res = esbuild.buildSync({ entryPoints: [path.join(ROOT, COMP, "InlineVisualSlot.tsx")], bundle: true, write: false, platform: "node", format: "cjs", external: ["react", "react/jsx-runtime", "remotion"], jsx: "automatic", logLevel: "silent" });
  const mod = { exports: {} };
  const React = require(require.resolve("react", { paths: [ROOT] }));
  new Function("module", "exports", "require", res.outputFiles[0].text)(mod, mod.exports, (id) => (id === "remotion" ? new Proxy({}, { get: () => () => null }) : id === "react" ? React : require(require.resolve(id, { paths: [ROOT] }))));
  const { CARD_TYPE, fullFrameSafeBand, grammarSafeBand } = mod.exports;
  assert.ok(CARD_TYPE.heading >= 46 && CARD_TYPE.body >= 28 && CARD_TYPE.bodyMin >= 28 && CARD_TYPE.secondary >= 24 && CARD_TYPE.chip >= 20);
  assert.deepStrictEqual(fullFrameSafeBand(AP_AD), { top: 92, bottom: 795 });
  assert.deepStrictEqual(fullFrameSafeBand({}), { top: 56, bottom: 795 });
  for (const ad of [AP_AD, {}, { layoutGrammar: "editorialLeft" }, { layoutGrammar: "filmFrame", captions: "minimal" }, { layoutGrammar: "swissPoster" }]) {
    for (const hasHeader of [true, false]) {
      const b = grammarSafeBand(ad, hasHeader);
      assert.ok(b.top >= (ad.layoutGrammar === "cinemaWide" ? 92 : 56) && b.bottom <= 795 && b.height === b.bottom - b.top, JSON.stringify({ ad, b }));
    }
  }
  const cw = grammarSafeBand(AP_AD, true);
  assert.strictEqual(cw.top, 120);
  assert.strictEqual(cw.bottom, 795, "cinemaWide content box (to y 884) is cut at the v1 crop");
  assert.ok(502 + cw.dy - cw.height / 2 >= cw.top - 1 && 502 + cw.dy + cw.height / 2 <= 795, "the shift centres a band-tall block inside [top, 795]");
});

test("scene-16 comparisonGrid fullBleedSplit (Van Patten's own card): 60 px headings, 30 px bullets, picture panel >= 35 % of the half", () => {
  const html = ssrDevice("ComparisonGrid", "ComparisonGrid", card("scene-16"), AP_AD);
  assert.ok(fontOf(html, "Van Patten's own card") >= 46, "title >= 46");
  assert.ok(/position:absolute;top:92px;left:50%/.test(html), "title pill under the cinemaWide band (top 92)");
  assert.ok(fontOf(html, "Bateman") >= 46 && fontOf(html, "Van Patten") >= 46, "column headings >= 46");
  assert.ok(fontOf(html, "• Silian Rail") >= 28 && fontOf(html, "• Slapped right next to it") >= 28, "bullets >= 28");
  assert.ok(Math.min(...fontsOf(html, "Eggshell")) >= 20 && Math.max(...fontsOf(html, "Eggshell")) >= 28, "tag chip >= 20, highlight >= 28");
  assert.ok(Math.min(...allFonts(html)) >= 20, `no text under 20 px (${Math.min(...allFonts(html))})`);
  const bx = boxes(html);
  assert.strictEqual(bx.length, 2, "both halves carry a picture panel");
  const halfArea = 832 * (795 - (92 + 96));
  for (const b of bx) assert.ok(b.w * b.h >= 0.35 * halfArea, `panel ${b.w}x${b.h} >= 35 % of the half's readable area`);
  assert.ok(Math.min(...slots(html)) >= 280, `business-card drawing >= 280 px (was 140): ${slots(html)}`);
  assert.ok(/bottom:285px/.test(html), "text column ends at y 795 (above the v1 crop)");
});

test("scene-73 explodedView (Plates of armor): 46 px layer labels, 30 px callout, block inside [120, 795]", () => {
  const html = ssrDevice("ExplodedView", "ExplodedView", card("scene-73"), AP_AD);
  for (const l of ["Clinique moisturizer", "Mousse shaving cream", "Badger hairbrush"]) assert.ok(fontOf(html, l) >= 46, `${l} >= 46 (was 30)`);
  assert.ok(fontOf(html, "Strapped on layer by layer") >= 28, "callout >= 28 (was 22)");
  assert.ok(fontOf(html, "1") >= 24, "layer badge number >= 24 (was 20)");
  const [b] = boxes(html);
  assert.ok(b.w >= 1500 && b.h >= 560, `diagram ${b.w}x${b.h} fills the band (was 1200x640 floating in 764)`);
  const band = html.match(/data-safe-band="(\d+)-(\d+)"/);
  const dy = Number(html.match(/data-safe-band="\d+-\d+" style="[^"]*translateY\((-?\d+)px\)/)[1]);
  const blockH = b.h + 18 + 66;
  const center = 120 + 764 / 2 + dy; // GrammarStage cinemaWide content box: top 120, height 764
  assert.ok(center - blockH / 2 >= 92 && center + blockH / 2 <= 795.5, `block ${center - blockH / 2}..${center + blockH / 2} inside the band ${band[1]}-${band[2]}`);
  assert.ok(Math.min(...allFonts(html)) >= 20, "no text under 20 px");
});

test("scene-87 visualEquation borderless filmStrip (A man at the bar): picture boxes >= 560x400, labels 44 px", () => {
  const html = ssrDevice("VisualEquation", "VisualEquation", card("scene-87"), AP_AD);
  assert.ok(fontOf(html, "A man at the bar") >= 46, "title >= 46");
  assert.ok(fontOf(html, "Glen plaid suit") >= 40 && fontOf(html, "Checkered shirt") >= 40, "node labels >= 40 (was 31)");
  assert.ok(fontOf(html, "VS") >= 40, "VS operator >= 40 (was 34)");
  assert.ok(fontOf(html, "01") >= 20, "step chip >= 20");
  const bx = boxes(html);
  assert.strictEqual(bx.length, 2);
  for (const b of bx) assert.ok(b.w >= 560 && b.h >= 400, `film-strip box ${b.w}x${b.h} (was 280x185)`);
  const rowH = 795 - 100 - 96; // band 92+8 .. 795 minus the title
  const nodeArea = ((1920 - 144 - 150) / 2) * rowH;
  for (const b of bx) assert.ok(b.w * b.h >= 0.35 * nodeArea, "picture >= 35 % of the node's area");
  assert.ok(Math.min(...slots(html)) >= 340, `drawings >= 340 px (was 156): ${slots(html)}`);
  assert.ok(/padding:100px 72px 285px 72px/.test(html), "row lives in [100, 795]");
});

test("scene-120 comparisonGrid borderless (Mistaken for Halberstam): 46 px headings, 400 px picture slots", () => {
  const html = ssrDevice("ComparisonGrid", "ComparisonGrid", card("scene-120"), AP_AD);
  assert.ok(fontOf(html, "Mistaken for Halberstam") >= 46);
  assert.ok(fontOf(html, "Patrick Bateman") >= 46 && fontOf(html, "Marcus Halberstam") >= 46, "headings >= 46 (was 38)");
  assert.ok(fontOf(html, "Constantly mistaken") >= 28, "highlight >= 28 (was 26)");
  const bx = boxes(html);
  assert.strictEqual(bx.length, 2);
  const colArea = ((1680 - 36) / 2) * (795 - 100 - 90);
  for (const b of bx) assert.ok(b.h >= 360 && b.w * b.h >= 0.45 * colArea, `picture box ${b.w}x${b.h} (was 176 tall) >= 45 % of the column`);
  assert.ok(Math.min(...slots(html)) >= 340, `business-card drawing >= 340 px (was 140): ${slots(html)}`);
  assert.ok(/padding:100px 96px 285px/.test(html), "grid lives in [100, 795]");
  assert.ok(Math.min(...allFonts(html)) >= 20);
});

test("scene-142 comparisonGrid fullBleedSplit, stock icons (Specific questions, generic platitudes)", () => {
  const html = ssrDevice("ComparisonGrid", "ComparisonGrid", card("scene-142"), AP_AD);
  assert.ok(fontOf(html, "Specific questions, generic platitudes") >= 46, "title >= 46 (was 30)");
  assert.ok(fontOf(html, "Kimball's questions") >= 46 && fontOf(html, "Bateman's answers") >= 46);
  assert.ok(fontOf(html, "• Owen led an orderly life") >= 28, "bullet >= 28 (was 27)");
  assert.ok(fontOf(html, "orderly life") >= 28, "highlight >= 28 (was 20)");
  assert.ok(fontOf(html, "Specific") >= 20 && fontOf(html, "Generic platitudes") >= 20, "tag chips >= 20");
  const s = slots(html);
  assert.strictEqual(s.length, 2, "notes + mask motifs render");
  assert.ok(Math.min(...s) >= 280, `stock motifs >= 280 px (was 140): ${s}`);
  const halfArea = 832 * (795 - (92 + 96));
  for (const b of boxes(html)) assert.ok(b.w * b.h >= 0.35 * halfArea);
});

test("the other card devices: >= 20 px everywhere, body >= 24, enlarged slots (cinemaWide)", () => {
  const svg = AP_CARDS["scene-16"].spec.columns[0].customSvg;
  const baw = ssrDevice("BeforeAfterWipe", "BeforeAfterWipe", { localFrame: 200, spec: { direction: "horizontal", before: { label: "BEFORE", headline: "Dorsia at eight", customSvg: svg, points: ["No reservation"] }, after: { label: "AFTER", headline: "Pastels instead", icon: "mask" } } }, AP_AD);
  assert.ok(Math.min(...allFonts(baw)) >= 20 && fontOf(baw, "No reservation") >= 28 && fontOf(baw, "Dorsia at eight") >= 46);
  assert.ok(Math.min(...slots(baw)) >= 200, `BeforeAfterWipe slots ${slots(baw)} (was 132)`);
  const ev = ssrDevice("EvidenceBoard", "EvidenceBoard", { localFrame: 200, spec: { subject: "The business cards", setup: "Four bankers compare their cards at the office.", finding: "Bateman sweats", findingHighlight: "Silian Rail", lessonHeadline: "Status is a font", lessonDetail: "He measures himself by paper.", customSvg: svg } }, AP_AD);
  assert.ok(Math.min(...allFonts(ev)) >= 20 && fontOf(ev, "The business cards") >= 32 && fontOf(ev, "Bateman sweats") >= 28 && fontOf(ev, "Silian Rail") >= 24 && fontOf(ev, "He measures himself by paper.") >= 28);
  assert.ok(Math.min(...slots(ev)) >= 136, `EvidenceBoard slot ${slots(ev)} (was 140 in 170)`);
  const tl = ssrDevice("TimelineScrub", "TimelineScrub", { localFrame: 400, spec: { events: [{ time: "7:00", title: "Wake up", detail: "Ice pack", icon: "notes", at: 0 }, { time: "8:00", title: "Office", at: 30 }, { time: "9:00", title: "Dorsia", at: 60 }], callout: "Every day the same" } }, AP_AD);
  assert.ok(Math.min(...allFonts(tl)) >= 20 && fontOf(tl, "Wake up") >= 28 && fontOf(tl, "Ice pack") >= 24 && fontOf(tl, "Every day the same") >= 28);
  assert.ok(Math.min(...slots(tl)) >= 72, `TimelineScrub icon ${slots(tl)} (was 52)`);
  const dm = ssrDevice("DataMatrix", "DataMatrix", { localFrame: 200, spec: { variant: "quadrant2x2", quadrants: [{ label: "Seen", sublabel: "by the maitre d'" }, { label: "Unseen" }], callout: "Nobody looks" } }, AP_AD);
  assert.ok(Math.min(...allFonts(dm)) >= 20 && fontOf(dm, "Seen") >= 46 && fontOf(dm, "by the maitre d'") >= 28 && fontOf(dm, "Nobody looks") >= 28);
  const bs = ssrDevice("BalanceScale", "BalanceScale", { localFrame: 200, spec: { leftLabel: "Mask", rightLabel: "Man", leftWeights: [{ label: "Suits", sublabel: "Valentino" }], rightWeights: [{ label: "Rage" }], verdict: "The mask wins" } }, AP_AD);
  assert.ok(Math.min(...allFonts(bs)) >= 20 && fontOf(bs, "Suits") >= 28 && fontOf(bs, "Valentino") >= 24 && fontOf(bs, "The mask wins") >= 28);
  for (const variant of ["burners", "strata"]) {
    const sr = ssrDevice("StackReveal", "StackReveal", { localFrame: 200, spec: { variant, items: [{ label: "Work", detail: "P&P" }, { label: "Body" }], callout: "All burners on" } }, AP_AD);
    assert.ok(Math.min(...allFonts(sr)) >= 20 && fontOf(sr, "Work") >= 40 && fontOf(sr, "P&P") >= 24 && fontOf(sr, "All burners on") >= 28, `StackReveal ${variant}`);
  }
});

test("raw render JSON: optional arrays are guarded (no zod defaults at render time)", () => {
  const files = ["ComparisonGrid", "ExplodedView", "VisualEquation", "BeforeAfterWipe", "EvidenceBoard", "TimelineScrub", "DataMatrix", "BalanceScale", "StackReveal", "InlineVisualSlot"];
  const bad = /(?:spec\.(?:columns|layers|nodes|events|items|leftWeights|rightWeights|quadrants|curves|schedule)|\b(?:col|side|day|ev)\.(?:bullets|points|blocks))\.(?:slice|map|length|filter|some|forEach)\b/;
  for (const f of files) {
    const src = fs.readFileSync(path.join(ROOT, COMP, `${f}.tsx`), "utf8");
    const hit = src.split("\n").find((l) => bad.test(l));
    assert.ok(!hit, `${f}: unguarded optional array -> ${hit && hit.trim()}`);
  }
  // render with the arrays missing altogether
  ssrDevice("ComparisonGrid", "ComparisonGrid", { localFrame: 120, spec: { title: "x", layout: "borderless", columns: [{ heading: "A" }, { heading: "B", icon: "mask" }] } }, AP_AD);
  ssrDevice("ExplodedView", "ExplodedView", { localFrame: 120, spec: { title: "x" } }, AP_AD);
  ssrDevice("VisualEquation", "VisualEquation", { localFrame: 120, spec: { title: "x" } }, AP_AD);
  ssrDevice("TimelineScrub", "TimelineScrub", { localFrame: 120, spec: { title: "x" } }, AP_AD);
  ssrDevice("StackReveal", "StackReveal", { localFrame: 120, spec: { variant: "strata" } }, AP_AD);
  ssrDevice("BalanceScale", "BalanceScale", { localFrame: 120, spec: { leftLabel: "L", rightLabel: "R" } }, AP_AD);
  ssrDevice("BeforeAfterWipe", "BeforeAfterWipe", { localFrame: 120, spec: { before: { label: "a", headline: "b" }, after: { label: "c", headline: "d" } } }, AP_AD);
  ssrDevice("DataMatrix", "DataMatrix", { localFrame: 120, spec: { variant: "dualCurve" } }, AP_AD);
});

test("other grammars keep the cards inside the frame (centered / editorialLeft / filmFrame)", () => {
  for (const ad of [{}, { layoutGrammar: "editorialLeft" }, { layoutGrammar: "filmFrame", captions: "minimal" }]) {
    for (const id of Object.keys(AP_CARDS)) {
      const { device, spec } = AP_CARDS[id];
      const file = device[0].toUpperCase() + device.slice(1);
      const html = ssrDevice(file, file, { localFrame: 200, spec: JSON.parse(JSON.stringify(spec)) }, ad);
      assert.ok(Math.min(...allFonts(html)) >= 20, `${id} under ${JSON.stringify(ad)}`);
      for (const b of boxes(html)) assert.ok(b.w <= 1728 && b.h <= 675, `${id} box ${b.w}x${b.h} fits`);
    }
  }
});

const failed = results.filter((r) => !r.ok).length;
if (failed) {
  console.log(`\n${failed} of ${results.length} card-legibility tests FAILED.`);
  process.exit(1);
}
console.log(`\nAll ${results.length} Antidote 10x card-legibility tests passed.`);
