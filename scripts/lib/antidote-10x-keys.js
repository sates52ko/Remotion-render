/**
 * antidote-10x-keys.js — Shared registry of Antidote 10x Single-World device keys.
 *
 * Used by `scripts/storyboard.js` (merge validation + art.json passthrough) and
 * `scripts/plan-antidote.js` (pre-lock 10x passthrough + fullStage clear).
 */

const DEVICE_10X_KEYS = [
  "annotatedScene",
  "cohortGrid",
  "timelineScrub",
  "statSlam",
  "cutoutStage",
  "editorialSpread",
  "kineticManifesto",
  "decisionTree",
  "balanceScale",
  "stackReveal",
  "liveInterface",
  "comicStrip",
  "beforeAfterWipe",
  "spatialJourney",
  "chapterInterstitial",
  "visualEquation",
  "comparisonGrid",
  "dataMatrix",
  "realAnchor",
  "vennMerge",
  "explodedView",
  "gravityPile",
  "crumpleToss",
  "analyticsFunnel",
  "barRace",
  "upClose",
  "bookBlueprint",
  "mechanismChain",
  "evidenceBoard",
  "quoteDialogue",
  "hookPoster",
];

const EXTRA_10X_KEYS = ["shotIntent", "depthCarry", "stageMood", "bgImage", "transitionOverride", "assetRequests", "chapterLabel", "thumbnailHero"];

const ALL_10X_KEYS = [...DEVICE_10X_KEYS, ...EXTRA_10X_KEYS];

const PASSTHROUGH_10X_KEYS = [...DEVICE_10X_KEYS, "shotIntent", "depthCarry", "chapterLabel", "thumbnailHero"];

/**
 * P2-8 (2026-12-05): the scene-level cinema fields the rules ask the author for (cinema-rules.js) and the engine draws
 * (schema.ts sceneSchema: lighting → CinemaLight, atmosphere → AtmosphereOverlay, heroMoment → the cut before it,
 * shotScale → the scene light context). The merge refused them as "unsupported field" and the plan never carried them,
 * so no book ever showed them (foundation: 0 authored). Allowed values mirror schema.ts.
 */
const CINEMA_SCENE_FIELDS = {
  lighting: ["auto", "noirSpotlight", "neonNight", "candlelight", "coldFluorescent", "warmDaylight", "starkContrast"],
  atmosphere: ["none", "rain", "snow", "dust", "fog", "embers"],
  shotScale: ["wide", "medium", "closeUp", "twoShot", "overShoulder"],
  heroMoment: [true, false],
  // Melies 2A/3B: a locked-off frame (Ken Burns 1.0, no focal push, exempt from the dead-stretch audit)
  staticHold: [true, false],
};
const CINEMA_SCENE_KEYS = Object.keys(CINEMA_SCENE_FIELDS);
/**
 * Melies 3B: the scene-level cinema OBJECTS (not enums): `ratioSwitch` (16:9 <-> 2.39:1, shared/RatioSwitch.tsx) and `epiphany`
 * (a pre-dim that lifts to a warm key on the moment of realisation, CinemaLight.tsx). Authored in art.json, carried by the
 * planner onto the scene, cue-resolved (`cue` -> `at`) by compile10xCues' top-level loop and timing-checked by scene-event-timing.
 */
const CINEMA_OBJECT_KEYS = ["ratioSwitch", "epiphany"];
const ALL_CINEMA_SCENE_KEYS = [...CINEMA_SCENE_KEYS, ...CINEMA_OBJECT_KEYS];
const RATIOS = ["16:9", "2.39:1"];
const isNum = (v) => typeof v === "number" && Number.isFinite(v);
/** the shape problems of the cinema objects of an authored beat -> ["<field>: <why>"] */
function cinemaObjectProblems(beat) {
  const out = [];
  if (!beat) return out;
  const r = beat.ratioSwitch;
  if (r != null) {
    if (typeof r === "string") { if (!RATIOS.includes(r)) out.push(`ratioSwitch "${r}" is not one of ${RATIOS.join(" / ")}`); }
    else if (typeof r !== "object" || Array.isArray(r) || !RATIOS.includes(r.to)) out.push(`ratioSwitch must be "16:9" | "2.39:1" or { to: "16:9" | "2.39:1", at?, cue?, dur? }`);
    else {
      for (const k of ["at", "dur"]) if (r[k] != null && !(isNum(r[k]) && r[k] >= 0)) out.push(`ratioSwitch.${k} must be a number >= 0`);
      if (r.cue != null && typeof r.cue !== "string") out.push("ratioSwitch.cue must be a phrase of the narration");
    }
  }
  const e = beat.epiphany;
  if (e != null) {
    if (typeof e !== "object" || Array.isArray(e)) out.push("epiphany must be { at?, cue?, dur?, x?, y?, color?, preDim? }");
    else {
      for (const k of ["at", "dur"]) if (e[k] != null && !(isNum(e[k]) && e[k] >= 0)) out.push(`epiphany.${k} must be a number >= 0`);
      for (const k of ["x", "y"]) if (e[k] != null && !(isNum(e[k]) && e[k] >= 0 && e[k] <= 100)) out.push(`epiphany.${k} is a % of the frame (0-100)`);
      if (e.preDim != null && !(isNum(e.preDim) && e.preDim >= 0 && e.preDim <= 0.7)) out.push("epiphany.preDim is 0-0.7 (default 0.32)");
      if (e.color != null && !/^#[0-9a-f]{6}$/i.test(String(e.color))) out.push("epiphany.color is a 6-digit hex colour");
      if (e.cue != null && typeof e.cue !== "string") out.push("epiphany.cue must be a phrase of the narration");
    }
  }
  return out;
}
/** an authored beat → ["<field>: <why>"] for values the engine cannot draw */
function cinemaFieldProblems(beat) {
  const out = [];
  for (const k of CINEMA_SCENE_KEYS) {
    if (!beat || beat[k] == null) continue;
    if (!CINEMA_SCENE_FIELDS[k].includes(beat[k])) out.push(`${k} "${beat[k]}" is not one of ${CINEMA_SCENE_FIELDS[k].join(" / ")}`);
  }
  return out;
}

const ALWAYS_FULL_STAGE_10X_KEYS = [
  "annotatedScene",
  "cohortGrid",
  "timelineScrub",
  "statSlam",
  "cutoutStage",
  "editorialSpread",
  "kineticManifesto",
  "decisionTree",
  "balanceScale",
  "stackReveal",
  "liveInterface",
  "comicStrip",
  "beforeAfterWipe",
  "spatialJourney",
  "chapterInterstitial",
  "comparisonGrid",
  "vennMerge",
  "explodedView",
  "gravityPile",
  "crumpleToss",
  "analyticsFunnel",
  "barRace",
  "upClose",
  "bookBlueprint",
  "mechanismChain",
  "evidenceBoard",
  "quoteDialogue",
  "hookPoster",
];

function hasAny10xDevice(obj) {
  return !!obj && DEVICE_10X_KEYS.some((k) => obj[k] != null);
}

function active10xDevice(obj) {
  if (!obj) return null;
  for (const k of DEVICE_10X_KEYS) {
    if (obj[k] != null) return k;
  }
  return null;
}

function isFullStage10x(obj) {
  if (!obj) return false;
  if (ALWAYS_FULL_STAGE_10X_KEYS.some((k) => obj[k] != null)) return true;
  if ((obj.visualEquation || obj.dataMatrix || obj.realAnchor) && !(Array.isArray(obj.cast) && obj.cast.length > 0)) {
    return true;
  }
  return false;
}

module.exports = {
  DEVICE_10X_KEYS,
  EXTRA_10X_KEYS,
  ALL_10X_KEYS,
  PASSTHROUGH_10X_KEYS,
  CINEMA_SCENE_FIELDS,
  CINEMA_SCENE_KEYS,
  CINEMA_OBJECT_KEYS,
  ALL_CINEMA_SCENE_KEYS,
  cinemaObjectProblems,
  cinemaFieldProblems,
  ALWAYS_FULL_STAGE_10X_KEYS,
  hasAny10xDevice,
  active10xDevice,
  isFullStage10x,
};
