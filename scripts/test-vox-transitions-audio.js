#!/usr/bin/env node
"use strict";
/**
 * test-vox-transitions-audio.js - Melies Step 2A: the Vox engine's planned seams, audio and captions. esbuild SSR of the real
 * VoxBook (books.generated stubbed) with a recording `remotion` stand-in; no Chromium.
 *   - overlap mounting: a beat with a planned transition mounts `transIn` frames early, its inner Sequence starts at its real
 *     fromFrame; the legacy beat (no transition) is the plain Sequence, DOM unchanged
 *   - the legacy 8f / 6f opacity dip is OFF for any beat.transition != null (a hard cut included) and byte-identical without
 *   - PlaceImage: 12 f crossfade between places (planned films), one-way 1.02 -> 1.07 drift, placeRuns() shape unchanged
 *   - softFoley: no ticks / whooshes, foley files only on non-cut transitions + chapter cards, gain <= 0.096, opt-in
 *   - recipe captions: present -> shared captionRecipe in the bottom band (no backdrop-filter, no transition); absent -> legacy
 *   - focal pushes + heroMoment / staticHold lock in the Vox Scene and CinemaPanel; BackdropImg has no Math.sin
 *   - opt-in MusicBed + RatioSwitch under the captions
 */
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const esbuild = require(require.resolve("esbuild", { paths: [ROOT] }));
const React = require(require.resolve("react", { paths: [ROOT] }));
const { renderToStaticMarkup } = require(require.resolve("react-dom/server", { paths: [ROOT] }));
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const strip = (src) => src.split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join("\n");

let passed = 0, failed = 0;
const tests = [];
const test = (n, f) => tests.push([n, f]);

const box = { frame: 0 };
const real = require(require.resolve("remotion", { paths: [ROOT] }));
const E = (x) => (typeof x === "number" ? x : (t) => t);
const remotionStub = new Proxy({
  ...real,
  useCurrentFrame: () => box.frame, useVideoConfig: () => ({ fps: 30, width: 1920, height: 1080, durationInFrames: 3000 }), staticFile: (x) => x,
  AbsoluteFill: (p) => React.createElement("div", { style: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, ...(p.style || {}) } }, p.children),
  Img: (p) => React.createElement("img", { src: p.src, style: p.style }),
  Audio: (p) => React.createElement("audio", { "data-src": p.src, "data-vol": typeof p.volume === "number" ? p.volume : "fn" }),
  Sequence: (p) => React.createElement("div", { "data-seq": "", "data-from": p.from, "data-dur": p.durationInFrames, "data-name": p.name || "" }, p.children),
  Easing: real.Easing || new Proxy({}, { get: () => E }),
}, { get: (t, k) => (k in t ? t[k] : () => null) });
const stubPlugin = {
  name: "stub-books-generated",
  setup(b) {
    b.onResolve({ filter: /books\.generated$/ }, () => ({ path: "bg-stub", namespace: "stub" }));
    b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: "export const BOOK_PALETTES = {}; export const BOOK_BG_TINT = {};", loader: "ts" }));
  },
};
let M;
async function boot() {
  const code = (await esbuild.build({
    stdin: { contents: `export { VoxBook, seamIn } from "./index"; export { Scene, BackdropImg } from "./shared"; export { PlaceImage, placeRuns } from "./backgrounds"; export { SfxLayer, softFoleyEvents, SOFT_GAIN_MAX } from "./sfx"; export { CinemaPanel } from "./cinema"; export { VoxRecipeCaptions } from "./captions"; export { StatementScene } from "./scenes";`, resolveDir: path.join(ROOT, "src/engines/vox"), loader: "ts" },
    bundle: true, write: false, platform: "node", format: "cjs", jsx: "automatic", plugins: [stubPlugin],
    external: ["react", "react-dom", "remotion", "react/jsx-runtime", "@remotion/*", "zod"], logLevel: "silent",
  })).outputFiles[0].text;
  const mod = { exports: {} };
  new Function("module", "exports", "require", code)(mod, mod.exports, (id) => (id === "remotion" ? remotionStub : id.startsWith("@remotion/") ? new Proxy({}, { get: () => () => ({ fontFamily: "x" }) }) : require(require.resolve(id, { paths: [ROOT] }))));
  M = mod.exports;
}
const html = (C, props, frame) => { box.frame = frame; return renderToStaticMarkup(React.createElement(C, props)); };

const beat = (i, over = {}) => ({ id: `beat-${i}`, type: "statement", fromFrame: i * 120, durationFrames: 120, images: [], props: { text: `Beat ${i} says a thing`, emphasis: ["THING"], keywords: [], anchors: [10] }, ...over });
const caps = [{ text: "caption one", startFrame: 0, endFrame: 400, words: [{ w: "caption", s: 0, e: 20 }, { w: "one", s: 20, e: 40 }] }];
const cfg = (beats, meta = {}) => ({ meta: { audio: "audio/x.mp3", slug: "x", ...meta }, captions: caps, beats });
const seqs = (h) => [...h.matchAll(/data-seq="" data-from="(-?\d+)" data-dur="(\d+)" data-name="([^"]*)"/g)].map((m) => ({ from: Number(m[1]), dur: Number(m[2]), name: m[3] }));

console.log("\nMelies Step 2A - Vox transitions, audio, captions\n");

test("seamIn: only a planned NON-cut transition overlaps (never the first beat, a cut, or a legacy beat)", () => {
  const b = [beat(0, { transition: { type: "dissolve", frames: 12 } }), beat(1), beat(2, { transition: { type: "cut", frames: 0 } }), beat(3, { transition: { type: "wipeLeft", frames: 12 } }), beat(4, { transition: { type: "zoomPush", frames: 500 } })];
  assert.deepStrictEqual([0, 1, 2, 3, 4].map((i) => M.seamIn(b, i)), [0, 0, 0, 12, 120], "the overlap is clamped to the previous beat's length");
});

test("overlap mounting: a planned beat mounts transIn frames early, its inner Sequence is at the real fromFrame; legacy beats are plain", () => {
  const legacy = html(M.VoxBook, { config: cfg([beat(0), beat(1), beat(2)]) }, 0);
  const lb = seqs(legacy).filter((s) => / · statement/.test(s.name));
  assert.deepStrictEqual(lb.map((s) => [s.from, s.dur]), [[0, 120], [120, 120], [240, 120]], "legacy: from = fromFrame, no overlap");
  assert.ok(!/layout/.test(legacy), "legacy DOM has no seam wrapper");
  const planned = html(M.VoxBook, { config: cfg([beat(0, { transition: { type: "cut", frames: 0 } }), beat(1, { transition: { type: "dissolve", frames: 12 } }), beat(2, { transition: { type: "cut", frames: 0, cutKind: "smash" } })]) }, 0);
  const pb = seqs(planned).filter((s) => / · statement/.test(s.name));
  assert.deepStrictEqual(pb.map((s) => [s.from, s.dur]), [[0, 120], [108, 132], [240, 120]], "beat 1 mounts 12 f early and runs 12 f longer; cuts stay put");
  const inner = seqs(planned).filter((s) => s.name === "" && s.from === 12);
  assert.ok(inner.length >= 1 && inner[0].dur === 120, "the beat sits in a Sequence starting transIn frames in (its own clock stays beat-relative)");
});

test("the seam draws: the entry transition styles the arriving beat; the outgoing beat leaves with the next beat's entry (not before a hero moment)", () => {
  const b = (heroNext) => [beat(0), beat(1, { transition: { type: "zoomPush", frames: 12 }, ...(heroNext ? { heroMoment: true } : {}) })];
  // frame 4 of beat 1's mounted sequence = 4 frames into the overlap: the entry style is non-trivial
  const during = html(M.VoxBook, { config: cfg(b(false)) }, 4);
  assert.ok(/scale\(/.test(during), "zoomPush entry/exit transform drawn on the seam");
  // exit window of beat 0 starts at 120 - 12 + 0 = 108 of its own sequence; at frame 112 it is 4 frames in
  const exitHtml = html(M.VoxBook, { config: cfg(b(false)) }, 112);
  const holdHtml = html(M.VoxBook, { config: cfg(b(true)) }, 112);
  assert.notStrictEqual(exitHtml, holdHtml, "stillness before a hero moment: the outgoing beat has no exit motion");
  const src = strip(read("src/engines/vox/index.tsx"));
  assert.ok(/next\.heroMoment === true \|\| next\.transition\?\.type === "matchCut" \|\| next\.transition\?\.cutKind === "smash"/.test(src), "derived from next.transition, never stored");
  assert.ok(!/exitTransition/.test(read("src/engines/vox/schema.ts")), "no exitTransition in the Vox schema");
});

test("opacity dip: beat.transition != null turns the 8f / 6f dip off (a hard cut included); absent = byte-identical legacy", () => {
  const dipped = (b, f) => Number(/opacity:([\d.]+);transform:translateY/.exec(html(M.StatementScene, { beat: b }, f))[1]);
  const legacy = beat(0), planned = beat(0, { transition: { type: "cut", frames: 0 } }), planned2 = beat(0, { transition: { type: "dissolve", frames: 12 } });
  assert.strictEqual(dipped(legacy, 0), 0, "legacy: starts invisible (the dip)");
  assert.ok(dipped(legacy, 4) > 0 && dipped(legacy, 4) < 1);
  assert.strictEqual(dipped(legacy, 119) < 1, true, "legacy: dips out at the end");
  for (const b of [planned, planned2]) { for (const f of [0, 4, 60, 119]) assert.strictEqual(dipped(b, f), 1, `planned seam: opaque at ${f}`); }
  // the legacy transform string is exactly what it was (no focal prefix)
  assert.ok(/transform:translateY\(26px\)/.test(html(M.StatementScene, { beat: legacy }, 0)), "legacy transform unchanged");
  for (const b of [planned, planned2]) for (const f of [0, 3, 9]) assert.ok(/transform:translateY\(0px\)/.test(html(M.StatementScene, { beat: b }, f)), `planned seam: no vertical bounce at ${f}`);
  // cinema: the FadeIn 0.6 -> 1 dip
  const cin = (b, f) => html(M.CinemaPanel, { beat: { ...b, type: "cinemaPanel", images: [{ path: "scenes/x/a.png" }] } }, f);
  assert.ok(/opacity:0\.6/.test(cin(legacy, 0)) && !/opacity:0\.6/.test(cin(planned, 0)), "CinemaPanel: the soft dip is off on a planned seam");
});

test("PlaceImage: 12 f fade between places (planned films), one-way 1.02 -> 1.07 drift; legacy still 1.04; placeRuns shape unchanged", () => {
  const plain = html(M.PlaceImage, { asset: "scenes/x/place.png", paper: "#DAD9D5" }, 0);
  assert.ok(/scale\(1\.04\)/.test(plain) && !/opacity:0/.test(plain), "no props: the old still image");
  const op = (f) => Number(/z-index:0;opacity:([\d.]+)/.exec(html(M.PlaceImage, { asset: "a.png", paper: "#DAD9D5", fadeIn: 12 }, f))[1]);
  assert.deepStrictEqual([op(0), op(6), op(12), op(40)], [0, 0.5, 1, 1], "linear 12 f ramp");
  const sc = (f) => Number(/scale\(([\d.]+)\)/.exec(html(M.PlaceImage, { asset: "a.png", paper: "#DAD9D5", drift: true, runFrames: 300 }, f))[1]);
  assert.ok(Math.abs(sc(0) - 1.02) < 1e-9 && Math.abs(sc(300) - 1.07) < 1e-9 && sc(150) > sc(0) && sc(150) < sc(300) && sc(900) === sc(300), "monotonic, bounded");
  const runs = M.placeRuns([{ fromFrame: 0, durationFrames: 100, place: "a" }, { fromFrame: 100, durationFrames: 100, place: "b" }, { fromFrame: 200, durationFrames: 50 }], { a: "A.png", b: "B.png" }, "a");
  assert.deepStrictEqual(runs, [{ from: 0, frames: 100, asset: "A.png", id: "a" }, { from: 100, frames: 150, asset: "B.png", id: "b" }], "placeRuns() return shape unchanged");
  // in the film: planned seams -> the second place mounts 12 f early; legacy -> exactly at its run
  const meta = { places: { a: "scenes/x/a.png", b: "scenes/x/b.png" }, home: "a" };
  const b = [beat(0, { place: "a" }), beat(1, { place: "b" })];
  const leg = seqs(html(M.VoxBook, { config: cfg(b, meta) }, 0)).filter((s) => /place · /.test(s.name));
  assert.deepStrictEqual(leg.map((s) => [s.from, s.dur]), [[0, 120], [120, 120]], "legacy: unchanged");
  const pl = seqs(html(M.VoxBook, { config: cfg(b.map((x) => ({ ...x, transition: { type: "cut", frames: 0 } })), meta) }, 0)).filter((s) => /place · /.test(s.name));
  assert.deepStrictEqual(pl.map((s) => [s.from, s.dur]), [[0, 120], [108, 132]], "planned: the second place from = run.from - 12");
});

test("softFoley: foley files only on non-cut transitions + chapter cards, never a tick or whoosh, gain <= 0.096, opt-in", () => {
  const b = [beat(0), beat(1, { transition: { type: "cut", frames: 0 } }), beat(2, { transition: { type: "dissolve", frames: 12 }, props: { ...beat(2).props, anchors: [10, 40, 80] } }), beat(3, { transition: { type: "pageTurn", frames: 14 } }), beat(4, { transition: { type: "zoomPush", frames: 10 } })];
  const ev = M.softFoleyEvents(b, [{ index: 0, fromFrame: 0 }, { index: 1, fromFrame: 300 }]);
  assert.deepStrictEqual(ev.map((e) => e.name), ["sfx-soft-beat-2", "sfx-soft-beat-3", "sfx-soft-beat-4", "sfx-soft-chapter-1"], "the cut and the index-0 card are silent");
  for (const e of ev) { assert.ok(/^sfx\/foley\//.test(e.src), e.src); assert.ok(!/tick|whoosh|pop|ding|thud/.test(e.src), e.src); assert.ok(e.gain <= 0.096 + 1e-12 && e.gain > 0, `gain ${e.gain}`); }
  assert.ok(ev.find((e) => e.name === "sfx-soft-beat-3").src.includes("book_flip"), "pageTurn -> a page turn");
  assert.ok(ev.find((e) => e.name === "sfx-soft-chapter-1").src.includes("book_place"), "chapter card -> a book set down");
  assert.ok(M.SOFT_GAIN_MAX <= 0.096);
  for (const e of ev) assert.ok(fs.existsSync(path.join(ROOT, "public", e.src)), `${e.src} is on disk`);
  const render = (props) => html(M.SfxLayer, { beats: b, ...props }, 0);
  assert.strictEqual(render({ enabled: false, pack: "softFoley" }), "", "meta.sfx stays opt-in");
  const soft = render({ enabled: true, pack: "softFoley" });
  assert.ok(!/tick|whoosh/.test(soft) && (soft.match(/<audio/g) || []).length === 3, soft);
  const classic = render({ enabled: true });
  assert.ok(/whoosh\.wav/.test(classic) && /tick\.wav/.test(classic), "the classic pack is unchanged (ticks on late anchors, whoosh on cuts)");
  const idx = strip(read("src/engines/vox/index.tsx"));
  assert.ok(/enabled=\{config\.meta\.sfx === true\} pack=\{config\.meta\.sfxPack\}/.test(idx), "wired behind meta.sfx === true");
});

test("captions: meta.captionRecipe -> recipe captions via the shared modules (bottom band, <= 3 lines, no backdrop-filter / transition); absent -> legacy", () => {
  const recipe = { face: "displayCaps", size: 44, block: "box", align: "center", mark: "underline", edge: "leftBar" };
  const withR = html(M.VoxBook, { config: cfg([beat(0)], { captionRecipe: recipe, fonts: { display: '"Bebas Neue", sans-serif', body: '"Inter", sans-serif' } }) }, 10);
  assert.ok(/data-vox-caption="recipe"/.test(withR) && /data-caption-recipe="displayCaps\.44\.box\.center\.underline\.leftBar"/.test(withR), "recipe captions drawn");
  assert.ok(/bottom:30px/.test(withR) && /Bebas Neue/.test(withR), "bottom band + the DNA display face");
  assert.ok(!/backdrop-filter/.test(withR) && !/transition:/.test(withR), "no backdrop-filter, no CSS transition");
  assert.ok(!/data-vox-caption/.test(html(M.VoxBook, { config: cfg([beat(0)]) }, 10)), "no recipe: the legacy CaptionLayer");
  assert.ok(!/data-cinema-caption/.test(withR), "the recipe replaces the cinema band");
  const CR = require("child_process");
  const CRm = esbuild.buildSync({ stdin: { contents: 'export * from "./captionRecipe";', resolveDir: path.join(ROOT, "src/engines/shared"), loader: "ts" }, bundle: true, write: false, platform: "node", format: "cjs", external: ["@remotion/*"], logLevel: "silent" }).outputFiles[0].text;
  const mm = { exports: {} }; new Function("module", "exports", "require", CRm)(mm, mm.exports, (id) => (id.startsWith("@remotion/") ? { loadFont: () => ({}) } : require(id)));
  for (const lines of [1, 2, 3]) for (const block of mm.exports.CAPTION_AXES.block) assert.ok(mm.exports.blockTop({ ...recipe, block }, lines) >= 832, `${block}/${lines} lines: top >= 832`);
  void CR;
  const src = strip(read("src/engines/vox/captions.tsx"));
  assert.ok(!/backdropFilter/.test(src) && !/\btransition\s*:/.test(src), "captions.tsx: zero backdropFilter, zero CSS transition");
});

test("focal pushes + lock: the Vox Scene applies camera.focalPushes; heroMoment / staticHold are locked off; BackdropImg has no sin()", () => {
  const f = (b, frame) => /transform:([^"]*)translateY/.exec(html(M.StatementScene, { beat: b }, frame))[1];
  const pushed = beat(0, { transition: { type: "cut", frames: 0 }, camera: { focalPushes: [{ at: 20, zoom: 1.3, panX: 60, ease: "crash" }] } });
  assert.strictEqual(f(pushed, 10), "", "before the push: no transform");
  assert.ok(/translate\(-60\.00px, 0\.00px\) scale\(1\.3000\) $/.test(f(pushed, 40)), `after the crash push: ${f(pushed, 40)}`);
  assert.strictEqual(f(pushed, 40), f(pushed, 110), "crash: dead-locked after arrival");
  for (const lock of [{ heroMoment: true }, { staticHold: true }]) assert.strictEqual(f({ ...pushed, ...lock }, 40), "", `${Object.keys(lock)[0]}: locked off`);
  assert.strictEqual(f(beat(0), 40), "", "no focalPushes: nothing added");
  const cin = (b, frame) => html(M.CinemaPanel, { beat: { ...b, type: "cinemaPanel", images: [{ path: "scenes/x/a.png" }] } }, frame);
  assert.ok(/scale\(1\.3000\)/.test(cin(pushed, 40)) && !/scale\(1\.3000\)/.test(cin({ ...pushed, heroMoment: true }, 40)), "CinemaPanel follows the same rule");
  const tx = (fr) => Number(/translateX\((-?[\d.]+)px\)/.exec(html(M.BackdropImg, { asset: "a.png" }, fr))[1]);
  let prev = -Infinity; for (let fr = 0; fr <= 1200; fr += 20) { assert.ok(tx(fr) >= prev - 1e-9, `monotonic at ${fr}`); prev = tx(fr); }
  assert.ok(tx(1200) <= 14 + 1e-9 && tx(0) >= -14 - 1e-9, "bounded");
  assert.ok(!/Math\.sin/.test(strip(read("src/engines/vox/shared.tsx"))), "no Math.sin in vox/shared.tsx");
});

test("meta.musicBed (opt-in) and the RatioSwitch matte under the captions", () => {
  assert.ok(!/<audio data-src="sfx\/beds/.test(html(M.VoxBook, { config: cfg([beat(0)]) }, 10)), "no bed by default");
  assert.ok(/data-src="sfx\/beds\/noirLow\.wav"/.test(html(M.VoxBook, { config: cfg([beat(0)], { musicBed: { bed: "noirLow", mode: "hookOnly" } }) }, 10)), "opt-in bed mounts");
  const rs = html(M.VoxBook, { config: cfg([beat(0), beat(1, { ratioSwitch: "2.39:1", heroMoment: true })]) }, 200);
  assert.ok(/data-ratio-switch="2\.39:1"/.test(rs) && (rs.match(/background:#060607/g) || []).length === 2, "the matte is drawn on the authored beat");
  assert.ok(rs.indexOf("data-ratio-switch") > 0, "present");
  assert.ok(!/data-ratio-switch/.test(html(M.VoxBook, { config: cfg([beat(0), beat(1)]) }, 200)), "never injected");
  const src = read("src/engines/vox/index.tsx");
  assert.ok(src.indexOf("<RatioSwitch") > src.indexOf("<VoxRecipeCaptions") && src.indexOf("<MusicBed") > src.indexOf("<Audio src"), "mounted below the captions; the bed under <Audio>");
  assert.ok(/art \? <CinemaCaptions/.test(src) && /CINEMA_SCENES\[beat\.type\]/.test(src), "test-antidote-phase6b-captions' anchors in vox/index.tsx");
});

(async () => {
  await boot();
  for (const [n, f] of tests) { try { await f(); passed++; console.log(`  PASS  ${n}`); } catch (e) { failed++; console.log(`  FAIL  ${n}\n        ${String(e && e.stack || e).split("\n").slice(0, 5).join("\n        ")}`); } }
  console.log(`\n${passed}/${passed + failed} passed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
