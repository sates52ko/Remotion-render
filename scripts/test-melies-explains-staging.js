#!/usr/bin/env node
/** test-melies-explains-staging.js - Melies 3B EXPLAINS staging: Match Split, CutoutStage planes / connectors, ComicStrip fragments, vocab sync. Pure node + esbuild SSR. */
"use strict";
const fs = require("fs");
const path = require("path");
const { ROOT, ssr, tsModule, runner } = require("./lib/melies-ssr");
const { assert, test, run } = runner("test-melies-explains-staging");
const noBlur = (s, w) => assert.ok(!/blur\(|backdrop-?filter|feGaussianBlur/i.test(s), `${w}: no blur / backdrop-filter`);

test("1. BeforeAfterWipe Match Split: focalY positions both images, one line + verb pill on the seam", () => {
  const spec = { before: { label: "BEFORE", headline: "A", image: "a.png", focalY: 0.35 }, after: { label: "AFTER", headline: "B", image: "b.png", focalY: 0.7 }, wipeAt: 0, matchLine: { y: 0.5, style: "horizon", label: "SAME HORIZON" } };
  const html = ssr("BeforeAfterWipe.tsx", "BeforeAfterWipe", { spec, localFrame: 20 });
  assert.ok(/object-position:50% 35\.0%/.test(html) && /object-position:50% 70\.0%/.test(html), "both panels carry their focalY");
  assert.ok(/data-match-split="horizon"/.test(html) && />SAME HORIZON</.test(html), "seam line + verb pill");
  noBlur(html, "match split");
  const plain = ssr("BeforeAfterWipe.tsx", "BeforeAfterWipe", { spec: { ...spec, matchLine: undefined, before: { ...spec.before, focalY: undefined }, after: { ...spec.after, focalY: undefined } }, localFrame: 20 });
  assert.ok(!/data-match-split|object-position/.test(plain), "absent = exactly as before");
});

test("2. ComparisonGrid Match Split (fullBleedSplit): focalY + seam pill, pill clamped above the safe read bottom", () => {
  const spec = { layout: "fullBleedSplit", title: "T", columns: [{ heading: "L", image: "l.png", focalY: 0.3 }, { heading: "R", image: "r.png", focalY: 0.6 }], matchLine: { y: 0.85, style: "axis", label: "ONE AXIS" } };
  const html = ssr("ComparisonGrid.tsx", "ComparisonGrid", { spec, localFrame: 90 });
  assert.ok(/object-position:50% 30\.0%/.test(html) && /object-position:50% 60\.0%/.test(html));
  assert.ok(/data-match-split="axis"/.test(html) && />ONE AXIS</.test(html));
  const y = Number((html.match(/<line x1="0" y1="([\d.]+)"/) || [])[1]);
  assert.ok(y <= 795, `the match line y=${y} is clamped to the safe read bottom (795)`);
  noBlur(html, "comparison grid");
});

const actor = (id, x, extra = {}) => ({ id, image: `a/${id}.png`, x, y: 760, height: 560, at: 0, ...extra });
const cutout = (extra = {}) => ({ backdrop: { image: "b.png" }, actors: [actor("anna", 600), actor("ben", 1300)], props: [{ id: "cup", image: "p/cup.png", x: 960, y: 800, at: 0 }], ...extra });

test("3. CutoutStage multi-plane parallax: a filmed shot splits backdrop / far / mid / near planes; parallax:false and wide keep one sheet", () => {
  const filmed = ssr("CutoutStage.tsx", "CutoutStage", { spec: cutout({ shotScale: "closeUp", actors: [actor("anna", 600, { plane: "far" }), actor("ben", 1300)] }), localFrame: 200 });
  assert.ok(/data-plane="backdrop"/.test(filmed) && /data-plane="far"/.test(filmed), "backdrop + far plane wrappers");
  const tf = (p) => { const m = filmed.match(new RegExp(`data-plane="${p}" style="[^"]*transform:translate\\(([-\\d.]+)px, ([-\\d.]+)px\\) scale\\(([\\d.]+)\\)`)); return m ? { s: Number(m[3]) } : null; };
  assert.ok(tf("backdrop").s < 1 && tf("far").s < 1, "background planes scale slower than the people");
  const near = ssr("CutoutStage.tsx", "CutoutStage", { spec: cutout({ shotScale: "closeUp", actors: [actor("anna", 600, { plane: "near" }), actor("ben", 1300)] }), localFrame: 200 });
  assert.ok(/data-plane="near"[^>]*scale\((1\.[\d]+)\)/.test(near), "the near plane scales faster (> 1)");
  const flat = ssr("CutoutStage.tsx", "CutoutStage", { spec: cutout({ shotScale: "closeUp", parallax: false }), localFrame: 200 });
  assert.ok(!/data-plane=/.test(flat), "parallax:false = one flat world");
  const wide = ssr("CutoutStage.tsx", "CutoutStage", { spec: cutout({ actors: [actor("anna", 600, { plane: "far" }), actor("ben", 1300)] }), localFrame: 200 });
  assert.ok(!/data-plane=/.test(wide), "wide (not filmed) = no plane wrappers");
  assert.ok(/data-cinema-world="closeUp"/.test(filmed), "the world transform stays on the mid plane");
  const overs = ssr("CutoutStage.tsx", "CutoutStage", { spec: cutout({ shotScale: "overShoulder" }), localFrame: 200 });
  assert.ok(/data-plane="near"/.test(overs), "an overShoulder foreground actor defaults to the near plane");
});

test("4. CutoutStage actor-to-actor connector: a curved arc between the two actors, verb pill at the midpoint (not on the start)", () => {
  const spec = cutout({ connectors: [{ fromActor: "anna", toActor: "ben", verb: "BLAMES", at: 0, tone: "danger" }] });
  const html = ssr("CutoutStage.tsx", "CutoutStage", { spec, localFrame: 60 });
  assert.ok(/<path d="M [\d.]+ [\d.]+ Q /.test(html), "a quadratic arc path");
  assert.ok(/>BLAMES</.test(html), "the verb pill renders");
  const pill = html.match(/left:([\d.]+)px;top:([\d.]+)px[^>]*>BLAMES/);
  assert.ok(pill, "pill is positioned");
  assert.ok(Number(pill[1]) > 800 && Number(pill[1]) < 1120, `the pill (x=${pill[1]}) sits between the actors (600 .. 1300), at the midpoint`);
  const old = ssr("CutoutStage.tsx", "CutoutStage", { spec: cutout({ connectors: [{ from: { x: 300, y: 500 }, to: { x: 900, y: 500 }, label: "OLD", at: 0 }] }), localFrame: 60 });
  assert.ok(/<line x1="300" y1="500" x2="900" y2="500"/.test(old) && />OLD</.test(old), "point connectors still render");
  const mid = Number(old.match(/left:([\d.]+)px;top:[\d.]+px[^>]*>OLD/)[1]);
  assert.ok(Math.abs(mid - 600) < 2, `the label of a point connector is at the midpoint too (x=${mid})`);
  const broken = ssr("CutoutStage.tsx", "CutoutStage", { spec: cutout({ connectors: [{ at: 0, label: "NOPE" }] }), localFrame: 60 });
  assert.ok(!/NOPE/.test(broken), "a connector with no endpoints is skipped, not a crash");
  noBlur(html.replace(/blur\([\d.]+px\)/g, ""), "cutout (DOF blur of the Phase 4 close shot excluded)");
});

test("5. CutoutStage blocking reaches the camera (tightHeadroom vs openHeadroom change the world transform)", () => {
  const t = (b) => ssr("CutoutStage.tsx", "CutoutStage", { spec: cutout({ shotScale: "closeUp", blocking: b }), localFrame: 200 }).match(/data-cinema-world="closeUp"[^>]*style="[^"]*transform:translate\(([-\d.]+)px, ([-\d.]+)px\)/);
  const a = t("tightHeadroom"), b = t("openHeadroom");
  assert.ok(a && b && a[2] !== b[2], `the vertical camera offset differs (${a && a[2]} vs ${b && b[2]})`);
});

const pn = (i, extra = {}) => ({ title: `Step ${i}`, at: i * 20, ...extra });

test("6. ComicStrip fragments: angled shards in cause order, chevrons, verb stamp; works with Flux stills AND customSvg (minorHarm)", () => {
  const flux = ssr("ComicStrip.tsx", "ComicStrip", { spec: { layout: "fragments", verbStamp: "TRIGGERS", panels: [pn(0, { image: "a.png" }), pn(1, { image: "b.png" }), pn(2, { image: "c.png" })] }, localFrame: 200 });
  assert.ok(/data-comic-fragments="3"/.test(flux) && (flux.match(/data-shard=/g) || []).length === 3, "3 shards");
  assert.ok((flux.match(/clip-path:polygon\(/g) || []).length === 3, "each shard is a clip-path polygon");
  assert.ok(/data-verb-stamp="on"[^>]*>TRIGGERS</.test(flux), "verb stamp on the pivot shard");
  assert.ok(/<img src="a\.png"/.test(flux));
  assert.ok(flux.indexOf("Step 0") < flux.indexOf("Step 1") && flux.indexOf("Step 1") < flux.indexOf("Step 2"), "causal order left to right");
  const rtl = ssr("ComicStrip.tsx", "ComicStrip", { spec: { layout: "fragments", direction: "rtl", panels: [pn(0, { image: "a.png" }), pn(1, { image: "b.png" })] }, localFrame: 200 });
  assert.ok(rtl.indexOf("Step 1") < rtl.indexOf("Step 0"), "rtl reverses the reading order");
  const svg = ssr("ComicStrip.tsx", "ComicStrip", { spec: { layout: "fragments", panels: [pn(0, { customSvg: '<svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>' }), pn(1, { icon: "alert" }), pn(2, {}), pn(3, {})] }, localFrame: 200 });
  assert.ok(/data-comic-fragments="4"/.test(svg) && !/<img /.test(svg), "no photo anywhere: customSvg / icon / glyph shards (minorHarm-safe)");
  const early = ssr("ComicStrip.tsx", "ComicStrip", { spec: { layout: "fragments", panels: [pn(0, { image: "a.png" }), pn(1, { image: "b.png" }), pn(2, { image: "c.png" })] }, localFrame: 25 });
  assert.strictEqual((early.match(/data-shard=/g) || []).length, 2, "a shard cuts in on its cue (frame 25: two of three)");
  noBlur(flux + svg, "fragments");
  const grid = ssr("ComicStrip.tsx", "ComicStrip", { spec: { layout: "quad2x2", panels: [pn(0), pn(1)] }, localFrame: 200 });
  assert.ok(!/data-comic-fragments/.test(grid), "the other layouts are unchanged");
});

test("7. schema: the 3B fields parse (plane, connectors by actor id, rackFocus cue, blocking, fragments, epiphany, matchLine) and bad ones fail", () => {
  const S = tsModule("src/engines/antidote/schema.ts");
  const cs = S.cutoutStageSchema;
  const base = { backdrop: { image: "b.png" }, actors: [{ id: "a", image: "a.png", x: 1, y: 1, plane: "near" }], connectors: [{ fromActor: "a", toActor: "b", verb: "PUSHES", at: 3 }], rackFocus: [{ cue: "money", targetId: "a", mode: "snap" }], blocking: "shortSide", parallax: { bgFactor: 0.6 } };
  assert.ok(cs.safeParse(base).success, JSON.stringify(cs.safeParse(base).error && cs.safeParse(base).error.issues[0]));
  assert.ok(!cs.safeParse({ ...base, blocking: "dutch" }).success && !cs.safeParse({ ...base, actors: [{ ...base.actors[0], plane: "sky" }] }).success);
  assert.ok(S.comicStripSchema.safeParse({ layout: "fragments", direction: "rtl", verbStamp: "X", panels: [{ title: "a" }, { title: "b" }] }).success);
  assert.ok(S.beforeAfterWipeSchema.safeParse({ before: { label: "a", headline: "b", focalY: 0.4 }, after: { label: "c", headline: "d" }, matchLine: { y: 0.5, style: "eyeline", label: "x" } }).success);
  assert.ok(!S.beforeAfterWipeSchema.safeParse({ before: { label: "a", headline: "b" }, after: { label: "c", headline: "d" }, matchLine: { y: 0.99 } }).success, "matchLine.y is bounded 0.15-0.85");
  assert.ok(S.sceneSchema.shape.epiphany.safeParse({ cue: "realised", preDim: 0.3 }).success && !S.sceneSchema.shape.epiphany.safeParse({ preDim: 0.9 }).success);
});

test("8. 4-layer vocab sync: keys, cue resolution, timing lint, storyboard + plan-antidote carry epiphany / ratioSwitch / rackFocus", () => {
  const K = require("./lib/antidote-10x-keys");
  assert.ok(K.CINEMA_OBJECT_KEYS.includes("epiphany") && K.CINEMA_OBJECT_KEYS.includes("ratioSwitch"));
  assert.ok(K.CINEMA_SCENE_FIELDS.staticHold, "staticHold is a cinema field");
  assert.deepStrictEqual(K.cinemaObjectProblems({ epiphany: { preDim: 0.3 } }), []);
  assert.ok(K.cinemaObjectProblems({ epiphany: { preDim: 5 } }).length > 0, "a bad epiphany is a problem");
  const C = require("./lib/compile-10x-cues");
  const words = "the money was never the point at all".split(" ").map((w, i) => ({ w, start: i * 0.4 }));
  const sc = { id: "s", fromFrame: 0, durationFrames: 200, epiphany: { cue: "point" }, cutoutStage: { backdrop: { image: "b" }, actors: [{ id: "a", image: "a", x: 1, y: 1 }], rackFocus: [{ cue: "never", targetId: "a" }] } };
  C.compile10xCues(sc, { words, beatStartSec: 0, durationFrames: 200, fps: 30, warnings: [], unmatchedCues: [], quiet: true });
  assert.ok(Number.isFinite(sc.epiphany.at), `epiphany.cue resolved to at (${sc.epiphany && sc.epiphany.at})`);
  assert.ok(Number.isFinite(sc.cutoutStage.rackFocus[0].at), "rackFocus cue resolved to at");
  const T = require("./lib/scene-event-timing");
  assert.ok(T && typeof T === "object");
  const sb = fs.readFileSync(path.join(__dirname, "storyboard.js"), "utf8"), pa = fs.readFileSync(path.join(__dirname, "plan-antidote.js"), "utf8");
  assert.ok(/CINEMA_OBJECT_KEYS/.test(sb) && /cinemaObjectProblems/.test(sb) && /CINEMA_OBJECT_KEYS/.test(pa), "storyboard + plan-antidote pass the object keys through");
  const rules = fs.readFileSync(path.join(__dirname, "lib/cinema-rules.js"), "utf8");
  for (const w of ["Match Split", "fragments", "rackFocus", "epiphany", "staticHold", "ratioSwitch", "blocking"]) assert.ok(rules.includes(w), `cinema-rules documents ${w}`);
});

run();
