/**
 * text-hygiene.js — Phase 4 "Single-World Cinema" (2026-11-30): the words a compiled Antidote scene puts on screen,
 * and the three ways they failed american-psycho (published 2026-11-30):
 *   - VO ECHO: a headline / callout that repeats the sentence being said ("THESE DAILY GROOMING ROUTINES", "THE PRESENT
 *     TENSE") — the subtitle already says it; the screen should add, not repeat;
 *   - STRUCTURE LEAK: the narration's scaffolding on a stage sign ("STATION ONE", "STATION");
 *   - NAME-PLATE REPEAT: "PATRICK BATEMAN" on nearly every frame.
 * Pure and read-only. Echo is a craft warning; a structure leak is an error for a cinema book (meta.cinema >= 4).
 */
"use strict";

const ON_SCREEN_KEYS = new Set(["title", "headline", "callout", "text", "label", "banner", "kicker", "caption", "subtitle", "lensLabel", "word", "quote", "line", "detail"]);
const SKIP_KEYS = new Set(["captions", "narration", "audioEvents", "promises", "storyboard", "shotIntent", "visualIntent", "visualContract", "director", "singleRelation", "attention", "visualArc", "paths", "image", "path", "id", "prompt", "glyph", "color", "ink", "box", "variant", "hud", "chapterInterstitial"]);
const STOP = new Set("a an the of to in on at and or but is are was were be been it its this that these those with for from by as his her their our your my he she they we you i not no so do does did has have had will would can could just very".split(" "));

const words = (t) => String(t || "").toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter(Boolean);
const content = (t) => words(t).filter((w) => !STOP.has(w));

/** every string a scene shows (told items' labels/titles, device headlines, texts) → [{text, key}] */
function onScreenOf(scene) {
  const out = [];
  const walk = (v, key, depth) => {
    if (depth > 9 || v == null) return;
    if (typeof v === "string") { if (ON_SCREEN_KEYS.has(key) && v.trim()) out.push({ text: v.trim(), key }); return; }
    if (Array.isArray(v)) { for (const x of v) walk(x, key, depth + 1); return; }
    if (typeof v === "object") for (const [k, x] of Object.entries(v)) { if (!SKIP_KEYS.has(k) && !k.startsWith("_")) walk(x, k, depth + 1); }
  };
  walk(scene, "", 0);
  return out;
}

/** the narration said during a scene (captions overlapping [from - pad, to + pad]) */
function narrationOf(scene, captions, pad = 30) {
  if (!Array.isArray(captions) || !scene) return "";
  const a = (scene.fromFrame || 0) - pad, z = (scene.fromFrame || 0) + (scene.durationFrames || 0) + pad;
  return captions.filter((c) => c && c.endFrame >= a && c.startFrame <= z).map((c) => c.text || "").join(" ");
}

/** echo ratio of an on-screen string against the narration: share of its content words the narration says (0..1) */
function echoRatio(text, narration) {
  const w = content(text);
  if (!w.length) return 0;
  const said = new Set(content(narration));
  return w.filter((x) => said.has(x)).length / w.length;
}

const ECHO = { minWords: 6, ratio: 0.7 }; // "> 5 words" and >= 70 % of them said
const NUM = "(?:ONE|TWO|THREE|FOUR|FIVE|SIX|SEVEN|EIGHT|NINE|TEN|ELEVEN|TWELVE|[0-9]{1,2}|I{1,3}|IV|VI{0,3}|IX|X)";
const STRUCTURE_RE = new RegExp(`^(?:(?:STATION|ACT|CHAPTER|PART|STEP|STAGE|SECTION|EPISODE)\\s+${NUM}\\b.*|STATION)$`, "i");

/** findings for one scene: [{code, scene, text, ratio?}] */
function sceneTextFindings(scene, captions) {
  if (!scene || typeof scene !== "object" || scene.chapterInterstitial) return [];
  const out = [];
  const narr = narrationOf(scene, captions);
  for (const { text, key } of onScreenOf(scene)) {
    if (STRUCTURE_RE.test(text.trim())) out.push({ code: "STRUCTURE_LEAK", scene: scene.id, text, message: `${scene.id}: "${text}" puts the narration's structure on screen (only a chapterInterstitial names a part)` });
    if (key === "label" || key === "lensLabel" || key === "word") continue; // name plates / tags are short; echo is for headlines
    const n = words(text).length;
    if (n >= ECHO.minWords && narr) {
      const r = echoRatio(text, narr);
      if (r >= ECHO.ratio) out.push({ code: "VO_ECHO", scene: scene.id, text, ratio: Number(r.toFixed(2)), message: `${scene.id}: "${text.slice(0, 70)}" repeats the narration (${Math.round(r * 100)}% of its words are being said) — 2–5 words the image does not say, or no headline` });
    }
  }
  return out;
}

/**
 * name plates of told figures: how many scenes show a full (not receded / not hidden) plate for a person who was
 * on screen in one of the previous `gap` scenes. -> { shown, repeated, share }
 */
function namePlateRepeats(config, gap = 8) {
  const scenes = Array.isArray(config && config.scenes) ? config.scenes : [];
  const lastSeen = new Map();
  let shown = 0, repeated = 0;
  scenes.forEach((s, i) => {
    const items = (s && s.told && Array.isArray(s.told.items)) ? s.told.items : [];
    for (const it of items) {
      if (!it || it.kind !== "figure" || !it.label) continue;
      const who = String(it.id || it.label).split("~")[0]; // "patrick-bateman~21" is the same person
      const plate = it.plate !== "none" && it.plate !== false;
      if (plate) { shown++; if (lastSeen.has(who) && i - lastSeen.get(who) <= gap && !it.forceLabel) repeated++; }
      lastSeen.set(who, i);
    }
  });
  return { shown, repeated, share: shown ? repeated / shown : 0 };
}

/** the whole config: { findings, echo, structure, plates } */
function textHygieneOf(config) {
  const scenes = Array.isArray(config && config.scenes) ? config.scenes : [];
  const caps = Array.isArray(config && config.captions) ? config.captions : [];
  const findings = scenes.flatMap((s) => sceneTextFindings(s, caps));
  const headlines = scenes.reduce((n, s) => n + onScreenOf(s).filter((t) => words(t.text).length >= ECHO.minWords && !["label", "lensLabel", "word"].includes(t.key)).length, 0);
  const echo = findings.filter((f) => f.code === "VO_ECHO").length;
  // short headlines (3–5 words) that are ENTIRELY the narration's words: not a finding (the rule is > 5 words), but the
  // audit reports the share — american-psycho's told titles were mostly this ("THESE DAILY GROOMING ROUTINES")
  let shortOf = 0, shortEcho = 0;
  for (const s of scenes) { const narr = narrationOf(s, caps); for (const t of onScreenOf(s)) { const n = words(t.text).length; if (n >= 3 && n < ECHO.minWords && !["label", "lensLabel", "word"].includes(t.key)) { shortOf++; if (narr && echoRatio(t.text, narr) >= 0.99) shortEcho++; } } }
  return {
    findings,
    echo: { count: echo, of: headlines, share: headlines ? echo / headlines : 0, short: { count: shortEcho, of: shortOf, share: shortOf ? shortEcho / shortOf : 0 } },
    structure: findings.filter((f) => f.code === "STRUCTURE_LEAK").length,
    plates: namePlateRepeats(config),
  };
}

module.exports = { ECHO, STRUCTURE_RE, onScreenOf, narrationOf, echoRatio, sceneTextFindings, namePlateRepeats, textHygieneOf };
