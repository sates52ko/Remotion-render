"use strict";
/**
 * scene-event-timing.js — an authored event timed past its own scene never reaches the screen (2026-12-05).
 *
 * Foundation scene-73: cutoutStage.actors[0].actionAt = 252 in a 242-frame scene — the author's "step in" never played;
 * scene-28: a cameraBeat at 330 of 329. Frames inside a scene are scene-relative (CutoutStage.tsx: frame >= at), so an
 * event at >= durationFrames is dead. Engines must not move an authored decision (storyboard invariant 1), so it is
 * reported for the AUTHOR to fix: storyboard.js merge (against the planned durations) and preview-ready (the config).
 *
 *   eventsPastEnd(fields, durationFrames) → [{ path, at }]  — fields = the beat's / scene's 10x device objects
 *   configEventsPastEnd(config)            → [{ scene, index, path, at, durationFrames }]
 *
 * Only numeric `at` and `*At` keys inside the 10x device fields (lib/antidote-10x-keys.js) count — the analysis
 * fields a planner adds (narrative, director, audioEvents, …) are never read.
 */
const { ALL_10X_KEYS, CINEMA_OBJECT_KEYS } = require("./antidote-10x-keys");

const TIME_KEY = /^(at|[a-z]+At)$/;

function walk(node, p, out, depth) {
  if (depth > 8 || node == null || typeof node !== "object") return;
  if (Array.isArray(node)) { node.forEach((v, k) => walk(v, `${p}.${k}`, out, depth + 1)); return; }
  for (const [k, v] of Object.entries(node)) {
    if (k.startsWith("_")) continue;
    if (typeof v === "number" && TIME_KEY.test(k)) out.push({ path: `${p}.${k}`, at: v });
    else if (v && typeof v === "object") walk(v, `${p}.${k}`, out, depth + 1);
  }
}

function eventsPastEnd(fields, durationFrames) {
  if (!fields || !Number.isFinite(durationFrames) || durationFrames <= 0) return [];
  const out = [];
  for (const key of ALL_10X_KEYS) if (fields[key] && typeof fields[key] === "object") walk(fields[key], key, out, 0);
  // Melies 3B: the scene-level cinema objects (epiphany, ratioSwitch when an object) and the camera's focal pushes are timed events too
  for (const key of CINEMA_OBJECT_KEYS) if (fields[key] && typeof fields[key] === "object") walk(fields[key], key, out, 0);
  const fp = fields.camera && Array.isArray(fields.camera.focalPushes) ? fields.camera.focalPushes : [];
  fp.forEach((p, k) => { if (p && typeof p === "object" && typeof p.at === "number") out.push({ path: `camera.focalPushes.${k}.at`, at: p.at }); });
  return out.filter((e) => e.at >= durationFrames || e.at < 0); // [0, durationFrames)
}

function configEventsPastEnd(config) {
  const res = [];
  ((config && config.scenes) || []).forEach((s, index) => {
    for (const e of eventsPastEnd(s, s && s.durationFrames)) res.push({ scene: s.id || `scene-${index}`, index, ...e, durationFrames: s.durationFrames });
  });
  return res;
}

/** the author's instruction for one finding */
function fixLine(e, durationFrames) {
  if (e.at < 0) return `${e.path} = ${e.at} is before this beat starts — it never shows on screen; time it from 0`;
  return `${e.path} = ${e.at} is past this beat's end (${durationFrames} frames) — it never shows on screen; time it at most ${Math.max(0, durationFrames - 10)}`;
}

module.exports = { eventsPastEnd, configEventsPastEnd, fixLine };
