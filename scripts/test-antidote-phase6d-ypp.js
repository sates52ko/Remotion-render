#!/usr/bin/env node
/**
 * test-antidote-phase6d-ypp.js — Phase 6D: first-30 s lint, in-world chapter bridges (<= 1.8 s), the 28–40 minute band
 * (floor 25), the read-only YPP dossier, retention hook + DNA telemetry. Pure node + esbuild SSR (seconds).
 * Run: node scripts/test-antidote-phase6d-ypp.js
 */
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const assert = require("assert");
const ROOT = path.resolve(__dirname, "..");
const esbuild = require(require.resolve("esbuild", { paths: [ROOT] }));
const DNA = require("./lib/visual-dna");

let passed = 0, failed = 0;
const tests = [];
const test = (n, f) => tests.push([n, f]);
const COMP = path.join(ROOT, "src/engines/antidote/components");

function ssr(props, ad, frame) {
  const React = require(require.resolve("react", { paths: [ROOT] }));
  const real = require(require.resolve("remotion", { paths: [ROOT] }));
  const stub = { ...real, useCurrentFrame: () => frame, useVideoConfig: () => ({ fps: 30, width: 1920, height: 1080, durationInFrames: 300 }), staticFile: (x) => x,
    AbsoluteFill: (p) => React.createElement("div", { "data-chapter-bridge": p["data-chapter-bridge"], style: p.style }, p.children), Img: (p) => React.createElement("img", { src: p.src }) };
  const res = esbuild.buildSync({
    stdin: { contents: `import React from "react"; import { renderToStaticMarkup } from "react-dom/server"; import { ChapterInterstitial as C, BRIDGE_MAX_FRAMES } from "./ChapterInterstitial"; import { ArtDirectionProvider } from "./artDirection";
export const MAX = BRIDGE_MAX_FRAMES; export const run = (props, ad) => renderToStaticMarkup(React.createElement(ArtDirectionProvider, { value: ad }, React.createElement(C, props)));`, resolveDir: COMP, loader: "tsx" },
    bundle: true, write: false, platform: "node", format: "cjs", jsx: "automatic", external: ["react", "react-dom", "remotion", "@remotion/*"], logLevel: "silent",
  });
  const mod = { exports: {} };
  new Function("module", "exports", "require", res.outputFiles[0].text)(mod, mod.exports, (id) => (id === "remotion" ? stub : id.startsWith("@remotion/") ? { loadFont: () => ({ fontFamily: "x" }) } : require(require.resolve(id, { paths: [ROOT] }))));
  return { html: mod.exports.run(props, ad), MAX: mod.exports.MAX };
}

test("1. first 30 s: show banter + late hook → REVIEW; a cold open that names the book at once → OK", () => {
  const F = require("./lib/first-30s");
  const banter = [{ t: 0, text: "Welcome back to the deep dive, everyone." }, { t: 4, text: "So today we're looking at a stack of sources you've sent us." }, { t: 9, text: "Right. Exactly. Yeah." }, { t: 14, text: "It's a book about a butler." }, { t: 22, text: "Stevens drives to the West Country in 1956." }];
  const a = F.lintFirst30(banter, { title: "The Remains of the Day", author: "Kazuo Ishiguro" });
  assert.strictEqual(a.status, "REVIEW");
  assert.ok(a.banter.some((b) => /deep dive/.test(b)) && a.banter.some((b) => /welcome/.test(b)));
  assert.ok(a.hookAt > 10, `hook at ${a.hookAt}`);
  const cold = [{ t: 0.4, text: "In 1956 a butler named Stevens takes his employer's Ford" }, { t: 5, text: "and drives west, to find the housekeeper he never told the truth." }, { t: 11, text: "He will tell you he was a great butler." }];
  const b = F.lintFirst30(cold, { title: "The Remains of the Day", author: "Kazuo Ishiguro", names: ["Stevens"] });
  assert.strictEqual(b.status, "OK", b.reasons.join("; "));
  assert.ok(b.hookAt <= 1);
  const nfc = fs.readFileSync(path.join(ROOT, "scripts/narration-form-check.js"), "utf8");
  assert.ok(/FIRST 30 S/.test(nfc) && /report only/i.test(nfc));
});

test("2. chapter bridge: on a DNA book (or with an image) the part's name rides the picture <= 1.8 s; bridge:false = the old card", () => {
  const d = DNA.planDna({ slug: "bridge-book", registry: { films: {} } });
  const ad = DNA.artDirectionOf(d);
  const spec = { variant: "broadsheetRule", kicker: "PART II", title: "The Drive West", image: "scenes/x/road.png" };
  const early = ssr({ spec, localFrame: 20 }, ad, 20), late = ssr({ spec, localFrame: 70 }, ad, 70);
  assert.ok(early.MAX <= 54, "<= 1.8 s at 30 fps");
  assert.ok(/data-chapter-bridge/.test(early.html) && early.html.includes("The Drive West") && early.html.includes("scenes/x/road.png"));
  assert.ok(/data-chapter-bridge/.test(late.html) && !late.html.includes("The Drive West") && late.html.includes("scenes/x/road.png"), "after 1.8 s the name is gone, the picture stays");
  const card = ssr({ spec: { ...spec, bridge: false }, localFrame: 70 }, ad, 70);
  assert.ok(!/data-chapter-bridge/.test(card.html) && card.html.includes("The Drive West"));
  const legacy = ssr({ spec: { variant: "broadsheetRule", title: "Part One" }, localFrame: 70 }, null, 70);
  assert.ok(!/data-chapter-bridge/.test(legacy.html) && legacy.html.includes("Part One"), "an older config (no DNA, no image) keeps its card");
});

test("3. length band: every tier asks 28–40 minutes over a 25-minute floor; nothing asks 45+", () => {
  const mp = fs.readFileSync(path.join(ROOT, "scripts/make-prompt.js"), "utf8");
  const tiers = [...mp.matchAll(/target: "(\d+)-(\d+)", min: (\d+), beats: (\d+)/g)].map((m) => m.slice(1).map(Number));
  assert.strictEqual(tiers.length, 3);
  for (const [lo, hi, min, beats] of tiers) { assert.ok(lo >= 28 && hi <= 40 && min === 25, `${lo}-${hi} min ${min}`); assert.ok(beats * 3.3 <= 41 && beats * 3.3 >= 30, `${beats} parts ≈ ${Math.round(beats * 3.3)} min`); }
  assert.ok(!/45-60|60-75|75-90/.test(mp.replace(/\/\/.*$/gm, "")), "no old tier left in code");
  const nfc = fs.readFileSync(path.join(ROOT, "scripts/narration-form-check.js"), "utf8");
  assert.ok(/const FLOOR_MIN = 25;/.test(nfc));
});

test("4. YPP dossier: read-only record of what each film made for itself", () => {
  const D = require("./export-ypp-dossier");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ypp-dossier-"));
  const root = path.join(tmp, "wt-x"), dir = path.join(root, "books", "demo-book");
  fs.mkdirSync(path.join(dir, "storyboard"), { recursive: true });
  const dna = DNA.planDna({ slug: "demo-book", registry: { films: {} } });
  fs.writeFileSync(path.join(dir, "book.json"), JSON.stringify({ slug: "demo-book", title: "Demo", author: "A. Writer", engine: "antidote", visualDna: dna, form: { key: "journey" } }));
  fs.writeFileSync(path.join(dir, "config.antidote.json"), JSON.stringify({ meta: { take: { note: "a note" } }, scenes: [{ id: "a", fromFrame: 0, durationFrames: 1800, annotatedScene: { image: "scenes/demo-book/a.png" } }, { id: "b", fromFrame: 1800, durationFrames: 1800, mechanismChain: { steps: [{ label: "x", image: "scenes/demo-book/b.png" }] } }] }));
  fs.writeFileSync(path.join(dir, "mute-test.json"), JSON.stringify({ runs: [{ label: "final", n: 30, sealed: true, pass: true, dead: 1, totals: { CORRECT: 29, ADDS: 26, EXPLAINS: 15 } }] }));
  fs.writeFileSync(path.join(dir, "storyboard", "authored-1.json"), JSON.stringify([{ id: "a" }, { id: "b" }]));
  const before = fs.statSync(path.join(dir, "book.json")).mtimeMs;
  const sav = process.argv; process.argv = [sav[0], sav[1], `--root=${root}`];
  delete require.cache[require.resolve("./export-ypp-dossier")];
  const D2 = require("./export-ypp-dossier"); process.argv = sav;
  const r = D2.record("demo-book");
  assert.strictEqual(r.ownImages, 2); assert.strictEqual(r.authoredBeats, 2); assert.ok(r.producerNote);
  assert.deepStrictEqual([r.mute.pass, r.mute.adds, r.mute.explains, r.mute.wrong], [true, 26, 15, 0]);
  assert.strictEqual(r.dna.medium, dna.medium); assert.ok(/color palette/.test(r.dna.palette)); assert.strictEqual(r.minutes, 2);
  const md = D2.md([r], D2.channel([r]));
  assert.ok(md.includes("**Demo** — A. Writer") && md.includes("EXPLAINS 15"));
  assert.strictEqual(fs.statSync(path.join(dir, "book.json")).mtimeMs, before, "the book is never written");
  assert.ok(typeof D.publishedSlugs === "function");
  const src = fs.readFileSync(path.join(ROOT, "scripts/export-ypp-dossier.js"), "utf8");
  assert.ok(!/writeFileSync\([^)]*books/.test(src), "writes only the dossier");
});

test("5. retention: the hook (0..60 s) from the curve, and the DNA labels to compare films by", () => {
  const R = require("./retention-diagnose");
  const curve = [[0, 1.0], [0.05, 0.6], [0.1, 0.5], [1, 0.2]]; // a 600 s film: 30 s = 0.05
  assert.ok(Math.abs(R.retentionAt(curve, 30, 600) - 0.6) < 1e-9);
  assert.ok(Math.abs(R.retentionAt(curve, 45, 600) - 0.55) < 1e-9);
  const h = R.hookOf(curve, 600, [{ fromFrame: 0, durationFrames: 900, told: { a: 1 } }, { fromFrame: 900, durationFrames: 1800 }], 30);
  assert.strictEqual(h.ret30, 0.6); assert.strictEqual(h.ret60, 0.5); assert.strictEqual(h.lost60, 0.5);
  assert.strictEqual(Object.values(h.kinds).reduce((a, b) => a + b, 0), 60, "the first minute is accounted for");
  assert.deepStrictEqual(R.dnaOf({ visualDna: { medium: "cyanotype", captionRecipe: {}, frame: "matBoard" } }), { dna: "dna", medium: "cyanotype", caption: "recipe", frame: "matBoard" });
  assert.strictEqual(R.dnaOf(null).dna, "no-dna");
  const t = R.hookTable([{ hook: { ret30: 0.6, ret60: 0.5, lost60: 0.5 }, dna: { dna: "dna" } }, { hook: { ret30: 0.4, ret60: 0.2, lost60: 0.8 }, dna: { dna: "no-dna" } }, { hook: { ret30: 0.8, ret60: 0.7, lost60: 0.3 }, dna: { dna: "dna" } }]);
  assert.deepStrictEqual(t.map((r) => [r.label, r.films, r.ret60]), [["dna", 2, 0.6], ["no-dna", 1, 0.2]]);
});

test("6. authors are told: explain beats draw HOW (explains-lint), chapters are in-world bridges", () => {
  const sb = fs.readFileSync(path.join(ROOT, "scripts/storyboard.js"), "utf8");
  assert.ok(/mechanismSpec/.test(sb) && /explains-lint\.js/.test(sb), "explain rule in the authoring rules");
  assert.ok(/in-world bridge/.test(sb), "chapter bridge rule in the authoring rules");
});

(async () => {
  for (const [n, f] of tests) {
    try { await f(); passed++; console.log(`  ✓ ${n}`); } catch (e) { failed++; console.log(`  ✗ ${n}\n    ${e && e.stack ? e.stack.split("\n").slice(0, 3).join("\n    ") : e}`); }
  }
  console.log(failed ? `${failed} failed, ${passed} passed` : `All ${passed} Antidote Phase 6D (YPP) tests passed.`);
  process.exit(failed ? 1 : 0);
})();
