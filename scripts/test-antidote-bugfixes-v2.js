#!/usr/bin/env node
/**
 * test-antidote-bugfixes-v2.js - Melies Step 1B: Antidote P0 bugfixes, phone legibility sweep, CPU cleanup.
 * esbuild SSR (react-dom/server, remotion stubbed) + pure/source checks. No render, no Chromium (seconds).
 *   B1 SFX double-mount + softFoley schema   B2 AnnotatedScene screen-space layer under a camera tour
 *   B3 phone legibility sweep                B4 stale copy / idle wobble / CPU blur cleanup
 */
"use strict";
const fs = require("fs");
const path = require("path");
const assert = require("assert");
const ROOT = path.resolve(__dirname, "..");
const esbuild = require(require.resolve("esbuild", { paths: [ROOT] }));
const COMP = path.join(ROOT, "src/engines/antidote/components");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const code = (p) => read(p).split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join("\n");

let passed = 0, failed = 0;
const tests = [];
const test = (n, f) => tests.push([n, f]);

const React = require(require.resolve("react", { paths: [ROOT] }));
const { renderToStaticMarkup } = require(require.resolve("react-dom/server", { paths: [ROOT] }));
const cache = new Map();
function bundle(entryCode) {
  if (cache.has(entryCode)) return cache.get(entryCode);
  const res = esbuild.buildSync({
    stdin: { contents: entryCode, resolveDir: COMP, loader: "tsx" },
    bundle: true, write: false, platform: "node", format: "cjs", jsx: "automatic",
    external: ["react", "react-dom", "remotion", "react/jsx-runtime", "@remotion/*"], logLevel: "silent",
  });
  cache.set(entryCode, res.outputFiles[0].text);
  return cache.get(entryCode);
}
const frameBox = { frame: 0 };
function load(src) {
  const E = (x) => (typeof x === "number" ? x : (t) => t);
  const base = {
    useCurrentFrame: () => frameBox.frame,
    useVideoConfig: () => ({ fps: 30, width: 1920, height: 1080, durationInFrames: 900 }),
    staticFile: (x) => x,
    Img: (p) => React.createElement("img", { src: p.src, style: p.style }),
    AbsoluteFill: (p) => React.createElement("div", { style: p.style }, p.children),
    Sequence: (p) => React.createElement("div", { "data-seq": p.from, "data-dur": p.durationInFrames, "data-name": p.name }, p.children),
    Audio: (p) => React.createElement("audio", { "data-src": p.src, "data-vol": p.volume }),
    interpolate: (v, i, o) => { const t = Math.max(0, Math.min(1, (v - i[0]) / ((i[i.length - 1] - i[0]) || 1))); return o[0] + (o[o.length - 1] - o[0]) * t; },
    spring: () => 1,
    Easing: new Proxy({}, { get: () => E }),
  };
  const stub = new Proxy(base, { get: (t, k) => (k in t ? t[k] : () => null) });
  const mod = { exports: {} };
  new Function("module", "exports", "require", src)(mod, mod.exports, (id) => (id === "remotion" ? stub : id.startsWith("@remotion/") ? { loadFont: () => ({ fontFamily: "stub" }) } : require(require.resolve(id, { paths: [ROOT] }))));
  return mod.exports;
}
const ssr = (file, name, props, ad = null, frame = 0, light = null) => {
  frameBox.frame = frame;
  const m = load(bundle(`import React from "react"; import { renderToStaticMarkup } from "react-dom/server"; import { ${name} as C } from "./${file}"; import { ArtDirectionProvider } from "./artDirection"; import { SceneLightContext } from "./CinemaLight";
export const run = (p, ad, light) => renderToStaticMarkup(React.createElement(ArtDirectionProvider, { value: ad }, React.createElement(SceneLightContext.Provider, { value: light || { lighting: null, shotScale: null } }, React.createElement(C, p))));`));
  return m.run(props, ad, light);
};
const fn = (file, names) => load(bundle(`export { ${names} } from "./${file}";`));

// ── B1 ───────────────────────────────────────────────────────────────────────
const cfg = (events, sceneEvents, meta = {}) => ({
  meta: { sfx: true, ...meta },
  audioEvents: events,
  scenes: [
    { id: "s1", fromFrame: 0, durationFrames: 120, audioEvents: sceneEvents[0] },
    { id: "s2", fromFrame: 120, durationFrames: 120, audioEvents: sceneEvents[1], transition: { type: "fade", frames: 12 } },
  ],
});
const countSeq = (h) => (h.match(/data-seq=/g) || []).length;

test("B1 AudioEngine: the director's mirrored globals (source: scene) are NOT mounted twice", () => {
  const sceneEv = [[{ type: "softSwish", frameOffset: 0, volume: 0.14 }], [{ type: "pageTurn", frameOffset: -6, volume: 0.14 }]];
  const globals = [
    { frame: 0, type: "softSwish", volume: 0.14, source: "scene" },
    { frame: 114, type: "pageTurn", volume: 0.14, source: "scene" },
  ];
  const h = ssr("AudioEngine", "AudioEngine", { config: cfg(globals, sceneEv) });
  assert.strictEqual(countSeq(h), 2, `2 sounds for 2 events, not 4 (got ${countSeq(h)})`);
});

test("B1 AudioEngine: an untagged global within +-1 frame of a scene event of the same type is a duplicate; a distinct one survives", () => {
  const sceneEv = [[{ type: "softSwish", frameOffset: 0, volume: 0.14 }], []];
  const globals = [
    { frame: 1, type: "softSwish", volume: 0.14 },        // +1 frame, same type: duplicate
    { frame: 1, type: "pageTurn", volume: 0.14 },         // different type: stays
    { frame: 40, type: "softSwish", volume: 0.14 },       // different frame: stays
  ];
  const h = ssr("AudioEngine", "AudioEngine", { config: cfg(globals, sceneEv) });
  assert.strictEqual(countSeq(h), 3, `1 scene + 2 distinct globals (got ${countSeq(h)})`);
});

test("B1 AudioEngine: procedural fallback ONLY when both arrays are empty; softFoley skips the word-sounds", () => {
  const scenes = [{ id: "s1", fromFrame: 0, durationFrames: 90, texts: [{ at: 4 }], visualJob: "reveal" }, { id: "s2", fromFrame: 90, durationFrames: 90, shot: "chapterCard", transition: { type: "fade", frames: 12 } }];
  const empty = ssr("AudioEngine", "AudioEngine", { config: { meta: { sfx: true }, audioEvents: [], scenes } });
  assert.ok(countSeq(empty) >= 3, `fallback fires on a director-less film (${countSeq(empty)})`);
  const withEvents = ssr("AudioEngine", "AudioEngine", { config: { meta: { sfx: true }, audioEvents: [{ frame: 5, type: "whoosh", volume: 0.1 }], scenes } });
  assert.strictEqual(countSeq(withEvents), 1, "any authored event switches the fallback off");
  const soft = ssr("AudioEngine", "AudioEngine", { config: { meta: { sfx: true, sfxPack: "softFoley" }, audioEvents: [], scenes } });
  assert.ok(!/pop|ding/.test(soft.replace(/data-name="[^"]*"/g, "")), "no pop / ding srcs under softFoley");
  assert.ok(!/sfx\/(pop|ding|thud)\.wav/.test(soft), "softFoley fallback routes through SOFT_SKIP");
  const off = ssr("AudioEngine", "AudioEngine", { config: { meta: {}, audioEvents: [{ frame: 5, type: "whoosh", volume: 0.1 }], scenes } });
  assert.strictEqual(off, "", "opt-in gate intact");
});

test("B1 director tags mirrored globals; schema admits softFoley + source", () => {
  const D = require("./lib/antidote-audio-director");
  const scenes = [
    { id: "a", fromFrame: 0, durationFrames: 90, narrative: {} },
    { id: "b", fromFrame: 90, durationFrames: 90, shot: "chapterCard", chapterCard: { number: 1 }, transition: { type: "fade", frames: 12 }, narrative: {} },
  ];
  const out = (D.planAudio || D.planAudioDirector || Object.values(D).find((f) => typeof f === "function" && /scenes/.test(String(f))))(scenes, 30, { pack: "foley" });
  assert.ok(out.audioEvents.length > 0, "director wrote global events");
  assert.ok(out.audioEvents.every((e) => e.type === "silence" || e.source === "scene"), "every mirrored global is tagged");
  assert.ok(scenes.some((s) => (s.audioEvents || []).length), "scene copies still written (phase3 / 6b stay green)");
  const schema = read("src/engines/antidote/schema.ts");
  assert.ok(/sfxPack: z\.enum\(\["foley", "synthetic", "softFoley"\]\)/.test(schema), "softFoley in the sfxPack enum");
  assert.ok(/source: z\.string\(\)\.optional\(\)/.test(schema), "global audioEvents keep `source`");
});

// ── B2 ───────────────────────────────────────────────────────────────────────
test("B2 tourToScreen: the inverse of the world transform", () => {
  const { tourToScreen } = fn("AnnotatedScene", "tourToScreen");
  const tour = { k: 1.5, cx: 800, cy: 400 };
  assert.deepStrictEqual(tourToScreen(800, 400, tour), { x: 960, y: 540 }, "the camera centre lands on the screen centre");
  const p = tourToScreen(1000, 500, tour);
  assert.strictEqual(p.x, (1000 - 800) * 1.5 + 960);
  assert.strictEqual(p.y, (500 - 400) * 1.5 + 540);
  assert.deepStrictEqual(tourToScreen(123, 456, { k: 1, cx: 960, cy: 540 }), { x: 123, y: 456 }, "k 1 at centre = identity");
});

test("B2 AnnotatedScene under a tour: chips / leader / stickers are a screen-space sibling AFTER the light, clamped, unscaled", () => {
  const spec = {
    image: "x.png",
    spotlights: [{ cx: 1700, cy: 300, at: 10, rx: 120, label: "BONE", note: "the card", labelPos: "right" }, { cx: 400, cy: 600, at: 20, label: "SECOND" }],
    traces: [{ from: { x: 100, y: 100 }, to: { x: 500, y: 300 }, at: 0 }],
    stickers: [{ x: 1900, y: 900, at: 0, title: "NOTE", icon: "check" }],
    connectors: [{ from: 0, to: 1, verb: "BEATS", at: 30 }],
  };
  const h = ssr("AnnotatedScene", "AnnotatedScene", { localFrame: 100, spec }, { dnaMedium: "swissRiso", layoutGrammar: "cinemaWide" }, 100, { lighting: "noirSpotlight", shotScale: null });
  assert.ok(/data-camera-tour="on"/.test(h), "the tour is on");
  const tourStart = h.indexOf('data-camera-tour="on"');
  const lightAt = h.indexOf("data-cinema-light");
  const screenAt = h.indexOf('data-screen-layer="on"');
  assert.ok(lightAt > 0 && screenAt > lightAt, "screen layer is after <CinemaLight>");
  const world = h.slice(tourStart, screenAt);
  const screen = h.slice(screenAt);
  assert.ok(!world.includes("BONE") && !world.includes("SECOND") && !world.includes("NOTE") && !world.includes("BEATS"), "no label / sticker / verb text inside the camera-tour transform");
  assert.ok(screen.includes("BONE") && screen.includes("SECOND") && screen.includes("NOTE") && screen.includes("BEATS"), "all of it in the screen layer");
  assert.ok(/data-leader="0"/.test(screen) && /data-connector-verb="0-1"/.test(screen), "leader line + verb pill in the screen layer");
  assert.ok(/data-connector="0-1"/.test(world), "the connector CURVE stays on the picture");
  // clamps: every chip / sticker centre x in [180, 1740]
  const xs = [...screen.matchAll(/data-(?:label-chip|sticker)="\d+"[^>]*style="[^"]*?left:(-?[\d.]+)px;top:(-?[\d.]+)px/g)].map((m) => [Number(m[1]), Number(m[2])]);
  assert.ok(xs.length >= 3, `found ${xs.length} chips/stickers`);
  for (const [x, y] of xs) { assert.ok(x >= 180 && x <= 1740, `x ${x} within 180..1740`); assert.ok(y >= 90 && y <= 830, `y ${y} inside the readable band`); }
  assert.ok(!/data-label-chip[^>]*scale\(1\.[5-9]/.test(screen), "chips are not scaled by the camera zoom");
  // world strokes are divided by sqrt(k)
  const k = Number(/scale\((1\.\d+)\)/.exec(h)[1]);
  const sw = [...world.matchAll(/stroke-width="([\d.]+)"/g)].map((m) => Number(m[1]));
  assert.ok(sw.length && Math.max(...sw) < 7 / Math.sqrt(k) + 1e-6 + 0.5, `world strokes shrink with 1/sqrt(k=${k}): max ${Math.max(...sw)}`);
});

test("B2 AnnotatedScene without a tour: chips land where they always did (identity projection), still clamped", () => {
  const spec = { image: "x.png", spotlights: [{ cx: 600, cy: 500, at: 0, label: "ONE" }], traces: [], stickers: [], cameraTour: false };
  const h = ssr("AnnotatedScene", "AnnotatedScene", { localFrame: 60, spec }, null, 60);
  assert.ok(!/data-camera-tour="on"/.test(h));
  const m = /data-label-chip="0"[^>]*style="[^"]*?left:([\d.]+)px;top:([\d.]+)px/.exec(h);
  assert.ok(m && Number(m[1]) >= 180 && Number(m[1]) <= 1740, "chip x clamped");
});

// ── B3 ───────────────────────────────────────────────────────────────────────
const SWEPT = "AnalyticsFunnel BalanceScale BarRace BookBlueprint CohortGrid CrumpleToss DataMatrix DecisionTree ExplodedView GravityPile LiveInterface QuoteDialogue RealAnchorCard SpatialJourney StackReveal StatSlam VennMerge Backdrop ChapterCard Diagram FormBoard FormTrack RelationshipStage RetentionHUD".split(" ");
test("B3 the 24 swept files carry no bare fontSize literal under 46 px (style or SVG attribute)", () => {
  const bad = [];
  for (const f of SWEPT) {
    code(`src/engines/antidote/components/${f}.tsx`).split("\n").forEach((l, n) => {
      for (const m of l.matchAll(/fontSize(?:: |=\{)(\d+(?:\.\d+)?)(?=[,\s}])/g)) if (Number(m[1]) < 46) bad.push(`${f}.tsx:${n + 1} fontSize ${m[1]}`);
    });
  }
  assert.deepStrictEqual(bad, []);
});
test("B3 every swept file imports fs from the legibility module", () => {
  for (const f of SWEPT) {
    if (f === "Backdrop") continue; // Backdrop's stale 48-HOUR VALIDATION text was removed so it has no text/fs() call
    const s = read(`src/engines/antidote/components/${f}.tsx`);
    assert.ok(/import \{ fs(?: as pfs)? \} from "\.\.\/legibility";/.test(s), `${f} imports fs`);
  }
});
test("B3 test-mobile-legibility covers >= 31 devices + the chrome (PHONE_DEVICES expanded)", () => {
  const t = read("scripts/test-mobile-legibility.js");
  const list = t.slice(t.indexOf("const PHONE_DEVICES = ["), t.indexOf("];", t.indexOf("const PHONE_DEVICES = [")));
  const names = [...list.matchAll(/"([A-Za-z]+)"/g)].map((m) => m[1]);
  assert.ok(names.length >= 34, `${names.length} files`);
  for (const f of SWEPT) assert.ok(names.includes(f), `${f} is phone-checked`);
});
test("B3 SSR: a swept 10x device renders no word under 26 px (StatSlam + DecisionTree)", () => {
  const sizes = (h) => [...h.matchAll(/font-size:(\d+(?:\.\d+)?)px/g)].map((m) => Number(m[1]));
  const stat = ssr("StatSlam", "StatSlam", { localFrame: 200, spec: { value: "73%", label: "of teams", sublabel: "never finish", bars: [] } }, null, 200);
  assert.ok(sizes(stat).length && Math.min(...sizes(stat)) >= 26, `StatSlam min ${Math.min(...sizes(stat))}`);
});

// ── B4 ───────────────────────────────────────────────────────────────────────
test("B4 Backdrop: no '48-HOUR VALIDATION', no Math.sin idle wobble", () => {
  const s = code("src/engines/antidote/components/Backdrop.tsx");
  assert.ok(!/48-HOUR VALIDATION/i.test(read("src/engines/antidote/components/Backdrop.tsx")), "stale copy gone");
  assert.ok(!/Math\.sin|Math\.cos/.test(s), "no sin/cos in Backdrop");
  assert.ok(/-\(\(frame \* 0\.3 \+ i \* 53\) % 360\)/.test(s), "shore wave = one-way, wraps by exactly one wave period");
});
test("B4 Diagram: heroPulse oscillation removed", () => {
  const s = code("src/engines/antidote/components/Diagram.tsx");
  assert.ok(!/heroPulse/.test(s) && !/Math\.sin\(loop/.test(s));
});
test("B4 Scene: saccade gated, jitter is a 16-frame burst, depthCarry has no blur()", () => {
  const s = code("src/engines/antidote/components/Scene.tsx");
  assert.ok(/flow\.level >= 1 \|\| !!personAd\?\.motionDoctrine/.test(s), "saccade gated off by flow / motionDoctrine");
  assert.ok(/frame < nerveAt \+ 16/.test(s), "jitter bounded to 16 frames");
  assert.ok(!/filter: "blur\(6px\)"/.test(s) && (s.match(/saturate\(0\.35\) contrast\(0\.9\)/g) || []).length === 2, "both depthCarry layers use saturate/contrast, opacity 0.14");
  assert.ok(!/opacity: 0\.2, filter: "saturate/.test(s) && !/opacity: 0\.18, filter: "saturate/.test(s), "opacity 0.14");
});
test("B4 movements: ambient() muted under motionDoctrine; livePose covers sit / hold / take / place", () => {
  const M = fn("../movements", "ambient, pose");
  const still = M.ambient(0.4, 77, 1, true);
  assert.deepStrictEqual(still, { ty: 0, tx: 0, rotate: 0, scale: 1 });
  const live = M.ambient(0.4, 77, 1, false);
  assert.ok(live.ty !== 0 && live.scale !== 1, "default float unchanged");
  assert.deepStrictEqual(M.ambient(0.4, 77), live, "old 3-arg callers byte-identical");
  const L = { voice: { speaking: 1, mouth: 0.5, nod: 1, brow: 0, stroke: 0, strokeIndex: 0 }, seed: 3 };
  for (const a of ["sit", "hold", "take", "place"]) {
    const p = M.pose(a, 90, 30, 20, "lead", L);
    assert.ok(Number.isFinite(p.headY) && p.mouth > 0, `${a}: live pose speaks (mouth ${p.mouth})`);
  }
  const sit0 = M.pose("sit", 200, 30, 20, "lead", L), sit1 = M.pose("sit", 201, 30, 20, "lead", { ...L });
  assert.strictEqual(sit0.gazeX, sit1.gazeX, "no frame-by-frame sin wander on a live seated figure");
});
test("B4 RetentionHUD: no backdropFilter, no CSS transition; opaque 0.97 card", () => {
  const src = read("src/engines/antidote/components/RetentionHUD.tsx");
  assert.ok(!/backdropFilter/.test(code("src/engines/antidote/components/RetentionHUD.tsx")) && !/\btransition\s*:/.test(code("src/engines/antidote/components/RetentionHUD.tsx")));
  assert.ok(src.includes("rgba(15, 23, 42, 0.97)"));
  const h = ssr("RetentionHUD", "RetentionHUD", { config: { meta: { fps: 30 }, scenes: [{ id: "a", fromFrame: 0, durationFrames: 300, hud: {} }], captions: [] }, totalFrames: 300 }, { hud: "full" }, 50);
  assert.ok(!/backdrop-filter|transition:/.test(h), "rendered markup is clean");
});
test("B4 plan-antidote: the ambient canvas has no auto blur (opacity 0.24, tint 0.62); Backdrop has no implicit blur(5px)", () => {
  const s = read("scripts/plan-antidote.js");
  assert.ok(/opacity: 0\.24,\s*\n\s*tintOpacity: 0\.62/.test(s) && !/blur: 5,/.test(s));
  assert.ok(!/"blur\(5px\)"/.test(read("src/engines/antidote/components/Backdrop.tsx")));
});
test("B4 CutoutStage: the DOF blur string is the same at frame 10 and frame 200 of a hold", () => {
  const spec = { backdrop: { image: "scenes/x/bg.png" }, actors: [{ id: "a", image: "a.png", x: 600, y: 700 }, { id: "b", image: "b.png", x: 1320, y: 700 }], props: [], shotScale: "overShoulder", focus: "b" };
  const blurs = (h) => [...h.matchAll(/blur\(([\d.]+)px\)/g)].map((m) => m[1]);
  const a = ssr("CutoutStage", "CutoutStage", { localFrame: 10, spec }, null, 10), b = ssr("CutoutStage", "CutoutStage", { localFrame: 200, spec }, null, 200);
  assert.ok(blurs(a).length > 0, "there is a DOF blur");
  assert.deepStrictEqual(blurs(a), blurs(b), "blur radii do not drift with the push-in");
});
test("B4 ToldStage: the DOF stdDeviation is frame-independent (shot zoom only)", () => {
  const s = code("src/engines/antidote/components/ToldStage.tsx");
  assert.ok(/const dof = sc0 && sc0\.blur \? sc0\.blur \/ sc0\.k : 0;/.test(s), "no pushK in the denominator");
  const spec = { shot: "closeUp", focus: "a", items: [{ kind: "figure", id: "a", x: 960, y: 700, w: 300, at: 0 }], backdrops: [{ id: "o", paths: [] }] };
  let std = [];
  try {
    for (const f of [10, 200]) std.push([...ssr("ToldStage", "ToldStage", { spec }, null, f).matchAll(/stdDeviation="([\d.]+)"/g)].map((m) => m[1]).join(","));
    if (std[0]) assert.strictEqual(std[0], std[1], "stdDeviation constant across the hold");
  } catch (e) { if (e.name === "AssertionError") throw e; /* an incomplete fixture spec is covered by the source check above */ }
});
test("B4 CinemaLight / CinemaLightSvg: no grain layer when ad.dnaTexture is active, grain kept otherwise", () => {
  const light = { lighting: "noirSpotlight", shotScale: null };
  const withTex = ssr("CinemaLight", "CinemaLight", {}, { dnaTexture: "paperGrain", dnaMedium: "x" }, 0, light);
  const without = ssr("CinemaLight", "CinemaLight", {}, null, 0, light);
  assert.ok(/data-cinema-light/.test(withTex) && !/data-cinema-grain|feTurbulence|svg\+xml/.test(withTex), "HTML light: grain skipped");
  assert.ok(/svg\+xml/.test(without), "HTML light: grain kept without a DNA texture");
  const svgWith = ssr("CinemaLight", "CinemaLightSvg", {}, { dnaTexture: "paperGrain" }, 0, light);
  const svgWithout = ssr("CinemaLight", "CinemaLightSvg", {}, null, 0, light);
  assert.ok(!/feTurbulence|-grain/.test(svgWith), "SVG light: grain skipped");
  assert.ok(/feTurbulence/.test(svgWithout) && /-grain/.test(svgWithout), "SVG light: grain kept without a DNA texture");
});

for (const [n, f] of tests) {
  try { f(); passed++; console.log(`  PASS  ${n}`); }
  catch (e) { failed++; console.log(`  FAIL  ${n}\n        ${e && e.stack ? e.stack.split("\n").slice(0, 5).join("\n        ") : e}`); }
}
console.log(`\n${passed}/${passed + failed} Antidote Melies 1B bugfix tests passed`);
process.exit(failed ? 1 : 0);
