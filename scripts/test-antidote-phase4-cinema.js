#!/usr/bin/env node
/**
 * test-antidote-phase4-cinema.js — Phase 4 "Single-World Cinema" (2026-11-30) regression tests.
 * Pure node + esbuild SSR of the touched devices (no browser, seconds). Run: node scripts/test-antidote-phase4-cinema.js
 */
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const assert = require("assert");
const ROOT = path.resolve(__dirname, "..");
const esbuild = require(require.resolve("esbuild", { paths: [ROOT] }));

let passed = 0, failed = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);

/** SSR a component with the art direction AND the scene light context */
function ssr(file, exportName, props, { ad = null, light = null } = {}) {
  const React = require(require.resolve("react", { paths: [ROOT] }));
  const E = (x) => (typeof x === "number" ? x : (t) => t);
  const base = {
    useCurrentFrame: () => props.localFrame ?? 120,
    useVideoConfig: () => ({ fps: 30, width: 1920, height: 1080, durationInFrames: 600 }),
    interpolate: (v, i, o) => { const t = Math.max(0, Math.min(1, (v - i[0]) / ((i[i.length - 1] - i[0]) || 1))); return o[0] + (o[o.length - 1] - o[0]) * t; },
    spring: () => 1,
    Easing: new Proxy({}, { get: () => E }),
    Img: (p) => React.createElement("img", { src: p.src, style: p.style }),
    staticFile: (x) => x,
    AbsoluteFill: (p) => React.createElement("div", null, p.children),
  };
  const remotionStub = new Proxy(base, { get: (t, k) => (k in t ? t[k] : () => null) });
  const compDir = path.join(ROOT, "src/engines/antidote/components");
  const res = esbuild.buildSync({
    stdin: {
      contents: `import React from "react"; import { renderToStaticMarkup } from "react-dom/server";
import { ${exportName} as C } from "./${file}"; import { ArtDirectionProvider } from "./artDirection"; import { SceneLightContext } from "./CinemaLight";
export const run = (props, ad, light) => renderToStaticMarkup(React.createElement(ArtDirectionProvider, { value: ad }, React.createElement(SceneLightContext.Provider, { value: light || { lighting: null, shotScale: null } }, React.createElement(C, props))));`,
      resolveDir: compDir, loader: "tsx",
    },
    bundle: true, write: false, platform: "node", format: "cjs", jsx: "automatic",
    external: ["react", "react-dom", "remotion"], logLevel: "silent",
  });
  const mod = { exports: {} };
  new Function("module", "exports", "require", res.outputFiles[0].text)(mod, mod.exports, (id) => (id === "remotion" ? remotionStub : require(require.resolve(id, { paths: [ROOT] }))));
  return mod.exports.run(props, ad, light);
}
/** a TS module (no JSX) bundled for node */
function tsModule(rel) {
  const res = esbuild.buildSync({ entryPoints: [path.join(ROOT, rel)], bundle: true, write: false, platform: "node", format: "cjs", external: ["react", "remotion", "zod"], logLevel: "silent" });
  const mod = { exports: {} };
  new Function("module", "exports", "require", res.outputFiles[0].text)(mod, mod.exports, (id) => require(require.resolve(id, { paths: [ROOT] })));
  return mod.exports;
}

const told = (id, place, extra = {}) => ({ id, fromFrame: 0, durationFrames: 120, told: { v: 5, items: [], backdrops: [{ id: place, paths: [] }] }, ...extra });
const ann = (id, image) => ({ id, fromFrame: 0, durationFrames: 120, annotatedScene: { image, spotlights: [] } });
const card = (id) => ({ id, fromFrame: 0, durationFrames: 120, kineticManifesto: { lines: ["A", "B"] } });

// ── 1. composition metrics ─────────────────────────────────────────────────────────────────────────────
test("1. cinema-metrics: kinds, illustrated share, runs (continuations count), single-world findings", () => {
  const CM = require("./lib/cinema-metrics");
  const cfg = { meta: { artDirection: { castMode: "illustrated" } }, scenes: [
    told("scene-01", "office"), told("scene-02", "office", { continueFromPrev: true }), told("scene-03", "office", { continueFromPrev: true }), told("scene-04", "office"),
    ann("scene-05", "scenes/x/a.png"), ann("scene-06", "scenes/x/b.png"), card("scene-07"), { id: "scene-08", fromFrame: 0, durationFrames: 90, chapterInterstitial: { title: "II" } },
  ] };
  const c = CM.compositionOf(cfg);
  assert.strictEqual(c.n, 7, "a chapter interstitial is structure, not counted");
  assert.strictEqual(c.kinds.told, 4); assert.strictEqual(c.kinds.illustrated, 2); assert.strictEqual(c.kinds.textCard, 1);
  assert.strictEqual(c.fluxImages, 2);
  assert.strictEqual(c.runs.length, 1, "4 told scenes at the same wide shot + place (continuations included) = one run");
  assert.strictEqual(c.runs[0].len, 4);
  const codes = CM.compositionFindings(cfg, {}).map((f) => f.code);
  for (const k of ["FLAT_RIG_IN_ILLUSTRATED_BOOK", "ILLUSTRATED_SHARE_LOW", "SAME_COMPOSITION_RUN"]) assert.ok(codes.includes(k), `finding ${k}`);
  // a minorHarm / vectorRig book is not held to the painted-world rule
  const rig = CM.compositionFindings({ ...cfg, meta: { artDirection: { castMode: "vectorRig" } } }, {}).map((f) => f.code);
  assert.ok(!rig.includes("FLAT_RIG_IN_ILLUSTRATED_BOOK") && !rig.includes("ILLUSTRATED_SHARE_LOW"));
  // shot scale breaks a run
  const varied = CM.compositionOf({ scenes: [told("a", "o"), told("b", "o", { shotScale: "closeUp" }), told("c", "o"), told("d", "o", { shotScale: "medium" })] });
  assert.strictEqual(varied.runs.length, 0, "alternating shot scales at one place are not a run");
});

test("2. v2-variety-lint: cinema findings bind only a cinema book (meta.cinema 4); older configs get warnings", () => {
  const VL = require("./lib/v2-variety-lint");
  const scenes = [told("s1", "o"), told("s2", "o"), told("s3", "o"), ann("s4", "scenes/x/a.png")].map((s, i) => ({ ...s, fromFrame: i * 120 }));
  const old = { meta: { artDirection: { castMode: "illustrated" } }, scenes, captions: [] };
  let stats = null;
  try { stats = VL.assertVariety(old, { book: {} }); } catch (e) { assert.ok(!/\[cinema\]/.test(e.message), `an old config never fails on [cinema]: ${e.message}`); }
  const a = VL.analyzeVariety(old, { book: {} });
  assert.ok(a.cinemaFindings.length > 0 && a.composition && a.cinema === 0, "warnings carried in stats");
  assert.throws(() => VL.assertVariety({ ...old, meta: { ...old.meta, cinema: 4 } }, { book: {} }), /\[cinema\] (FLAT_RIG_IN_ILLUSTRATED_BOOK|ILLUSTRATED_SHARE_LOW|SAME_COMPOSITION_RUN)/);
  void stats;
});

// ── 2. text hygiene ────────────────────────────────────────────────────────────────────────────────────
test("3. text-hygiene: VO echo (> 5 words, >= 70 %), structure leak, name-plate repeats", () => {
  const TH = require("./lib/text-hygiene");
  const caps = [{ startFrame: 0, endFrame: 200, text: "He describes these daily grooming routines with the precision of a product catalogue" }];
  const echo = { id: "scene-01", fromFrame: 0, durationFrames: 150, annotatedScene: { image: "x.png", banner: { text: "daily grooming routines with the precision of a catalogue" } } };
  const fresh = { id: "scene-02", fromFrame: 0, durationFrames: 150, annotatedScene: { image: "x.png", banner: { text: "Armor against being nobody at all, layer by layer" } } };
  const f1 = TH.sceneTextFindings(echo, caps), f2 = TH.sceneTextFindings(fresh, caps);
  assert.ok(f1.some((f) => f.code === "VO_ECHO"), "an echoed headline is found");
  assert.ok(!f2.some((f) => f.code === "VO_ECHO"), "a headline that adds is not an echo");
  for (const t of ["STATION ONE", "Station", "ACT II", "CHAPTER 3", "STATION TWO, THE RESERVATION", "PART FOUR"]) assert.ok(TH.STRUCTURE_RE.test(t), `structure: ${t}`);
  for (const t of ["the station at night", "PATRICK BATEMAN", "ACTS OF KINDNESS", "A JOKE"]) assert.ok(!TH.STRUCTURE_RE.test(t), `not structure: ${t}`);
  const chap = { id: "c", fromFrame: 0, durationFrames: 90, chapterInterstitial: { title: "PART ONE" } };
  assert.strictEqual(TH.sceneTextFindings(chap, caps).length, 0, "a chapterInterstitial may name its part");
  const fig = (id) => ({ kind: "figure", id, label: "PATRICK BATEMAN", x: 0, y: 0 });
  const cfg = { scenes: [0, 1, 2, 3].map((i) => ({ id: `s${i}`, told: { items: [fig(i ? `patrick-bateman~${i}` : "patrick-bateman")] } })) };
  const pl = TH.namePlateRepeats(cfg);
  assert.strictEqual(pl.shown, 4); assert.strictEqual(pl.repeated, 3, "a ~suffixed id is the same person");
  const hidden = { scenes: cfg.scenes.map((s, i) => ({ ...s, told: { items: [{ ...s.told.items[0], ...(i ? { plate: "none" } : {}) }] } })) };
  assert.strictEqual(TH.namePlateRepeats(hidden).repeated, 0, "plate: none is not shown");
});

test("4. v2-narrative-lint: a structure leak is an error only for a cinema book", () => {
  const NL = require("./lib/v2-narrative-lint");
  const scene = { id: "scene-01", fromFrame: 0, durationFrames: 120, annotatedScene: { image: "x.png", banner: { text: "STATION ONE" } } };
  const old = NL.analyzeNarrative({ meta: {}, scenes: [scene], captions: [] });
  assert.ok(old.warnings.some((w) => /STATION ONE/.test(w)) && !old.errors.some((e) => /STATION ONE/.test(e)), "old config: warning");
  const cin = NL.analyzeNarrative({ meta: { cinema: 4 }, scenes: [scene], captions: [] });
  assert.ok(cin.errors.some((e) => /\[text\].*STATION ONE/.test(e)), "cinema config: error");
  assert.ok(cin.textHygiene && cin.textHygiene.structure === 1);
});

// ── 3. hero moments, rules, violence ──────────────────────────────────────────────────────────────────
test("5. cinema-rules: hero moments parse, problems, rules block (painted world, violence)", () => {
  const CR = require("./lib/cinema-rules");
  assert.deepStrictEqual(CR.beatRange("beats 12–18"), [12, 18]);
  assert.deepStrictEqual(CR.beatRange([30, 26]), [26, 30]);
  assert.deepStrictEqual(CR.beatRange(7), [7, 7]);
  assert.strictEqual(CR.beatRange("soon"), null);
  const hm = (n) => Array.from({ length: n }, (_, i) => ({ title: `M${i}`, beatsHint: `${i * 10}-${i * 10 + 3}`, whyIconic: "x", visualTreatment: "cutoutStage closeUp + annotatedScene detail + upClose" }));
  assert.ok(CR.heroMomentProblems({ heroMoments: hm(3) }).length > 0, "3 moments is too few");
  assert.strictEqual(CR.heroMomentProblems({ heroMoments: hm(6) }).length, 0);
  assert.strictEqual(CR.heroMomentsIn(CR.heroMomentsOf({ heroMoments: hm(6) }), 9, 21).length, 2);
  const block = CR.cinemaRulesBlock({ book: { engineProfile: { violence: "central" } }, illustrated: true, heroMoments: CR.heroMomentsOf({ heroMoments: hm(5) }) });
  assert.ok(/no `told` stage and no flat-vector `cast`/.test(block) && /Violence is implied/.test(block) && /HERO MOMENTS/.test(block) && /M4/.test(block));
  assert.ok(!/Violence is implied/.test(CR.cinemaRulesBlock({ book: { engineProfile: { violence: "none" } } })));
});

test("6. build-10x-prompts: implied-violence guard + tail for a violent cinema book only", () => {
  const B = require("./lib/build-10x-prompts");
  const beats = [{ i: 1, assetRequests: [{ id: "a", prompt: "a bloody axe on a white floor" }, { id: "b", prompt: "an empty marble lobby at night" }] }];
  const cin = B.buildPrompts10x({ slug: "t", beats, pack: { artLock: "ink" }, violence: "central", cinema: 4 });
  assert.deepStrictEqual(cin.scenes.map((s) => s.id), ["b"], "the gore prompt is rejected");
  assert.ok(cin.scenes[0].prompt.endsWith(B.IMPLIED_TAIL));
  assert.ok(cin.rejected.length === 1 && /implied-violence/.test(cin.rejected[0].reason));
  const old = B.buildPrompts10x({ slug: "t", beats, pack: { artLock: "ink" }, violence: "central" });
  assert.deepStrictEqual(old.scenes.map((s) => s.prompt), ["a bloody axe on a white floor", "an empty marble lobby at night"], "an older book's prompts (and cache hashes) are unchanged");
});

// ── 4. look-dev gate ──────────────────────────────────────────────────────────────────────────────────
test("7. lookdev: spec problems, status → OPERATOR stop → approval bound to the look; scope accepted", () => {
  const LD = require("./lib/lookdev");
  const OA = require("./lib/operator-approvals");
  assert.ok(LD.specProblems([{ id: "a", role: "hookPoster", scene: {} }]).length > 0, "one frame is not a look-dev");
  const frames = LD.ROLES.map((role, i) => ({ id: `f${i}`, role, scene: { annotatedScene: { image: "x.png" } } }));
  assert.strictEqual(LD.specProblems(frames).length, 0);
  assert.strictEqual(OA.limitsProblem("lookdev", { specSha256: "a", reportSha256: "b" }), null);
  assert.ok(OA.limitsProblem("lookdev", {}));
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "p4-lookdev-"));
  const B = path.join(root, "books", "bk");
  fs.mkdirSync(path.join(B, "storyboard"), { recursive: true });
  fs.writeFileSync(path.join(B, "book.json"), JSON.stringify({ engine: "antidote" }));
  assert.strictEqual(LD.status(root, "bk").required, false, "a book without cinema is never asked");
  fs.writeFileSync(path.join(B, "book.json"), JSON.stringify({ engine: "antidote", cinema: 4 }));
  let st = LD.status(root, "bk");
  assert.ok(st.required && !st.approved && /author .*lookdev\.json/.test(st.next));
  fs.writeFileSync(path.join(B, "storyboard", "lookdev.json"), JSON.stringify(frames));
  st = LD.status(root, "bk");
  assert.ok(/lookdev-preview\.js/.test(st.next), "spec without render → render next");
  fs.mkdirSync(path.join(B, "lookdev"), { recursive: true });
  fs.writeFileSync(path.join(B, "lookdev", "lookdev-report.json"), JSON.stringify({ frames }));
  fs.writeFileSync(path.join(B, "lookdev", "lookdev-contact-sheet.png"), "png");
  st = LD.status(root, "bk");
  assert.ok(/^OPERATOR · LOOKDEV_APPROVAL/.test(st.next), "rendered → operator stop");
  const rec = OA.record(root, "bk", { scope: "lookdev", limits: LD.identity(root, "bk"), words: "tamam, bu görünüm iyi" });
  assert.ok(rec.id);
  st = LD.status(root, "bk");
  assert.ok(st.approved && st.approved.id === rec.id && !st.next, "approved");
  fs.writeFileSync(path.join(B, "storyboard", "lookdev.json"), JSON.stringify(frames.slice(0, 7)));
  st = LD.status(root, "bk");
  assert.ok(!st.approved && /another look/.test(st.stale || ""), "a changed look is a new question");
  fs.rmSync(root, { recursive: true, force: true });
});

test("8. pipeline wiring: storyboard (told ban, look-dev, hero moments, cinema flag), preview-state stop, plan-antidote meta, make-book audit", () => {
  const sb = fs.readFileSync(path.join(ROOT, "scripts/storyboard.js"), "utf8");
  assert.ok(/book\.cinema = 4/.test(sb) && /IS_10X_ILLUSTRATED && CINEMA4 && a\.told/.test(sb) && /LOOKDEV: /.test(sb) && /heroMomentProblems/.test(sb) && /cinemaRulesBlock/.test(sb) && /LOOKDEV_HEAD/.test(sb));
  assert.ok(/!NO_RIG && peopleProblems\.length/.test(sb), "a painted cinema book is not asked for rig heads");
  const ps = fs.readFileSync(path.join(ROOT, "scripts/preview-state.js"), "utf8");
  assert.ok(/stop\("LOOKDEV_APPROVAL"/.test(ps) && /sc === "lookdev"/.test(ps));
  assert.ok(/cinema: Number\(man\.cinema\)/.test(fs.readFileSync(path.join(ROOT, "scripts/plan-antidote.js"), "utf8")), "plan-antidote carries meta.cinema");
  assert.ok(/cinema-audit\.js --slug=/.test(fs.readFileSync(path.join(ROOT, "scripts/make-book.js"), "utf8")));
  assert.ok(/heroMoments: \[\]/.test(fs.readFileSync(path.join(ROOT, "scripts/plan-bible.js"), "utf8")));
});

// ── 5. light + shot scale (render) ────────────────────────────────────────────────────────────────────
test("9. CinemaLight: nothing without lighting; presets draw key/grade/vignette; shotCamera frames and clamps", () => {
  const none = ssr("CinemaLight", "CinemaLight", {});
  assert.strictEqual(none, "", "no lighting = nothing drawn (every older config unchanged)");
  const neon = ssr("CinemaLight", "CinemaLight", {}, { light: { lighting: "neonNight", shotScale: null } });
  assert.ok(/data-cinema-light="neonNight"/.test(neon) && /mix-blend-mode:screen/.test(neon) && /radial-gradient/.test(neon));
  const soft = ssr("CinemaLight", "CinemaLight", { soft: true }, { light: { lighting: "neonNight", shotScale: null } });
  assert.ok(!/mix-blend-mode:screen/.test(soft), "soft light: no coloured key over words");
  const CL = tsModule("src/engines/antidote/components/CinemaLight.tsx");
  const f = { x: 600, y: 700, h: 560 };
  assert.deepStrictEqual(CL.shotCamera("wide", f), { k: 1, cx: 960, cy: 540, blur: 0 });
  const cu = CL.shotCamera("closeUp", f);
  assert.ok(cu.k >= 1.4 && cu.blur > 0, "close-up zooms and blurs the background");
  const coverX = (c) => c.cx - 960 / c.k >= 0 && c.cx + 960 / c.k <= 1920, coverY = (c) => c.cy - 540 / c.k >= 0 && c.cy + 540 / c.k <= 1080;
  for (const s of ["medium", "closeUp", "twoShot", "overShoulder"]) { const c = CL.shotCamera(s, { x: 1800, y: 820, h: 560 }, { x: 200, y: 820, h: 540 }); assert.ok(coverX(c) && coverY(c), `${s}: the world still covers the frame`); }
  // the head-to-chest fills ~60–75 % of the frame in a close-up of a 560-px figure
  const headToChest = 560 * 0.5 * cu.k / 1080;
  assert.ok(headToChest >= 0.6 && headToChest <= 0.8, `close-up fill ${headToChest.toFixed(2)}`);
});

test("10. CutoutStage: wide = unchanged world; closeUp = camera transform + DOF blur; words stay on screen; light between", () => {
  const spec = { backdrop: { image: "scenes/x/bg.png" }, actors: [{ id: "a", image: "scenes/x/a.png", x: 600, y: 700, says: { text: "Look at that subtle off-white coloring", at: 0 } }, { id: "b", image: "scenes/x/b.png", x: 1320, y: 700 }], props: [] };
  const wide = ssr("CutoutStage", "CutoutStage", { localFrame: 200, spec });
  assert.ok(/data-cinema-world="wide"/.test(wide) && !/data-cinema-world="wide"[^>]*transform/.test(wide), "wide: no camera transform");
  assert.ok(!/data-cinema-light/.test(wide), "no lighting: no light layer");
  const cu = ssr("CutoutStage", "CutoutStage", { localFrame: 400, spec: { ...spec, shotScale: "closeUp" } }, { light: { lighting: "noirSpotlight", shotScale: null } });
  const m = cu.match(/data-cinema-world="closeUp" style="[^"]*scale\(([\d.]+)\)/);
  assert.ok(m && Number(m[1]) >= 1.4, "closeUp: the world is scaled");
  assert.ok(/blur\(/.test(cu), "depth of field: the backdrop is blurred");
  assert.ok(/data-cinema-light="noirSpotlight"/.test(cu));
  assert.ok(cu.indexOf("data-cinema-light") < cu.indexOf("Look at that subtle off-white coloring"), "the light lies under the words");
  const lefts = [...cu.matchAll(/left:(\d+(?:\.\d+)?)px;top:(\d+(?:\.\d+)?)px;transform:translate\(-50%, -50%\) scale\(1\);opacity:1;max-width:380px/g)].map((x) => [Number(x[1]), Number(x[2])]);
  assert.ok(lefts.length === 1 && lefts[0][0] >= 250 && lefts[0][0] <= 1670 && lefts[0][1] >= 96, "the speech bubble is placed on the screen");
  const os2 = ssr("CutoutStage", "CutoutStage", { localFrame: 400, spec: { ...spec, shotScale: "overShoulder", focus: "b" } });
  assert.ok(/data-cinema-world="overShoulder"/.test(os2) && /blur\(/.test(os2), "overShoulder: the foreground shoulder is soft");
});

test("11. cinema-audit + lookdev-preview config: summary of the six measures; frames back to back", () => {
  const CA = require("./cinema-audit");
  const cfg = { meta: { cinema: 4, artDirection: { castMode: "illustrated" } }, captions: [], scenes: [told("scene-01", "o"), told("scene-02", "o"), told("scene-03", "o"), ann("scene-04", "a.png"), ann("scene-05", "b.png")] };
  const bible = { heroMoments: [{ title: "The business cards", beatsHint: "4-5", whyIconic: "x", visualTreatment: "annotatedScene + upClose detail of the cards" }] };
  const r = CA.audit(cfg, { book: {}, bible });
  for (const k of ["singleWorld", "illustrated", "composition", "text", "hero", "cards"]) assert.ok(r.summary[k], `summary.${k}`);
  assert.strictEqual(r.hero.covered, 1, "two consecutive picture scenes cover the moment");
  assert.ok(r.findings.some((f) => f.code === "HERO_MOMENTS_MISSING"), "a cinema book with 1 moment is told it needs 5–8");
  const LP = require("./lookdev-preview");
  const frames = [{ id: "a", role: "hookPoster", scene: { hookPoster: {} } }, { id: "b", role: "cutoutStage", scene: { cutoutStage: {}, durationFrames: 200 } }];
  const c = LP.buildLookdevConfig({ slug: "bk", book: { stylePack: "editorialNoir", title: "T" }, frames });
  assert.strictEqual(c.meta.cinema, 4); assert.strictEqual(c.scenes[1].fromFrame, 150); assert.strictEqual(c.meta.durationInFrames, 350);
  assert.ok(c.meta.artDirection && c.meta.artDirection.stylePack === "editorialNoir");
  const st = LP.stillFrames(c, frames, 0.7);
  assert.ok(st[1].frame >= 150 && st[1].frame < 350);
});

(async () => {
  for (const [name, fn] of tests) {
    try { await fn(); passed++; console.log(`  PASS  ${name}`); } catch (e) { failed++; console.log(`  FAIL  ${name}\n        ${String(e && e.stack || e).split("\n").slice(0, 4).join("\n        ")}`); }
  }
  console.log(failed ? `\n${failed} of ${passed + failed} Phase 4 cinema tests FAILED` : `\nAll ${passed} Antidote 10x Phase 4 (Single-World Cinema) tests passed.`);
  process.exit(failed ? 1 : 0);
})();
