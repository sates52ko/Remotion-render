#!/usr/bin/env node
"use strict";
/**
 * test-edit-director.js - Melies Step 2B: the deterministic edit and pacing director + the cross-engine cinematography DNA.
 * Pure node, no render. Proves:
 *   - planEditGrammar: a hard-cut baseline (55-75 % of the seams), crisp motivated seams only, no adjacent seams, sparing
 *     smash cuts, axial cuts on a change of scale, deterministic
 *   - invariant 1: continueFromPrev / an authored transitionOverride / a caller-skipped scene are NEVER rewritten; the
 *     cold-open window is left to the cold-open director; exitTransition is never written
 *   - fillMotionDroughts: every > 4 s DEAD_MOTION_STRETCH on a non-hero scene is gone; heroMoment / staticHold untouched;
 *     authored spotlight `at`, cameraBeats and focalPushes preserved; actors / props / poses never mutated
 *   - planDna: engine-aware (vox = fullBleed16x9), cinematography allocated away from the recent window; voxArtFromDna
 *   - qa-motion-pacing counts motivated focal pushes and exempts held scenes
 */
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const ED = require("./lib/edit-director");
const QA = require("./lib/qa-motion-pacing");
const DNA = require("./lib/visual-dna");

let passed = 0, failed = 0;
const tests = [];
const test = (n, f) => tests.push([n, f]);
const clone = (x) => JSON.parse(JSON.stringify(x));
const CRISP = new Set(["pageTurn", "paperTear", "filmSplice", "irisShutter", "venetianWipe", "slideCarryLeft", "slideCarryUp", "zoomPush", "zoomPull", "matchCut", "inkBleed", "pushThrough", "halftoneCut"]);

/** a synthetic Antidote film: places, scales, narrative turns, a few chapter cards */
function film(n = 120, over = {}) {
  const places = ["kitchen", "street", "office", "station"];
  const out = [];
  let from = 0;
  for (let i = 0; i < n; i++) {
    const dur = 150 + (i % 5) * 30;
    out.push({
      id: `scene-${String(i).padStart(3, "0")}`, fromFrame: from, durationFrames: dur,
      bg: { set: places[Math.floor(i / 9) % places.length] },
      shotScale: ["wide", "medium", "closeUp"][i % 3],
      ...(i % 14 === 6 ? { narrative: { function: "CONTRADICTION" } } : i % 19 === 11 ? { narrative: { function: "PAYOFF" } } : {}),
      ...(i % 40 === 20 ? { chapterCard: { number: i / 40 } } : {}),
      transition: { type: "cut", frames: 10 },
      ...over,
    });
    from += dur;
  }
  return out;
}
const share = (scenes) => {
  const t = scenes.slice(1).map((s) => s.transition);
  return t.filter((x) => x.type === "cut").length / t.length;
};

console.log("\nMelies Step 2B - edit director + cinematography DNA\n");

test("planEditGrammar: 55-75 % hard cuts, crisp seams only, no two seams in a row, deterministic", () => {
  const a = film(), b = film();
  const r = ED.planEditGrammar(a, { engine: "antidote" }), r2 = ED.planEditGrammar(b, { engine: "antidote" });
  assert.deepStrictEqual(a, b, "same input, same edit");
  const hs = share(a);
  assert.ok(hs >= 0.55 && hs <= 0.75, `hard-cut share ${hs} in 55-75 %`);
  assert.strictEqual(r.stats.hardShare, r2.stats.hardShare);
  let prevSeam = false;
  for (const s of a.slice(1)) {
    const seam = s.transition.type !== "cut";
    assert.ok(!(seam && prevSeam), `no adjacent seams (${s.id})`);
    prevSeam = seam;
    if (seam) { assert.ok(CRISP.has(s.transition.type), `${s.transition.type} is crisp`); assert.ok(!ED.BLUR_TYPES.has(s.transition.type), "never a blur transition"); assert.strictEqual(s.transition.frames, 12); }
    else assert.strictEqual(s.transition.frames, 0, "a cut is a 0-frame cut");
  }
  // not a rotation: the seam types are not a fixed cycle of one family (no modulo spam)
  const types = a.map((s) => s.transition.type).filter((t) => t !== "cut");
  assert.ok(new Set(types).size >= 3, `seam types vary (${[...new Set(types)].join(", ")})`);
  let runs = 0; for (let i = 1; i < types.length; i++) if (types[i] === types[i - 1]) runs++;
  assert.strictEqual(runs, 0, "never the same seam twice in a row");
  assert.ok(a.every((s) => !("exitTransition" in s)), "no exitTransition written");
});

test("cutKind: axial on a change of scale in the same place, smash sparing (<= 8 %) and never adjacent; both stay {type:'cut', frames:0}", () => {
  const a = film(200);
  const r = ED.planEditGrammar(a, { engine: "antidote" });
  const cuts = a.slice(1).filter((s) => s.transition.type === "cut");
  assert.ok(cuts.every((s) => s.transition.frames === 0), "all cuts are frames 0");
  const axial = cuts.filter((s) => s.transition.cutKind === "axial"), smash = cuts.filter((s) => s.transition.cutKind === "smash");
  assert.ok(axial.length > 0 && smash.length > 0, `axial ${axial.length}, smash ${smash.length}`);
  assert.ok(smash.length <= Math.floor(0.08 * r.stats.candidates), `smash capped (${smash.length} of ${r.stats.candidates})`);
  for (const s of axial) { const i = a.indexOf(s); assert.strictEqual(a[i].bg.set, a[i - 1].bg.set, "axial: same place"); assert.notStrictEqual(a[i].shotScale, a[i - 1].shotScale, "axial: the scale changed"); }
  for (const s of smash) { const i = a.indexOf(s); assert.ok(!(a[i - 1].transition.cutKind === "smash") && !(a[i + 1] && a[i + 1].transition.cutKind === "smash"), "no two smash cuts together"); assert.ok(a[i - 1].transition.type === "cut", "a smash lands after a quiet cut, not a seam"); }
  assert.ok(Object.keys(a[1].transition).every((k) => ["type", "frames", "color", "cutKind"].includes(k)), "no new transition fields");
});

test("motivated: a chapter card / place change gets the seam before a plain continuation does", () => {
  const a = film(60);
  ED.planEditGrammar(a, { engine: "antidote" });
  const boundary = a.filter((s, i) => i > 0 && (s.chapterCard || a[i - 1].bg.set !== s.bg.set));
  const seamed = boundary.filter((s) => s.transition.type !== "cut");
  assert.ok(seamed.length >= boundary.length * 0.5, `${seamed.length}/${boundary.length} boundaries carry a seam`);
  const cardSeams = a.filter((s) => s.chapterCard && s.transition.type !== "cut");
  assert.ok(cardSeams.length >= 1, "a chapter card enters on a seam");
  // the editing style picks the pool
  const kin = film(60), con = film(60);
  ED.planEditGrammar(kin, { engine: "antidote", dna: { cinematography: { editingStyle: "kineticEditorial" } } });
  ED.planEditGrammar(con, { engine: "antidote", dna: { cinematography: { editingStyle: "contemplativeHold" } } });
  const kt = new Set(kin.map((s) => s.transition.type)), ct = new Set(con.map((s) => s.transition.type));
  assert.ok(kt.has("slideCarryUp") || kt.has("venetianWipe") || kt.has("zoomPull"), `kinetic pool: ${[...kt].join()}`);
  assert.ok(![...ct].some((t) => ["venetianWipe", "zoomPush", "zoomPull", "slideCarryUp"].includes(t)), `contemplative pool stays quiet: ${[...ct].join()}`);
  // the book pack's family narrows the pool
  const fam = film(60);
  ED.planEditGrammar(fam, { engine: "antidote", family: ["pageTurn", "paperTear"] });
  assert.ok(fam.map((s) => s.transition.type).filter((t) => t !== "cut").every((t) => ["pageTurn", "paperTear", "filmSplice", "irisShutter", "slideCarryLeft", "matchCut", "zoomPush", "venetianWipe", "slideCarryUp", "zoomPull"].includes(t)), "family bias");
  assert.ok(fam.some((s) => s.transition.type === "pageTurn"), "the family's type is used where the pool has it");
});

test("invariant 1: continueFromPrev, an authored transitionOverride and caller-skipped scenes are NEVER overwritten", () => {
  const a = film(80);
  a[10].continueFromPrev = true; a[10].transition = { type: "cut", frames: 0 };
  a[25].transitionOverride = "inkBleed"; a[25].transition = { type: "inkBleed", frames: 12, color: "#123456" };
  a[40]._transitionAuthored = true; a[40].transition = { type: "irisShutter", frames: 9, color: "#abcdef" };
  a[50].transition = { type: "dissolve", frames: 10 }; // the caller's own (a non-10x scene)
  const before = [10, 25, 40, 50].map((i) => clone(a[i]));
  ED.planEditGrammar(a, { engine: "antidote", skip: (s, i) => i === 50 });
  [10, 25, 40, 50].forEach((i, k) => assert.deepStrictEqual(a[i], before[k], `scene ${i} untouched`));
  assert.strictEqual(a[0].transition.frames, 10, "the first scene is never decided (it has no incoming seam)");
  // an authored seam counts as occupied: its neighbours do not also take a seam
  assert.ok(a[24].transition.type === "cut" && a[26].transition.type === "cut", "no seam next to an authored one");
  // continueFromPrev: authorship.js:299 demands a 0-frame cut
  assert.ok(a[10].transition.type === "cut" && a[10].transition.frames === 0);
});

test("cold open: with an opening, the first 50 s keep what the cold-open director set; exitTransition is removed, never written", () => {
  const a = film(40);
  a.slice(0, 12).forEach((s) => { s.transition = { type: "whipPan", frames: 12 }; });
  a[5].exitTransition = { type: "zoomPush", frames: 12 };
  ED.planEditGrammar(a, { engine: "antidote", opening: { hook: "belief" }, fps: 30 });
  const early = a.filter((s) => s.fromFrame / 30 < 50 && s.id !== "scene-000");
  assert.ok(early.length > 3 && early.every((s) => s.transition.type === "whipPan"), "cold-open seams intact");
  assert.ok(a.every((s) => !("exitTransition" in s)) && !JSON.stringify(a).includes("exitTransition"), "exitTransition never in the JSON");
  const CO = require("./lib/cold-open");
  assert.strictEqual(CO.COLD_OPEN_SECONDS, ED.COLD_OPEN_SECONDS); assert.ok(CO.isColdOpen(49) && !CO.isColdOpen(50));
});

test("real-shaped films: the shipped configs in books/ (any engine) land in 55-75 % hard cuts with their authored locks intact", () => {
  const dir = path.join(ROOT, "books");
  const files = fs.readdirSync(dir).map((s) => path.join(dir, s, "config.antidote.json")).filter((f) => fs.existsSync(f)).slice(0, 4);
  const vox = fs.readdirSync(dir).map((s) => path.join(dir, s, "config.vox.json")).filter((f) => fs.existsSync(f)).slice(0, 2);
  let n = 0;
  for (const f of [...files, ...vox]) {
    const cfg = JSON.parse(fs.readFileSync(f, "utf8").replace(/^﻿/, ""));
    const items = clone(cfg.scenes || cfg.beats || []);
    if (items.length < 20) continue;
    const locked = items.map((s, i) => (s.continueFromPrev === true ? [i, clone(s.transition)] : null)).filter(Boolean);
    const r = ED.planEditGrammar(items, { engine: cfg.beats ? "vox" : "antidote" });
    const hs = share(items.filter((s, i) => i === 0 || !locked.some(([k]) => k === i)).map((s) => s));
    assert.ok(r.stats.hardShare >= 0.55 && r.stats.hardShare <= 0.75, `${path.basename(path.dirname(f))}: decided cuts ${r.stats.hardShare}`);
    void hs;
    for (const [i, t] of locked) assert.deepStrictEqual(items[i].transition, t, "continueFromPrev transition untouched");
    n++;
  }
  console.log(`        (${n} shipped film(s) checked)`);
  // plus a Vox-shaped synthetic film (short beats, no places)
  const vb = Array.from({ length: 150 }, (_, i) => ({ id: `beat-${i}`, type: ["statement", "imagefocus", "list", "punchline", "stat"][i % 5], fromFrame: i * 140, durationFrames: 140, images: [], props: { text: "x", emphasis: [], keywords: [], anchors: [10] } }));
  const r = ED.planEditGrammar(vb, { engine: "vox", formParts: [{ n: 1, from: 20 * 140 }, { n: 2, from: 70 * 140 }, { n: 3, from: 110 * 140 }] });
  assert.ok(r.stats.hardShare >= 0.55 && r.stats.hardShare <= 0.75, `vox-shaped ${r.stats.hardShare}`);
  assert.ok(vb.every((b, i) => i === 0 ? !b.transition : b.transition && typeof b.transition.frames === "number"), "every beat after the first has a planned seam (so the legacy dip is off)");
  for (const f of [20, 70, 110]) assert.ok(vb[f].transition.type !== "cut", `the part boundary at beat ${f} is a seam`);
});

// ── droughts ──────────────────────────────────────────────────────────────────────────────────────────────────────────
const dead = (scenes) => QA.motionPacing({ meta: { fps: 30 }, scenes }).findings.filter((f) => f.code === "DEAD_MOTION_STRETCH");

test("fillMotionDroughts: every > 4 s DEAD_MOTION_STRETCH on a non-hero scene is gone; hero / staticHold untouched", () => {
  const mk = (id, extra) => ({ id, fromFrame: 0, durationFrames: 420, transition: { type: "cut", frames: 0 }, ...extra });
  const scenes = [
    mk("ann", { annotatedScene: { image: "x.png", spotlights: [{ cx: 1, cy: 1, label: "A" }, { cx: 2, cy: 2, label: "B" }, { cx: 3, cy: 3, at: 200, label: "C" }], traces: [], stickers: [] } }),
    mk("cut", { cutoutStage: { backdrop: { image: "b.png" }, actors: [{ id: "tom", image: "t.png", x: 500, y: 700, at: 0, poses: [{ image: "t2.png", at: 300 }] }, { id: "ann", image: "a.png", x: 1300, y: 700, at: 0 }], props: [{ id: "pot", image: "p.png", at: 0 }] } }),
    mk("up", { upClose: { image: "u.png", zoomAt: 24 } }),
    mk("ed", { editorialSpread: { image: "e.png" } }),
    mk("hero", { heroMoment: true, upClose: { image: "u.png" } }),
    mk("hold", { staticHold: true, hookPoster: { beforeImage: "a.png", afterImage: "b.png" } }),
  ];
  scenes.forEach((s, i) => { s.fromFrame = i * 420; });
  const before = clone(scenes);
  const bd = dead(scenes);
  assert.ok(bd.filter((f) => !["hero", "hold"].includes(f.scene)).length >= 4, `droughts exist before (${bd.length})`);
  const r = ED.fillMotionDroughts(scenes, { engine: "antidote", fps: 30, wordsOf: () => [60, 100, 150, 240, 280, 330, 390] });
  assert.strictEqual(dead(scenes).length, 0, `no DEAD_MOTION_STRETCH left: ${JSON.stringify(dead(scenes).map((f) => f.scene))}`);
  assert.ok(r.stats.skippedHeld === 2 && r.stats.filled >= 4, JSON.stringify(r.stats));
  assert.deepStrictEqual(scenes[4], before[4], "heroMoment scene byte-identical"); assert.deepStrictEqual(scenes[5], before[5], "staticHold scene byte-identical");
  // annotated: only the UNTIMED spotlights got a time, the authored 200 stays
  const sp = scenes[0].annotatedScene.spotlights;
  assert.strictEqual(sp[2].at, 200, "an authored `at` is never moved"); assert.ok(sp[0].at > 0 && sp[1].at > 0 && sp[0].at !== sp[1].at, "untimed spotlights spread");
  // cutout: camera cuts synthesized; actors / props / poses untouched
  const cs = scenes[1].cutoutStage;
  assert.ok(Array.isArray(cs.cameraBeats) && cs.cameraBeats.length >= 2 && cs.cameraBeats.every((b) => Number.isFinite(b.at) && b.shot), JSON.stringify(cs.cameraBeats));
  assert.deepStrictEqual(cs.actors, before[1].cutoutStage.actors); assert.deepStrictEqual(cs.props, before[1].cutoutStage.props); assert.deepStrictEqual(cs.backdrop, before[1].cutoutStage.backdrop);
  // single plates: focal pushes, each a real change of framing (>= 0.045 zoom step), word-anchored where a word is close
  for (const i of [2, 3]) {
    const fp = scenes[i].camera.focalPushes;
    assert.ok(fp.length >= 2, `scene ${i}: ${fp.length} pushes`);
    let z = 1; for (const p of fp) { assert.ok(Math.abs(p.zoom - z) >= 0.045, `push ${p.at}: zoom step ${Math.abs(p.zoom - z)}`); assert.ok(["measured", "crash", "axial"].includes(p.ease)); z = p.zoom; }
    assert.ok(fp.some((p) => [60, 100, 150, 240, 280, 330, 390].includes(p.at)), "snapped to a spoken word");
  }
  // idempotent: a second run changes nothing
  const again = clone(scenes);
  ED.fillMotionDroughts(again, { engine: "antidote", fps: 30, wordsOf: () => [60, 100, 150, 240, 280, 330, 390] });
  assert.deepStrictEqual(again, scenes, "idempotent");
});

test("fillMotionDroughts: authored cameraBeats / focalPushes are kept; a Vox beat gets focal pushes from its word anchors", () => {
  const authored = { id: "a", fromFrame: 0, durationFrames: 400, cutoutStage: { backdrop: { image: "b.png" }, actors: [{ id: "x", image: "x.png", x: 1, y: 1 }], props: [], cameraBeats: [{ at: 10, shot: "closeUp", focus: "x" }] } };
  const pushed = { id: "b", fromFrame: 400, durationFrames: 400, upClose: { image: "u.png" }, camera: { zoom: [1, 1], panX: [0, 0], panY: [0, 0], focalPushes: [{ at: 50, zoom: 1.3, ease: "crash" }] } };
  const keep = clone([authored, pushed]);
  const l = clone(keep);
  ED.fillMotionDroughts(l, { engine: "antidote", fps: 30 });
  assert.deepStrictEqual(l[0].cutoutStage.cameraBeats, keep[0].cutoutStage.cameraBeats, "authored cameraBeats kept");
  assert.deepStrictEqual(l[1].camera.focalPushes, keep[1].camera.focalPushes, "authored focalPushes kept");
  const vb = [{ id: "beat-0", type: "imagefocus", fromFrame: 0, durationFrames: 360, images: [], props: { text: "x", emphasis: [], keywords: [], anchors: [20, 40, 330] } },
    { id: "beat-1", type: "statement", fromFrame: 360, durationFrames: 100, images: [], props: { text: "y", emphasis: [], keywords: [], anchors: [10] } },
    { id: "beat-2", type: "cinemaPanel", fromFrame: 460, durationFrames: 360, heroMoment: true, images: [], props: { text: "z", emphasis: [], keywords: [], anchors: [10] } }];
  const r = ED.fillMotionDroughts(vb, { engine: "vox", fps: 30 });
  assert.ok(vb[0].camera.focalPushes.length >= 2, JSON.stringify(vb[0].camera));
  assert.ok(!vb[1].camera, "a short beat needs nothing");
  assert.ok(!vb[2].camera, "a heroMoment beat is held");
  assert.strictEqual(dead(vb.map((b) => ({ ...b }))).length, 0, "no drought on the Vox beats");
  assert.strictEqual(r.stats.skippedHeld, 1);
  assert.ok(!("zoom" in vb[0].camera), "a Vox camera carries only focalPushes (no Antidote zoom/pan keys)");
});

test("qa-motion-pacing: motivated focal pushes are events; a push that does not change the framing is not; held scenes are exempt; beats accepted", () => {
  const base = { id: "s", fromFrame: 0, durationFrames: 600, upClose: { image: "u.png", zoomAt: 24 } };
  const real = { ...base, camera: { focalPushes: [100, 200, 300, 400, 500].map((at, k) => ({ at, zoom: k % 2 ? 1.2 : 1.1 })) } };
  const idle = { ...base, camera: { focalPushes: [{ at: 200, zoom: 1.02 }, { at: 400, zoom: 1.03 }] } };
  const pan = { ...base, camera: { focalPushes: [{ at: 200, zoom: 1, panX: 5 }] } };
  const ev = (s) => QA.eventsOf(s);
  assert.ok([100, 200, 300, 400, 500].every((f) => ev(real).includes(f)), "motivated pushes counted");
  assert.ok(!ev(idle).includes(200) && !ev(idle).includes(400), "a < 0.04 zoom drift is not an event");
  assert.ok(ev(pan).includes(200), "a >= 4 px pan is");
  assert.ok(dead([base]).length > 0 && dead([real]).length === 0, "pushes cure the drought");
  for (const held of [{ heroMoment: true }, { staticHold: true }]) assert.strictEqual(dead([{ ...base, ...held }]).length, 0, "held: exempt");
  assert.strictEqual(QA.motionPacing({ meta: { fps: 30 }, beats: [{ id: "b", fromFrame: 0, durationFrames: 600, props: { anchors: [10, 110, 210, 310, 410, 510] } }] }).dead, 0, "Vox beats via config.beats + props.anchors");
  assert.ok(QA.isHeld({ heroMoment: true }) && QA.isHeld({ staticHold: true }) && !QA.isHeld({}));
});

// ── cinematography DNA ────────────────────────────────────────────────────────────────────────────────────────────────
test("planDna: engine-aware (vox = fullBleed16x9), cinematography allocated away from the window, deterministic", () => {
  const a = DNA.planDna({ slug: "dune", registry: { films: {} } }), b = DNA.planDna({ slug: "dune", registry: { films: {} } });
  assert.deepStrictEqual(a, b, "deterministic");
  const c = a.cinematography;
  assert.ok(DNA.EDITING_STYLES.includes(c.editingStyle) && DNA.CAMERA_TEMPOS.includes(c.cameraTempo), JSON.stringify(c));
  assert.ok(c.colorContract && ["baseLight", "actShiftHueDelta", "flashbackGrade", "spotAccent"].every((k) => k in c.colorContract), JSON.stringify(c.colorContract));
  // vox forces the full-bleed frame even where an antidote painted book would get a mat / matte
  for (const slug of ["engraving-book", "mat-book", "oil-book", "ink-book"]) {
    const v = DNA.planDna({ slug, book: { engine: "vox" }, registry: { films: {} }, opts: { medium: "copperEngraving" } });
    assert.strictEqual(v.frame, "fullBleed16x9", `${slug}: vox frame`);
  }
  assert.strictEqual(DNA.planDna({ slug: "x", book: { engine: "vox" }, registry: { films: {} }, opts: { medium: "copperEngraving", frame: "matBoard" } }).frame, "fullBleed16x9", "forced even over an explicit opt");
  assert.strictEqual(DNA.planDna({ slug: "x", registry: { films: {} }, opts: { medium: "copperEngraving" } }).frame, "matBoard", "antidote unchanged: an engraving gets its mat");
  // away from the recent window: a registry full of classicalCut / measured sends the next film elsewhere
  const films = {};
  for (let i = 0; i < 24; i++) films[`f${i}`] = { source: "planned", medium: "swissRiso", palette: a.palette, triad: a.triad, at: `2099-01-${String(i + 1).padStart(2, "0")}`, cinematography: { editingStyle: "classicalCut", cameraTempo: "measured", colorContract: { actShiftHueDelta: -24, flashbackGrade: "desaturated", spotAccent: "accent" } } };
  const next = DNA.allocateCinematography({ slug: "newbook", registry: { films } });
  assert.notStrictEqual(next.editingStyle, "classicalCut"); assert.notStrictEqual(next.colorContract.flashbackGrade, "desaturated"); assert.notStrictEqual(next.colorContract.actShiftHueDelta, -24); assert.strictEqual(next.colorContract.spotAccent, "accent2");
  assert.deepStrictEqual(DNA.allocateCinematography({ slug: "newbook", registry: { films } }), next, "deterministic");
  // a simulated run of books: no two consecutive share the editing style
  let reg = { films: {} }; const seq = [];
  for (let i = 0; i < 12; i++) { const cin = DNA.allocateCinematography({ slug: `run-${i}`, registry: reg }); seq.push(cin.editingStyle); reg = DNA.registerFilm(reg, `run-${i}`, { source: "planned", palette: a.palette, triad: a.triad, at: `2099-02-${String(i + 1).padStart(2, "0")}`, cinematography: cin }); }
  for (let i = 1; i < seq.length; i++) assert.notStrictEqual(seq[i], seq[i - 1], `books ${i - 1}/${i}: ${seq[i]}`);
  assert.ok(new Set(seq).size === 4, `all four styles used in 12 books: ${seq.join()}`);
});

test("artDirectionOf carries cinematography; voxArtFromDna maps bg -> paper; dnaSimilarity is unchanged without it and folds it in with it", () => {
  const d = DNA.planDna({ slug: "voxbook", book: { engine: "vox" }, registry: { films: {} } });
  assert.deepStrictEqual(DNA.artDirectionOf(d).cinematography, d.cinematography);
  const v = DNA.voxArtFromDna(d);
  assert.strictEqual(v.paper, d.palette.bg, "bg -> paper"); assert.strictEqual(v.ink, d.palette.ink); assert.strictEqual(v.accent, d.palette.accent); assert.strictEqual(v.accent2, d.palette.accent2);
  assert.strictEqual(v.fonts.display, `"${d.fonts.display}"`); assert.deepStrictEqual(v.captionRecipe, d.captionRecipe); assert.deepStrictEqual(v.cinematography, d.cinematography);
  assert.strictEqual(DNA.voxArtFromDna(null), null);
  const { cinematography, ...legacy } = d;
  assert.ok(DNA.dnaSimilarity(legacy, legacy) > 0.9);
  assert.strictEqual(DNA.dnaSimilarity(legacy, legacy), DNA.dnaSimilarity({ ...legacy }, { ...legacy }), "a film without cinematography scores as before");
  const other = { ...d, cinematography: { editingStyle: DNA.EDITING_STYLES.find((s) => s !== d.cinematography.editingStyle), cameraTempo: "x", colorContract: { flashbackGrade: "none", actShiftHueDelta: 99 } } };
  assert.ok(DNA.dnaSimilarity(d, other) < DNA.dnaSimilarity(d, d), "different cinematography = less alike");
  assert.ok(/cinematography/.test(fs.readFileSync(path.join(ROOT, "scripts/plan-visual-dna.js"), "utf8")), "the registry records it");
});

test("wiring: modulo rotation gone, crisp families, plan-antidote / plan-vox call the director, cinematography surfaced", () => {
  const pa = fs.readFileSync(path.join(ROOT, "scripts/plan-antidote.js"), "utf8");
  assert.ok(!/fam\[i % fam\.length\]/.test(pa), "no modulo rotation");
  assert.ok(/planEditGrammar\(sceneSpecs/.test(pa) && /fillMotionDroughts\(sceneSpecs/.test(pa) && /editDirectable\.add\(i\)/.test(pa), "plan-antidote runs both passes on the full film");
  assert.ok(pa.indexOf("compile10xCues(out") < pa.indexOf("planEditGrammar(sceneSpecs"), "after compile10xCues");
  assert.ok(/cinematography: man\.visualDna\.cinematography/.test(pa), "meta.cinematography");
  assert.ok(!/exitTransition\s*[:=]/.test(fs.readFileSync(path.join(ROOT, "scripts/lib/edit-director.js"), "utf8").split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join("\n").replace(/delete it\.exitTransition/g, "")), "the director never assigns exitTransition");
  const pv = fs.readFileSync(path.join(ROOT, "scripts/plan-vox.js"), "utf8");
  assert.ok(/planEditGrammar\(finalBeats/.test(pv) && /fillMotionDroughts\(finalBeats/.test(pv) && /sfxPack: "softFoley"/.test(pv) && /editMeta\.captionRecipe/.test(pv) && /editMeta\.fonts/.test(pv) && /editMeta\.cinematography/.test(pv));
  assert.ok(/sfx: true, sfxPack: "softFoley"/.test(pv) && /"legacy-edit"/.test(pv), "meta.sfx stays opt-in (--sfx); --legacy-edit keeps the old film");
  const SP = require("./lib/style-packs");
  for (const [name, fam] of Object.entries(SP.TRANSITION_FAMILIES)) { assert.ok(!fam.some((t) => SP.BLUR_TRANSITIONS.includes(t)), `${name}: no blur transition`); }
  const all = new Set(Object.values(SP.TRANSITION_FAMILIES).flat());
  for (const t of ["matchCut", "inkBleed", "filmSplice", "irisShutter", "venetianWipe"]) assert.ok(all.has(t), `${t} is in a family`);
  assert.deepStrictEqual(SP.BLUR_TRANSITIONS, ["focusPull", "blurCut", "whipPan"]);
  for (const f of ["src/engines/antidote/components/Scene.tsx"]) assert.ok(/FocalLayer/.test(fs.readFileSync(path.join(ROOT, f), "utf8")), "the push reaches the 10x device layer");
});

for (const [n, f] of tests) { try { f(); passed++; console.log(`  PASS  ${n}`); } catch (e) { failed++; console.log(`  FAIL  ${n}\n        ${String(e && e.stack || e).split("\n").slice(0, 5).join("\n        ")}`); } }
console.log(`\n${passed}/${passed + failed} passed`);
process.exit(failed ? 1 : 0);
