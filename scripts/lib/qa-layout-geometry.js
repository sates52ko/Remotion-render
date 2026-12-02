/**
 * qa-layout-geometry.js — Phase 4 "Single-World Cinema" (2026-11-30): a deterministic, render-free geometry check of
 * the WORDS a compiled Antidote config puts on screen, before any render.
 *
 * american-psycho (published 2026-11-30): "SITTING RIGIDLY IN HIS DOMAIN" printed across "DETECTIVE DONALD KIMBALL",
 * "PATRICK BATEMA" under "MARCUS HALBERSTAM", "RICK BATEMAN" / "ONALD KIMBALL" cut at the frame edge, labels at the
 * v1 mute crop (820 px). For every told stage it samples the stage at three moments (25 / 55 / 85 % of the scene) and
 * computes the screen rectangles of its titles / words / tiles (screen items and stage items through the camera) and
 * of each person's name plate, then reports:
 *   OVERLAP     two word boxes intersect (IoU > 0, a plate stepped up by ToldStage's stagger is counted where it lands)
 *   EDGE_CLIP   a box leaves [0, 1920] (ToldStage clamps person plates into [60, 1860]; titles / tiles are reported)
 *   CROP_V1     a box's bottom is below 810 px (the v1 mute crop at 820)
 *   TOP_BAND    a box's top is above 84 px on a cinemaWide film (the 74 px letterbox band)
 * The geometry mirrors ToldStage.tsx (Tag, tile, word sizes; told.ts plateW / itemState); it is an approximation of
 * text widths (the same one the compiler uses), so it errs a few px — it never renders. Pure and read-only.
 */
"use strict";
const path = require("path");

let T = null;
function told() {
  if (!T) T = require(path.join(__dirname, "..", "..", "src", "engines", "antidote", "told.ts"));
  return T;
}

const textW = (s, size) => String(s || "").length * size * 0.62; // ToldStage.tsx textW
const LIMITS = { left: 0, right: 1920, cropBottom: 810, cinemaTop: 84, plateMargin: 60 };

/** world point → screen with a told camera {x, y, s} */
const toScreen = (cam, x, y) => ({ x: (x - cam.x) * cam.s + 960, y: (y - cam.y) * cam.s + 540 });

/** the word boxes of one told stage at a stage frame: [{id, kind, label, l, t, r, b}] */
function stageBoxes(spec, frame) {
  const TT = told();
  const out = [];
  const cam = TT.toldState({ x: 960, y: 540, s: 1, o: 1, r: 0 }, spec.cam, frame);
  const fit = (spec.v || 1) >= 2 && spec.plate === "fit";
  const platesFirst = spec.plates === "first";
  for (const it of spec.items || []) {
    const st = TT.itemState(it, frame);
    if (!st || st.o <= 0.2) continue;
    const k = it.screen ? st.s : st.s * cam.s;
    const c = it.screen ? { x: st.x, y: st.y } : toScreen(cam, st.x, st.y);
    if (it.kind === "tile" && it.label) {
      const size = it.size || 40, w = (textW(it.label, size) + 118) * k, h = (size + 44) * k;
      out.push({ id: it.id, kind: it.screen ? "title" : "tile", label: it.label, l: c.x - w / 2, r: c.x + w / 2, t: c.y - h / 2, b: c.y + h / 2 });
    } else if (it.kind === "word" && it.label) {
      const size = it.size || 84, w = (textW(it.label, size) + (it.box ? 52 : 0)) * k;
      out.push({ id: it.id, kind: it.screen ? "title" : "word", label: it.label, l: c.x - w / 2, r: c.x + w / 2, t: c.y - size * 0.82 * k, b: c.y + size * 0.38 * k });
    } else if (it.kind === "figure" && it.label && !(platesFirst && it.known && !it.forceLabel)) {
      // the name plate over the head (ToldStage: py = -h + headTop - size - 34 in the figure's own px)
      const size = it.size || 38, fw = it.w || 300, fh = fw * (it.body === "full" ? 2.25 : 1.5);
      const pw = (fit ? TT.plateW(it.label, size) : textW(it.label, size) + 40) * k;
      const top = c.y + (-fh - size - 34 + (it.labelDy || 0)) * k;
      let l = c.x - pw / 2, r = c.x + pw / 2;
      // ToldStage pushes a person's plate inside [60, 1860]
      if (l < LIMITS.plateMargin) { r += LIMITS.plateMargin - l; l = LIMITS.plateMargin; }
      if (r > 1920 - LIMITS.plateMargin) { l -= r - (1920 - LIMITS.plateMargin); r = 1920 - LIMITS.plateMargin; }
      out.push({ id: it.id, kind: "plate", label: it.label, l, r, t: top, b: top + (size + 22) * k });
    }
  }
  // ToldStage's stagger: a person plate overlapping an earlier one steps up
  const plates = out.filter((b) => b.kind === "plate");
  for (let i = 1; i < plates.length; i++) for (let j = 0; j < i; j++) {
    const a = plates[j], b = plates[i];
    if (b.l < a.r + 8 && b.r > a.l - 8 && Math.abs(b.t - a.t) < (b.b - b.t) + 6) { const h = b.b - b.t; b.t -= h + 10; b.b -= h + 10; }
  }
  return out;
}

const iou = (a, b) => {
  const w = Math.min(a.r, b.r) - Math.max(a.l, b.l), h = Math.min(a.b, b.b) - Math.max(a.t, b.t);
  if (w <= 0 || h <= 0) return 0;
  const inter = w * h, u = (a.r - a.l) * (a.b - a.t) + (b.r - b.l) * (b.b - b.t) - inter;
  return inter / u;
};

/** violations of one scene's told stage */
function sceneGeometry(scene, { cinemaWide = false } = {}) {
  if (!scene || !scene.told || !Array.isArray(scene.told.items)) return [];
  const D = scene.durationFrames || 120;
  const seen = new Set(), out = [];
  const add = (code, msg) => { const key = `${code}|${msg}`; if (!seen.has(key)) { seen.add(key); out.push({ code, scene: scene.id, message: `${scene.id}: ${msg}` }); } };
  for (const q of [0.25, 0.55, 0.85]) {
    const boxes = stageBoxes(scene.told, Math.round(D * q));
    for (let i = 0; i < boxes.length; i++) {
      const a = boxes[i];
      if (a.l < LIMITS.left - 1 || a.r > LIMITS.right + 1) add("EDGE_CLIP", `"${a.label}" (${a.kind}) leaves the frame (x ${Math.round(a.l)}..${Math.round(a.r)})`);
      if (a.b > LIMITS.cropBottom) add("CROP_V1", `"${a.label}" (${a.kind}) ends at y ${Math.round(a.b)} — below the v1 mute crop (810)`);
      if (cinemaWide && a.t < LIMITS.cinemaTop) add("TOP_BAND", `"${a.label}" (${a.kind}) starts at y ${Math.round(a.t)} — inside the cinemaWide band (84)`);
      for (let j = i + 1; j < boxes.length; j++) {
        const b = boxes[j];
        if (iou(a, b) > 0) add("OVERLAP", `"${a.label}" (${a.kind}) overlaps "${b.label}" (${b.kind})`);
      }
    }
  }
  return out;
}

/** the whole config: { violations, byCode, scenesChecked } */
function layoutGeometry(config) {
  const cinemaWide = ((config && config.meta && config.meta.artDirection) || {}).layoutGrammar === "cinemaWide";
  const scenes = Array.isArray(config && config.scenes) ? config.scenes : [];
  const violations = [];
  let checked = 0;
  for (const s of scenes) { if (!s || !s.told) continue; checked++; violations.push(...sceneGeometry(s, { cinemaWide })); }
  const byCode = {};
  for (const v of violations) byCode[v.code] = (byCode[v.code] || 0) + 1;
  return { violations, byCode, scenesChecked: checked };
}

module.exports = { LIMITS, stageBoxes, sceneGeometry, layoutGeometry, iou };
