#!/usr/bin/env node
/**
 * test-antidote-phase5b-transitions.js — Antidote 10x Phase 5b "two-sided cinema seams".
 *  (a) every pre-existing transition's ENTRY render is byte-identical to Transition.tsx at git HEAD
 *  (b) transitionExit: direction / scale sign follows the entry (velocity matching, Z scale-sign rule); {} for cut/dissolve
 *  (c) the five new types render at 0 / mid / end without throwing and end fully revealed
 *  (d) wiring: index.tsx passes exitTransition (+ stillness before climax), Scene.tsx mounts AtmosphereOverlay in 3 branches
 * Pure node + esbuild (seconds). Run: node scripts/test-antidote-phase5b-transitions.js
 */
"use strict";
const assert = require("assert");
const path = require("path");
const fs = require("fs");
const os = require("os");
const { execFileSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
process.env.NODE_PATH = path.join(ROOT, "node_modules");
require("module").Module._initPaths();
const esbuild = require(path.join(ROOT, "node_modules", "esbuild"));
const React = require(path.join(ROOT, "node_modules", "react"));
const { renderToStaticMarkup } = require(path.join(ROOT, "node_modules", "react-dom", "server"));

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "antidote-p5b-"));
function loadTs(entry, tag) {
  const out = path.join(TMP, `${tag}.cjs`);
  esbuild.buildSync({ entryPoints: [entry], bundle: true, platform: "node", format: "cjs", outfile: out, external: ["react", "remotion", "zod", "@remotion/*"], jsx: "automatic", logLevel: "silent" });
  return require(out);
}

const TRANS_REL = "src/engines/antidote/components/Transition.tsx";
const cur = loadTs(path.join(ROOT, TRANS_REL), "transition-current");
// The byte-identity baseline is Transition.tsx as it was BEFORE Melies 2A moved it to src/engines/shared (that commit's
// parent, 8d63f0a6): at HEAD the antidote path is a one-line re-export, so HEAD's own file would compare the code with
// itself. A checkout that does not have the base commit (a shallow clone) falls back to HEAD's file (the shared module).
const SHARED_REL = "src/engines/shared/Transition.tsx";
const BASELINE_REFS = [["8d63f0a6", TRANS_REL], ["HEAD", TRANS_REL], ["HEAD", SHARED_REL]];
let headSrc = null;
for (const [ref, rel] of BASELINE_REFS) {
  try {
    const src = execFileSync("git", ["show", `${ref}:${rel}`], { cwd: ROOT, encoding: "utf8", maxBuffer: 16 << 20, stdio: ["ignore", "pipe", "ignore"] });
    if (/^\s*export \* from/.test(src)) continue; // a re-export shim is not a baseline
    headSrc = src; break;
  } catch { /* ref or path not there */ }
}
assert.ok(headSrc, "a baseline Transition.tsx exists");
const headDir = path.join(TMP, "head", "components");
fs.mkdirSync(headDir, { recursive: true });
fs.writeFileSync(path.join(TMP, "head", "schema.ts"), "export type TransitionSpec = { type: string; frames: number; color?: string };\n");
fs.writeFileSync(path.join(headDir, "Transition.tsx"), headSrc);
const head = loadTs(path.join(headDir, "Transition.tsx"), "transition-head");

// the transition types that existed at HEAD (parsed from HEAD's schema enum, minus Phase 5b's five)
const NEW = ["matchCut", "inkBleed", "filmSplice", "irisShutter", "venetianWipe"];
const headSchema = execFileSync("git", ["show", "HEAD:src/engines/antidote/schema.ts"], { cwd: ROOT, encoding: "utf8", maxBuffer: 64 << 20 });
const enumBody = headSchema.match(/export const transitionType = z\.enum\(\[([\s\S]*?)\]\)/)[1].replace(/\/\/.*$/gm, "");
const OLD = [...enumBody.matchAll(/"([A-Za-z]+)"/g)].map((m) => m[1]).filter((t) => !NEW.includes(t));

const snap = (r) => JSON.stringify({ style: r.style, overlay: r.overlay == null ? null : renderToStaticMarkup(React.createElement(React.Fragment, null, r.overlay)) });

let passed = 0, failed = 0;
const tests = [];
const test = (n, f) => tests.push([n, f]);

test("(a) every pre-existing type: entry render byte-identical to git HEAD for frames 0..frames", () => {
  assert.ok(OLD.length >= 21, `pre-existing types parsed (${OLD.length})`);
  let n = 0;
  for (const type of OLD) {
    for (const frames of [1, 8, 12, 18]) {
      for (const color of [undefined, "#F7C948"]) {
        const spec = { type, frames, ...(color ? { color } : {}) };
        for (let f = -1; f <= frames + 1; f++) {
          assert.strictEqual(snap(cur.transitionRender(spec, f)), snap(head.transitionRender(spec, f)), `${type} frames=${frames} color=${color} f=${f}`);
          n++;
        }
      }
    }
  }
  console.log(`        ${OLD.length} types, ${n} frame snapshots identical`);
});

// the entry's motion direction: sign of (value at the end − value at the start) of translateX/Y and scale
const num = (re, s) => { const m = s && s.match(re); return m ? parseFloat(m[1]) : null; };
const tx = (s) => num(/translateX\((-?[\d.]+)%\)/, s);
const scl = (s) => num(/scale\((-?[\d.]+)\)/, s);
function entryVelocity(type, pick) {
  const a = pick(cur.transitionRender({ type, frames: 12 }, 0).style.transform);
  const b = pick(cur.transitionRender({ type, frames: 12 }, 11).style.transform);
  return Math.sign(b - a);
}
function exitVelocity(type, pick, base) {
  const a = pick(cur.transitionExit({ type, frames: 12 }, 0, 12).style?.transform) ?? base;
  const b = pick(cur.transitionExit({ type, frames: 12 }, 11, 12).style.transform);
  return Math.sign(b - a);
}

test("(b) transitionExit: direction / scale sign matches the entry; {} for cut and dissolve", () => {
  for (const type of ["slideCarryLeft", "whipLeft", "whipRight", "whipPan", "pushThrough"]) {
    const ev = entryVelocity(type, tx), xv = exitVelocity(type, tx, 0);
    assert.ok(ev !== 0 && ev === xv, `${type}: entry moves ${ev}, exit moves ${xv}`);
    const end = tx(cur.transitionExit({ type, frames: 12 }, 12, 12).style.transform);
    assert.ok(Math.abs(Math.abs(end) - 12) < 1e-6, `${type}: exit travels 12% (got ${end})`);
  }
  for (const type of ["zoomPush", "zoomPull", "pushThrough"]) {
    const ev = entryVelocity(type, scl), xv = exitVelocity(type, scl, 1);
    assert.ok(ev !== 0 && ev === xv, `${type}: Z scale-sign rule — entry scale ${ev}, exit scale ${xv}`);
  }
  assert.ok(scl(cur.transitionExit({ type: "zoomPush", frames: 12 }, 12, 12).style.transform) > 1, "zoomPush dives: both UP");
  assert.ok(scl(cur.transitionExit({ type: "zoomPull", frames: 12 }, 12, 12).style.transform) < 1, "zoomPull inverse: both DOWN");
  // power4.in: still at the start, fastest at the join
  const x = (f) => tx(cur.transitionExit({ type: "slideCarryLeft", frames: 12 }, f, 12).style?.transform) ?? 0;
  assert.ok(Math.abs(x(1) - x(0)) < Math.abs(x(12) - x(11)), "the exit accelerates into the seam");
  // filmSplice: lockstep — outgoing bottom edge meets incoming top edge (within the 2 px register offset)
  for (let f = 0; f <= 12; f++) {
    const out = num(/translateY\((-?[\d.]+)%\)/, cur.transitionExit({ type: "filmSplice", frames: 12 }, f, 12).style.transform);
    const inc = cur.transitionRender({ type: "filmSplice", frames: 12 }, f).style.transform;
    const incY = inc ? num(/calc\((-?[\d.]+)%/, inc) : 0;
    assert.ok(Math.abs(100 + out - incY) < 0.01, `filmSplice lockstep f=${f}: out ${out} in ${incY}`);
  }
  for (const type of ["cut", "dissolve", "flash", "irisIn", "wipeLeft", "wipeRight", "wipeUp", "matchCut", "inkBleed", "irisShutter", "venetianWipe", "pageTurn", "paperTear", "halftoneCut"]) {
    for (const f of [0, 6, 12]) assert.deepStrictEqual(cur.transitionExit({ type, frames: 12 }, f, 12), {}, `${type} exit is {}`);
  }
  assert.deepStrictEqual(cur.transitionExit({ type: "zoomPush", frames: 12 }, -1, 12), {}, "before the window: nothing");
  // the directional blur filter definition is SSR-able
  const ex = cur.transitionExit({ type: "whipPan", frames: 12 }, 10, 12);
  assert.ok(/url\(#ax-exit-mb-x-/.test(ex.style.filter) && /feGaussianBlur/.test(renderToStaticMarkup(ex.overlay)), "whipPan exit: horizontal motion blur");
});

test("(c) the five new types: 0 / mid / end render, end fully revealed, deterministic", () => {
  for (const type of NEW) {
    for (const frames of [8, 12, 20]) {
      const spec = { type, frames, color: "#E23B57" };
      const r0 = cur.transitionRender(spec, 0), rm = cur.transitionRender(spec, Math.floor(frames / 2));
      snap(r0); snap(rm); // SSR of the overlay must not throw
      assert.strictEqual(snap(cur.transitionRender(spec, 3)), snap(cur.transitionRender(spec, 3)), `${type} deterministic`);
      assert.deepStrictEqual(cur.transitionRender(spec, frames), { style: {}, overlay: null }, `${type} fully revealed at the end`);
      assert.ok(Object.keys(r0.style).length > 0 || r0.overlay, `${type} does something at frame 0`);
    }
  }
  const spec = (type) => ({ type, frames: 12, color: "#E23B57" });
  // matchCut: 1.04 → 1, accent edge only for the first 2 frames
  assert.ok(/scale\(1\.04/.test(cur.transitionRender(spec("matchCut"), 0).style.transform));
  assert.ok(cur.transitionRender(spec("matchCut"), 1).overlay && !cur.transitionRender(spec("matchCut"), 2).overlay, "2-frame edge flash");
  // inkBleed: mask, last frame before done ≈ covered (inner stop of the main blot ≥ 100%)
  const ink = cur.transitionRender(spec("inkBleed"), 11).style;
  assert.ok(/radial-gradient/.test(ink.maskImage) && ink.WebkitMaskImage === ink.maskImage);
  assert.ok(parseFloat(ink.maskImage.match(/#000 ([\d.]+)%/)[1]) >= 95, "ink blot covers the frame by the end");
  // irisShutter: 8 vertices, no rotation (first vertex always at 22.5°)
  const ir = cur.transitionRender(spec("irisShutter"), 6).style.clipPath;
  assert.strictEqual((ir.match(/px /g) || []).length, 8, "8 blades");
  // venetianWipe: 6 slats = 24 polygon points
  const vw = cur.transitionRender(spec("venetianWipe"), 6).style.clipPath;
  assert.strictEqual(vw.split(",").length, 24, "6 slats");
  // no Math.random / no oscillation in the new code
  const src = fs.readFileSync(path.join(ROOT, TRANS_REL), "utf8");
  assert.ok(!/Math\.random/.test(src) && !/Math\.sin\([^)]*localFrame|Math\.sin\([^)]*frame/.test(src), "deterministic, no idle oscillation");
});

test("(d) wiring: index.tsx passes exitTransition (stillness before climax); Scene.tsx exit wrapper + AtmosphereOverlay in 3 branches", () => {
  const ix = fs.readFileSync(path.join(ROOT, "src/engines/antidote/index.tsx"), "utf8");
  assert.ok(/sceneTransIn\(config\.scenes, i \+ 1\)/.test(ix), "exit length = the next scene's real overlap");
  assert.ok(/heroMoment\?: boolean \}\)\.heroMoment === true \|\| nextTransition\?\.type === "matchCut"/.test(ix), "stillness before a hero moment / matchCut");
  assert.ok(/exitTransition=\{exitTransition\} exitFrames=\{nextTransIn\} exitStart=\{exitStartSeq\}/.test(ix), "single-shot beat gets the exit");
  assert.ok(/exitTransition=\{last \? exitTransition : null\}/.test(ix), "only the last C19 shot leaves");
  const sc = fs.readFileSync(path.join(ROOT, "src/engines/antidote/components/Scene.tsx"), "utf8");
  assert.ok(/transitionExit\(exitTransition, frame - start, exitFrames\)/.test(sc), "Scene applies transitionExit");
  assert.ok(/if \(!exitTransition \|\| !\(exitFrames > 0\)\) return body;/.test(sc), "no exit = no wrapper (unchanged DOM)");
  const mounts = sc.match(/<AtmosphereOverlay kind=\{scene\.atmosphere\} localFrame=\{local\} \/>/g) || [];
  assert.strictEqual(mounts.length, 3, "AtmosphereOverlay mounted in the 10x, told and classic branches");
  const i10x = sc.indexOf("{!ownLight && scene.lighting ? <CinemaLight");
  const a1 = sc.indexOf("<AtmosphereOverlay", i10x);
  assert.ok(i10x > 0 && a1 > i10x && a1 < sc.indexOf("{t.overlay}", i10x), "10x: after the device stack, before t.overlay");
  const told = sc.indexOf("name=\"told\"");
  const a2 = sc.indexOf("<AtmosphereOverlay", told);
  assert.ok(a2 > sc.indexOf("</Sequence>", told) && a2 < sc.indexOf("{t.overlay}", told), "told: after the ToldStage Sequence");
  const tm = sc.indexOf("{texts.map((tx, i) => {");
  const a3 = sc.lastIndexOf("<AtmosphereOverlay", tm);
  assert.ok(a3 > sc.indexOf("<CinemaLight lighting={scene.lighting}") && a3 < tm, "classic: before the texts");
});

(async () => {
  for (const [n, f] of tests) { try { await f(); passed++; console.log(`  PASS  ${n}`); } catch (e) { failed++; console.log(`  FAIL  ${n}\n        ${String(e && e.stack || e).split("\n").slice(0, 4).join("\n        ")}`); } }
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch {}
  console.log(failed ? `\n${failed} of ${passed + failed} Phase 5b transition tests FAILED` : `\nAll ${passed} Antidote 10x Phase 5b (two-sided seams) tests passed.`);
  process.exit(failed ? 1 : 0);
})();
