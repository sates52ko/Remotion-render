#!/usr/bin/env node
/**
 * test-antidote-phase6c-explains.js — Phase 6C: mechanismSpec, explains-lint, WHY_BOILERPLATE (signal only), step
 * images + progressiveStep, DNA diagrams, annotated connectors, no cut-out breathing. Pure node + esbuild SSR.
 * Run: node scripts/test-antidote-phase6c-explains.js
 */
"use strict";
const fs = require("fs");
const path = require("path");
const assert = require("assert");
const ROOT = path.resolve(__dirname, "..");
const esbuild = require(require.resolve("esbuild", { paths: [ROOT] }));
const L = require("./lib/explains-lint");
const E = require("./lib/evidence-integrity");
const DNA = require("./lib/visual-dna");

let passed = 0, failed = 0;
const tests = [];
const test = (n, f) => tests.push([n, f]);
const COMP = path.join(ROOT, "src/engines/antidote/components");

function ssr(file, exportName, props, ad = null, frame = 60) {
  const React = require(require.resolve("react", { paths: [ROOT] }));
  const real = require(require.resolve("remotion", { paths: [ROOT] }));
  const stub = { ...real, useCurrentFrame: () => frame, useVideoConfig: () => ({ fps: 30, width: 1920, height: 1080, durationInFrames: 300 }), staticFile: (x) => x,
    AbsoluteFill: (p) => React.createElement("div", { style: p.style }, p.children), Img: (p) => React.createElement("img", { src: p.src, style: p.style }) };
  const res = esbuild.buildSync({
    stdin: { contents: `import React from "react"; import { renderToStaticMarkup } from "react-dom/server"; import { ${exportName} as C } from "./${file}"; import { ArtDirectionProvider } from "./artDirection";
export const run = (props, ad) => renderToStaticMarkup(React.createElement(ArtDirectionProvider, { value: ad }, React.createElement(C, props)));`, resolveDir: COMP, loader: "tsx" },
    bundle: true, write: false, platform: "node", format: "cjs", jsx: "automatic", external: ["react", "react-dom", "remotion", "@remotion/*"], logLevel: "silent",
  });
  const mod = { exports: {} };
  new Function("module", "exports", "require", res.outputFiles[0].text)(mod, mod.exports, (id) => (id === "remotion" ? stub : id.startsWith("@remotion/") ? { loadFont: () => ({ fontFamily: "x" }) } : require(require.resolve(id, { paths: [ROOT] }))));
  return mod.exports.run(props, ad);
}
function schema() {
  const res = esbuild.buildSync({ entryPoints: [path.join(ROOT, "src/engines/antidote/schema.ts")], bundle: true, write: false, platform: "node", format: "cjs", external: ["zod", "react", "remotion", "@remotion/*"], logLevel: "silent" });
  const mod = { exports: {} };
  new Function("module", "exports", "require", res.outputFiles[0].text)(mod, mod.exports, (id) => require(require.resolve(id, { paths: [ROOT] })));
  return mod.exports;
}

const spec = { cause: "cheap credit", mechanism: ["bigger loans", "rising prices"], effect: "the bubble bursts" };
const steps = (img) => [{ label: "Cheap credit", image: img ? "scenes/x/credit.png" : undefined }, { label: "Bigger loans" }, { label: "Rising prices" }, { label: "The bubble bursts" }];

test("1. explains-lint: spec missing / parts off screen / words only are found; a drawn mechanism with a picture is ready", () => {
  const noSpec = L.lintScene({ id: "a", shotIntent: { job: "mechanism-flow", subject: "s", action: "a", payoff: "p" }, mechanismChain: { steps: steps(true) } });
  assert.ok(noSpec && !noSpec.ready && noSpec.problems.some((p) => /mechanismSpec/.test(p)));
  const ready = L.lintScene({ id: "b", shotIntent: { job: "mechanism-flow", subject: "s", action: "a", payoff: "p", mechanismSpec: spec }, mechanismChain: { steps: steps(true) } });
  assert.ok(ready.ready, ready.problems.join(" | "));
  const wordsOnly = L.lintScene({ id: "c", shotIntent: { job: "mechanism-flow", subject: "s", action: "a", payoff: "p", mechanismSpec: spec }, mechanismChain: { steps: steps(false) } });
  assert.ok(wordsOnly.problems.some((p) => /words only/.test(p)));
  const missing = L.lintScene({ id: "d", shotIntent: { job: "mechanism-flow", subject: "s", action: "a", payoff: "p", mechanismSpec: { ...spec, effect: "interest rates collapse" } }, mechanismChain: { steps: steps(true) } });
  assert.ok(missing.problems.some((p) => /effect "interest rates collapse"/.test(p)));
  assert.strictEqual(L.lintScene({ id: "e", shot: "twoShot" }), null, "a non-explain beat is not linted");
});

test("2. rule: beforeAfterWipe needs both pictures; comicStrip 3–4 panels, every one a picture; a contrast reads as a wipe", () => {
  const wipe = L.lintScene({ id: "w", shotIntent: { job: "before-after-wipe", subject: "s", action: "a", payoff: "p" }, beforeAfterWipe: { before: { image: "scenes/x/a.png" }, after: { label: "after" } } });
  assert.ok(wipe.problems.some((p) => /BOTH pictures/.test(p)));
  const strip = L.lintScene({ id: "s", shotIntent: { job: "comic-strip", subject: "s", action: "a", payoff: "p" }, comicStrip: { panels: [{ image: "a.png" }, { caption: "x" }] } });
  assert.ok(strip.problems.some((p) => /2 panels/.test(p)) && strip.problems.some((p) => /every panel/.test(p)));
  const okStrip = L.lintScene({ id: "s2", shotIntent: { job: "comic-strip", subject: "s", action: "a", payoff: "p" }, comicStrip: { panels: [{ image: "a.png" }, { image: "b.png" }, { image: "c.png" }] } });
  assert.ok(okStrip.ready, okStrip.problems.join(" | "));
  const contrast = L.lintScene({ id: "k", shotIntent: { job: "contrast", subject: "s", action: "a", payoff: "p" }, kineticManifesto: { lines: ["a"] } });
  assert.ok(contrast.problems.some((p) => /beforeAfterWipe/.test(p)));
  const r = L.lintConfig({ scenes: [{ id: "x", shot: "twoShot" }, { id: "b", shotIntent: { job: "mechanism-flow", subject: "s", action: "a", payoff: "p", mechanismSpec: spec }, mechanismChain: { steps: steps(true) } }, { id: "c", shotIntent: { job: "mechanism-flow", subject: "s", action: "a", payoff: "p" }, mechanismChain: { steps: steps(false) } }] });
  assert.deepStrictEqual([r.beats, r.explainBeats, r.ready, r.share], [3, 2, 1, 0.5]);
  const cli = fs.readFileSync(path.join(ROOT, "scripts/explains-lint.js"), "utf8");
  assert.ok(/report only/.test(cli) && /--strict/.test(cli));
});

test("3. WHY_BOILERPLATE: a signal beside the verdict — never a block, never a total", () => {
  assert.ok(E.isWhyBoilerplate("The image explains the concept") && E.isWhyBoilerplate("visual supports the narration") && E.isWhyBoilerplate("adds"));
  assert.ok(!E.isWhyBoilerplate("the scale tips as the loan grows heavier than the house"));
  const items = Array.from({ length: 12 }, (_, i) => ({ id: `item-${i}`, V: { correctness: i % 3 ? "CORRECT" : "NEUTRAL", why: `reason ${i} about frame ${i}`, contribution: "ADDS", whyC: i < 8 ? "The image explains the concept" : `the ${i} lever lifts the crate`, explains: "YES" } }));
  const c = E.checkExplainsWhy(items);
  assert.ok(c.n === 12 && c.boiler === 8 && /boilerplate/.test(c.signal));
  const v = E.checkMuteRun({ blind: null, judgeItems: items });
  assert.ok(v.ok && v.status === "OK", "a signal never makes a run invalid");
  assert.ok(v.signals.some((s) => /boilerplate "whyC"/.test(s)));
});

test("4. MechanismChain: the step's picture is drawn; progressiveStep lets the earlier steps recede", () => {
  const sp = { title: "How the bubble grows", steps: [{ label: "Cheap credit", image: "scenes/x/credit.png", at: 0 }, { label: "Bigger loans", at: 10 }, { label: "Rising prices", at: 20 }] };
  const plain = ssr("MechanismChain", "MechanismChain", { spec: sp, localFrame: 60 });
  const prog = ssr("MechanismChain", "MechanismChain", { spec: { ...sp, progressiveStep: true }, localFrame: 60 });
  assert.ok(/data-step-image/.test(plain) && plain.includes("scenes/x/credit.png"));
  const op = (h) => [...h.matchAll(/opacity:([\d.]+);transform:translateY/g)].map((m) => Number(m[1]));
  const a = op(plain).slice(-3), b = op(prog).slice(-3); // the stage title animates the same way first
  assert.ok(a.length === 3 && b.length === 3, `${a} / ${b}`);
  assert.ok(b[0] < a[0] - 0.3 && Math.abs(b[2] - a[2]) < 1e-6, `earlier step recedes (${b[0]} vs ${a[0]}), the current one stays (${b[2]})`);
});

test("5. Diagram: a DNA book's own palette, face, texture and picture; no DNA = the channel's diagram as before", () => {
  const d = DNA.planDna({ slug: "diagram-dna", registry: { films: {} } });
  const ad = DNA.artDirectionOf(d);
  const props = { spec: { type: "flow", labels: ["Cheap credit", "Loans", "Bubble"], values: [], at: 0, scale: 1, image: "scenes/x/bubble.png" }, accent: "#FF0000", ink: "#000000", paper: "#FFFFFF", frame: 40, fps: 30, durationFrames: 200 };
  const html = ssr("Diagram", "Diagram", props, ad);
  assert.ok(/data-diagram-dna="1"/.test(html) && /data-diagram-image/.test(html) && html.includes("scenes/x/bubble.png"));
  assert.ok(html.includes(d.fonts.body), "the DNA body face");
  assert.ok(html.toUpperCase().includes(d.palette.accent.toUpperCase()), "the DNA accent, not the prop");
  assert.ok(/data-dna-texture/.test(html), "the book's surface texture on the card");
  const old = ssr("Diagram", "Diagram", { ...props, spec: { ...props.spec, image: undefined } }, null);
  assert.ok(!/data-diagram-dna|data-dna-texture|data-diagram-image/.test(old) && /Poppins/.test(old));
  assert.ok(!/fontFamily="Poppins/.test(fs.readFileSync(path.join(COMP, "Diagram.tsx"), "utf8")), "no per-text hard-coded face left");
});

test("6. AnnotatedScene connectors: the mechanism drawn on the picture, the verb on the line", () => {
  const sp = { image: "scenes/x/room.png", spotlights: [{ cx: 500, cy: 400, rx: 120, label: "The debt", at: 0 }, { cx: 1300, cy: 450, rx: 120, label: "The house", at: 10 }], traces: [], stickers: [], connectors: [{ from: 0, to: 1, verb: "swallows", at: 20 }] };
  const html = ssr("AnnotatedScene", "AnnotatedScene", { spec: sp, localFrame: 80 });
  assert.ok(/data-connector="0-1"/.test(html) && />swallows</.test(html));
  const none = ssr("AnnotatedScene", "AnnotatedScene", { spec: { ...sp, connectors: [{ from: 0, to: 5 }] }, localFrame: 80 });
  assert.ok(!/data-connector/.test(none), "a connector to a missing spotlight draws nothing");
});

test("7. schema: mechanismSpec / connectors / diagram image / progressiveStep parse; CutoutStage has no idle breathing", () => {
  const S = schema();
  const si = S.shotIntentSchema.parse({ job: "mechanism-flow", subject: "s", action: "a", payoff: "p", mechanismSpec: spec });
  assert.deepStrictEqual(si.mechanismSpec, spec);
  assert.throws(() => S.shotIntentSchema.parse({ job: "mechanism-flow", subject: "s", action: "a", payoff: "p", mechanismSpec: { cause: "x", mechanism: [], effect: "y" } }));
  const an = S.annotatedSceneSchema.parse({ image: "a.png", connectors: [{ from: 0, to: 1, verb: "feeds" }] });
  assert.strictEqual(an.connectors[0].verb, "feeds");
  assert.strictEqual(S.diagramSchema.parse({ type: "flow", image: "a.png" }).image, "a.png");
  const cs = fs.readFileSync(path.join(COMP, "CutoutStage.tsx"), "utf8");
  assert.ok(!/Math\.sin\(frame \* 0\.06/.test(cs), "the breathing wobble is gone");
  assert.ok(/frame - actAt < 40/.test(cs), "a nod ends");
});

// P1-5 (2026-12-05): the narration explains, the stage shows a place → a worklist suggestion, never a restage
test("causal cue on a cutoutStage beat → suggestion by the narration's own connective", () => {
  const cs = { cutoutStage: { actors: [] } };
  const o1 = L.causalOpportunity({ ...cs, narration: "He does not use armies because he has none." });
  assert.ok(o1 && o1.kind === "cause" && o1.cue === "because" && /mechanismChain/.test(o1.suggest));
  const o2 = L.causalOpportunity({ ...cs, narration: "The page is crossed out until blank." });
  assert.ok(o2 && o2.kind === "change" && /beforeAfterWipe/.test(o2.suggest));
  const o3 = L.causalOpportunity({ ...cs, narration: "He seizes the station and then he locks the door." });
  assert.ok(o3 && o3.kind === "sequence" && /comicStrip/.test(o3.suggest));
  assert.ok(L.causalOpportunity({ ...cs, narration: "The fleet is cut off, so the king gives in." }).kind === "cause");
});
test("no suggestion: no connective, an explain device already, or an annotated scene with connectors", () => {
  assert.strictEqual(L.causalOpportunity({ cutoutStage: {}, narration: "Hardin walks into the council hall." }), null);
  assert.strictEqual(L.causalOpportunity({ cutoutStage: {}, mechanismChain: { steps: [] }, narration: "because of this the city falls" }), null);
  assert.strictEqual(L.causalOpportunity({ beforeAfterWipe: {}, narration: "until it is gone" }), null);
  assert.strictEqual(L.causalOpportunity({ annotatedScene: { image: "x.png", connectors: [{}] }, narration: "because the trade stops" }), null);
  assert.ok(L.causalOpportunity({ annotatedScene: { image: "x.png" }, narration: "because the trade stops" }));
  assert.strictEqual(L.causalOpportunity({ cutoutStage: {}, narration: "It is also so quiet here." }), null, "'so quiet' is not a cause");
});
test("explainWorklist lists the opportunities and the worklist md names them (report only)", () => {
  const EA = require("./lib/explain-assets");
  const beats = [{ i: 0, narration: "Hardin wins because he waits.", cutoutStage: { actors: [] } }, { i: 1, narration: "A quiet room.", cutoutStage: { actors: [] } }];
  const w = EA.explainWorklist(beats, { slug: "t" });
  assert.strictEqual(w.opportunities.length, 1);
  assert.strictEqual(w.opportunities[0].beat, 0);
  assert.ok(/narration explains, the stage shows a place \(1\)/.test(EA.worklistMd(w, "t")));
  assert.ok(beats[0].cutoutStage && !beats[0].mechanismChain, "the beat is never changed");
});

// P1-4 (2026-12-05): "explains" = two states or a sequence on screen; labels on one picture are WHERE, not HOW
test("annotatedScene with labels only is NOT explain-ready; with connectors (or another explain device) it can be", () => {
  const base = { id: "s1", shotIntent: { job: "annotate-place" }, annotatedScene: { image: "x.png", spotlights: [{ label: "Trantor" }] } };
  const r1 = L.lintScene(base);
  assert.ok(r1 && !r1.ready && r1.problems.some((p) => /WHERE, not HOW/.test(p)));
  const r2 = L.lintScene({ ...base, annotatedScene: { ...base.annotatedScene, connectors: [{ from: "a", to: "b", verb: "feeds" }] } });
  assert.ok(r2.ready, r2.problems.join("; "));
  const r3 = L.lintScene({ ...base, beforeAfterWipe: { before: { image: "a.png" }, after: { image: "b.png" } } });
  assert.ok(!r3.problems.some((p) => /WHERE, not HOW/.test(p)), "a two-state device next to it is not flagged");
  // the unchanged devices: a picture chain and a two-picture wipe stay ready
  assert.ok(L.lintScene({ id: "m", mechanismChain: { steps: [{ label: "a", image: "1.png" }, { label: "b", image: "2.png" }] } }).ready);
  assert.ok(L.lintScene({ id: "w", beforeAfterWipe: { before: { image: "1.png" }, after: { image: "2.png" } } }).ready);
});

(async () => {
  for (const [n, f] of tests) {
    try { await f(); passed++; console.log(`  ✓ ${n}`); } catch (e) { failed++; console.log(`  ✗ ${n}\n    ${e && e.stack ? e.stack.split("\n").slice(0, 3).join("\n    ") : e}`); }
  }
  console.log(failed ? `${failed} failed, ${passed} passed` : `All ${passed} Antidote Phase 6C (explains) tests passed.`);
  process.exit(failed ? 1 : 0);
})();
