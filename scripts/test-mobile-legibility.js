#!/usr/bin/env node
"use strict";
/**
 * test-mobile-legibility.js — on-screen words and pictures a PHONE can read (2026-12-05, operator: "cep telefonunda
 * izlersen bazı resimler ve yazılar ufak kalıyor, okunmuyor").
 *
 * Measured on foundation's devices scaled to 390 px (audit/mobile-legibility): 13–24 px step / callout / chip text,
 * 150 px step pictures, dark ink on a dark card (a light scene mood under the book's dark palette). The ten device specs
 * in scripts/fixtures/foundation-phone-devices.json are foundation's own (published, read-only copy); each is server-
 * rendered (react-dom/server, remotion stubbed — no Chromium) and must carry no font under 26 px. Plus: the tier function,
 * the palette polarity, the source lint (no bare small fontSize in the phone-checked devices) and the merge report.
 */
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const esbuild = require(path.join(ROOT, "node_modules", "esbuild"));
const COMP = "src/engines/antidote/components";
const FX = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "foundation-phone-devices.json"), "utf8"));
const PHONE_DEVICES = [
  // the original 14
  "AnnotatedScene", "CutoutStage", "MechanismChain", "UpClose", "EditorialSpread", "ChapterInterstitial", "ComicStrip", "ComparisonGrid", "layoutGrammar", "HookPoster", "VisualEquation", "TimelineScrub", "KineticManifesto", "BeforeAfterWipe",
  // Melies 1B: the remaining 17 10x devices (31 in all) ...
  "AnalyticsFunnel", "BalanceScale", "BarRace", "BookBlueprint", "CohortGrid", "CrumpleToss", "DataMatrix", "DecisionTree", "ExplodedView", "GravityPile", "LiveInterface", "QuoteDialogue", "RealAnchorCard", "SpatialJourney", "StackReveal", "StatSlam", "VennMerge",
  // ... + the chrome and boards that carry words (Backdrop, Diagram, FormBoard, FormTrack, RelationshipStage, ChapterCard, RetentionHUD)
  "ChapterCard", "RetentionHUD", "Backdrop", "Diagram", "FormBoard", "FormTrack", "RelationshipStage",
];
const MIN = 26;

const results = [];
function test(name, fn) {
  try { fn(); results.push(true); console.log(`  PASS  ${name}`); }
  catch (e) { results.push(false); console.log(`  FAIL  ${name}\n        ${e && e.stack ? e.stack.split("\n").slice(0, 4).join("\n        ") : e}`); }
}

const bundles = new Map();
function load(stdinCode, key) {
  let code = bundles.get(key);
  if (!code) {
    code = esbuild.buildSync({ stdin: { contents: stdinCode, resolveDir: path.join(ROOT, COMP), loader: "tsx" }, bundle: true, write: false, platform: "node", format: "cjs", jsx: "automatic", external: ["react", "react-dom", "remotion"], logLevel: "silent" }).outputFiles[0].text;
    bundles.set(key, code);
  }
  return code;
}
function run(code, frame) {
  const React = require(require.resolve("react", { paths: [ROOT] }));
  const E = (x) => (typeof x === "number" ? x : (t) => t);
  const base = {
    useCurrentFrame: () => frame, useVideoConfig: () => ({ fps: 30, width: 1920, height: 1080, durationInFrames: 900 }),
    interpolate: (v, i, o) => { const t = Math.max(0, Math.min(1, (v - i[0]) / ((i[i.length - 1] - i[0]) || 1))); return o[0] + (o[o.length - 1] - o[0]) * t; },
    spring: () => 1, random: () => 0.5, Easing: new Proxy({}, { get: () => E }),
    Img: (p) => React.createElement("img", { src: p.src, style: p.style }), staticFile: (x) => x,
    AbsoluteFill: (p) => React.createElement("div", { style: p.style }, p.children),
  };
  const stub = new Proxy(base, { get: (t, k) => (k in t ? t[k] : () => null) });
  const mod = { exports: {} };
  new Function("module", "exports", "require", code)(mod, mod.exports, (id) => (id === "remotion" ? stub : require(require.resolve(id, { paths: [ROOT] }))));
  return mod.exports;
}
function ssr(file, props, ad) {
  const code = load(`import React from "react"; import { renderToStaticMarkup } from "react-dom/server";
import { ${file} as C } from "./${file}"; import { ArtDirectionProvider } from "./artDirection";
export const go = (props, ad) => renderToStaticMarkup(React.createElement(ArtDirectionProvider, { value: ad }, React.createElement(C, props)));`, file);
  return run(code, props.localFrame).go(props, ad);
}
const fonts = (html) => [...html.matchAll(/font-size:(\d+(?:\.\d+)?)px/g)].map((m) => Number(m[1]));
const svgFonts = (html) => [...html.matchAll(/font-size="(\d+(?:\.\d+)?)"/g)].map((m) => Number(m[1]));

console.log("\nAntidote — phone legibility (foundation's 10 device specs, SSR)\n");

test("fs(): every tier lifted to phone size, hierarchy kept, big sizes untouched", () => {
  const L = run(load(`export * from "../legibility";`, "legibility"), 0);
  assert.strictEqual(L.fs(13), 26); assert.strictEqual(L.fs(17), 32); assert.strictEqual(L.fs(24), 36); assert.strictEqual(L.fs(30), 40);
  assert.strictEqual(L.fs(40), 44); assert.strictEqual(L.fs(56), 56); assert.strictEqual(L.fs(78), 78);
  let prev = 0; for (let px = 8; px <= 90; px++) { const v = L.fs(px); assert.ok(v >= prev && v >= px, `monotonic at ${px}`); prev = v; }
});

test("palette: a light scene mood under a dark book palette keeps LIGHT ink (foundation: dark text on a dark card)", () => {
  const A = run(load(`export { resolveArtPalette, hexLuminance } from "./artDirection";`, "artDirection"), 0);
  const p = A.resolveArtPalette(FX.artDirection, "monoclePrint");
  assert.ok(A.hexLuminance(p.bg) < 0.2, "the drawn bg is the book's dark bg");
  assert.ok(A.hexLuminance(p.ink) > 0.6, `ink ${p.ink} must be light on ${p.bg}`);
  assert.ok(A.hexLuminance(p.muted) > 0.45, `muted ${p.muted} must be light on ${p.bg}`);
  // a light book palette under a light mood still gets dark ink (the old guard)
  const q = A.resolveArtPalette({ palette: { bg: "#F5F1E8", ink: "#FFFFFF" } }, "monoclePrint");
  assert.ok(A.hexLuminance(q.ink) < 0.45, `ink ${q.ink} on a light bg`);
  // no override at all: unchanged base mood
  const r = A.resolveArtPalette(null, "slateDenim");
  assert.strictEqual(r.ink, "#F8FAFC");
});

for (const [id, sc] of Object.entries(FX.scenes)) {
  test(`${id} ${sc.device}: no word under ${MIN} px`, () => {
    const file = sc.device[0].toUpperCase() + sc.device.slice(1);
    const frame = Math.round((sc.durationFrames || 300) * 0.65);
    const html = ssr(file, { spec: JSON.parse(JSON.stringify(sc.spec)), localFrame: frame, stageMood: sc.stageMood }, FX.artDirection);
    const all = [...fonts(html), ...svgFonts(html)];
    if (!all.length) return; // a picture-only moment (chapterInterstitial's bridge at 65 %)
    assert.ok(Math.min(...all) >= MIN, `smallest font ${Math.min(...all)} px: ${all.filter((v) => v < MIN).join(", ")}`);
  });
}

test("mechanismChain: step pictures ≥ 250 px tall, steps fill the width", () => {
  const sc = FX.scenes["scene-20"];
  const html = ssr("MechanismChain", { spec: sc.spec, localFrame: 200, stageMood: sc.stageMood }, FX.artDirection);
  const h = [...html.matchAll(/data-step-image="true" style="height:(\d+)px/g)].map((m) => Number(m[1]));
  assert.ok(h.length && Math.min(...h) >= 250, `step pictures ${h}`);
  assert.ok(/max-width:1760px/.test(html));
});

test("comicStrip: never more columns than panels", () => {
  const html = ssr("ComicStrip", { spec: { layout: "triptych", panels: [{ caption: "Off the island", image: "a.png" }, { caption: "At the kings' table", image: "b.png" }] }, localFrame: 200 }, FX.artDirection);
  assert.ok(/grid-template-columns:repeat\(2, 1fr\)/.test(html), "2 panels → 2 columns");
});

test("source lint: no bare fontSize literal under 46 px in the phone-checked devices (use fs())", () => {
  const bad = [];
  for (const f of PHONE_DEVICES) {
    const src = fs.readFileSync(path.join(ROOT, COMP, `${f}.tsx`), "utf8");
    src.split("\n").forEach((l, n) => { for (const m of l.matchAll(/fontSize(?:: |=\{)(\d+)\b/g)) if (Number(m[1]) < 46) bad.push(`${f}.tsx:${n + 1} fontSize ${m[1]}`); });
  }
  assert.deepStrictEqual(bad, []);
});

test("merge report: small people / objects / long chains come back to the author (report only)", () => {
  const PL = require("./lib/phone-legibility");
  const beats = [
    { i: 0, cutoutStage: { actors: [{ id: "seldon", height: 280 }, { id: "chen", height: 640 }], props: [{ id: "box", width: 110 }, { id: "map", width: 300 }] } },
    { i: 1, mechanismChain: { steps: [1, 2, 3, 4, 5] } },
    { i: 2, cutoutStage: { actors: [{ id: "a", height: 520 }], props: [{ width: 280 }] } },
  ];
  const r = PL.phoneReport(beats);
  assert.deepStrictEqual(r.map((f) => `${f.beat}:${f.where}`), ["0:cutoutStage.actors.seldon", "0:cutoutStage.props.box", "1:mechanismChain.steps"]);
  assert.strictEqual(beats[0].cutoutStage.actors[0].height, 280, "never resized");
});

test("rules text tells authors the phone sizes and the causal devices", () => {
  const CR = require("./lib/cinema-rules");
  const t = CR.cinemaRulesBlock({ book: { engineProfile: {} }, illustrated: true, heroMoments: [] });
  assert.ok(/watched on a phone/.test(t) && /≥ 400 px tall/.test(t) && /WHY or HOW/.test(t));
});

const failed = results.filter((r) => !r).length;
if (failed) { console.log(`\n${failed} of ${results.length} phone-legibility tests FAILED.`); process.exit(1); }
console.log(`\nAll ${results.length} phone-legibility tests passed.`);
