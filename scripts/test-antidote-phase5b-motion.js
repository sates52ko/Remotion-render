#!/usr/bin/env node
/**
 * test-antidote-phase5b-motion.js — Phase 5b motion (camera tour, in-scene cuts, atmosphere, anamorphic frame, motion
 * pacing). Pure node + esbuild SSR (seconds). The two-sided transitions have their own test-antidote-phase5b-transitions.js.
 */
"use strict";
const fs = require("fs");
const path = require("path");
const assert = require("assert");
const ROOT = path.resolve(__dirname, "..");
const esbuild = require(require.resolve("esbuild", { paths: [ROOT] }));

let passed = 0, failed = 0;
const tests = [];
const test = (n, f) => tests.push([n, f]);

function bundle(file, entryCode) {
  const res = esbuild.buildSync({ stdin: { contents: entryCode, resolveDir: path.join(ROOT, "src/engines/antidote/components"), loader: "tsx" }, bundle: true, write: false, platform: "node", format: "cjs", jsx: "automatic", external: ["react", "react-dom", "remotion", "@remotion/*"], logLevel: "silent" });
  void file; return res.outputFiles[0].text;
}
function load(code, frame = 0) {
  const React = require(require.resolve("react", { paths: [ROOT] }));
  const E = (x) => (typeof x === "number" ? x : (t) => t);
  const base = { useCurrentFrame: () => frame, useVideoConfig: () => ({ fps: 30, width: 1920, height: 1080 }), staticFile: (x) => x, Img: (p) => React.createElement("img", { src: p.src, style: p.style }), AbsoluteFill: (p) => React.createElement("div", null, p.children),
    interpolate: (v, i, o) => { const t = Math.max(0, Math.min(1, (v - i[0]) / ((i[i.length - 1] - i[0]) || 1))); return o[0] + (o[o.length - 1] - o[0]) * t; }, spring: () => 1, Easing: new Proxy({}, { get: () => E }) };
  const stub = new Proxy(base, { get: (t, k) => (k in t ? t[k] : () => null) });
  const mod = { exports: {} };
  new Function("module", "exports", "require", code)(mod, mod.exports, (id) => (id === "remotion" ? stub : id.startsWith("@remotion/") ? { loadFont: () => ({}) } : require(require.resolve(id, { paths: [ROOT] }))));
  return mod.exports;
}
const ssr = (file, name, props, ad, frame = 0, light = null) => load(bundle(file, `import React from "react"; import { renderToStaticMarkup } from "react-dom/server"; import { ${name} as C } from "./${file}"; import { ArtDirectionProvider } from "./artDirection"; import { SceneLightContext } from "./CinemaLight";
export const run = (p, ad, light) => renderToStaticMarkup(React.createElement(ArtDirectionProvider, { value: ad }, React.createElement(SceneLightContext.Provider, { value: light || { lighting: null, shotScale: null } }, React.createElement(C, p))));`), frame).run(props, ad, light);
const fn = (file, names) => load(bundle(file, `export { ${names} } from "./${file}";`));

test("1. camera tour: wide → each spotlight on its word → breathe out; off without DNA unless asked; world covers frame", () => {
  const { cameraTourAt } = fn("AnnotatedScene", "cameraTourAt");
  const spec = { spotlights: [{ cx: 600, cy: 500, at: 40 }, { cx: 1400, cy: 600, at: 120 }] };
  assert.strictEqual(cameraTourAt(spec, 60, { dna: false, fullBleed: true }), null, "no DNA, no cameraTour: the still frame");
  assert.strictEqual(cameraTourAt({ ...spec, cameraTour: false }, 60, { dna: true, fullBleed: true }), null, "cameraTour:false turns it off");
  assert.strictEqual(cameraTourAt(spec, 60, { dna: true, fullBleed: false }), null, "editorialPrint framing: no tour");
  const at = (f) => cameraTourAt(spec, f, { dna: true, fullBleed: true });
  assert.strictEqual(at(0).k, 1, "starts wide");
  const s1 = at(60), s2 = at(140), end = at(260);
  assert.ok(s1.k > 1.4 && Math.abs(s1.cx - 600) < 40, `on stop 1 after its word (${JSON.stringify(s1)})`);
  assert.ok(s2.cx > 1100, `on stop 2 (${JSON.stringify(s2)})`);
  assert.ok(end.k < 1.1, "breathes back out after the last stop");
  for (const f of [0, 30, 45, 60, 110, 125, 140, 250]) { const c = at(f); assert.ok(c.cx - 960 / c.k >= -0.5 && c.cx + 960 / c.k <= 1920.5 && c.cy - 540 / c.k >= -0.5 && c.cy + 540 / c.k <= 1080.5, `frame ${f}: the picture covers the frame`); }
  const html = ssr("AnnotatedScene", "AnnotatedScene", { localFrame: 60, spec: { image: "x.png", spotlights: [{ cx: 600, cy: 500, at: 40, label: "BONE" }], traces: [], stickers: [] } }, { dnaMedium: "swissRiso" }, 60);
  assert.ok(/data-camera-tour="on"/.test(html) && /scale\(1\.\d+\)/.test(html) && html.includes("BONE"));
});

test("2. CutoutStage cameraBeats: a hard cut to another shot / focus at its frame; no beats = Phase 4 single shot", () => {
  const spec = { backdrop: { image: "b.png" }, props: [], actors: [{ id: "a", image: "a.png", x: 600, y: 650 }, { id: "b", image: "b.png", x: 1320, y: 650 }], cameraBeats: [{ at: 0, shot: "wide" }, { at: 100, shot: "closeUp", focus: "a" }, { at: 200, shot: "overShoulder", focus: "b" }] };
  const shotAt = (f) => (ssr("CutoutStage", "CutoutStage", { localFrame: f, spec }, null, f).match(/data-cinema-world="(\w+)"/) || [])[1];
  assert.strictEqual(shotAt(50), "wide"); assert.strictEqual(shotAt(150), "closeUp"); assert.strictEqual(shotAt(250), "overShoulder");
  const none = ssr("CutoutStage", "CutoutStage", { localFrame: 150, spec: { ...spec, cameraBeats: undefined, shotScale: "medium" } }, null, 150);
  assert.ok(/data-cinema-world="medium"/.test(none));
});

test("3. atmosphere: deterministic, one-way motion, nothing for none", () => {
  const a = ssr("AtmosphereOverlay", "AtmosphereOverlay", { kind: "rain", localFrame: 40 }, null), b = ssr("AtmosphereOverlay", "AtmosphereOverlay", { kind: "rain", localFrame: 40 }, null);
  assert.strictEqual(a, b, "same frame, same picture");
  assert.notStrictEqual(a, ssr("AtmosphereOverlay", "AtmosphereOverlay", { kind: "rain", localFrame: 41 }, null), "it moves");
  for (const k of ["snow", "dust", "fog", "embers"]) assert.ok(new RegExp(`data-atmosphere="${k}"`).test(ssr("AtmosphereOverlay", "AtmosphereOverlay", { kind: k, localFrame: 10 }, null)), k);
  assert.strictEqual(ssr("AtmosphereOverlay", "AtmosphereOverlay", { kind: "none", localFrame: 10 }, null), "");
  const src = fs.readFileSync(path.join(ROOT, "src/engines/antidote/components/AtmosphereOverlay.tsx"), "utf8");
  assert.ok(!/Math\.(sin|cos|random)/.test(src), "no oscillation, no randomness");
});

test("4. anamorphic 2.39 frame: matte drawn; readable zone, header, content box and device tops move under it", () => {
  const L = fn("layoutGrammar", "resolveStageLayout, safeReadTop, frameTopInset, ANAMORPHIC_MATTE");
  assert.strictEqual(L.ANAMORPHIC_MATTE, 138);
  assert.strictEqual(L.safeReadTop("cinemaWide", "anamorphic239"), 156); assert.strictEqual(L.safeReadTop("cinemaWide"), 92, "unchanged without the frame");
  for (const g of ["centered", "cinemaWide", "editorialLeft", "magazineMasthead", "swissPoster"]) {
    const base = L.resolveStageLayout({ layoutGrammar: g }), an = L.resolveStageLayout({ layoutGrammar: g, frame: "anamorphic239" });
    assert.deepStrictEqual(L.resolveStageLayout({ layoutGrammar: g, frame: "fullBleed16x9" }), base, `${g}: other frames unchanged`);
    assert.ok(an.headerBox.top >= 150 && an.contentBox.top >= 150 && an.contentBox.top + an.contentBox.height <= 1080 - 138, `${g}: inside the picture`);
  }
  const f = ssr("FrameAndSurface", "FramedPicture", { ad: { frame: "anamorphic239" }, children: "PIC" }, null);
  assert.ok(/data-dna-frame="anamorphic239"/.test(f) && /height:138px/.test(f));
  const ann = ssr("AnnotatedScene", "AnnotatedScene", { localFrame: 60, spec: { image: "x.png", banner: { text: "WHOSE CARD WINS?", at: 0 }, spotlights: [], traces: [], stickers: [] } }, { frame: "anamorphic239" }, 60);
  const top = Number((ann.match(/top:(\d+)px;left:50%/) || [])[1]);
  assert.ok(top >= 150, `AnnotatedScene banner under the matte (top ${top})`);
  for (const f2 of ["CutoutStage", "DecisionTree", "GravityPile", "SpatialJourney"]) assert.ok(/frameTopInset\(/.test(fs.readFileSync(path.join(ROOT, `src/engines/antidote/components/${f2}.tsx`), "utf8")), `${f2} follows the frame`);
  const DNA = require("./lib/visual-dna");
  assert.strictEqual(DNA.planDna({ slug: "q", book: { stylePack: "editorialNoir" }, registry: { films: {} }, opts: { medium: "oilImpasto" } }).frame, "anamorphic239", "a painted book may be anamorphic");
  assert.notStrictEqual(DNA.planDna({ slug: "q", book: { stylePack: "editorialNoir", engineProfile: { minorHarm: true } }, registry: { films: {} }, opts: { medium: "oilImpasto" } }).frame, "anamorphic239", "a rig (minorHarm) book never");
});

test("5. motion pacing: dead stretches and drift-only runs are reported; events counted", () => {
  const M = require("./lib/qa-motion-pacing");
  const still = (id) => ({ id, durationFrames: 300, annotatedScene: { image: "x", spotlights: [], traces: [], stickers: [], cameraTour: false } });
  const toured = { id: "t", durationFrames: 300, annotatedScene: { image: "x", spotlights: [{ cx: 1, cy: 1, at: 60 }, { cx: 2, cy: 2, at: 150 }], traces: [], stickers: [] } };
  const r = M.motionPacing({ meta: { fps: 30 }, scenes: [still("a"), still("b"), still("c"), toured] });
  assert.ok(r.findings.some((f) => f.code === "KEN_BURNS_RUN") && r.findings.some((f) => f.code === "DEAD_MOTION_STRETCH" && f.scene === "a"));
  assert.ok(!r.findings.some((f) => f.code === "DEAD_MOTION_STRETCH" && f.scene === "t" && f.to - f.from > 120), "the toured scene has no 4 s gap");
  const CA = require("./cinema-audit");
  assert.ok(CA.audit({ meta: {}, scenes: [still("a")], captions: [] }).summary.motion, "cinema-audit carries the motion measure");
  assert.ok(/Motion — film the passage/.test(require("./lib/cinema-rules").cinemaRulesBlock({ book: {} })));
});

(async () => {
  for (const [n, f] of tests) { try { await f(); passed++; console.log(`  PASS  ${n}`); } catch (e) { failed++; console.log(`  FAIL  ${n}\n        ${String(e && e.stack || e).split("\n").slice(0, 4).join("\n        ")}`); } }
  console.log(failed ? `\n${failed} of ${passed + failed} Phase 5b motion tests FAILED` : `\nAll ${passed} Antidote 10x Phase 5b (motion) tests passed.`);
  process.exit(failed ? 1 : 0);
})();
