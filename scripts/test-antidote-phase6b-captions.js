#!/usr/bin/env node
/**
 * test-antidote-phase6b-captions.js — Phase 6B: FONT_CAPS + italic loaders, the six-axis CaptionRecipe (500+ styles,
 * WCAG-adaptive, never above y 832), allocation away from the window. Pure node + esbuild SSR (seconds).
 * Run: node scripts/test-antidote-phase6b-captions.js
 */
"use strict";
const fs = require("fs");
const path = require("path");
const assert = require("assert");
const ROOT = path.resolve(__dirname, "..");
const esbuild = require(require.resolve("esbuild", { paths: [ROOT] }));
const DNA = require("./lib/visual-dna");
const CR = require("./lib/caption-recipe");

let passed = 0, failed = 0;
const tests = [];
const test = (n, f) => tests.push([n, f]);
const COMP = path.join(ROOT, "src/engines/antidote/components");

function load(file) {
  const res = esbuild.buildSync({ entryPoints: [path.join(COMP, file)], bundle: true, write: false, platform: "node", format: "cjs", external: ["react", "remotion", "@remotion/*"], logLevel: "silent" });
  const mod = { exports: {} };
  new Function("module", "exports", "require", res.outputFiles[0].text)(mod, mod.exports, (id) => (id.startsWith("@remotion/") ? { loadFont: () => ({ fontFamily: "x" }) } : require(require.resolve(id, { paths: [ROOT] }))));
  return mod.exports;
}
function ssr(props, ad) {
  const React = require(require.resolve("react", { paths: [ROOT] }));
  const base = { useCurrentFrame: () => props.frame ?? 10, useVideoConfig: () => ({ fps: 30, width: 1920, height: 1080 }), staticFile: (x) => x, AbsoluteFill: (p) => React.createElement("div", null, p.children) };
  const stub = new Proxy(base, { get: (t, k) => (k in t ? t[k] : () => null) });
  const res = esbuild.buildSync({
    stdin: { contents: `import React from "react"; import { renderToStaticMarkup } from "react-dom/server"; import { CaptionLayer as C } from "./CaptionLayer"; import { ArtDirectionProvider } from "./artDirection";
export const run = (props, ad) => renderToStaticMarkup(React.createElement(ArtDirectionProvider, { value: ad }, React.createElement(C, props)));`, resolveDir: COMP, loader: "tsx" },
    bundle: true, write: false, platform: "node", format: "cjs", jsx: "automatic", external: ["react", "react-dom", "remotion", "@remotion/*"], logLevel: "silent",
  });
  const mod = { exports: {} };
  new Function("module", "exports", "require", res.outputFiles[0].text)(mod, mod.exports, (id) => (id === "remotion" ? stub : id.startsWith("@remotion/") ? { loadFont: () => ({ fontFamily: "x" }) } : require(require.resolve(id, { paths: [ROOT] }))));
  return mod.exports.run(props, ad);
}
const TS = load("captionRecipe.ts");
const FN = load("dnaFonts.ts");

test("1. one axis table (TS = JS); italic table mirrors FONT_CAPS; >= 500 recipes for every medium's fonts", () => {
  assert.deepStrictEqual(JSON.parse(JSON.stringify(TS.CAPTION_AXES)), CR.AXES);
  const italicTs = Object.entries(FN.FONT_CAPS).filter(([, c]) => c.italic).map(([f]) => f).sort();
  assert.deepStrictEqual(italicTs, CR.ITALIC_FAMILIES.slice().sort(), "caption-recipe.js ITALIC_FAMILIES = dnaFonts FONT_CAPS");
  for (const [id, m] of Object.entries(DNA.MEDIA)) {
    for (const f of m.fonts) assert.ok(FN.FONT_CAPS[f], `${id}: ${f} has FONT_CAPS`);
    const n = CR.allRecipes({ display: `"${m.fonts[0]}"`, body: `"${m.fonts[1]}"` }).length;
    assert.ok(n >= 500, `${id}: ${n} recipes`);
  }
  // no italic on a family without one; the weight is always one that was loaded
  assert.ok(!CR.faceOk("displayItalic", { display: '"Bebas Neue"' }) && CR.faceOk("displayItalic", { display: '"Fraunces"' }));
  assert.strictEqual(FN.weightFor('"Bebas Neue"', 700), 400);
  assert.strictEqual(FN.weightFor('"Fraunces"', 700), 600);
  const src = fs.readFileSync(path.join(ROOT, "src/engines/shared/dnaFonts.ts"), "utf8");
  assert.ok(/fn\("italic"/.test(src), "the italic cut is loaded");
});

test("2. geometry: every block / face / size / edge stays under y 832 at three lines; long captions shrink to 3 lines", () => {
  for (const block of CR.AXES.block) for (const face of CR.AXES.face) for (const size of CR.AXES.size) for (const edge of CR.AXES.edge) for (const align of CR.AXES.align) {
    const r = { face, size, block, align, mark: "color", edge };
    const top = TS.blockTop(r, 3);
    assert.ok(top >= 832, `${CR.keyOf(r)} top ${top.toFixed(1)}`);
    const s = TS.fitSize(r, 420);
    assert.ok(s <= size && TS.blockTop(r, 3, s) >= 832);
  }
  assert.strictEqual(TS.CAPTION_TOP_MIN, 832);
});

test("3. WCAG: text >= 7:1 on its ground, the spoken-word mark readable, on 40 allocated palettes (dark + light)", () => {
  let reg = { films: {} }, n = 0;
  for (let i = 0; i < 40; i++) {
    const d = DNA.planDna({ slug: `wcag-${i}`, registry: reg, opts: { at: `2099-01-${String(1 + (i % 28)).padStart(2, "0")}`, polarity: i % 2 ? "light" : "dark" } });
    reg = DNA.registerFilm(reg, `wcag-${i}`, { palette: d.palette, triad: d.triad, captionRecipe: d.captionRecipe, at: `2099-01-${String(1 + (i % 28)).padStart(2, "0")}` });
    const fonts = { display: `"${d.fonts.display}"`, body: `"${d.fonts.body}"` };
    for (const block of CR.AXES.block) for (const mark of CR.AXES.mark) {
      const R = TS.resolveRecipe({ face: "bodyRoman", size: 41, block, align: "center", mark, edge: "leftBar" }, d.palette, fonts, d.polarity === "light");
      assert.ok(R.contrast.text >= 7, `${d.polarity} ${block}: text ${R.contrast.text.toFixed(2)}`);
      const min = mark === "underline" || mark === "outline" ? 3 : 4.5;
      assert.ok(R.contrast.mark >= min, `${d.polarity} ${block}/${mark}: mark ${R.contrast.mark.toFixed(2)} < ${min}`);
      n++;
    }
  }
  assert.ok(n === 40 * 7 * 6);
});

test("4. render: the recipe path draws the book's hand; arch + plain paths unchanged; the arch spoken word adapts", () => {
  const d = DNA.planDna({ slug: "recipe-render", registry: { films: {} } });
  const ad = DNA.artDirectionOf(d);
  assert.deepStrictEqual(ad.captionRecipe, d.captionRecipe);
  const cap = { startFrame: 0, endFrame: 100, text: "He describes his morning routine", words: [{ w: "He", s: 0, e: 20 }, { w: "describes", s: 21, e: 40 }] };
  const html = ssr({ frame: 10, captions: [cap] }, ad);
  assert.ok(html.includes(`data-caption-recipe="${Object.values(d.captionRecipe).join(".")}"`), "recipe rendered");
  assert.ok(new RegExp(`bottom:${d.captionRecipe.block === "strip" ? 22 : 30}px`).test(html));
  // a dark accent on a shadow-only arch caption is lifted (the old ternary returned the raw accent)
  const dark = { ...d.palette, accent: "#1B1B3A" };
  const arch = ssr({ frame: 10, captions: [cap] }, { captionArch: "cinemaSubtitle", palette: dark, fontDisplay: '"Inter"', fontBody: '"Inter"' });
  assert.ok(arch.includes('data-dna-caption="cinemaSubtitle"') && !/color:#1B1B3A/i.test(arch), "spoken word not the raw dark accent");
  const plain = ssr({ frame: 10, captions: [{ startFrame: 0, endFrame: 100, text: "plain" }] }, null);
  assert.ok(!/data-dna-caption/.test(plain));
  const src = fs.readFileSync(path.join(COMP, "CaptionLayer.tsx"), "utf8");
  assert.ok(!/light \? pal\.accent : pal\.accent/.test(src), "the dead ternary is gone");
});

test("5. allocation: deterministic, drawable, >= 3 axes from the window; DNA problems flag a bad recipe", () => {
  const films = [];
  for (let i = 0; i < 30; i++) { const a = CR.allocateCaptionRecipe({ slug: `b${i}`, fonts: { display: '"Bebas Neue"', body: '"Inter"' }, films }); assert.ok(a.meetsTarget, `b${i}`); assert.ok(a.recipe.face !== "displayItalic"); films.push({ slug: `b${i}`, captionRecipe: a.recipe }); }
  for (let i = 0; i < films.length; i++) for (let j = Math.max(0, i - CR.WINDOW); j < i; j++) assert.ok(CR.recipeDistance(films[i].captionRecipe, films[j].captionRecipe) >= CR.MIN_AXES);
  const x = CR.allocateCaptionRecipe({ slug: "same", fonts: {}, films }), y = CR.allocateCaptionRecipe({ slug: "same", fonts: {}, films });
  assert.deepStrictEqual(x, y);
  const d = DNA.planDna({ slug: "probs", registry: { films: {} } });
  assert.deepStrictEqual(DNA.dnaProblems(d, { films: {} }), []);
  assert.ok(DNA.dnaProblems({ ...d, captionRecipe: { ...d.captionRecipe, block: "neon" } }, { films: {} }).some((p) => /captionRecipe\.block/.test(p)));
});

test("6. Vox cinema (merged from the pilot 4b097071): four modes render; caption band <= 220 px, words never above y 860, WCAG on the ink", () => {
  const React = require(require.resolve("react", { paths: [ROOT] }));
  const real = require(require.resolve("remotion", { paths: [ROOT] }));
  const stub = { ...real, useCurrentFrame: () => 60, useVideoConfig: () => ({ fps: 30, width: 1920, height: 1080, durationInFrames: 300 }), staticFile: (x) => x,
    AbsoluteFill: (p) => React.createElement("div", { style: p.style }, p.children), Img: (p) => React.createElement("img", { src: p.src, style: p.style }) };
  const res = esbuild.buildSync({ stdin: { contents: `import React from "react"; import { renderToStaticMarkup } from "react-dom/server"; import * as C from "./cinema"; export const C_ = C; export const run = (name, props, art) => renderToStaticMarkup(React.createElement(C.ArtContext.Provider, { value: art }, React.createElement(C[name], props)));`, resolveDir: path.join(ROOT, "src/engines/vox"), loader: "tsx" },
    bundle: true, write: false, platform: "node", format: "cjs", jsx: "automatic", external: ["react", "react-dom", "remotion", "@remotion/*"], logLevel: "silent" });
  const mod = { exports: {} };
  new Function("module", "exports", "require", res.outputFiles[0].text)(mod, mod.exports, (id) => (id === "remotion" ? stub : id.startsWith("@remotion/") ? { loadFont: () => ({ fontFamily: "x" }) } : require(require.resolve(id, { paths: [ROOT] }))));
  const { run, C_ } = mod.exports;
  const art = { paper: "#EDE6D8", ink: "#1C1814", accent: "#3A2A6B" }; // a dark accent: must be lifted on the ink band
  const beat = (type, cinema) => ({ id: "b", type, fromFrame: 0, durationFrames: 300, images: [{ path: "scenes/x/a.png" }], props: { text: "A high and lonely destiny", cinema } });
  for (const [name, type, cinema] of [["CinemaPanel", "cinemaPanel", { camera: "pushIn" }], ["CinemaSplit", "cinemaSplit", { leftLabel: "Then", right: { path: "scenes/x/b.png", label: "Now" } }], ["CinemaStatement", "cinemaStatement", { card: "Ours is a high and lonely destiny." }], ["CinemaAnnotatedSplit", "cinemaAnnotatedSplit", { leftLabel: "Then", right: { path: "scenes/x/b.png", label: "Now" }, leftNotes: [{ x: 40, y: 30, text: "the iron bar" }], rightNotes: [{ x: 60, y: 95, text: "the void" }] }]]) {
    const html = run(name, { beat: beat(type, cinema) }, art);
    assert.ok(html.includes("scenes/x/a.png"), `${name} draws the book's image`);
    assert.ok(C_.CINEMA_SCENES[type] === C_[name], `${type} registered`);
    // 2026-12-05 phone floor: a 1920 frame is ~390 px on an upright phone — no cinema word under 26 px
    const sizes = [...html.matchAll(/font-size:(\d+(?:\.\d+)?)px/g)].map((m) => Number(m[1]));
    assert.ok(!sizes.length || Math.min(...sizes) >= 26, `${name}: smallest font ${Math.min(...sizes)} px`);
  }
  const ann = run("CinemaAnnotatedSplit", { beat: beat("cinemaAnnotatedSplit", { right: { path: "scenes/x/b.png" }, rightNotes: [{ x: 60, y: 95, text: "the void" }] }) }, art);
  assert.ok(/<svg/.test(ann) && /<line/.test(ann), "connectors drawn");
  for (const m of ann.matchAll(/cy="([\d.]+)"/g)) assert.ok(Number(m[1]) <= 800, `a note point at y ${m[1]} is above the caption band`);
  const K = C_.CINEMA_CAPTION;
  assert.ok(K.band <= 220, "band <= 220");
  assert.ok(1080 - K.bottom - K.maxLines * K.size * K.lineHeight >= 860, "three lines stay under y 860");
  const cap = run("CinemaCaptions", { captions: [{ text: "x y", startFrame: 0, endFrame: 200, words: [{ w: "x", s: 50, e: 70 }, { w: "y", s: 80, e: 90 }] }] }, art);
  assert.ok(/height:220px/.test(cap) && /data-cinema-caption/.test(cap));
  assert.ok(!/color:#3A2A6B/i.test(cap), "the dark accent was lifted for the spoken word");
  const vix = fs.readFileSync(path.join(ROOT, "src/engines/vox/index.tsx"), "utf8");
  assert.ok(/art \? <CinemaCaptions/.test(vix) && /CINEMA_SCENES\[beat\.type\]/.test(vix), "cinema modes only behind meta.artDirection");
});

test("7. softFoley: only between-shot sounds at 0.6 gain; the foley pack travels in every render bundle; sfx stays opt-in", () => {
  const AD = require("./lib/antidote-audio-director");
  const scenes = () => [{ fromFrame: 0, narrative: {}, shot: "chapterCard" }, { fromFrame: 100, narrative: { function: "PAYOFF" }, transition: { type: "pageTurn", frames: 12 } }, { fromFrame: 200, narrative: { function: "CONTRADICTION" }, transition: { type: "fade", frames: 10 } }];
  const loud = AD.directAudioEvents(scenes(), 30, { pack: "foley" }), soft = AD.directAudioEvents(scenes(), 30, { pack: "softFoley" });
  assert.ok(soft.audioEvents.length > 0 && soft.audioEvents.every((e) => AD.SOFT_KEEP.has(e.type)), soft.audioEvents.map((e) => e.type).join(","));
  assert.ok(loud.audioEvents.some((e) => e.type === "ding" || e.type === "thud"), "the full pack still has its hits");
  const kept = soft.audioEvents.find((e) => e.type === "softSwish" || e.type === "pageTurn");
  const orig = loud.audioEvents.find((e) => e.type === kept.type);
  assert.ok(Math.abs(kept.volume - orig.volume * 0.6) < 0.002, "0.6 gain");
  const rb = fs.readFileSync(path.join(ROOT, "scripts/lib/render-bundle.js"), "utf8");
  for (const f of ["book_flip_1", "soft_swish_4", "book_place_2", "leather_drop"]) { assert.ok(rb.includes(`"${f}"`), `${f} in SHARED_ASSETS`); assert.ok(fs.existsSync(path.join(ROOT, `public/sfx/foley/${f}.wav`)), `${f}.wav on disk`); }
  const ae = fs.readFileSync(path.join(COMP, "AudioEngine.tsx"), "utf8");
  assert.ok(/if \(!\(config\.meta as \{ sfx\?: boolean \}\)\.sfx\) return null;/.test(ae), "the whole layer is still opt-in (meta.sfx)");
});

(async () => {
  for (const [n, f] of tests) {
    try { await f(); passed++; console.log(`  ✓ ${n}`); } catch (e) { failed++; console.log(`  ✗ ${n}\n    ${e && e.message}`); }
  }
  console.log(failed ? `${failed} failed, ${passed} passed` : `All ${passed} Antidote Phase 6B (captions + fonts) tests passed.`);
  process.exit(failed ? 1 : 0);
})();
