#!/usr/bin/env node
"use strict";
/**
 * test-shared-transitions-ratio.js - Melies Step 2A: the shared cross-engine cinema primitives (src/engines/shared/).
 * esbuild SSR + pure checks, no render:
 *   - the four moved modules (Transition, MusicBed, dnaFonts, captionRecipe) leave 1-line shims in antidote/components and
 *     the shared folder imports neither engine
 *   - cutKind rides on the transition schema; NO new transitionType; staticHold / ratioSwitch / focalPushes / hookOnly parse
 *   - evalFocalPushes: measured / crash (dead-locked after) / axial, heroMoment + staticHold lock, pan/zoom clamped
 *   - RatioSwitch: pure scaleY matte, 138 px #060607 bars, fullBleed16x9 only, FrameAndSurface stays hook-free
 *   - MusicBed: 4-arg bedVolume unchanged, hookOnly ends AT hookEndSec (69 s -> 75 s), meta.musicBed stays opt-in
 *   - the wiring landmines (index.tsx substrings the older tests pin)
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

const frameBox = { frame: 0 };
const real = require(require.resolve("remotion", { paths: [ROOT] }));
const remotionStub = new Proxy({ ...real, useCurrentFrame: () => frameBox.frame, useVideoConfig: () => ({ fps: 30, width: 1920, height: 1080, durationInFrames: 9000 }), staticFile: (x) => x,
  Audio: (p) => React.createElement("audio", { "data-src": p.src }), AbsoluteFill: (p) => React.createElement("div", { style: p.style }, p.children) }, { get: (t, k) => (k in t ? t[k] : () => null) });
function load(entry, resolveDir = path.join(ROOT, "src/engines/shared")) {
  const code = esbuild.buildSync({ stdin: { contents: entry, resolveDir, loader: "tsx" }, bundle: true, write: false, platform: "node", format: "cjs", jsx: "automatic",
    external: ["react", "react-dom", "remotion", "react/jsx-runtime", "@remotion/*", "zod"], logLevel: "silent" }).outputFiles[0].text;
  const mod = { exports: {} };
  new Function("module", "exports", "require", code)(mod, mod.exports, (id) => (id === "remotion" ? remotionStub : id.startsWith("@remotion/") ? { loadFont: () => ({ fontFamily: "x" }) } : require(require.resolve(id, { paths: [ROOT] }))));
  return mod.exports;
}
const html = (C, props, frame) => { frameBox.frame = frame; return renderToStaticMarkup(React.createElement(C, props)); };

console.log("\nMelies Step 2A - shared transitions / camera / ratio / music bed\n");

test("A. the four modules moved to src/engines/shared with 1-line shims; shared imports neither engine", () => {
  for (const [f, ext] of [["Transition", "tsx"], ["MusicBed", "tsx"], ["dnaFonts", "ts"], ["captionRecipe", "ts"]]) {
    assert.ok(fs.existsSync(path.join(ROOT, `src/engines/shared/${f}.${ext}`)), `shared/${f}.${ext}`);
    assert.strictEqual(read(`src/engines/antidote/components/${f}.${ext}`).trim(), `export * from "../../shared/${f}";`, `${f} shim is one line`);
  }
  for (const f of fs.readdirSync(path.join(ROOT, "src/engines/shared"))) {
    const code = strip(read(`src/engines/shared/${f}`));
    assert.ok(!/from "\.\.\/(antidote|vox)\//.test(code), `${f} imports no engine`);
  }
  // vox -> antidote coupling for these four is gone
  for (const f of fs.readdirSync(path.join(ROOT, "src/engines/vox")).filter((x) => /\.tsx?$/.test(x))) {
    assert.ok(!/antidote\/components\/(captionRecipe|dnaFonts|MusicBed|Transition)/.test(read(`src/engines/vox/${f}`)), `vox/${f} reads the shared modules`);
  }
  // the old module paths still resolve to the same functions
  const old = load('export { transitionRender } from "../antidote/components/Transition"; export { bedVolume } from "../antidote/components/MusicBed"; export { ensureContrast } from "../antidote/components/captionRecipe"; export { weightFor } from "../antidote/components/dnaFonts";');
  const nu = load('export { transitionRender } from "./Transition"; export { bedVolume } from "./MusicBed"; export { ensureContrast } from "./captionRecipe"; export { weightFor } from "./dnaFonts";');
  assert.strictEqual(JSON.stringify(old.transitionRender({ type: "wipeLeft", frames: 12 }, 4)), JSON.stringify(nu.transitionRender({ type: "wipeLeft", frames: 12 }, 4)));
  assert.strictEqual(old.ensureContrast("#777777", "#808080", 7), nu.ensureContrast("#777777", "#808080", 7));
});

test("B. cutKind rides on the transition schema; no new transitionType; staticHold / ratioSwitch / focalPushes / musicBed parse", () => {
  const S = load('export * from "../antidote/schema";');
  const head = require("child_process").execFileSync("git", ["show", "HEAD:src/engines/antidote/schema.ts"], { cwd: ROOT, encoding: "utf8", maxBuffer: 64 << 20 });
  const enumOf = (src) => [...src.match(/export const transitionType = z\.enum\(\[([\s\S]*?)\]\)/)[1].replace(/\/\/.*$/gm, "").matchAll(/"([A-Za-z]+)"/g)].map((m) => m[1]);
  assert.deepStrictEqual(enumOf(read("src/engines/antidote/schema.ts")), enumOf(head), "the transitionType enum is untouched");
  assert.strictEqual(enumOf(head).length, 26, "26 transition types");
  for (const cutKind of ["axial", "smash"]) assert.deepStrictEqual(S.transitionSchema.parse({ type: "cut", frames: 0, cutKind }), { type: "cut", frames: 0, cutKind });
  assert.deepStrictEqual(S.transitionSchema.parse({ type: "cut", frames: 0 }), { type: "cut", frames: 0 }, "cutKind optional");
  assert.throws(() => S.transitionSchema.parse({ type: "cut", frames: 0, cutKind: "jump" }));
  const cam = S.cameraSchema.parse({ focalPushes: [{ at: 30, zoom: 1.3, panX: 40, ease: "crash", cue: "the card" }] });
  assert.strictEqual(cam.focalPushes[0].ease, "crash");
  assert.deepStrictEqual(S.cameraSchema.parse({}).focalPushes, undefined, "absent stays absent");
  const sch = read("src/engines/antidote/schema.ts");
  assert.ok(/staticHold: z\.boolean\(\)\.optional\(\)/.test(sch) && /ratioSwitch: z\.union/.test(sch) && /musicBed: z\.union/.test(sch) && /cinematography: z\.object/.test(sch));
  assert.ok(!/exitTransition/.test(strip(sch)), "exitTransition is never stored in the config schema");
  const vox = read("src/engines/vox/schema.ts");
  assert.ok(/transition\?: VoxTransition/.test(vox) && /heroMoment\?: boolean/.test(vox) && /staticHold\?: boolean/.test(vox) && /ratioSwitch\?: VoxRatioSwitch/.test(vox) && /focalPushes\?: VoxFocalPush\[\]/.test(vox));
  for (const k of ["sfxPack", "musicBed", "captionRecipe", "fonts", "cinematography"]) assert.ok(new RegExp(`${k}\\?:`).test(vox), `Vox meta.${k}`);
});

test("C. a cutKind cut renders as the plain cut; the exit of a cut stays {}", () => {
  const T = load('export * from "./Transition";');
  for (const cutKind of ["axial", "smash", undefined]) {
    assert.deepStrictEqual(T.transitionRender({ type: "cut", frames: 0, ...(cutKind ? { cutKind } : {}) }, 0), { style: {}, overlay: null });
    assert.deepStrictEqual(T.transitionExit({ type: "cut", frames: 0, ...(cutKind ? { cutKind } : {}) }, 0, 12), {});
  }
});

const C = load('export * from "./camera";');
test("D. evalFocalPushes: measured - out(poly3) over 24 f, lands exactly, monotonic", () => {
  const p = [{ at: 30, zoom: 1.4, panX: 100, panY: -50 }];
  assert.deepStrictEqual(C.evalFocalPushes(29, 300, p), { zoom: 1, panX: 0, panY: 0 }, "before the push: rest");
  const mid = C.evalFocalPushes(30 + 12, 300, p), end = C.evalFocalPushes(30 + 24, 300, p);
  assert.deepStrictEqual(end, { zoom: 1.4, panX: 100, panY: -50 }, "lands on its target at at + 24");
  assert.ok(mid.zoom > 1 + 0.4 * 0.5, `ease-out: past the halfway point at the half (${mid.zoom})`);
  let prev = 1;
  for (let f = 30; f <= 60; f++) { const z = C.evalFocalPushes(f, 300, p).zoom; assert.ok(z >= prev - 1e-9, `monotonic at ${f}`); prev = z; }
  assert.deepStrictEqual(C.evalFocalPushes(250, 300, p), end, "held after");
  assert.strictEqual(C.evalFocalPushes(30 + 6, 300, [{ at: 30, zoom: 1.4, dur: 6 }]).zoom, 1.4, "an explicit dur");
});
test("D. evalFocalPushes: crash - 10 f snap, then DEAD-LOCKED (zero drift or jitter after arrival)", () => {
  const p = [{ at: 40, zoom: 1.5, panX: 80, ease: "crash" }];
  const arrived = C.evalFocalPushes(50, 400, p);
  assert.deepStrictEqual(arrived, { zoom: 1.5, panX: 80, panY: 0 }, "arrives in 10 frames");
  for (let f = 50; f < 400; f += 7) assert.deepStrictEqual(C.evalFocalPushes(f, 400, p), arrived, `frame ${f} identical (no drift)`);
  const early = C.evalFocalPushes(44, 400, p).zoom;
  assert.ok(early > 1 && early < 1.5 && early < 1.25, `inOut(poly4): still slow at 40 % of the way (${early})`);
});
test("D. evalFocalPushes: axial - an instant snap at `at`, no optical trail", () => {
  const p = [{ at: 60, zoom: 1.6, panX: -120, panY: 30, ease: "axial" }];
  assert.deepStrictEqual(C.evalFocalPushes(59, 300, p), { zoom: 1, panX: 0, panY: 0 });
  assert.deepStrictEqual(C.evalFocalPushes(60, 300, p), { zoom: 1.6, panX: -120, panY: 30 }, "the very frame");
  assert.deepStrictEqual(C.evalFocalPushes(61, 300, p), C.evalFocalPushes(300, 300, p));
});
test("D. evalFocalPushes: heroMoment / staticHold lock off; pushes compose; the artwork always covers the frame", () => {
  const p = [{ at: 10, zoom: 1.5, panX: 200 }];
  for (const o of [{ heroMoment: true }, { staticHold: true }]) assert.deepStrictEqual(C.evalFocalPushes(200, 300, p, o), { zoom: 1, panX: 0, panY: 0 });
  assert.deepStrictEqual(C.evalFocalPushes(5, 300, null), { zoom: 1, panX: 0, panY: 0 });
  // two pushes: the second eases from where the first left the camera
  const two = [{ at: 10, zoom: 1.2, ease: "axial" }, { at: 100, zoom: 1.5, dur: 20 }];
  assert.strictEqual(C.evalFocalPushes(99, 300, two).zoom, 1.2);
  const mid = C.evalFocalPushes(110, 300, two).zoom;
  assert.ok(mid > 1.2 && mid < 1.5, `second push in flight (${mid})`);
  assert.strictEqual(C.evalFocalPushes(120, 300, two).zoom, 1.5);
  // clamp: zoom 1.2 leaves (1.2 - 1) x 960 = 192 px / 108 px of room each side; zoom < 1 is 1
  const wild = C.evalFocalPushes(100, 300, [{ at: 0, zoom: 1.2, panX: 9999, panY: -9999, ease: "axial" }]);
  assert.strictEqual(wild.zoom, 1.2); assert.ok(Math.abs(wild.panX - 192) < 1e-6 && Math.abs(wild.panY + 108) < 1e-6, JSON.stringify(wild));
  assert.strictEqual(C.evalFocalPushes(100, 300, [{ at: 0, zoom: 0.5, panX: 50, ease: "axial" }]).panX, 0, "zoom 1: no room to pan");
  for (let f = 0; f < 200; f += 3) { const s = C.evalFocalPushes(f, 300, [{ at: 20, zoom: 1.3, panX: 500, panY: 500, ease: "crash" }]); assert.ok(Math.abs(s.panX) <= (s.zoom - 1) * 960 + 1e-9 && Math.abs(s.panY) <= (s.zoom - 1) * 540 + 1e-9, `covers at ${f}`); }
  assert.ok(!/Math\.random|Math\.sin/.test(strip(read("src/engines/shared/camera.ts"))), "pure and deterministic");
});

const R = load('export * from "./RatioSwitch";');
test("E. RatioSwitch: pure scaleY matte, 138 px #060607 bars, 20 f inOut(cubic), authored only", () => {
  assert.strictEqual(R.RATIO_MATTE_PX, 138);
  assert.strictEqual(R.ratioTarget("2.39:1"), "2.39:1"); assert.strictEqual(R.ratioTarget({ to: "16:9" }), "16:9"); assert.strictEqual(R.ratioTarget("4:3"), null); assert.strictEqual(R.ratioTarget(undefined), null);
  const items = [{ fromFrame: 0 }, { fromFrame: 100, ratioSwitch: "2.39:1" }, { fromFrame: 300 }, { fromFrame: 400, ratioSwitch: { to: "2.39:1", at: 10, dur: 30 } }, { fromFrame: 600 }];
  const ev = R.ratioEvents(items);
  assert.deepStrictEqual(ev, [{ frame: 100, to: "2.39:1", dur: 20 }, { frame: 300, to: "16:9", dur: 20 }, { frame: 410, to: "2.39:1", dur: 30 }, { frame: 600, to: "16:9", dur: 20 }]);
  assert.strictEqual(R.ratioMatte(99, ev), 0); assert.strictEqual(R.ratioMatte(120, ev), 1); assert.strictEqual(R.ratioMatte(250, ev), 1);
  const m = [100, 105, 110, 115, 120].map((f) => R.ratioMatte(f, ev));
  assert.deepStrictEqual(m.slice().sort((a, b) => a - b), m, "monotonic closing");
  assert.ok(Math.abs(R.ratioMatte(110, ev) - 0.5) < 1e-9, "inOut(cubic) is 0.5 at the midpoint");
  assert.strictEqual(R.ratioMatte(305, ev) < 1 && R.ratioMatte(305, ev) > 0, true, "opens again at the next plain scene");
  assert.strictEqual(R.ratioMatte(330, ev), 0);
  assert.strictEqual(R.ratioMatte(425, ev) > 0 && R.ratioMatte(425, ev) < 1, true, "an authored at / dur is honoured");
  assert.deepStrictEqual(R.ratioEvents([{ fromFrame: 0 }, { fromFrame: 50 }]), [], "nothing authored = no events (never auto-injected)");
  const open = html(R.RatioSwitch, { frame: "fullBleed16x9", items }, 200);
  assert.ok(/data-ratio-switch="2\.39:1"/.test(open) && (open.match(/height:138px/g) || []).length === 2 && (open.match(/background:#060607/g) || []).length === 2, open);
  assert.ok(/transform:scaleY\(1\);transform-origin:top/.test(open) && /transform:scaleY\(1\);transform-origin:bottom/.test(open), "pure CSS scaleY, from each edge");
  assert.ok(!/(transition|backdrop-filter|filter):/.test(open) && !/<img|scale\(/.test(open.replace(/scaleY/g, "")), "never touches the picture");
  const half = html(R.RatioSwitch, { frame: "fullBleed16x9", items }, 110);
  assert.ok(/scaleY\(0\.5\)/.test(half) && /data-ratio-switch="moving"/.test(half));
  assert.strictEqual(html(R.RatioSwitch, { frame: "fullBleed16x9", items }, 50), "", "closed: nothing drawn");
});
test("E. RatioSwitch: fullBleed16x9 only (never inside matBoard / a standing anamorphic frame); FrameAndSurface stays hook-free", () => {
  const items = [{ fromFrame: 0, ratioSwitch: "2.39:1" }];
  assert.strictEqual(html(R.RatioSwitch, { frame: "matBoard", items }, 100), "");
  assert.strictEqual(html(R.RatioSwitch, { frame: "anamorphic239", items }, 100), "");
  assert.ok(html(R.RatioSwitch, { frame: undefined, items }, 100).includes("data-ratio-switch"), "no frame named = fullBleed16x9");
  assert.strictEqual(R.frameForRatio("fullBleed16x9", "2.39:1"), "anamorphic239"); assert.strictEqual(R.frameForRatio("matBoard", "2.39:1"), "matBoard"); assert.strictEqual(R.frameForRatio("fullBleed16x9", "16:9"), "fullBleed16x9");
  assert.ok(!/useCurrentFrame|Math\.random/.test(read("src/engines/antidote/components/FrameAndSurface.tsx")), "FrameAndSurface.tsx: no useCurrentFrame, no Math.random (test-antidote-phase5a-dna.js:119)");
  const LG = load('export { safeReadTop, resolveStageLayout, frameTopInset } from "../antidote/components/layoutGrammar";');
  assert.strictEqual(LG.safeReadTop("centered", "fullBleed16x9", "2.39:1"), 156, "a 2.39:1 scene reads under the 156 px matte inset");
  assert.strictEqual(LG.safeReadTop("centered", "fullBleed16x9"), 56, "no ratioSwitch: unchanged");
  assert.strictEqual(LG.safeReadTop("centered", "matBoard", "2.39:1"), 56, "not on a matBoard film");
  assert.ok(LG.resolveStageLayout({ layoutGrammar: "centered" }, "2.39:1").contentBox.top >= 156 - 1);
  assert.strictEqual(LG.frameTopInset("anamorphic239"), 156);
  const ix = read("src/engines/antidote/index.tsx");
  const zi = /<RatioSwitch frame=\{artDir\?\.frame\}[^>]*zIndex=\{(\d+)\}/.exec(ix);
  assert.ok(zi && Number(zi[1]) < 20, "Antidote: the matte is UNDER the captions (CaptionLayer is z 20)");
  assert.ok(ix.indexOf("<SurfaceTexture />") < ix.indexOf("<RatioSwitch") && ix.indexOf("<RatioSwitch") < ix.indexOf("<CaptionLayer"), "after <SurfaceTexture />, before <CaptionLayer>");
  assert.ok(/zIndex = 15/.test(read("src/engines/shared/RatioSwitch.tsx")), "the default z is 15");
  assert.ok(/zIndex=\{40\}/.test(read("src/engines/vox/index.tsx")), "Vox: z 40, under the captions (z 55)");
  assert.ok(/zIndex: 20/.test(read("src/engines/antidote/components/CaptionLayer.tsx")));
  assert.ok(html(R.RatioSwitch, { frame: "fullBleed16x9", items: [{ fromFrame: 0, ratioSwitch: "2.39:1" }] }, 100).includes("z-index:15"), "rendered z-index 15 by default");
});

const MB = load('export * from "./MusicBed";');
test("F. MusicBed: 4-arg bedVolume unchanged; hookOnly fades 69 s -> 75 s and is 0 after; opt-in by data", () => {
  const caps = [{ startFrame: 300, endFrame: 600 }, { startFrame: 2000, endFrame: 2300 }];
  for (const f of [0, 30, 200, 294, 450, 1500, 2100, 4000, 8990, 8999]) {
    assert.strictEqual(MB.bedVolume(f, 9000, caps), MB.bedVolume(f, 9000, caps, MB.BED_GAIN, undefined), `${f}: 4-arg = 5th undefined`);
    assert.strictEqual(MB.bedVolume(f, 9000, caps, 0.2, { mode: "full" }), MB.bedVolume(f, 9000, caps, 0.2), `${f}: mode full = no opts`);
  }
  const ho = { mode: "hookOnly", fps: 30 };
  const base = (f) => MB.bedVolume(f, 9000, caps, MB.BED_GAIN);
  assert.strictEqual(MB.bedVolume(68 * 30, 9000, caps, MB.BED_GAIN, ho), base(68 * 30), "full until 69 s");
  assert.ok(Math.abs(MB.bedVolume(72 * 30, 9000, caps, MB.BED_GAIN, ho) - base(72 * 30) * 0.5) < 1e-9, "half at 72 s");
  assert.strictEqual(MB.bedVolume(75 * 30, 9000, caps, MB.BED_GAIN, ho), 0, "0 AT 75 s");
  assert.strictEqual(MB.bedVolume(75 * 30 + 1, 9000, caps, MB.BED_GAIN, ho), 0);
  assert.strictEqual(MB.bedVolume(120 * 30, 9000, caps, MB.BED_GAIN, ho), 0, "silent for the rest of the film");
  let prev = Infinity; for (let f = 69 * 30; f <= 75 * 30; f++) { const v = MB.bedVolume(f, 9000, [], MB.BED_GAIN, ho); assert.ok(v <= prev + 1e-12, `non-increasing at ${f}`); prev = v; }
  assert.strictEqual(MB.bedVolume(40 * 30, 9000, [], MB.BED_GAIN, { mode: "hookOnly", fps: 30, hookEndSec: 40, fadeOutSec: 4 }), 0, "custom hookEndSec");
  assert.ok(MB.bedVolume(38 * 30, 9000, [], MB.BED_GAIN, { mode: "hookOnly", fps: 30, hookEndSec: 40, fadeOutSec: 4 }) > 0);
  assert.deepStrictEqual(MB.parseBed("noirLow"), { id: "noirLow", gain: MB.BED_GAIN, opts: { mode: "full", hookEndSec: undefined, fadeOutSec: undefined } });
  assert.strictEqual(MB.parseBed({ bed: "warmPad", mode: "hookOnly", hookEndSec: 60 }).opts.mode, "hookOnly");
  assert.strictEqual(MB.parseBed({ bed: "warmPad", gain: 9 }).gain, 0.5, "gain still clamped");
  assert.strictEqual(MB.parseBed("nope"), null); assert.strictEqual(MB.parseBed(undefined), null);
  assert.strictEqual(html(MB.MusicBed, { bed: undefined, captions: [] }, 0), "", "absent = no bed (meta.musicBed stays off by default)");
  assert.ok(html(MB.MusicBed, { bed: "noirLow", captions: [] }, 0).includes("sfx/beds/noirLow.wav"));
  for (const f of ["src/engines/antidote/index.tsx", "src/engines/vox/index.tsx"]) assert.ok(/<MusicBed bed=\{/.test(read(f)), `${f} mounts the opt-in bed`);
});

test("G. wiring landmines: the exact exitTransition substring + smash; Scene focal / lock; no exitTransition in JSON", () => {
  const ix = read("src/engines/antidote/index.tsx");
  assert.ok(/heroMoment\?: boolean \}\)\.heroMoment === true \|\| nextTransition\?\.type === "matchCut"/.test(ix), "the 5b regex still matches");
  assert.ok(/nextTransition\?\.type === "matchCut" \|\| \(nextTransition as \{ cutKind\?: string \} \| undefined\)\?\.cutKind === "smash"/.test(ix), "smash appended AFTER matchCut");
  const sc = read("src/engines/antidote/components/Scene.tsx");
  assert.ok(/evalFocalPushes\(local, scene\.durationFrames, focalPushes\)/.test(sc) && /heroMoment\?: boolean \}\)\.heroMoment === true \|\| \(scene as \{ staticHold\?: boolean \}\)\.staticHold === true/.test(sc), "focal pushes + the lock");
  assert.ok(/: cam0;/.test(sc), "no focalPushes + not locked = the old camera, untouched");
});

(async () => {
  for (const [n, f] of tests) { try { await f(); passed++; console.log(`  PASS  ${n}`); } catch (e) { failed++; console.log(`  FAIL  ${n}\n        ${String(e && e.stack || e).split("\n").slice(0, 5).join("\n        ")}`); } }
  console.log(`\n${passed}/${passed + failed} passed`);
  process.exit(failed ? 1 : 0);
})();
