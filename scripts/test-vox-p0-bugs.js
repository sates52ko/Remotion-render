#!/usr/bin/env node
"use strict";
/**
 * test-vox-p0-bugs.js — Melies Step 1A: Vox P0 bugfixes + CPU hot-path removal.
 * esbuild SSR (react-dom/server, remotion stubbed) + source guards. No render, no Chromium.
 *   beat-local durationFrames (RollingNumber / StrikethroughReplace / AnimatedLineChart), ChapterOverlay <Sequence>,
 *   DeskPerspective drift never jumps, no CSS transition / backdropFilter, grain defaults to 0, GeoMap middleEast.
 */
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const esbuild = require(path.join(ROOT, "node_modules", "esbuild"));
const src = (p) => fs.readFileSync(path.join(ROOT, "src", p), "utf8");
const code = (p) => src(p).split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join("\n");

let failed = 0, passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log(`  PASS  ${name}`); }
  catch (e) { failed++; console.log(`  FAIL  ${name}\n        ${e && e.stack ? e.stack.split("\n").slice(0, 4).join("\n        ") : e}`); }
}

const state = { frame: 0, duration: 600 };
const React = require(require.resolve("react", { paths: [ROOT] }));
const clampI = (v, i, o) => {
  const t = Math.max(0, Math.min(1, (v - i[0]) / ((i[i.length - 1] - i[0]) || 1)));
  return o[0] + (o[o.length - 1] - o[0]) * t;
};
const base = {
  useCurrentFrame: () => state.frame,
  useVideoConfig: () => ({ fps: 30, width: 1920, height: 1080, durationInFrames: state.duration }),
  interpolate: clampI,
  spring: ({ frame, durationInFrames = 30 }) => Math.max(0, Math.min(1, frame / durationInFrames)),
  random: () => 0.5,
  Easing: new Proxy({}, { get: () => (x) => (typeof x === "function" ? x : (t) => t) }),
  AbsoluteFill: (p) => React.createElement("div", { style: p.style }, p.children),
  Sequence: (p) => React.createElement("div", { "data-seq-from": p.from, "data-seq-dur": p.durationInFrames, "data-seq-layout": p.layout }, p.children),
  Img: (p) => React.createElement("img", { src: p.src }),
  staticFile: (x) => x,
};
const remotionStub = new Proxy(base, { get: (t, k) => (k in t ? t[k] : () => null) });
const fontStub = new Proxy({}, { get: () => () => ({ fontFamily: "stub" }) });

/** bundle `export { names } from file` and return the exports */
function load(file, names) {
  const res = esbuild.buildSync({
    stdin: { contents: `export { ${names.join(", ")} } from "./${path.basename(file)}";`, resolveDir: path.join(ROOT, path.dirname(file)), loader: "ts" },
    bundle: true, write: false, platform: "node", format: "cjs", jsx: "automatic",
    external: ["react", "react-dom", "remotion", "react/jsx-runtime", "@remotion/*"], logLevel: "silent",
  });
  const mod = { exports: {} };
  new Function("module", "exports", "require", res.outputFiles[0].text)(mod, mod.exports, (id) => {
    if (id === "remotion") return remotionStub;
    if (id.startsWith("@remotion/")) return fontStub;
    return require(require.resolve(id, { paths: [ROOT] }));
  });
  return mod.exports;
}
const { renderToStaticMarkup } = require(require.resolve("react-dom/server", { paths: [ROOT] }));
const html = (C, props, frame, duration = 600) => { state.frame = frame; state.duration = duration; return renderToStaticMarkup(React.createElement(C, props)); };

console.log("\nVox Step 1A - P0 bugfixes + CPU hot paths\n");

const R = "src/components/remocn";
test("RollingNumber: beat-local durationFrames finishes the count inside a short beat", () => {
  const { RollingNumber } = load(`${R}/rolling-number.tsx`, ["RollingNumber"]);
  const short = html(RollingNumber, { from: 0, to: 100, durationFrames: 24 }, 24);
  const dflt = html(RollingNumber, { from: 0, to: 100 }, 24); // composition 600f -> default min(600,45)=45
  assert.notStrictEqual(short, dflt, "a 24f count is further along than the 45f default at frame 24");
  assert.strictEqual(short, html(RollingNumber, { from: 0, to: 100, durationFrames: 24 }, 200), "settled by the beat's own length (24f*0.8)");
  assert.strictEqual(html(RollingNumber, { from: 0, to: 100 }, 36), html(RollingNumber, { from: 0, to: 100 }, 400), "default caps at 45f, not the whole composition");
});

test("StrikethroughReplace: durationFrames scales the phases, default caps at 90f", () => {
  const { StrikethroughReplace } = load(`${R}/strikethrough-replace.tsx`, ["StrikethroughReplace"]);
  const toOpacity = (h) => Number(/opacity:([\d.]+);transform:translateY/.exec(h)[1]);
  const short = html(StrikethroughReplace, { from: "A", to: "B", durationFrames: 45 }, 30);
  const dflt = html(StrikethroughReplace, { from: "A", to: "B" }, 30);
  assert.strictEqual(toOpacity(short), 1, "45f beat: replacement fully in by frame 30 (fade ends 24.75f)");
  assert.strictEqual(toOpacity(dflt), 0, "default 90f: fade has not started at frame 30 (starts 31.5f)");
  assert.strictEqual(html(StrikethroughReplace, { from: "A", to: "B" }, 80), html(StrikethroughReplace, { from: "A", to: "B" }, 500), "default does not stretch to the 600f composition");
});

test("AnimatedLineChart: durationFrames drives the draw, default caps at 90f", () => {
  const { AnimatedLineChart } = load(`${R}/animated-line-chart.tsx`, ["AnimatedLineChart"]);
  const p = { data: [1, 3, 2, 8], labels: ["a", "b", "c", "d"] };
  const off = (h) => Number(/stroke-dashoffset="([\d.]+)"/.exec(h)[1]);
  assert.ok(off(html(AnimatedLineChart, { ...p, durationFrames: 36 }, 20)) < off(html(AnimatedLineChart, p, 20)), "short beat draws faster than the 90f default");
  assert.strictEqual(off(html(AnimatedLineChart, p, 68)), off(html(AnimatedLineChart, p, 500)), "default settled by 90*0.75f, not 600*0.75f");
});

test("scenes.tsx passes the beat-scaled durations (clamped) to the three components", () => {
  const sc = src("engines/vox/scenes.tsx");
  assert.ok(sc.includes("durationFrames={Math.min(60, Math.max(24, Math.round(beat.durationFrames * 0.45)))}"), "StatScene");
  assert.ok(sc.includes("durationFrames={Math.min(120, Math.max(45, Math.round(beat.durationFrames * 0.65)))}"), "CompareScene");
  assert.ok(sc.includes("durationFrames={Math.min(120, Math.max(36, Math.round(beat.durationFrames * 0.6)))}"), "ChartScene");
});

test("ChapterOverlay: active card sits in <Sequence from durationInFrames layout=none>; own-frame anchors intact", () => {
  const ov = src("engines/vox/overlays.tsx");
  assert.ok(/<Sequence from=\{active\.fromFrame\} durationInFrames=\{hold\} layout="none">/.test(ov));
  assert.ok(ov.includes("form.parts.length < 3") && ov.includes("{word}</span>") && ov.includes('word = "CHAPTER"'));
  const { ChapterOverlay } = load("src/engines/vox/overlays.tsx", ["ChapterOverlay"]);
  const chapters = [{ index: 1, fromFrame: 90, label: "The Wall" }];
  const h = html(ChapterOverlay, { chapters }, 100);
  assert.ok(h.includes('data-seq-from="90"') && h.includes("The Wall") && h.includes("CHAPTER"));
  assert.strictEqual(html(ChapterOverlay, { chapters }, 60), "", "nothing outside the hold window");
});

test("DeskPerspective: drift is bounded and monotonic - no 20px snap-back, no CSS transition", () => {
  const { DeskPerspective } = load("src/engines/vox/desk.tsx", ["DeskPerspective"]);
  const ty = (f) => Number(/translate\(([-\d.]+)px, ([-\d.]+)px\)/.exec(html(DeskPerspective, { drift: true }, f))[2]);
  let prev = ty(0);
  for (let f = 1; f <= 1500; f++) {
    const cur = ty(f);
    assert.ok(cur >= prev - 1e-9, `motionY never decreases (frame ${f}: ${prev} -> ${cur})`);
    assert.ok(cur - prev < 1, `no jump at frame ${f}`);
    prev = cur;
  }
  assert.ok(prev <= 20 + 1e-9, "bounded at 20px");
  assert.ok(!/transition/.test(html(DeskPerspective, { drift: true }, 50)), "no CSS transition emitted");
  assert.ok(!/Math\.sin|Math\.cos|% 20/.test(code("engines/vox/desk.tsx")), "no sin/cos/modulo drift left");
});

test("no CSS transition: in vox desk / captions / infographics; no captions backdropFilter blur", () => {
  for (const f of ["desk", "captions", "infographics"]) {
    assert.ok(!/\btransition\s*:/.test(code(`engines/vox/${f}.tsx`)), `${f}.tsx has no transition:`);
  }
  const cap = src("engines/vox/captions.tsx");
  assert.ok(!cap.includes('backdropFilter: "blur(12px)"'));
  assert.ok(cap.includes("rgba(18, 20, 24, 0.90)") && cap.includes("borderRadius: 16"), "box look kept");
});

test("grain defaults to 0: BrushGrain renders nothing at grain<=0; InkUnderline/ScribbleCircle/InkArrow emit no feTurbulence", () => {
  const { BrushGrain } = load(`${R}/brush.tsx`, ["BrushGrain"]);
  const svg = (el) => renderToStaticMarkup(React.createElement("svg", null, el));
  assert.ok(!svg(React.createElement(BrushGrain, { seed: "s", strokeWidth: 8, grain: 0 })).includes("feTurbulence"));
  assert.ok(svg(React.createElement(BrushGrain, { seed: "s", strokeWidth: 8, grain: 1 })).includes("feTurbulence"), "opt-in grain still works");
  const { InkUnderline } = load(`${R}/ink-underline.tsx`, ["InkUnderline"]);
  const { ScribbleCircle } = load(`${R}/scribble-circle.tsx`, ["ScribbleCircle"]);
  const { InkArrow } = load(`${R}/ink-arrow.tsx`, ["InkArrow"]);
  assert.ok(!html(InkUnderline, { width: 300 }, 40).includes("feTurbulence"), "InkUnderline default");
  assert.ok(!html(ScribbleCircle, { width: 300, height: 200 }, 40).includes("feTurbulence"), "ScribbleCircle default");
  assert.ok(!html(InkArrow, { from: { x: 20, y: 20 }, to: { x: 300, y: 120 } }, 40).includes("feTurbulence"), "InkArrow default");
  assert.ok(html(InkUnderline, { width: 300, grain: 1 }, 40).includes("feTurbulence"), "InkUnderline opt-in");
});

test("GeoMap: middleEast is a real landmass with its own pin / grid / scale; pinCoord overrides", () => {
  const cart = src("engines/vox/cartography.tsx");
  assert.ok(/CONTINENTS[^=]*=\s*\{[\s\S]*?middleEast:/.test(cart), "CONTINENTS has middleEast");
  assert.ok(cart.includes("REGION_META") && cart.includes("pinCoord?: [number, number]"));
  const { GeoMap } = load("src/engines/vox/cartography.tsx", ["GeoMap"]);
  const me = html(GeoMap, { startFrame: 0, highlightRegion: "middleEast", targetLabel: "Tehran" }, 60);
  const eu = html(GeoMap, { startFrame: 0, highlightRegion: "europe", targetLabel: "Tehran" }, 60);
  assert.ok(me.includes("GRID: 30°N / 45°E") && eu.includes("GRID: 50°N / 10°E"), "grid follows the region");
  assert.notStrictEqual(me, eu);
  const paths = (h) => [...h.matchAll(/<path[^>]*>/g)].map((m) => m[0]);
  const hot = (h, key) => paths(h).filter((p) => p.includes('opacity="0.88"'));
  assert.strictEqual(hot(me).length, 1, "exactly the middleEast landmass is highlighted");
  assert.strictEqual(hot(eu).length, 1, "exactly the europe landmass is highlighted");
  const moved = html(GeoMap, { startFrame: 0, highlightRegion: "middleEast", targetLabel: "Tehran", pinCoord: [100, 100] }, 60);
  assert.notStrictEqual(me, moved, "pinCoord moves the pin");
});

test("plan-vox copies storyboard.onScreenText onto props (not 'none')", () => {
  const pv = fs.readFileSync(path.join(ROOT, "scripts/plan-vox.js"), "utf8");
  assert.ok(/onScreenText = d\.storyboard\.onScreenText\.trim\(\)/.test(pv));
  assert.ok(/\^none\$\/i\.test\(onScreenText\)/.test(pv) && /props\.onScreenText = onScreenText/.test(pv));
});

console.log(`\n${passed}/${passed + failed} passed`);
process.exit(failed ? 1 : 0);
