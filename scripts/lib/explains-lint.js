/**
 * explains-lint.js — Phase 6C (2026-12-02): does a beat that claims to EXPLAIN draw how the thing works?
 *
 * The blind mute test measures EXPLAINS (ADDS + "the picture shows HOW / WHY", measured only — data/quality-policy.json):
 * the channel sat at ~10–25 %. Most "mechanism" beats were a row of words in boxes: the viewer reads the claim, the
 * picture never shows the moving part. This lint reads a config BEFORE render (seconds, no frames) and says, per
 * explain beat, what is missing. REPORT ONLY: it changes no bar, blocks nothing unless a caller passes strict.
 *
 * An explain beat = a scene whose shotIntent.job is one of EXPLAIN_JOBS, or that carries an explain device.
 * It is explain-ready when:
 *   1. a mechanism / framework / decision beat carries shotIntent.mechanismSpec {cause, mechanism[], effect};
 *   2. the device on screen draws every part of it (cause, each moving part, effect — word overlap with the labels);
 *   3. the device has a picture (a Flux image on a step / the diagram / the annotated scene) or drawn connectors —
 *      not words alone;
 *   4. rule (beforeAfterWipe / comicStrip): a two-state contrast is a beforeAfterWipe with BOTH pictures; a sequence
 *      of >= 3 deeds is a comicStrip of 3–4 panels, every panel a picture.
 */
"use strict";

const EXPLAIN_JOBS = new Set(["mechanism-flow", "framework-map", "decision-tree", "tradeoff-scale", "data-proof", "contrast", "before-after-wipe", "comic-strip", "annotate-place"]);
const SPEC_JOBS = new Set(["mechanism-flow", "framework-map", "decision-tree"]);
const DEVICES = ["mechanismChain", "diagram", "annotatedScene", "visualEquation", "decisionTree", "beforeAfterWipe", "comicStrip", "comparisonGrid", "tradeoffScale"];
const STOP = new Set(["the", "a", "an", "of", "to", "and", "or", "in", "on", "for", "is", "are", "it", "its", "that", "this", "with", "by", "as", "be", "your", "you", "their", "they", "his", "her"]);

const words = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w));
const imgOf = (x) => (x && (typeof x.image === "string" ? x.image : x.image && x.image.path)) || null;

/** every label a device puts on screen (lower-case word bag) */
function deviceText(scene) {
  const out = [];
  const push = (v) => { if (typeof v === "string") out.push(v); };
  const walk = (o, depth = 0) => {
    if (!o || depth > 5) return;
    if (Array.isArray(o)) { o.forEach((x) => walk(x, depth + 1)); return; }
    if (typeof o !== "object") return;
    for (const [k, v] of Object.entries(o)) {
      if (/^(image|path|tone|variant|type|icon|kenBurns|framing|markerStyle|labelPos)$/.test(k)) continue;
      if (typeof v === "string") push(v); else walk(v, depth + 1);
    }
  };
  for (const d of DEVICES) if (scene[d]) walk(scene[d]);
  return new Set(out.flatMap(words));
}
/** does the device show this part? (>= half of its content words on screen, at least one) */
function shows(bag, part) {
  const w = words(part);
  if (!w.length) return true;
  const hit = w.filter((x) => bag.has(x) || [...bag].some((b) => b.length > 4 && (b.startsWith(x.slice(0, 5)) || x.startsWith(b.slice(0, 5))))).length;
  return hit >= Math.max(1, Math.ceil(w.length / 2));
}
/** a picture or a drawn relation on the device */
function hasPicture(scene) {
  if (scene.mechanismChain && (scene.mechanismChain.steps || []).some(imgOf)) return true;
  if (scene.diagram && imgOf(scene.diagram)) return true;
  if (scene.annotatedScene && scene.annotatedScene.image) return true;
  if (scene.beforeAfterWipe && imgOf(scene.beforeAfterWipe.before) && imgOf(scene.beforeAfterWipe.after)) return true;
  if (scene.comicStrip && (scene.comicStrip.panels || []).length && scene.comicStrip.panels.every(imgOf)) return true;
  if (scene.visualEquation && (scene.visualEquation.nodes || []).some(imgOf)) return true;
  if (scene.comparisonGrid && (scene.comparisonGrid.columns || []).some(imgOf)) return true;
  return false;
}
const hasConnectors = (scene) => !!(scene.annotatedScene && ((scene.annotatedScene.connectors || []).length || (scene.annotatedScene.traces || []).length)) || !!(scene.diagram && (scene.diagram.type === "causal" || scene.diagram.type === "mechanism"));
const isExplain = (scene) => !!(scene && ((scene.shotIntent && EXPLAIN_JOBS.has(scene.shotIntent.job)) || DEVICES.some((d) => scene[d] && d !== "annotatedScene")));

/** one scene → { id, job, ready, problems[] } (null for a scene that is not an explain beat) */
function lintScene(scene, i = 0) {
  if (!isExplain(scene)) return null;
  const job = (scene.shotIntent && scene.shotIntent.job) || DEVICES.find((d) => scene[d]) || "?";
  const problems = [];
  const spec = scene.shotIntent && scene.shotIntent.mechanismSpec;
  const bag = deviceText(scene);
  if (SPEC_JOBS.has(job) && !spec) problems.push("no shotIntent.mechanismSpec {cause, mechanism[], effect}: the beat says it explains, nothing says HOW");
  if (spec) {
    if (!shows(bag, spec.cause)) problems.push(`the cause "${spec.cause}" is not on screen`);
    for (const m of spec.mechanism || []) if (!shows(bag, m)) problems.push(`the moving part "${m}" is not on screen`);
    if (!shows(bag, spec.effect)) problems.push(`the effect "${spec.effect}" is not on screen`);
  }
  if (!hasPicture(scene) && !hasConnectors(scene)) problems.push("words only: no picture on a step / the diagram, no drawn connector");
  // rule: beforeAfterWipe / comicStrip
  if (scene.beforeAfterWipe && !(imgOf(scene.beforeAfterWipe.before) && imgOf(scene.beforeAfterWipe.after))) problems.push("beforeAfterWipe needs BOTH pictures (before and after) — a wipe between words shows no change");
  if (scene.comicStrip) {
    const p = scene.comicStrip.panels || [];
    if (p.length < 3 || p.length > 4) problems.push(`comicStrip has ${p.length} panels (3–4: a sequence of deeds)`);
    if (p.some((x) => !imgOf(x))) problems.push("comicStrip: every panel is a picture");
  }
  if (job === "contrast" && !scene.beforeAfterWipe && !scene.comparisonGrid && !scene.annotatedScene) problems.push("a two-state contrast reads best as a beforeAfterWipe with both pictures");
  if (job === "comic-strip" && !scene.comicStrip) problems.push("job comic-strip without a comicStrip device");
  if (job === "before-after-wipe" && !scene.beforeAfterWipe) problems.push("job before-after-wipe without a beforeAfterWipe device");
  return { id: scene.id || `scene-${i}`, job, ready: problems.length === 0, problems };
}

/** a config → { explainBeats, ready, share, readyOfAll, findings[] } (report) */
function lintConfig(config) {
  const scenes = (config && config.scenes) || [];
  const rows = scenes.map(lintScene).filter(Boolean);
  const ready = rows.filter((r) => r.ready).length;
  return {
    beats: scenes.length,
    explainBeats: rows.length,
    ready,
    share: rows.length ? Math.round((ready / rows.length) * 1000) / 1000 : null,
    /** explain-ready beats over ALL beats: the ceiling of a mute sample's EXPLAINS share */
    readyOfAll: scenes.length ? Math.round((ready / scenes.length) * 1000) / 1000 : 0,
    findings: rows.filter((r) => !r.ready),
  };
}

module.exports = { EXPLAIN_JOBS, SPEC_JOBS, DEVICES, words, deviceText, shows, hasPicture, hasConnectors, isExplain, lintScene, lintConfig };
