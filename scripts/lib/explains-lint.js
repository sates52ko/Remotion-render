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
 *   5. (P1-4, 2026-12-05) two states or a sequence: an annotatedScene alone needs drawn connectors — labels on one
 *      picture say WHERE, not HOW (foundation: lint 60/60 ready vs the sealed mute test 1/7 EXPLAINS on that device).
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
  if (scene.upClose && imgOf(scene.upClose)) return true; // Melies 1C: an up-close detail IS a picture (a Flux still), it was not counted
  return false;
}
const hasConnectors = (scene) => !!(scene.annotatedScene && ((scene.annotatedScene.connectors || []).length || (scene.annotatedScene.traces || []).length)) || !!(scene.diagram && (scene.diagram.type === "causal" || scene.diagram.type === "mechanism"));
const OTHER_EXPLAIN = ["mechanismChain", "diagram", "visualEquation", "decisionTree", "beforeAfterWipe", "comicStrip", "comparisonGrid", "tradeoffScale"];
const isExplain = (scene) => !!(scene && ((scene.shotIntent && EXPLAIN_JOBS.has(scene.shotIntent.job)) || DEVICES.some((d) => scene[d] && d !== "annotatedScene")));

/**
 * Melies 3C STATE DELTA: a beforeAfterWipe / comparisonGrid whose two sides show the same picture or say (nearly) the same
 * words is a decorative split - no visible change, nothing explained (the Melies "wrong cousin"). Each → a STATE_DELTA_MISSING line.
 */
const SAME_WORDS = 0.8;
const overlap = (a, b) => { const A = new Set(words(a)), B = new Set(words(b)); if (!A.size || !B.size) return 0; let n = 0; for (const w of A) if (B.has(w)) n++; return n / Math.min(A.size, B.size); };
const sideText = (x) => [x && x.label, x && x.headline, x && x.heading, ...((x && x.points) || []), ...((x && x.bullets) || []), x && x.highlight].filter(Boolean).join(" ");
function stateDeltaProblems(scene) {
  const out = [];
  const pair = (A, B, what) => {
    if (!A || !B) return;
    const ia = imgOf(A), ib = imgOf(B);
    if (ia && ib && ia === ib) out.push(`STATE_DELTA_MISSING: ${what} shows the SAME picture on both sides (${ia}) — a split with no visible change explains nothing`);
    else { const ov = overlap(sideText(A), sideText(B)); if (ov >= SAME_WORDS && words(sideText(A)).length >= 3) out.push(`STATE_DELTA_MISSING: ${what} says the same thing on both sides (${Math.round(ov * 100)} % word overlap) — name what CHANGED`); }
  };
  const b = scene && scene.beforeAfterWipe;
  if (b) pair(b.before, b.after, "beforeAfterWipe");
  const g = scene && scene.comparisonGrid;
  if (g && Array.isArray(g.columns)) for (let i = 0; i < g.columns.length; i++) for (let j = i + 1; j < g.columns.length; j++) pair(g.columns[i], g.columns[j], `comparisonGrid columns ${i}/${j}`);
  return out;
}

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
  // P1-4 (2026-12-05): "explains" needs TWO STATES or a SEQUENCE on screen. Labels on one picture show WHERE, not HOW —
  // foundation: this lint called 60/60 annotatedScene beats ready, the sealed mute test found 1/7 explaining.
  if (scene.annotatedScene && !OTHER_EXPLAIN.some((d) => scene[d]) && !hasConnectors(scene)) problems.push("labels on one picture show WHERE, not HOW: draw the relation (connectors A → verb → B) or show two states / a sequence (beforeAfterWipe, mechanismChain, comicStrip)");
  // rule: beforeAfterWipe / comicStrip
  if (scene.beforeAfterWipe && !(imgOf(scene.beforeAfterWipe.before) && imgOf(scene.beforeAfterWipe.after))) problems.push("beforeAfterWipe needs BOTH pictures (before and after) — a wipe between words shows no change");
  if (scene.comicStrip) {
    const p = scene.comicStrip.panels || [];
    if (p.length < 3 || p.length > 4) problems.push(`comicStrip has ${p.length} panels (3–4: a sequence of deeds)`);
    if (p.some((x) => !imgOf(x))) problems.push("comicStrip: every panel is a picture");
  }
  problems.push(...stateDeltaProblems(scene));
  if (job === "contrast" && !scene.beforeAfterWipe && !scene.comparisonGrid && !scene.annotatedScene) problems.push("a two-state contrast reads best as a beforeAfterWipe with both pictures");
  if (job === "comic-strip" && !scene.comicStrip) problems.push("job comic-strip without a comicStrip device");
  if (job === "before-after-wipe" && !scene.beforeAfterWipe) problems.push("job before-after-wipe without a beforeAfterWipe device");
  return { id: scene.id || `scene-${i}`, job, ready: problems.length === 0, problems };
}

/**
 * P1-5 (2026-12-05) — a beat whose NARRATION says why or how something changed, staged as a place / person scene.
 * Measured on foundation's sealed mute sample: cutoutStage 0/10 EXPLAINS, annotatedScene 1/7, beforeAfterWipe 5/5,
 * mechanismChain 1/1. The narration's own connective decides what to suggest; nothing is restaged (invariant 1).
 * → { kind: "change"|"sequence"|"cause", cue, suggest } or null.
 */
const CAUSAL_CUES = [
  ["change", /\b(until|turns? into|turned into|became|becomes|no longer|used to|instead of)\b/i, "beforeAfterWipe with BOTH pictures (the state before, the state after)"],
  ["sequence", /\b(and then|after that|then (?:he|she|they|it|we)|first\b.{0,80}\bthen)\b/i, "comicStrip of 3–4 picture panels (each deed one panel)"],
  ["cause", /\b(because|therefore|so that|which is why|the reason|which (?:made|makes|meant|means|forced|forces|led|leads)|led to|leads to|lead to|causes?|caused|as a result|that'?s why|that is why|thanks to|forcing|results? in)\b|,\s*so\b|\bso (?:he|she|they|the|it|we)\b/i, "mechanismChain (cause → moving part → effect, a picture on a step) or annotatedScene with connectors"],
];
const PLACE_ONLY = (b) => !!(b && (b.cutoutStage || (b.annotatedScene && !hasConnectors(b)))) && !["mechanismChain", "beforeAfterWipe", "comicStrip", "diagram", "decisionTree", "visualEquation", "comparisonGrid"].some((k) => b[k]);
/**
 * Melies 3C: the same idea for a VOX beat (type imagefocus / statement): a narration that says WHY, a COMPARISON, a DATA move or
 * a NETWORK is staged as a photograph or a sentence. Suggests the Vox device that draws it (flow, network, trendline, compare,
 * cinemaSplit, cinemaAnnotatedSplit). Report only - nothing is restaged.
 */
const VOX_PLAIN = new Set(["imagefocus", "statement"]);
const VOX_CUES = [
  ["compare", /\b(versus|vs\.?|compared (?:to|with)|whereas|on the other hand|rather than|the other (?:side|hand)|more than|less than|then and now|used to .{0,40}\bnow\b)\b/i, "cinemaSplit / cinemaAnnotatedSplit (two photographs, one shared horizon) or a compare card"],
  ["data", /\b\d+(?:\.\d+)?\s?(?:%|percent|times|million|billion)|\b(?:rose|fell|grew|doubled|tripled|plunged|soared|climbed|dropped)\b/i, "trendline (the number moving over time)"],
  ["network", /\b(connected|network|web of|ties between|linked (?:to|with)|spreads? (?:through|across|to))\b/i, "network (who is tied to whom)"],
  ["cause", CAUSAL_CUES[2][1], "flow (cause -> effect, a step each) or cinemaAnnotatedSplit"],
  ["change", CAUSAL_CUES[0][1], "cinemaSplit (the state before, the state after)"],
];
function voxCausalOpportunity(beat) {
  if (!beat || !VOX_PLAIN.has(beat.type)) return null;
  const nar = String(beat.narration || beat._narration || beat.text || "");
  for (const [kind, re, suggest] of VOX_CUES) { const m = re.exec(nar); if (m) return { kind, cue: m[0].replace(/^,\s*/, "").trim(), suggest, engine: "vox" }; }
  return null;
}
function causalOpportunity(beat) {
  if (beat && typeof beat.type === "string" && !beat.cutoutStage && !beat.annotatedScene) return voxCausalOpportunity(beat);
  if (!PLACE_ONLY(beat)) return null;
  const nar = String(beat.narration || beat._narration || "");
  for (const [kind, re, suggest] of CAUSAL_CUES) { const m = re.exec(nar); if (m) return { kind, cue: m[0].replace(/^,\s*/, "").trim(), suggest }; }
  return null;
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

module.exports = { EXPLAIN_JOBS, SPEC_JOBS, DEVICES, words, deviceText, shows, hasPicture, hasConnectors, isExplain, lintScene, lintConfig, causalOpportunity, voxCausalOpportunity, stateDeltaProblems, CAUSAL_CUES };
