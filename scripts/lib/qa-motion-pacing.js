/**
 * qa-motion-pacing.js — Phase 5b (2026-12-01): does the picture MOVE with meaning, or does a still painting sit under the
 * narration? Report only (a craft measure next to the mute test; it never blocks). Deterministic, render-free.
 *
 * A "visual event" is something the eye sees change: a scene cut / transition, a camera-tour stop (AnnotatedScene), an
 * in-scene cut (CutoutStage cameraBeats), a pose change, an actor / prop / spotlight / trace / sticker / connector /
 * banner / callout entering, a told item entering or acting, an UpClose zoom, a wipe, a scrub event.
 * Findings:
 *   DEAD_MOTION_STRETCH  a window of > 4 s (120 frames at 30 fps) with no event (a Ken Burns drift alone is not an event)
 *   KEN_BURNS_RUN        more than 2 consecutive scenes whose only motion is the slow background drift
 * Plus `eventsPerMin` for the film. Calibrate against retention before it becomes anything more than a report.
 */
"use strict";

const DEAD_FRAMES = 120;

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);

/** scene-local frames at which something visibly changes */
function eventsOf(scene) {
  const ev = [0];
  const push = (v) => { const n = num(v); if (n != null && n >= 0) ev.push(n); };
  if (!scene || typeof scene !== "object") return ev;
  const a = scene.annotatedScene;
  if (a) {
    for (const s of a.spotlights || []) push(s.at ?? 0);
    for (const t of a.traces || []) push(t.at ?? 0);
    for (const s of a.stickers || []) push(s.at ?? 0);
    if (a.banner) push(a.banner.at ?? 0);
    // a camera tour adds the breathe-out after the last stop
    if (a.cameraTour !== false && (a.spotlights || []).length) push(Math.max(...a.spotlights.map((s) => s.at ?? 0)) + 100);
  }
  const c = scene.cutoutStage;
  if (c) {
    for (const x of c.actors || []) { push(x.at ?? 0); push(x.actionAt); for (const p of x.poses || []) push(p.at); if (x.says) push(x.says.at ?? 0); }
    for (const p of c.props || []) { push(p.at ?? 0); push(p.fadeAt); }
    for (const k of c.connectors || []) push(k.at ?? 0);
    for (const b of c.cameraBeats || []) push(b.at);
    if (c.banner) push(c.banner.at ?? 0);
    if (c.callout) push(c.calloutAt ?? 20);
  }
  if (scene.upClose) { push(scene.upClose.zoomAt ?? 24); push((scene.upClose.zoomAt ?? 24) + 38); }
  if (scene.beforeAfterWipe) push(scene.beforeAfterWipe.wipeAt ?? 30);
  if (scene.timelineScrub) for (const e of scene.timelineScrub.events || []) push(e.at);
  if (scene.hookPoster) { push(scene.hookPoster.at ?? 0); push(scene.hookPoster.revealAt); }
  if (scene.told && Array.isArray(scene.told.items)) for (const it of scene.told.items) { if (it.enter) push(it.enter.at); if (it.exit) push(it.exit.at); if (it.act) push(it.act.at); for (const k of it.keys || []) push(k.at); }
  if (scene.told && Array.isArray(scene.told.cam)) for (const k of scene.told.cam) push(k.at);
  // any other device: its own `at` fields one level down (items / points / nodes / columns / layers / lines)
  for (const [key, dev] of Object.entries(scene)) {
    if (!dev || typeof dev !== "object" || ["annotatedScene", "cutoutStage", "upClose", "told", "bg", "camera", "transition", "texts", "characters", "props", "captions"].includes(key)) continue;
    for (const v of Object.values(dev)) if (Array.isArray(v)) for (const it of v) if (it && typeof it === "object") push(it.at);
    push(dev.at);
  }
  for (const t of scene.texts || []) push(t.at);
  for (const p of scene.props || []) push(p.at);
  return [...new Set(ev.filter((x) => x <= (scene.durationFrames || 0)))].sort((x, y) => x - y);
}

/** a scene whose only motion is a slow background drift (Ken Burns): no events after its first second */
function onlyDrift(scene) {
  const ev = eventsOf(scene).filter((f) => f > 30);
  return ev.length === 0 && (scene.durationFrames || 0) > 90;
}

function motionPacing(config) {
  const scenes = Array.isArray(config && config.scenes) ? config.scenes : [];
  const fps = (config && config.meta && config.meta.fps) || 30;
  const findings = [];
  let events = 0, frames = 0;
  for (const s of scenes) {
    const ev = eventsOf(s), D = s.durationFrames || 0;
    events += ev.length; frames += D;
    const stops = [...ev, D];
    for (let i = 1; i < stops.length; i++) {
      const gap = stops[i] - stops[i - 1];
      if (gap > DEAD_FRAMES) findings.push({ code: "DEAD_MOTION_STRETCH", scene: s.id, from: stops[i - 1], to: stops[i], message: `${s.id}: ${(gap / fps).toFixed(1)} s with no visual event (frames ${stops[i - 1]}–${stops[i]}) — a camera-tour stop, an in-scene cut, a pose or an entry on a word` });
    }
  }
  let run = [];
  const flush = () => { if (run.length > 2) findings.push({ code: "KEN_BURNS_RUN", scene: run[0].id, message: `${run[0].id}…${run[run.length - 1].id}: ${run.length} scenes in a row whose only motion is the background drift` }); run = []; };
  for (const s of scenes) { if (onlyDrift(s)) run.push(s); else flush(); }
  flush();
  const minutes = frames / fps / 60;
  return { eventsPerMin: minutes ? Number((events / minutes).toFixed(1)) : 0, findings, dead: findings.filter((f) => f.code === "DEAD_MOTION_STRETCH").length, kenBurnsRuns: findings.filter((f) => f.code === "KEN_BURNS_RUN").length };
}

module.exports = { DEAD_FRAMES, eventsOf, onlyDrift, motionPacing };
