/**
 * cinema-metrics.js — Phase 4 "Single-World Cinema" (2026-11-30): ONE place that classifies a compiled Antidote scene
 * for the craft checks (v2-variety-lint, qa-antidote-10x, cinema-audit, lookdev-preview). Pure, read-only.
 *
 * Why (american-psycho, published 2026-11-30): an `editorialNoir` book (castMode "illustrated", 80 Flux calls budgeted)
 * shipped 150 of 211 scenes (71 %) as small flat-vector told stages on 6 backdrops and used 12 Flux images; three
 * visual languages collided; the operator first saw the look after upload. None of the existing gates measured it.
 *
 * Nothing here is a mute-test bar or a firewall rule. The thresholds below are CRAFT targets (warnings / qa notes);
 * the operator owns any change to them.
 */

// Flux-image devices that make a scene "illustrated" (the book's own painted world). Field paths per device.
const ILLUSTRATED_IMAGE_FIELDS = {
  annotatedScene: (d) => [d.image],
  cutoutStage: (d) => [d.backdrop && d.backdrop.image],
  editorialSpread: (d) => [d.image],
  hookPoster: (d) => [d.beforeImage, d.afterImage, d.image],
  upClose: (d) => [d.image],
  evidenceBoard: (d) => [d.image],
  comicStrip: (d) => (Array.isArray(d.panels) ? d.panels.map((p) => p && p.image) : []),
  beforeAfterWipe: (d) => [d.before && d.before.image, d.after && d.after.image],
  // Phase 6A: a diagram that carries Flux pictures is an illustrated scene, not a text card
  comparisonGrid: (d) => (Array.isArray(d.columns) ? d.columns.map((c) => c && c.image) : []),
  visualEquation: (d) => (Array.isArray(d.nodes) ? d.nodes.map((n) => n && n.image) : []),
  mechanismChain: (d) => (Array.isArray(d.steps) ? d.steps.map((s) => s && s.image) : []),
  cohortGrid: (d) => [d.insetImage && d.insetImage.path],
  realAnchor: (d) => [d.image],
};

// Devices that are mostly words (mirrors v2-variety-lint PURE_TEXT_HEAVY_10X; kept in sync by test-antidote-phase4-cinema)
const TEXT_CARD_KEYS = ["kineticManifesto", "quoteDialogue", "stackReveal", "liveInterface", "bookBlueprint", "timelineScrub", "decisionTree", "mechanismChain", "statSlam"];
// Every other 10x device key that draws a full-stage graphic (diagram-like) — read from the shared key list when present
let FULL_STAGE_KEYS = [];
try { FULL_STAGE_KEYS = require("./antidote-10x-keys").ALWAYS_FULL_STAGE_10X_KEYS || []; } catch { FULL_STAGE_KEYS = []; }

const SHOT_SCALES = ["wide", "medium", "closeUp", "twoShot", "overShoulder"];
const LIGHTINGS = ["auto", "noirSpotlight", "neonNight", "candlelight", "coldFluorescent", "warmDaylight", "starkContrast"];

/** CRAFT targets (not bars). */
const TARGETS = {
  illustratedShareMin: 0.5,       // castMode "illustrated": at least half the film in the book's painted world
  illustratedShareGoal: [0.6, 0.75],
  textCardShareMax: 0.25,         // word/graphic cards at most a quarter
  sameCompositionRunMax: 2,       // the same (shot + place) at most twice in a row
  placeShareMax: 0.25,            // one place / backdrop at most a quarter of the film
  heroMomentsMin: 5,
  heroMomentBeatsMin: 2,
};

const str = (v) => (typeof v === "string" && v.trim() ? v.trim() : null);

/** true when the book's art direction says the cast is painted (Flux), not the flat rig */
function isIllustratedBook(config, book = null) {
  const ad = (config && config.meta && config.meta.artDirection) || {};
  const minorHarm = !!(book && ((book.engineProfile && book.engineProfile.minorHarm) || book.minorHarm)) || ad.castMode === "vectorRig";
  return ad.castMode === "illustrated" && !minorHarm;
}

/** the Flux images a scene shows as its world (empty when it is not an illustrated scene) */
function illustratedImagesOf(scene) {
  if (!scene || typeof scene !== "object") return [];
  const out = [];
  for (const [k, f] of Object.entries(ILLUSTRATED_IMAGE_FIELDS)) {
    if (!scene[k] || typeof scene[k] !== "object") continue;
    for (const p of f(scene[k]) || []) if (str(p)) out.push(str(p));
  }
  // a cutout stage's posed actors and a full-bleed bg picture are the book's painted world too
  if (scene.cutoutStage && Array.isArray(scene.cutoutStage.actors)) for (const a of scene.cutoutStage.actors) for (const p of (a && Array.isArray(a.poses) ? a.poses : [])) { const v = typeof p === "string" ? p : p && (p.image || p.path); if (str(v)) out.push(str(v)); }
  const bgi = scene.bg && scene.bg.image;
  if (bgi && (str(bgi) || (typeof bgi === "object" && str(bgi.path)))) out.push(str(bgi) || str(bgi.path));
  return [...new Set(out)];
}

/** the scene's device key (first full-stage 10x key present), or null */
function deviceOf(scene) {
  if (!scene || typeof scene !== "object") return null;
  for (const k of Object.keys(ILLUSTRATED_IMAGE_FIELDS)) if (scene[k]) return k;
  for (const k of TEXT_CARD_KEYS) if (scene[k]) return k;
  for (const k of FULL_STAGE_KEYS) if (scene[k]) return k;
  return null;
}

/**
 * kind of a scene:
 *   told        — a told stage (flat rig on a drawn place)
 *   illustrated — a device that shows a Flux image of the book's world
 *   textCard    — a mostly-words device
 *   graphic     — another 10x diagram-like device
 *   figure      — a classic flat-rig figure scene
 *   chapter     — a chapter interstitial (structure, not counted against variety)
 */
function sceneKind(scene) {
  if (!scene || typeof scene !== "object") return "figure";
  if (scene.told) return "told";
  if (scene.chapterInterstitial) return "chapter";
  if (illustratedImagesOf(scene).length) return "illustrated";
  const d = deviceOf(scene);
  if (d && TEXT_CARD_KEYS.includes(d)) return "textCard";
  if (d) return "graphic";
  return "figure";
}

/** the shot scale the scene is drawn at: explicit (scene / cutoutStage / told) else the kind's default */
function shotOf(scene) {
  if (!scene || typeof scene !== "object") return "wide";
  const explicit = str(scene.shotScale) || (scene.cutoutStage && str(scene.cutoutStage.shotScale)) || (scene.told && str(scene.told.shot));
  if (explicit) return explicit;
  const k = sceneKind(scene);
  if (k === "told" || k === "figure") return "wide";
  if (k === "illustrated") return scene.upClose ? "closeUp" : "wide";
  return `device:${deviceOf(scene) || "?"}`;
}

/** the place / backdrop the scene stands in (told: the backdrop live at mid-scene; device: its image), or null */
function placeOf(scene) {
  if (!scene || typeof scene !== "object") return null;
  if (scene.told && Array.isArray(scene.told.backdrops) && scene.told.backdrops.length) {
    const mid = (scene.durationFrames || 0) / 2;
    const live = scene.told.backdrops.filter((b) => b && (!b.enter || b.enter.at <= mid) && (!b.exit || b.exit.at > mid));
    const b = live[live.length - 1] || scene.told.backdrops[scene.told.backdrops.length - 1];
    return b && b.id ? `place:${b.id}` : null;
  }
  const imgs = illustratedImagesOf(scene);
  if (imgs.length) return `img:${imgs[0]}`;
  if (scene.bg && scene.bg.own && str(scene.bg.own.id)) return `place:${scene.bg.own.id}`;
  if (scene.bg && scene.bg.image && str(scene.bg.image.path)) return `img:${scene.bg.image.path}`;
  return null;
}

const share = (n, d) => (d ? n / d : 0);

/**
 * The composition picture of a whole config.
 * -> { n, kinds{}, illustratedShare, textCardShare, toldShare, fluxImages (unique), shots{}, places{},
 *      topPlace {id, share}, runs: [{from, to, len, key}] (same shot+place > TARGETS.sameCompositionRunMax),
 *      shotEntropy, placeEntropy }
 */
function compositionOf(config) {
  const scenes = Array.isArray(config && config.scenes) ? config.scenes : [];
  const counted = scenes.filter((s) => sceneKind(s) !== "chapter");
  const kinds = {}, shots = {}, places = {};
  const images = new Set();
  for (const s of counted) {
    const k = sceneKind(s); kinds[k] = (kinds[k] || 0) + 1;
    const sh = shotOf(s); shots[sh] = (shots[sh] || 0) + 1;
    const p = placeOf(s); if (p) places[p] = (places[p] || 0) + 1;
    for (const im of illustratedImagesOf(s)) images.add(im);
  }
  const n = counted.length;
  // runs of the same (shot + place) scene after scene. An authored continuation (continueFromPrev) COUNTS: on screen it
  // is the same frame again (american-psycho 61-63, 64-66: one told stage held for three scenes at the same wide shot)
  const runs = [];
  const keyOf = (s) => { const p = placeOf(s); return p ? `${shotOf(s)}@${p}` : null; };
  let start = 0;
  for (let i = 1; i <= counted.length; i++) {
    const prev = keyOf(counted[i - 1]);
    if (i < counted.length && prev && keyOf(counted[i]) === prev) continue;
    const len = i - start;
    if (prev && len > TARGETS.sameCompositionRunMax) runs.push({ from: counted[start].id, to: counted[i - 1].id, len, key: prev });
    start = i;
  }
  const entropy = (m) => { const t = Object.values(m).reduce((a, b) => a + b, 0); if (!t) return 0; return -Object.values(m).reduce((a, c) => a + (c / t) * Math.log2(c / t), 0); };
  const top = Object.entries(places).sort((a, b) => b[1] - a[1])[0] || null;
  return {
    n, kinds, shots, places,
    illustratedShare: share(kinds.illustrated || 0, n),
    textCardShare: share(kinds.textCard || 0, n),
    toldShare: share(kinds.told || 0, n),
    fluxImages: images.size,
    topPlace: top ? { id: top[0], share: share(top[1], n) } : null,
    runs,
    shotEntropy: Number(entropy(shots).toFixed(3)),
    placeEntropy: Number(entropy(places).toFixed(3)),
  };
}

/**
 * Craft findings for a config (warnings, never a block by themselves):
 * -> [{ code, message }]
 */
function compositionFindings(config, book = null) {
  const c = compositionOf(config);
  const out = [];
  const pct = (x) => `${Math.round(x * 100)}%`;
  if (isIllustratedBook(config, book)) {
    if ((c.kinds.told || 0) + (c.kinds.figure || 0) > 0) out.push({ code: "FLAT_RIG_IN_ILLUSTRATED_BOOK", message: `castMode "illustrated": ${(c.kinds.told || 0) + (c.kinds.figure || 0)} scene(s) use the flat-vector rig (told/figure) — the book's world is painted: stage them as cutoutStage / annotatedScene / editorialSpread / upClose / comicStrip` });
    if (c.illustratedShare < TARGETS.illustratedShareMin) out.push({ code: "ILLUSTRATED_SHARE_LOW", message: `illustratedShare ${pct(c.illustratedShare)} < ${pct(TARGETS.illustratedShareMin)} (goal ${pct(TARGETS.illustratedShareGoal[0])}–${pct(TARGETS.illustratedShareGoal[1])}); ${c.fluxImages} unique Flux image(s) on screen` });
  }
  if (c.textCardShare > TARGETS.textCardShareMax) out.push({ code: "TEXT_CARD_SHARE_HIGH", message: `text cards ${pct(c.textCardShare)} > ${pct(TARGETS.textCardShareMax)}` });
  if (c.topPlace && c.n >= 12 && c.topPlace.share > TARGETS.placeShareMax) out.push({ code: "PLACE_SHARE_HIGH", message: `one place carries ${pct(c.topPlace.share)} of the film (${c.topPlace.id}) > ${pct(TARGETS.placeShareMax)}` });
  for (const r of c.runs) out.push({ code: "SAME_COMPOSITION_RUN", message: `${r.from}…${r.to}: ${r.len} scenes in a row at the same shot + place (${r.key}) > ${TARGETS.sameCompositionRunMax}` });
  return out;
}

module.exports = {
  ILLUSTRATED_IMAGE_FIELDS, TEXT_CARD_KEYS, SHOT_SCALES, LIGHTINGS, TARGETS,
  isIllustratedBook, illustratedImagesOf, deviceOf, sceneKind, shotOf, placeOf, compositionOf, compositionFindings,
};
