/**
 * qa-melies-craft.js - Melies 3C (2026-12-14): six "wrong cousin / the tell" craft checks next to the motion + geometry
 * reports (cinema-audit.js Area 8). REPORT ONLY: nothing here blocks, nothing touches data/quality-policy.json or a mute bar.
 * Works on Antidote `scenes` AND Vox `beats` (the same fields: transition, heroMoment, staticHold, ratioSwitch).
 *
 *   UNMOTIVATED_TRANSITION_SPAM  fewer than 50 % hard cuts on a film with >= 10 transitions (a transition on a modulo, not a reason)
 *   NO_BASELINE_CONTRAST         a "marked" look (dutch / incline roll, cutKind smash, ratioSwitch 2.39:1) more than 2 scenes in a
 *                                row, or on > 20 % of the film: the marked look only reads against a level, normal control beat
 *   AXIS_FLIP_180                two consecutive two-person cutoutStage beats of the same pair reverse their left / right order
 *                                with no wide / neutral beat between (the 180-degree rule)
 *   DEAD_STRETCH_ON_NON_HERO     DEAD_MOTION_STRETCH (> 4 s with no visual event) outside heroMoment / staticHold beats
 *   MOOD_BUZZWORD_PROMPT         a Flux prompt that asks for "cinematic lighting / dramatic atmosphere / 8k / masterpiece / filmic"
 *                                without naming a physical light source or direction
 *   EXPLAINS_CEILING             explain-lint readyOfAll + causal opportunities staged as a static place / cutout
 */
"use strict";
const { motionPacing } = require("./qa-motion-pacing");
const EL = require("./explains-lint");

const BUZZ = /\b(cinematic lighting|dramatic atmosphere|8k|masterpiece|filmic)\b/i;
const PHYSICAL_LIGHT = /\b(from (?:the )?(?:left|right|above|below|behind|window|door|side)|through (?:a|the) [a-z]+|window light|lamp|candle|lantern|sunset|sunrise|low sun|overhead|backlit|back-lit|rim light|side light|street ?light|fluorescent|neon sign|key light|bulb|skylight|moonlight|firelight|flashlight|headlights?)\b/i;
const HARD_CUT_MIN = 0.5, TRANSITIONS_MIN = 10, MARKED_RUN_MAX = 2, MARKED_SHARE_MAX = 0.2;

const scenesOf = (config) => (Array.isArray(config && config.scenes) ? config.scenes : Array.isArray(config && config.beats) ? config.beats : []);
const idOf = (s, i) => (s && (s.id != null ? s.id : s.i != null ? `beat-${s.i}` : `scene-${i + 1}`));
const tType = (s) => (s && s.transition && s.transition.type) || "cut";
const is239 = (s) => !!s && (s.ratioSwitch === "2.39:1" || (s.ratioSwitch && typeof s.ratioSwitch === "object" && s.ratioSwitch.to === "2.39:1"));
const rollOf = (s) => {
  if (!s) return 0;
  const v = s.roll ?? s.cameraRoll ?? (s.camera && (s.camera.roll ?? s.camera.dutch ?? s.camera.incline)) ?? s.dutch ?? s.incline;
  if (v === true || v === "dutch" || v === "incline") return 1;
  return Number.isFinite(Number(v)) ? Math.abs(Number(v)) : 0;
};
const isMarked = (s) => rollOf(s) > 0 || (s && s.transition && s.transition.cutKind === "smash") || is239(s);

function transitionSpam(scenes) {
  const trs = scenes.slice(1);
  const hard = trs.filter((s) => tType(s) === "cut").length;
  const share = trs.length ? hard / trs.length : 1;
  const f = [];
  if (trs.length >= TRANSITIONS_MIN && share < HARD_CUT_MIN) f.push({ code: "UNMOTIVATED_TRANSITION_SPAM", message: `only ${Math.round(share * 100)} % of ${trs.length} transitions are hard cuts (< ${HARD_CUT_MIN * 100} %): a transition needs a reason (a match, a time jump, a hero beat), not a rotation` });
  return { findings: f, summary: { transitions: trs.length, hardCutShare: Number(share.toFixed(3)) } };
}

function baselineContrast(scenes) {
  const f = [];
  let run = [], longest = 0, marked = 0;
  const flush = () => { if (run.length > MARKED_RUN_MAX) f.push({ code: "NO_BASELINE_CONTRAST", scene: run[0], message: `${run[0]}…${run[run.length - 1]}: ${run.length} marked scenes in a row (dutch / incline, smash cut, 2.39:1) — a marked look needs a level, normal beat between` }); longest = Math.max(longest, run.length); run = []; };
  scenes.forEach((s, i) => { if (isMarked(s)) { marked++; run.push(idOf(s, i)); } else flush(); });
  flush();
  const share = scenes.length ? marked / scenes.length : 0;
  if (scenes.length >= 5 && share > MARKED_SHARE_MAX) f.push({ code: "NO_BASELINE_CONTRAST", message: `${Math.round(share * 100)} % of scenes carry a marked look (> ${MARKED_SHARE_MAX * 100} %): with no level control beats the tell stops being a tell` });
  return { findings: f, summary: { markedScenes: marked, markedShare: Number(share.toFixed(3)), longestMarkedRun: longest } };
}

function twoPerson(s) {
  const a = s && s.cutoutStage && s.cutoutStage.actors;
  if (!Array.isArray(a) || a.length !== 2) return null;
  const shot = s.shotScale || s.cutoutStage.shotScale;
  if (shot === "wide" || s.establishing === true) return null; // a wide / establishing two-person beat is the neutral
  const [p, q] = a.slice().sort((x, y) => String(x.id).localeCompare(String(y.id)));
  return { ids: `${p.id}|${q.id}`, sign: Math.sign(p.x - q.x) };
}
function axisFlips(scenes) {
  const f = [];
  let last = null;
  scenes.forEach((s, i) => {
    const t = twoPerson(s);
    if (!t) { last = null; return; }
    if (last && last.ids === t.ids && last.sign !== 0 && t.sign !== 0 && last.sign !== t.sign) f.push({ code: "AXIS_FLIP_180", scene: idOf(s, i), message: `${idOf(s, i)}: the same two people swap sides of the frame from ${last.id} with no wide / neutral beat between (the 180-degree line)` });
    last = { ...t, id: idOf(s, i) };
  });
  return { findings: f, summary: { axisFlips: f.length } };
}

function deadNonHero(config) {
  const m = motionPacing(config);
  const dead = m.findings.filter((x) => x.code === "DEAD_MOTION_STRETCH");
  const held = scenesOf(config).filter((s) => s && (s.heroMoment === true || s.staticHold === true)).length;
  return { findings: dead.map((d) => ({ code: "DEAD_STRETCH_ON_NON_HERO", scene: d.scene, message: d.message })), summary: { deadOnNonHero: dead.length, heldScenes: held } };
}

/** every Flux prompt string reachable: prompts.10x.json scenes, beat.images[].prompt, beat.prompt / imagePrompt, a Vox design's image.subject */
function promptsOf(config, extra) {
  const out = [];
  const take = (id, v) => { if (typeof v === "string" && v.trim()) out.push({ id, prompt: v }); };
  const walk = (id, o, d = 0) => { if (!o || d > 4) return; if (Array.isArray(o)) { o.forEach((x) => walk(id, x, d + 1)); return; } if (typeof o !== "object") return; for (const [k, v] of Object.entries(o)) { if (/^(prompt|imagePrompt|fluxPrompt)$/.test(k)) take(id, v); else if (typeof v === "object") walk(id, v, d + 1); } };
  scenesOf(config).forEach((s, i) => { const id = idOf(s, i); take(id, s && s.prompt); take(id, s && s.imagePrompt); if (s && Array.isArray(s.images)) walk(id, s.images); if (s && s.image && typeof s.image === "object") take(id, s.image.prompt); });
  if (extra) walk("prompts.10x", extra);
  return out;
}
function moodBuzzwords(config, extra) {
  const f = [];
  for (const p of promptsOf(config, extra)) if (BUZZ.test(p.prompt) && !PHYSICAL_LIGHT.test(p.prompt)) f.push({ code: "MOOD_BUZZWORD_PROMPT", scene: p.id, message: `${p.id}: the prompt asks for "${BUZZ.exec(p.prompt)[0]}" with no physical light (a source and a direction: "low sun from the left", "one bulb overhead") — a mood word is not a picture` });
  return { findings: f, summary: { buzzwordPrompts: f.length, promptsChecked: promptsOf(config, extra).length } };
}

function narrationOf(s, config) {
  if (!s) return "";
  if (s.narration || s._narration) return String(s.narration || s._narration);
  const caps = Array.isArray(config && config.captions) ? config.captions : [];
  const a = s.fromFrame, b = s.fromFrame + (s.durationFrames || 0);
  if (!Number.isFinite(a) || !caps.length) return "";
  return caps.filter((c) => c.startFrame < b && c.endFrame > a).map((c) => c.text).join(" ");
}
function explainsCeiling(config) {
  const lint = EL.lintConfig(config);
  let opportunities = 0;
  const ids = [];
  scenesOf(config).forEach((s, i) => { const o = EL.causalOpportunity({ ...s, narration: narrationOf(s, config) }); if (o) { opportunities++; ids.push(idOf(s, i)); } });
  const f = [];
  const beats = lint.beats || scenesOf(config).length;
  if (beats && (lint.readyOfAll < 0.25 || opportunities > 0)) f.push({ code: "EXPLAINS_CEILING", message: `explain-ready beats are ${Math.round(lint.readyOfAll * 100)} % of all beats (the ceiling of a mute sample's EXPLAINS); ${opportunities} causal beat(s) staged as a static place / photograph${ids.length ? ` (${ids.slice(0, 6).join(", ")}${ids.length > 6 ? " …" : ""})` : ""}` });
  return { findings: f, summary: { explainBeats: lint.explainBeats, readyOfAll: lint.readyOfAll, causalOpportunities: opportunities } };
}

/** a config (+ optional prompts.10x.json content) -> { findings[], summary } */
function meliesCraft(config, { prompts = null } = {}) {
  const scenes = scenesOf(config);
  const parts = { transitions: transitionSpam(scenes), contrast: baselineContrast(scenes), axis: axisFlips(scenes), dead: deadNonHero(config), prompts: moodBuzzwords(config, prompts), explains: explainsCeiling(config) };
  const findings = Object.values(parts).flatMap((p) => p.findings);
  const summary = Object.assign({}, ...Object.values(parts).map((p) => p.summary));
  return { findings, summary };
}

module.exports = { BUZZ, PHYSICAL_LIGHT, meliesCraft, transitionSpam, baselineContrast, axisFlips, deadNonHero, moodBuzzwords, explainsCeiling, promptsOf };
