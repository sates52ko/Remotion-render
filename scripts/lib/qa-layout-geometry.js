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
function toldGeometry(scene, { cinemaWide = false } = {}) {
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

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────
// Melies 3C: the top-8 Antidote 10x devices + the Vox cinema overlays. Render-free approximations of where each device
// puts its WORDS (the same textW the told check uses, the device components' anchors); report only.
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────
const MATTE = 138, MATTE_TOP = 138, MATTE_BOTTOM = 942;
const TEXT_KINDS = new Set(["banner", "label", "headline", "caption", "callout", "pill", "bubble", "note", "card", "sticker", "title", "step", "stamp"]);
const FS = { title: 52, banner: 40, label: 30, headline: 52, caption: 30, callout: 30, pill: 22, bubble: 24, note: 30, card: 56, sticker: 30, step: 34, stamp: 34 };

/** a text box centred on (cx, cy): wraps at maxW (more lines = taller) */
function tbox(id, kind, label, cx, cy, size, { maxW = 1500, pad = 36 } = {}) {
  const text = String(label == null ? "" : label).trim();
  if (!text) return null;
  const raw = textW(text, size) + pad, w = Math.min(raw, maxW), lines = Math.max(1, Math.ceil(raw / maxW)), h = size * 1.3 * lines + pad / 2;
  return { id, kind, label: text, l: cx - w / 2, r: cx + w / 2, t: cy - h / 2, b: cy + h / 2 };
}
const at0 = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const shown = (v, frame) => at0(v) <= frame;
const wantsAnamorphic = (scene, frameName) => frameName === "anamorphic239" || (scene && (scene.ratioSwitch === "2.39:1" || (scene.ratioSwitch && typeof scene.ratioSwitch === "object" && scene.ratioSwitch.to === "2.39:1")));

/** the word / picture boxes of ONE scene or beat (a 10x device or a Vox cinema overlay) at a scene frame */
function deviceBoxes(scene, { frame = 9999, layoutGrammar = null, frameName = null } = {}) {
  const out = [];
  if (!scene || typeof scene !== "object") return out;
  const add = (b) => { if (b) out.push(b); };
  const anam = wantsAnamorphic(scene, frameName);
  const top = Math.max(layoutGrammar === "cinemaWide" ? 92 : 56, anam ? MATTE + 18 : 0);
  const D = scene.durationFrames || 120;
  const a = scene.annotatedScene;
  if (a) {
    if (a.banner && shown(a.banner.at, frame)) add(tbox("banner", "banner", a.banner.text, 960, top + 40, FS.banner, { maxW: 1500 }));
    (a.spotlights || []).forEach((sp, i) => {
      if (!shown(sp.at, frame) || !(sp.label || sp.note)) return;
      const rx = sp.rx ?? 140, ry = sp.ry ?? rx, txt = sp.label || sp.note, w = Math.min(560, textW(txt, FS.label) + 36), half = 30;
      let cx = sp.cx, cy = sp.cy - ry - 52;
      if (sp.labelPos === "right") { cx = sp.cx + rx + 24 + w / 2; cy = sp.cy; } else if (sp.labelPos === "left") { cx = sp.cx - rx - 24 - w / 2; cy = sp.cy; } else if (sp.labelPos === "bottom") cy = sp.cy + ry + 52;
      if (Number.isFinite(sp.labelX)) cx = sp.labelX; if (Number.isFinite(sp.labelY)) cy = sp.labelY;
      // AnnotatedScene clamps a chip into the readable band and the frame: report what is left after that clamp
      cy = Math.max(top + half, Math.min(795 - half, cy)); cx = Math.max(w / 2 + 24, Math.min(1920 - w / 2 - 24, cx));
      add(tbox(`spotlight-${i}`, "label", txt, cx, cy, FS.label, { maxW: 560 }));
    });
    (a.stickers || []).forEach((st, i) => { if (shown(st.at, frame)) add(tbox(`sticker-${i}`, "sticker", st.title, st.x, st.y, FS.sticker, { maxW: 420, pad: 60 })); });
    (a.connectors || []).forEach((cn, i) => {
      const A = (a.spotlights || [])[cn.from], B = (a.spotlights || [])[cn.to];
      if (cn.verb && A && B && shown(cn.at, frame)) add(tbox(`connector-${i}`, "pill", cn.verb, (A.cx + B.cx) / 2, Math.max(top + 22, Math.min(773, (A.cy + B.cy) / 2 - 24)), FS.pill, { maxW: 380, pad: 40 }));
    });
  }
  const c = scene.cutoutStage;
  if (c) {
    if (c.banner && shown(c.banner.at, frame)) add(tbox("banner", "banner", c.banner.text, 960, top + 40, FS.banner));
    const pos = {};
    (c.actors || []).forEach((ac) => {
      const h = ac.height ?? 560, w = ac.width ?? h * 0.62;
      pos[ac.id] = { x: ac.x, y: ac.y - h * 0.12, h, w };
      out.push({ id: `actor-${ac.id}`, kind: "actor", label: ac.id, l: ac.x - w / 2, r: ac.x + w / 2, t: ac.y - h / 2, b: ac.y + h / 2, soft: true });
      if (ac.says && shown(ac.says.at, frame)) {
        const side = ac.says.side ?? (ac.x < 960 ? "right" : "left");
        const hx = Math.max(250, Math.min(1670, side === "right" ? ac.x + w * 0.34 : ac.x - w * 0.34)), hy = Math.max(96, top + 44, ac.y - h / 2 - 48);
        add(tbox(`says-${ac.id}`, "bubble", ac.says.text, hx, hy, FS.bubble, { maxW: 380, pad: 44 }));
      }
    });
    (c.props || []).forEach((p, i) => {
      const w = p.width ?? 280;
      if (p.id) pos[p.id] = { x: p.x, y: p.y };
      if (shown(p.at, frame)) { if (p.image) out.push({ id: `prop-${p.id || i}`, kind: "prop", label: p.id || p.label || `prop-${i}`, l: p.x - w / 2, r: p.x + w / 2, t: p.y - w * 0.4, b: p.y + w * 0.4, soft: true }); if (p.label) add(tbox(`prop-label-${i}`, "label", p.label, p.x, p.y + w * 0.4 + 34, FS.label, { maxW: 420 })); }
    });
    (c.connectors || []).forEach((cn, i) => {
      const A = pos[cn.fromActor] || cn.from, B = pos[cn.toActor] || cn.to, txt = cn.verb || cn.label;
      if (!A || !B || !txt || !shown(cn.at, frame)) return;
      const arc = !!(cn.fromActor && cn.toActor);
      const mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2 - (arc ? Math.min(150, Math.hypot(B.x - A.x, B.y - A.y) * 0.22) : 0);
      add(tbox(`connector-${i}`, "pill", txt, Math.max(120, Math.min(1800, mx)), Math.max(96, top + 24, Math.min(780, my)), FS.pill, { maxW: 380, pad: 40 }));
    });
    if (c.callout && shown(c.calloutAt ?? 20, frame)) add(tbox("callout", "callout", c.callout, 960, 1080 - 144 - 34, FS.callout, { maxW: 1500 }));
  }
  const u = scene.upClose;
  if (u) {
    if (u.title) add(tbox("title", "title", u.title, 960, top + 44, FS.title));
    if (u.annotation) {
      const left = u.annotation.side === "left", cx = left ? 420 : 1500;
      add(tbox("headline", "headline", u.annotation.headline, cx, 620, FS.headline - 8, { maxW: 560 }));
      if (u.annotation.detail) add(tbox("detail", "caption", u.annotation.detail, cx, 740, FS.caption, { maxW: 560 }));
    }
    if (u.lensLabel) add(tbox("lens", "label", u.lensLabel, (u.zoomTarget ? u.zoomTarget.x : 0.5) * 1920, Math.min(795 - 30, ((u.zoomTarget ? u.zoomTarget.y : 0.5) * 1080) + 150), FS.label, { maxW: 420 }));
  }
  const bw = scene.beforeAfterWipe;
  if (bw) {
    const y0 = Math.max(top, 110);
    [["before", 450], ["after", 1470]].forEach(([k, cx]) => {
      const sd = bw[k]; if (!sd) return;
      add(tbox(`${k}-label`, "label", sd.label, cx, y0 + 40, FS.label, { maxW: 600 }));
      add(tbox(`${k}-headline`, "headline", sd.headline, cx, y0 + 150, 56, { maxW: 680 }));
    });
    if (bw.matchLine && bw.matchLine.label) { const sy = Math.min(795 - 24, (bw.matchLine.y ?? 0.52) * 1080); add(tbox("match-pill", "pill", bw.matchLine.label, 960, sy + 47, FS.pill, { maxW: 380, pad: 44 })); }
  }
  const g = scene.comparisonGrid;
  if (g) {
    const cols = (g.columns || []).slice(0, 3), n = cols.length || 1, split = g.layout === "fullBleedSplit";
    if (g.title) add(tbox("title", "title", g.title, 960, top + 40, FS.title));
    const cw = split ? 960 : 1680 / n;
    cols.forEach((col, i) => {
      const cx = split ? 480 + i * 960 : 120 + cw * (i + 0.5);
      add(tbox(`col-${i}-heading`, "headline", col.heading, cx, top + 150, 52, { maxW: cw - 100 }));
      (col.bullets || []).slice(0, split ? 2 : 3).forEach((bl, j) => add(tbox(`col-${i}-bullet-${j}`, "caption", bl, cx, top + 240 + j * 80, 30, { maxW: cw - 100 })));
    });
    if (g.matchLine && g.matchLine.label && split) { const sy = Math.min(795 - 24, (g.matchLine.y ?? 0.52) * 1080); add(tbox("match-pill", "pill", g.matchLine.label, 960, sy + 47, FS.pill, { maxW: 380, pad: 44 })); }
  }
  const m = scene.mechanismChain;
  if (m) {
    const steps = m.steps || [], n = steps.length || 1, cw = 1680 / n;
    if (m.title) add(tbox("title", "title", m.title, 960, top + 40, FS.title));
    steps.forEach((st, i) => {
      if (!shown(st.at, frame)) return;
      const cx = 120 + cw * (i + 0.5);
      add(tbox(`step-${i}`, "step", st.label, cx, 560, FS.step, { maxW: cw - 40 }));
      if (st.detail) add(tbox(`step-${i}-detail`, "caption", st.detail, cx, 660, 28, { maxW: cw - 40 }));
    });
    if (m.callout && shown(m.calloutAt, frame)) add(tbox("callout", "callout", m.callout, 960, 740, FS.callout, { maxW: 1500 }));
  }
  const cs = scene.comicStrip;
  if (cs) {
    const panels = (cs.panels || []).slice(0, 4), n = panels.length || 1, frag = cs.layout === "fragments";
    const cols = frag ? n : Math.min(n, cs.layout === "triptych" ? 3 : n === 3 ? 3 : 2), rows = Math.ceil(n / cols);
    const cw = 1760 / cols, ch = (795 - top) / rows;
    panels.forEach((pn, i) => {
      if (!shown(pn.at ?? i * 16, frame)) return;
      const col = i % cols, row = Math.floor(i / cols), cx = 80 + cw * (col + 0.5);
      add(tbox(`panel-${i}`, "caption", pn.title, cx, frag ? 700 : top + ch * (row + 1) - 60, frag ? (n >= 4 ? 26 : 30) : 28, { maxW: cw - 70 }));
    });
    if (frag && cs.verbStamp) add(tbox("verb-stamp", "stamp", String(cs.verbStamp).toUpperCase(), 1760 / (n * 2) * (2 * Math.floor((n - 1) / 2) + 1) + 80, 330, FS.stamp, { maxW: 500, pad: 60 }));
  }
  const hp = scene.hookPoster;
  if (hp) {
    if (hp.kicker) add(tbox("kicker", "label", hp.kicker, 960, top + 40, FS.label));
    add(tbox("setup", "headline", hp.setup, 960, 360, 64, { maxW: 1500 }));
    if (shown(hp.payoffAt ?? hp.at, frame)) add(tbox("payoff", "headline", hp.payoff, 960, 520, 80, { maxW: 1500 }));
    add(tbox("before-label", "label", hp.beforeLabel, 480, 680, FS.label, { maxW: 700 }));
    add(tbox("after-label", "label", hp.afterLabel, 1440, 680, FS.label, { maxW: 700 }));
    if (hp.promiseLine) add(tbox("promise", "caption", hp.promiseLine, 960, 760, FS.caption, { maxW: 1500 }));
  }
  // ── Vox cinema beats: cinemaStatement card, cinemaSplit labels, cinemaAnnotatedSplit notes, imagefocus annotations
  const vp = scene.props && !Array.isArray(scene.props) && typeof scene.props === "object" ? scene.props : null;
  const vc = vp && vp.cinema && typeof vp.cinema === "object" ? vp.cinema : null;
  if (scene.type === "cinemaStatement" && vc) {
    const wdt = vc.cardWidth ?? 760, inset = vc.cardInset ?? 130, left = vc.side === "left", cx = left ? inset + wdt / 2 : 1920 - inset - wdt / 2;
    add(tbox("card", "card", vc.card, cx, (vc.cardTop ?? 50) / 100 * 1080, FS.card, { maxW: wdt, pad: 0 }));
    if (vc.by) add(tbox("by", "caption", vc.by, cx, (vc.cardTop ?? 50) / 100 * 1080 + 120, 28, { maxW: wdt }));
  }
  if ((scene.type === "cinemaSplit" || scene.type === "cinemaAnnotatedSplit") && vc) {
    const seam = Number.isFinite(vc.seamPos) ? Math.max(20, Math.min(80, vc.seamPos)) : 50, sx = seam / 100 * 1920;
    add(tbox("left-label", "label", vc.leftLabel, sx / 2, 110, FS.label, { maxW: 600 }));
    add(tbox("right-label", "label", vc.right && vc.right.label, sx + (1920 - sx) / 2, 110, FS.label, { maxW: 600 }));
    if (scene.type === "cinemaAnnotatedSplit") {
      for (const [side, l0, wd] of [["leftNotes", 0, sx], ["rightNotes", sx, 1920 - sx]]) (vc[side] || []).forEach((nt, i) => { if (shown(nt.at, frame)) add(tbox(`${side}-${i}`, "note", nt.text, l0 + (nt.x / 100) * wd, (nt.y / 100) * 1080, FS.note, { maxW: 420 })); });
    }
  }
  if (vp && Array.isArray(vp.annotations)) vp.annotations.forEach((nt, i) => { if (nt && Number.isFinite(nt.x) && shown(nt.at, frame)) add(tbox(`annotation-${i}`, "note", nt.text, (nt.x / 100) * 1920, (nt.y / 100) * 1080, FS.note, { maxW: 420 })); });
  void D;
  return out;
}

/** violations of one scene's 10x devices / Vox overlays */
function deviceGeometry(scene, { cinemaWide = false, frameName = null } = {}) {
  const grammar = cinemaWide ? "cinemaWide" : null;
  const D = scene.durationFrames || 120, frame = Math.round(D * 0.9);
  const boxes = deviceBoxes(scene, { frame, layoutGrammar: grammar, frameName });
  if (!boxes.length) return [];
  const anam = wantsAnamorphic(scene, frameName);
  const seen = new Set(), out = [];
  const add = (code, msg) => { const key = `${code}|${msg}`; if (!seen.has(key)) { seen.add(key); out.push({ code, scene: scene.id, message: `${scene.id}: ${msg}` }); } };
  const text = boxes.filter((b) => TEXT_KINDS.has(b.kind));
  for (const a of boxes) {
    const centreIn = (a.l + a.r) / 2 >= 0 && (a.l + a.r) / 2 <= 1920;
    if (a.soft ? !centreIn : (a.l < LIMITS.left - 1 || a.r > LIMITS.right + 1)) add("EDGE_CLIP", `"${a.label}" (${a.kind}) leaves the frame (x ${Math.round(a.l)}..${Math.round(a.r)})`);
    if (anam && !a.soft && a.b > MATTE_BOTTOM) add("EDGE_CLIP", `"${a.label}" (${a.kind}) ends at y ${Math.round(a.b)} — under the 2.39:1 bottom matte (${MATTE_BOTTOM})`);
  }
  for (let i = 0; i < text.length; i++) {
    const a = text[i];
    if (a.b > LIMITS.cropBottom) add("CROP_V1", `"${a.label}" (${a.kind}) ends at y ${Math.round(a.b)} — below the v1 mute crop (810)`);
    if (anam ? a.t < MATTE_TOP : cinemaWide && a.t < LIMITS.cinemaTop) add("TOP_BAND", `"${a.label}" (${a.kind}) starts at y ${Math.round(a.t)} — inside the ${anam ? "2.39:1 top matte (138)" : "cinemaWide band (84)"}`);
    for (let j = i + 1; j < text.length; j++) if (iou(a, text[j]) > 0) add("OVERLAP", `"${a.label}" (${a.kind}) overlaps "${text[j].label}" (${text[j].kind})`);
  }
  return out;
}

/** phone-small authored sizes (delegates to phone-legibility.js) */
function phoneGeometry(scene) {
  let PL = null; try { PL = require("./phone-legibility"); } catch { return []; }
  return PL.phoneFindings(scene).map((f) => ({ code: "PHONE_SMALL", scene: scene.id, message: `${scene.id}: ${f.where} — ${f.msg}` }));
}

const hasDevice = (s) => !!s && ["annotatedScene", "cutoutStage", "upClose", "beforeAfterWipe", "comparisonGrid", "mechanismChain", "comicStrip", "hookPoster"].some((k) => s[k]) || (!!s && /^cinema(Statement|Split|AnnotatedSplit)$/.test(s.type || "")) || (!!s && s.props && !Array.isArray(s.props) && Array.isArray(s.props.annotations));

/** violations of one scene / beat: the told stage (unchanged), then the 10x devices + Vox overlays, then PHONE_SMALL */
function sceneGeometry(scene, opts = {}) {
  if (!scene) return [];
  return [...toldGeometry(scene, opts), ...deviceGeometry(scene, opts), ...(scene.told ? [] : phoneGeometry(scene))];
}

/** the whole config: { violations, byCode, scenesChecked } */
function layoutGeometry(config) {
  const ad = (config && config.meta && config.meta.artDirection) || {};
  const cinemaWide = ad.layoutGrammar === "cinemaWide";
  const scenes = Array.isArray(config && config.scenes) ? config.scenes : Array.isArray(config && config.beats) ? config.beats : [];
  const violations = [];
  let checked = 0;
  for (const s of scenes) { if (!s || !(s.told || hasDevice(s))) continue; checked++; violations.push(...sceneGeometry(s, { cinemaWide, frameName: ad.frame || null })); }
  const byCode = {};
  for (const v of violations) byCode[v.code] = (byCode[v.code] || 0) + 1;
  return { violations, byCode, scenesChecked: checked };
}

module.exports = { LIMITS, stageBoxes, sceneGeometry, toldGeometry, deviceBoxes, deviceGeometry, phoneGeometry, layoutGeometry, iou };
