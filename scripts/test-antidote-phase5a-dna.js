#!/usr/bin/env node
/**
 * test-antidote-phase5a-dna.js — Phase 5a "Original identity" (BookVisualDNA, calibrated sameness, no Flux cap).
 * Pure node + esbuild SSR (seconds). Run: node scripts/test-antidote-phase5a-dna.js
 */
"use strict";
const fs = require("fs");
const path = require("path");
const assert = require("assert");
const ROOT = path.resolve(__dirname, "..");
const esbuild = require(require.resolve("esbuild", { paths: [ROOT] }));
const DNA = require("./lib/visual-dna");
const VS = require("./lib/visual-sameness");

let passed = 0, failed = 0;
const tests = [];
const test = (n, f) => tests.push([n, f]);

function ssr(file, exportName, props, ad = null) {
  const React = require(require.resolve("react", { paths: [ROOT] }));
  const base = { useCurrentFrame: () => props.frame ?? 10, useVideoConfig: () => ({ fps: 30, width: 1920, height: 1080 }), staticFile: (x) => x, AbsoluteFill: (p) => React.createElement("div", null, p.children), Img: (p) => React.createElement("img", { src: p.src }) };
  const stub = new Proxy(base, { get: (t, k) => (k in t ? t[k] : () => null) });
  const res = esbuild.buildSync({
    stdin: { contents: `import React from "react"; import { renderToStaticMarkup } from "react-dom/server"; import { ${exportName} as C } from "./${file}"; import { ArtDirectionProvider } from "./artDirection";
export const run = (props, ad) => renderToStaticMarkup(React.createElement(ArtDirectionProvider, { value: ad }, React.createElement(C, props)));`, resolveDir: path.join(ROOT, "src/engines/antidote/components"), loader: "tsx" },
    bundle: true, write: false, platform: "node", format: "cjs", jsx: "automatic", external: ["react", "react-dom", "remotion", "@remotion/*"], logLevel: "silent",
  });
  const mod = { exports: {} };
  new Function("module", "exports", "require", res.outputFiles[0].text)(mod, mod.exports, (id) => (id === "remotion" ? stub : id.startsWith("@remotion/") ? { loadFont: () => ({ fontFamily: "x" }) } : require(require.resolve(id, { paths: [ROOT] }))));
  return mod.exports.run(props, ad);
}

// a registry of three measured films (white-heavy, dark-grey, warm) for deterministic tests
const hist = (bins) => { const h = new Array(64).fill(0); for (const [i, v] of bins) h[i] = v; return h; };
const REG = { films: { white: { source: "measured", hist: hist([[63, 0.6], [42, 0.2], [21, 0.2]]) }, dark: { source: "measured", hist: hist([[0, 0.7], [21, 0.2], [63, 0.1]]) }, warm: { source: "measured", hist: hist([[36, 0.5], [41, 0.3], [62, 0.2]]) } } };

test("1. planDna: deterministic, valid, readable, away from the registry", () => {
  const a = DNA.planDna({ slug: "the-great-gatsby", registry: REG }), b = DNA.planDna({ slug: "the-great-gatsby", registry: REG });
  assert.deepStrictEqual(a, b, "same book + same registry = same DNA");
  assert.ok(DNA.MEDIA[a.medium] && DNA.FRAMES[a.frame] && DNA.CAPTIONS.includes(a.caption));
  assert.ok(DNA.contrast(a.palette.ink, a.palette.bg) >= 7, "ink on ground >= 7:1");
  assert.ok(a.meetsTarget && a.windowMin >= DNA.TRIAD_TARGET, `Phase 6A: window min ΔE2000 ${a.windowMin} >= ${DNA.TRIAD_TARGET}`);
  assert.deepStrictEqual(DNA.dnaProblems(a, REG, "the-great-gatsby"), []);
  // sequential books stay apart from each other too
  let reg = REG; const seen = [];
  for (const s of ["dune", "atomic-habits", "pride-and-prejudice"]) { const d = DNA.planDna({ slug: s, registry: reg }); seen.push(d); reg = DNA.registerFilm(reg, s, { source: "planned", medium: d.medium, caption: d.caption, hist: d.fingerprint }); }
  assert.strictEqual(new Set(seen.map((d) => d.palette.bg)).size, 3, "three books, three grounds");
  assert.strictEqual(new Set(seen.map((d) => d.medium)).size, 3, "three books, three media");
});

test("2. one source: the medium sets Flux lock, texture, fonts; artDirectionOf / packWithDna carry it", () => {
  for (const [id, m] of Object.entries(DNA.MEDIA)) { assert.ok(m.artLock && m.artLock.length < 160, `${id} artLock concise`); assert.ok(!/\bno text\b|photo|3d render/i.test(m.artLock), `${id} artLock has no off-medium words`); assert.ok(!/bleed|blood|knife|blade|gore|wound|slash|corpse|kill|weapon|\bgun/i.test(m.artLock), `${id} artLock has no Flux-filter word (Phase 5a proof: "bleeding washes" refused 4/4 images)`); }
  const d = DNA.planDna({ slug: "x", registry: REG, opts: { medium: "swissRiso", frame: "matBoard", caption: "inkLabel" } });
  const ad = DNA.artDirectionOf(d);
  assert.ok(ad.style.startsWith(DNA.MEDIA.swissRiso.artLock) && /color palette$/.test(ad.style), "the Flux lock = the medium + the book palette in words"); assert.strictEqual(ad.dnaTexture, "risoSpeckle"); assert.strictEqual(ad.frame, "matBoard"); assert.strictEqual(ad.captionArch, "inkLabel");
  assert.ok(/Archivo Black/.test(ad.fontDisplay));
  assert.strictEqual(DNA.packWithDna({ artLock: "old", id: "p" }, { visualDna: d }).artLock, d.artLock);
  assert.strictEqual(DNA.packWithDna({ artLock: "old" }, {}).artLock, "old", "no DNA = the pack as it was");
  assert.deepStrictEqual(DNA.artDirectionOf(null), {});
  // every texture and font a medium names exists in the engine
  const FS = fs.readFileSync(path.join(ROOT, "src/engines/antidote/components/FrameAndSurface.tsx"), "utf8"), FN = fs.readFileSync(path.join(ROOT, "src/engines/shared/dnaFonts.ts"), "utf8");
  for (const m of Object.values(DNA.MEDIA)) { assert.ok(new RegExp(`\\b${m.texture}:`).test(FS), `texture ${m.texture}`); for (const f of m.fonts) assert.ok(FN.includes(`"${f}"`) || FN.includes(` ${f}: `) || new RegExp(`\\b${f}:`).test(FN), `font ${f}`); }
  // a minorHarm book gets a medium whose lock passes the minorHarm prompt guard
  const { validateMinorHarmSafePrompt } = require("./lib/build-10x-prompts");
  const mh = DNA.planDna({ slug: "a-child-book", book: { engineProfile: { minorHarm: true } }, registry: REG });
  assert.ok(validateMinorHarmSafePrompt(mh.artLock, { mode: "scene" }).ok);
});

test("3. Flux: no cap for a non-minorHarm book; explicit cap honoured; minorHarm safety cap kept", () => {
  const { computeFluxBudget } = require("./lib/build-10x-prompts");
  assert.strictEqual(computeFluxBudget({ minorHarm: false }), Infinity);
  assert.strictEqual(computeFluxBudget({ minorHarm: false, maxCalls: 200 }), 200);
  assert.strictEqual(computeFluxBudget({ minorHarm: true }), 25);
  const mb = fs.readFileSync(path.join(ROOT, "scripts/make-book.js"), "utf8");
  assert.ok(!/Math\.min\(90,/.test(mb), "make-book no longer clamps to 90");
});

test("4. calibrated sameness: chance subtracted; old fields unchanged; identical >> unrelated", () => {
  const rnd = (seed) => { let s = seed; return () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff); };
  const film = (seed, palBin) => { const r = rnd(seed); return Array.from({ length: 12 }, () => { const g = new Float64Array(VS.N * VS.N).map(() => r() * 255); return { hash: VS.phash(g), hist: hist([[palBin, 1]]), dark: 0, edge: VS.edgeSig(g) }; }); };
  const A = film(1, 10), B = film(99, 50);
  const same = VS.compareFilms(A, A), diff = VS.compareFilms(A, B);
  for (const k of ["layout", "palette", "alike"]) assert.ok(k in diff, `old field ${k}`);
  assert.ok(diff.layoutChance > 0.4 && diff.layoutChance < 0.8, `chance floor ${diff.layoutChance}`);
  assert.ok(diff.trueSameness <= 0.15, `unrelated films ${diff.trueSameness} near 0`);
  assert.ok(same.trueSameness >= 0.9, `a film against itself ${same.trueSameness} near 1`);
  assert.strictEqual(diff.alike, Math.round(((diff.layout + diff.palette) / 2) * 1000) / 1000, "alike is computed exactly as before");
});

test("5. captions: six DNA styles, all in the bottom band (block top >= 832 even at 3 lines)", () => {
  const CL = fs.readFileSync(path.join(ROOT, "src/engines/antidote/components/CaptionLayer.tsx"), "utf8");
  const pal = DNA.paletteFrom({ hue: 200, accentHue: 20, polarity: "dark", sat: 0.5 });
  for (const arch of DNA.CAPTIONS) {
    const html = ssr("CaptionLayer", "CaptionLayer", { frame: 10, captions: [{ startFrame: 0, endFrame: 100, text: "He describes his morning routine in exhaustive detail", words: [{ w: "He", s: 0, e: 20 }, { w: "describes", s: 21, e: 40 }] }] }, { captionArch: arch, palette: pal, fontDisplay: '"Bebas Neue"', fontBody: '"Inter"' });
    assert.ok(html.includes(`data-dna-caption="${arch}"`), `${arch} renders`);
    assert.ok(/bottom:30px/.test(html), `${arch} anchored to the bottom`);
    const size = Number((html.match(/font-size:(\d+)px/) || [])[1]);
    const pad = /padding:(\d+)px/.test(html) ? 40 : 0;
    assert.ok(size >= 40 && 1080 - 30 - (3 * size * 1.22 + pad) >= 832, `${arch}: 3 lines of ${size}px stay under y 832`);
  }
  assert.ok(/DNA_CAPTION_TOP_MIN = 832/.test(CL));
  // no DNA: the old caption path is untouched
  const old = ssr("CaptionLayer", "CaptionLayer", { frame: 10, captions: [{ startFrame: 0, endFrame: 100, text: "plain" }] }, null);
  assert.ok(!/data-dna-caption/.test(old));
});

test("6. frame + surface: matBoard scales the picture to 90 % on its mat; no DNA passes through; textures static", () => {
  const React = require(require.resolve("react", { paths: [ROOT] }));
  void React;
  const pal = DNA.paletteFrom({ hue: 30, accentHue: 210, polarity: "light", sat: 0.5 });
  const mat = ssr("FrameAndSurface", "FramedPicture", { ad: { frame: "matBoard", palette: pal }, children: "PICTURE" }, { palette: pal });
  assert.ok(/data-dna-frame="matBoard"/.test(mat) && /scale\(0\.9\)/.test(mat) && mat.includes("PICTURE"));
  const none = ssr("FrameAndSurface", "FramedPicture", { ad: null, children: "PICTURE" });
  assert.strictEqual(none, "PICTURE", "no frame: the children only");
  for (const id of new Set(Object.values(DNA.MEDIA).map((m) => m.texture))) {
    const t = ssr("FrameAndSurface", "SurfaceTexture", {}, { dnaTexture: id });
    assert.ok(t.includes(`data-dna-texture="${id}"`), id);
  }
  assert.ok(!/useCurrentFrame|Math\.random/.test(fs.readFileSync(path.join(ROOT, "src/engines/antidote/components/FrameAndSurface.tsx"), "utf8")), "the surface never moves");
});

test("7. wiring: prep plans the DNA, prompts wear its lock, plan-antidote merges it, index frames + textures", () => {
  const sb = fs.readFileSync(path.join(ROOT, "scripts/storyboard.js"), "utf8");
  assert.ok(/CINEMA4 && !book\.visualDna/.test(sb) && /packWithDna\(pack, book\)/.test(sb));
  assert.ok(/artDirectionOf\(man\.visualDna\)/.test(fs.readFileSync(path.join(ROOT, "scripts/plan-antidote.js"), "utf8")));
  const ix = fs.readFileSync(path.join(ROOT, "src/engines/antidote/index.tsx"), "utf8");
  assert.ok(/<FramedPicture ad=\{artDir\}>/.test(ix) && /<SurfaceTexture \/>/.test(ix) && /ensureDnaFonts\(/.test(ix));
  assert.ok(ix.indexOf("<SurfaceTexture />") < ix.indexOf("<CaptionLayer"), "the surface lies under the captions");
  assert.ok(/visual DNA/.test(fs.readFileSync(path.join(ROOT, "scripts/lib/cinema-rules.js"), "utf8")));
});

(async () => {
  for (const [n, f] of tests) { try { await f(); passed++; console.log(`  PASS  ${n}`); } catch (e) { failed++; console.log(`  FAIL  ${n}\n        ${String(e && e.stack || e).split("\n").slice(0, 4).join("\n        ")}`); } }
  console.log(failed ? `\n${failed} of ${passed + failed} Phase 5a DNA tests FAILED` : `\nAll ${passed} Antidote 10x Phase 5a (BookVisualDNA) tests passed.`);
  process.exit(failed ? 1 : 0);
})();
