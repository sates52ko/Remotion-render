"use strict";
/**
 * edit-director.js - the deterministic edit and pacing director (Melies Step 2B; Antidote AND Vox).
 *
 * Two pure passes over a planned film's scenes (Antidote) or beats (Vox). No randomness, no LLM, no I/O: the same input
 * gives the same edit, and every rule is in this file.
 *
 *   planEditGrammar    WHAT joins one shot to the next. The hard cut is the baseline (60-70 % of the seams of a film);
 *                      a visible seam is the exception and has to be MOTIVATED (a part / act boundary, a change of place,
 *                      a turn of the argument). Smash and axial cuts are cuts too - {type:"cut", frames:0, cutKind} - never
 *                      a new transition type. The replacement of the old `family[i % family.length]` rotation, which gave
 *                      EVERY scene a blurred seam in a fixed order (209/210 modulo transitions on foundation).
 *   fillMotionDroughts WHERE the picture moves inside a scene. Any stretch of more than 110 frames (3.7 s) with no visual
 *                      event gets one: spotlights that were never timed are spread over the scene, a CutoutStage with no
 *                      authored cameraBeats gets word-anchored camera cuts, and a single plate (UpClose / EditorialSpread /
 *                      HookPoster, a Vox beat) gets camera.focalPushes. A heroMoment / staticHold scene is a decision to hold:
 *                      never touched.
 *
 * INVARIANT 1 (an authored decision is final): a scene with continueFromPrev, an authored transitionOverride, or an
 * authored cameraBeats / focalPushes / spotlight `at` is never rewritten. exitTransition is NEVER written: both index.tsx
 * files derive it from the NEXT scene's transition at render time.
 */
const QA = require("./qa-motion-pacing");

const FPS = 30;
const SEAM_FRAMES = 12;
/** the share of seams that become visible transitions (the rest are hard cuts) */
const SEAM_SHARE = 0.33;
const SEAM_SHARE_MAX = 0.38;
/** smash cuts: sparing, so the contrast stays earned */
const SMASH_SHARE_MAX = 0.08;
const COLD_OPEN_SECONDS = 50;
const DROUGHT_FRAMES = 110;
const AIM_FRAMES = 96; // the stride the filler aims for (< DROUGHT_FRAMES, so the fill never lands exactly on the limit)

/** crisp, zero-blur seams per editing style and what motivates them (every type is a Phase 2 / 5b type) */
const SEAM_POOLS = {
  classicalCut: { boundary: ["pageTurn", "filmSplice", "slideCarryLeft"], place: ["irisShutter", "slideCarryLeft", "pageTurn"], turn: ["matchCut", "zoomPush"], rhythm: ["slideCarryLeft", "venetianWipe"] },
  kineticEditorial: { boundary: ["slideCarryUp", "venetianWipe", "filmSplice"], place: ["zoomPush", "venetianWipe", "slideCarryUp"], turn: ["zoomPull", "matchCut"], rhythm: ["slideCarryUp", "zoomPush"] },
  contemplativeHold: { boundary: ["pageTurn", "irisShutter"], place: ["pageTurn", "filmSplice"], turn: ["matchCut"], rhythm: ["pageTurn"] },
  documentaryJump: { boundary: ["paperTear", "slideCarryLeft"], place: ["slideCarryUp", "paperTear"], turn: ["zoomPush", "matchCut"], rhythm: ["paperTear", "slideCarryLeft"] },
};
const DEFAULT_STYLE = "classicalCut";
/** the heavy blur transitions the director never picks on its own (Melies: crisp seams) */
const BLUR_TYPES = new Set(["focusPull", "blurCut", "whipPan", "whipLeft", "whipRight"]);

const SINGLE_PLATE_KEYS = ["upClose", "editorialSpread", "hookPoster", "chapterInterstitial", "evidenceBoard", "realAnchor"];
const SCALE_ORDER = { wide: 0, establishing: 0, medium: 1, twoShot: 1, overShoulder: 1, closeUp: 2 };

// ── helpers ──────────────────────────────────────────────────────────────────────────────────────────────────────────
function hash01(str) {
  let h = 2166136261;
  for (let i = 0; i < String(str).length; i++) { h ^= String(str).charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0) / 4294967295;
}
const idOf = (it, i) => (it && it.id) || `item-${i}`;
const fromOf = (it) => (it && Number.isFinite(it.fromFrame) ? it.fromFrame : 0);
const durOf = (it) => (it && Number.isFinite(it.durationFrames) ? it.durationFrames : 0);
const placeOf = (it) => (it && (it.place || (it.bg && (it.bg.set || it.bg.place)))) || null;
const hasSeam = (t) => !!t && t.type !== "cut" && t.frames > 0;

/** is this item locked by its author (invariant 1)? */
function authoredTransition(it) {
  return !!it && (it.continueFromPrev === true || it.transitionOverride != null || it._transitionAuthored === true);
}

/** the frames at which the narrative form announces a new part (formParts: [{from}] or [number]) */
function partStarts(formParts) {
  return (Array.isArray(formParts) ? formParts : []).map((p) => (typeof p === "number" ? p : p && Number.isFinite(p.from) ? p.from : null)).filter((n) => n != null);
}

/** why a seam deserves to be visible (null = a plain continuation) */
function classify(items, i, ctx) {
  const it = items[i], prev = items[i - 1];
  const from = fromOf(it);
  // a part / act boundary: the form announces a part inside this item's first stretch, or the item is a chapter card
  const boundary = it.chapterCard || it.shot === "chapterCard" || it.chapterInterstitial
    || ctx.parts.some((f) => f > fromOf(prev) && f <= from + 15)
    || (it.act && prev.act && it.act !== prev.act);
  if (boundary) return { kind: "boundary", pri: 4 };
  const pa = placeOf(prev), pb = placeOf(it);
  if (pa && pb && pa !== pb) return { kind: "place", pri: 3 };
  const fn = (it.narrative && it.narrative.function) || null, job = it.visualJob || null;
  const turn = it.heroMoment === true || fn === "CONTRADICTION" || fn === "PAYOFF" || job === "reveal" || job === "contrast" || it.type === "punchline" || it.type === "reveal";
  if (turn) return { kind: "turn", pri: 2 };
  const sa = SCALE_ORDER[prev.shotScale], sb = SCALE_ORDER[it.shotScale];
  if ((!pa || !pb || pa === pb) && sa != null && sb != null && sa !== sb) return { kind: "tighten", pri: 0 };
  return { kind: "plain", pri: 0 };
}

/**
 * planEditGrammar(items, { engine, dna, opening, formParts, fps, skip, color })
 * items: Antidote scenes or Vox beats (mutated in place: `transition` only). Returns { items, stats }.
 *   skip(item, i)  -> true leaves the item's transition alone (the caller's own authored / cold-open / non-10x decisions)
 *   family         -> the book pack's TRANSITION_FAMILIES entry: seam types in both the pool and the family win
 *   opening        -> when given, items inside the first 50 s keep whatever the cold-open director set
 */
function planEditGrammar(items, { engine = "antidote", dna = null, opening = null, formParts = null, fps = FPS, skip = null, color = null, family = null } = {}) {
  const list = Array.isArray(items) ? items : [];
  const style = (dna && dna.cinematography && SEAM_POOLS[dna.cinematography.editingStyle]) ? dna.cinematography.editingStyle : DEFAULT_STYLE;
  const pool = SEAM_POOLS[style];
  const accent = color || (dna && dna.palette && dna.palette.accent) || "#F7C948";
  const ctx = { parts: partStarts(formParts) };

  // never write an exitTransition (the renderers derive it from the next item's transition)
  for (const it of list) if (it && "exitTransition" in it) delete it.exitTransition;

  const cand = []; // indices the director may decide
  list.forEach((it, i) => {
    if (i === 0 || !it) return;
    if (authoredTransition(it)) return;
    if (opening && fromOf(it) / fps < COLD_OPEN_SECONDS) return;
    if (skip && skip(it, i)) return;
    cand.push(i);
  });
  const N = cand.length;
  const info = new Map(cand.map((i) => [i, classify(list, i, ctx)]));
  const occupied = (i) => { const it = list[i]; return !!it && (authoredTransition(it) || (!cand.includes(i) && hasSeam(it.transition))) && hasSeam(it.transition); };

  // ── which seams become visible: motivated first (boundary > place > turn), then rhythm to reach the target share ──
  const target = Math.min(Math.round(SEAM_SHARE * N), Math.floor(SEAM_SHARE_MAX * N));
  const picked = new Map(); // index -> kind
  const free = (i) => !picked.has(i - 1) && !picked.has(i + 1) && !occupied(i - 1) && !occupied(i + 1);
  const byPri = [...cand].sort((a, b) => (info.get(b).pri - info.get(a).pri) || (hash01(`${idOf(list[a], a)}:s`) - hash01(`${idOf(list[b], b)}:s`)));
  for (const i of byPri) {
    if (picked.size >= target) break;
    if (info.get(i).pri < 2) break; // motivated only
    if (free(i)) picked.set(i, info.get(i).kind);
  }
  // rhythm: if the motivated points do not make the target, the cuts FARTHEST from any seam carry the rest
  while (picked.size < target) {
    let best = null;
    for (const i of cand) {
      if (picked.has(i) || !free(i)) continue;
      let d = Infinity;
      for (const j of [...picked.keys()]) d = Math.min(d, Math.abs(i - j));
      const score = d + hash01(`${idOf(list[i], i)}:r`) * 0.5;
      if (!best || score > best.score) best = { i, score };
    }
    if (!best) break;
    picked.set(best.i, "rhythm");
  }

  // ── smash: a sparing cut on a turn that is NOT a seam, never next to another smash ─────────────────────────────
  const smashCap = Math.max(0, Math.floor(SMASH_SHARE_MAX * N));
  const smash = new Set();
  for (const i of byPri) {
    if (smash.size >= smashCap) break;
    if (picked.has(i) || info.get(i).kind !== "turn") continue;
    if (smash.has(i - 1) || smash.has(i + 1)) continue;
    // a quiet frame before: the previous item is not itself a turn / a seam (contrast needs an earned baseline)
    const pk = info.get(i - 1);
    if ((pk && pk.kind === "turn") || picked.has(i - 1)) continue;
    smash.add(i);
  }

  // ── write ──────────────────────────────────────────────────────────────────────────────────────────────────────
  const stats = { engine, style, candidates: N, seams: 0, hardCuts: 0, smash: 0, axial: 0, plain: 0, seamTypes: {} };
  const used = { boundary: 0, place: 0, turn: 0, rhythm: 0 };
  for (const i of cand) {
    const it = list[i];
    const kind = picked.get(i);
    if (kind) {
      let arr = (pool[kind] || pool.rhythm).filter((t) => !BLUR_TYPES.has(t));
      if (Array.isArray(family) && family.length) { const both = arr.filter((t) => family.includes(t)); if (both.length) arr = both; }
      // rotate through the pool, never the same type twice in a row
      const prevType = (() => { for (let j = i - 1; j >= 0; j--) if (hasSeam(list[j] && list[j].transition)) return list[j].transition.type; return null; })();
      let type = arr[(used[kind] + Math.floor(hash01(idOf(it, i)) * arr.length)) % arr.length];
      if (type === prevType) type = arr[(arr.indexOf(type) + 1) % arr.length];
      used[kind] = (used[kind] || 0) + 1;
      it.transition = { type, frames: SEAM_FRAMES, color: accent };
      stats.seams++; stats.seamTypes[type] = (stats.seamTypes[type] || 0) + 1;
      continue;
    }
    stats.hardCuts++;
    if (smash.has(i)) { it.transition = { type: "cut", frames: 0, cutKind: "smash" }; stats.smash++; continue; }
    const k = info.get(i).kind;
    if (k === "tighten") { it.transition = { type: "cut", frames: 0, cutKind: "axial" }; stats.axial++; continue; }
    it.transition = { type: "cut", frames: 0 }; stats.plain++;
  }
  stats.hardShare = N ? Number((stats.hardCuts / N).toFixed(3)) : 0;
  return { items: list, stats };
}

// ── motion droughts ───────────────────────────────────────────────────────────────────────────────────────────────────
/** the frames of the gaps (> limit) of an item: [{ from, to }] */
function gapsOf(it, limit = DROUGHT_FRAMES) {
  const D = durOf(it);
  const stops = [...QA.eventsOf(it), D].sort((a, b) => a - b);
  const out = [];
  for (let k = 1; k < stops.length; k++) if (stops[k] - stops[k - 1] > limit) out.push({ from: stops[k - 1], to: stops[k] });
  return out;
}

/** evenly spaced fill points inside a gap, snapped to a spoken word when one is close (word-anchored) */
function fillPoints(gap, words, { stride = AIM_FRAMES, snap = 14, margin = 18 } = {}) {
  const len = gap.to - gap.from;
  const n = Math.max(1, Math.ceil(len / stride) - 1);
  const pts = [];
  for (let k = 1; k <= n; k++) {
    let t = Math.round(gap.from + (len * k) / (n + 1));
    if (words && words.length) {
      let best = null;
      for (const w of words) if (w >= gap.from + margin && w <= gap.to - margin && Math.abs(w - t) <= snap && (best == null || Math.abs(w - t) < Math.abs(best - t))) best = w;
      if (best != null) t = best;
    }
    if (t > gap.from + margin / 2 && t < gap.to - margin / 2) pts.push(t);
  }
  return pts;
}

const wordsFrom = (it, i, opts) => {
  const w = opts.wordsOf ? opts.wordsOf(it, i) : null;
  const a = it && it.props && !Array.isArray(it.props) && Array.isArray(it.props.anchors) ? it.props.anchors : null;
  return (w && w.length ? w : a || []).filter(Number.isFinite).map(Math.round).sort((x, y) => x - y);
};

/** alternating push targets: every step is a real change of framing (>= 0.045 zoom) */
const PUSH_ZOOMS = [1.07, 1.14, 1.08, 1.15];
function pushesFor(points, startState = { zoom: 1, panX: 0, panY: 0 }) {
  const out = [];
  let cur = startState.zoom;
  points.forEach((at, k) => {
    let zoom = PUSH_ZOOMS[k % PUSH_ZOOMS.length];
    if (Math.abs(zoom - cur) < 0.045) zoom = Number((cur + (zoom >= cur ? 0.06 : -0.06)).toFixed(3));
    zoom = Math.max(1.04, Math.min(1.2, zoom));
    const panX = (k % 2 ? -1 : 1) * 36; // a drift toward the word's side; clamped by the engine to the room the zoom leaves
    out.push({ at, dur: 24, zoom: Number(zoom.toFixed(3)), panX, panY: k % 2 ? 12 : -12, ease: "measured" });
    cur = zoom;
  });
  return out;
}

/**
 * fillMotionDroughts(items, { engine, fps, wordsOf }) -> { items, stats }
 *   wordsOf(item, i) -> scene-relative frames of the spoken content words (Antidote's s.words); Vox reads props.anchors
 */
function fillMotionDroughts(items, opts = {}) {
  const { engine = "antidote" } = opts;
  const list = Array.isArray(items) ? items : [];
  const stats = { scanned: 0, filled: 0, spotlights: 0, cameraBeats: 0, focalPushes: 0, skippedHeld: 0 };
  list.forEach((it, i) => {
    if (!it || typeof it !== "object") return;
    stats.scanned++;
    if (QA.isHeld(it)) { stats.skippedHeld++; return; } // Melies static locked-off: never touched
    if (!(durOf(it) > DROUGHT_FRAMES)) return;
    const words = wordsFrom(it, i, opts);
    let touched = false;

    // 1. ANNOTATED SCENE: spotlights nobody timed are spread over the scene (an authored `at` is never moved)
    const a = it.annotatedScene;
    if (a && Array.isArray(a.spotlights)) {
      const untimed = a.spotlights.filter((s) => s && s.at == null);
      if (untimed.length) {
        const D = durOf(it), timed = a.spotlights.filter((s) => s && s.at != null).map((s) => s.at).sort((x, y) => x - y);
        const slots = fillPoints({ from: 0, to: D - 18 }, words, { stride: Math.max(AIM_FRAMES, Math.floor((D - 36) / untimed.length)), snap: 20, margin: 12 });
        // one slot per untimed spotlight, as even as the words allow, skipping an authored moment
        const want = untimed.length;
        const pts = [];
        for (let k = 1; k <= want; k++) {
          let t = Math.round(12 + ((D - 48) * k) / (want + 1));
          let best = null;
          for (const w of slots.concat(words)) if (w >= 12 && w <= D - 36 && Math.abs(w - t) <= 20 && (best == null || Math.abs(w - t) < Math.abs(best - t))) best = w;
          if (best != null) t = best;
          while (timed.includes(t) || pts.includes(t)) t += 6;
          pts.push(t);
        }
        untimed.forEach((s, k) => { s.at = pts[k]; });
        stats.spotlights += untimed.length; touched = true;
      }
    }

    // 2. CUTOUT STAGE: no authored cameraBeats -> word-anchored camera cuts (pure framing; actors / props / poses untouched)
    const c = it.cutoutStage;
    if (c && ((c.actors && c.actors.length) || (c.props && c.props.length)) && !(Array.isArray(c.cameraBeats) && c.cameraBeats.length)) {
      const gaps = gapsOf(it);
      if (gaps.length) {
        const actors = (c.actors || []).filter((x) => x && x.id);
        const beats = [];
        let ai = 0, shot = c.shotScale || it.shotScale || "wide";
        const cycle = ["medium", "closeUp", "twoShot", "medium"];
        for (const g of gaps) for (const at of fillPoints(g, words)) {
          let next = cycle[beats.length % cycle.length];
          if (next === "twoShot" && actors.length < 2) next = "medium";
          if (next === shot && actors.length > 1) ai += 1; // same scale: change who we are looking at
          const focus = actors.length ? actors[ai % actors.length].id : undefined;
          beats.push({ at, shot: next, ...(focus ? { focus } : {}) });
          shot = next; if (next === "closeUp") ai += 1;
        }
        if (beats.length) { it.cutoutStage = { ...c, cameraBeats: beats }; stats.cameraBeats += beats.length; touched = true; }
      }
    }

    // 3. SINGLE PLATES (Antidote upClose / editorialSpread / hookPoster ..., Vox beats): camera.focalPushes. An annotated
    //    scene whose AUTHORED spotlight times still leave a stretch (the spotlights are never moved) gets the push too.
    const single = engine === "vox" || SINGLE_PLATE_KEYS.some((k) => it[k]) || !!a;
    const authoredPush = it.camera && Array.isArray(it.camera.focalPushes) && it.camera.focalPushes.length;
    if (single && !authoredPush && !it.cutoutStage) {
      const gaps = gapsOf(it);
      const points = gaps.flatMap((g) => fillPoints(g, words)).slice(0, 6);
      if (points.length) {
        const base = it.camera && typeof it.camera === "object" ? it.camera : engine === "vox" ? {} : { zoom: [1, 1], panX: [0, 0], panY: [0, 0] };
        it.camera = { ...base, focalPushes: pushesFor(points) };
        stats.focalPushes += points.length; touched = true;
      }
    }
    if (touched) stats.filled++;
  });
  return { items: list, stats };
}

module.exports = { planEditGrammar, fillMotionDroughts, gapsOf, fillPoints, classify, SEAM_POOLS, SEAM_SHARE, SMASH_SHARE_MAX, DROUGHT_FRAMES, COLD_OPEN_SECONDS, BLUR_TYPES };
