/**
 * explain-assets.js — Phase 6C follow-up (2026-12-02): the merge FILLS what explains-lint finds missing, as drafts.
 *
 * explains-lint (report) says which explain beats draw no HOW. Nobody produced the missing parts, so EXPLAINS stayed
 * where the author left it. This module, called by storyboard.js merge and build-10x-prompts.js:
 *
 *   1. draftAssetPrompt(beat, ref)   — a Flux prompt for a picture an explain device REFERENCES but no assetRequest
 *      declares (mechanismChain.steps[].image, diagram.image, beforeAfterWipe.before/after.image, comicStrip
 *      panels[].image, chapterInterstitial.image): drafted from the device's own words + the beat's claim, so the
 *      reference is generated instead of reported as missing.
 *   2. continuityOf(prompt, beat, bible) — the Character / Place Bible lock (prompt-level continuity; hosted Kontext
 *      rejects our reference images, AGENT_LOG 2026-12-02): every prompt that names a story-bible place / cast member
 *      / signature object gets the SAME fixed descriptor ("<name>: <look>") and the world's era, deterministically,
 *      so the same place looks like itself across the film. People only on books that are not minorHarm.
 *   3. draftMechanismSpec(beat)      — {cause, mechanism[], effect} drafted from the device (or the narration's causal
 *      connective) for an explain beat that has none.
 *   4. explainWorklist(beats, ctx)   — per explain beat that is not explain-ready: the lint problems, the drafted
 *      spec, and the pictures to add (path + drafted prompt). Written by merge to storyboard/explains-worklist.md.
 *
 * Authorship (CLAUDE.md invariant 1): nothing here changes a beat. Drafts go to prompts.10x.json (for a picture the
 * author already referenced) or to the worklist (for the author to accept). Report only; no bar changed.
 */
"use strict";

const EL = require("./explains-lint");

const clip = (s, n) => { const t = String(s || "").replace(/\s+/g, " ").trim(); return t.length <= n ? t : t.slice(0, n).replace(/\s+\S*$/, "") ; };
const imgOf = (x) => (x == null ? null : typeof x === "string" ? x : typeof x.path === "string" ? x.path : null);
const claimOf = (beat) => clip((beat.storyboard && (beat.storyboard.claim || beat.storyboard.concrete)) || beat.narration || "", 140);

/** every explain-device picture slot of a beat: [{ ref|null, device, where, subject }] */
function explainSlots(beat) {
  const out = [];
  const add = (ref, device, where, subject) => out.push({ ref: imgOf(ref), device, where, subject: clip(subject, 120) });
  const mc = beat.mechanismChain;
  if (mc && Array.isArray(mc.steps)) mc.steps.forEach((s, i) => add(s.image, "mechanismChain", `steps[${i}]`, [s.label, s.detail].filter(Boolean).join(": ")));
  if (beat.diagram && typeof beat.diagram === "object") {
    const d = beat.diagram;
    const parts = [d.title, ...(d.labels || [])].filter(Boolean).join(", ");
    add(d.image, "diagram", "image", parts);
  }
  const bw = beat.beforeAfterWipe;
  if (bw) for (const side of ["before", "after"]) if (bw[side]) add(bw[side].image, "beforeAfterWipe", side, `${side}: ${[bw[side].label, bw[side].headline].filter(Boolean).join(" — ")}`);
  const cs = beat.comicStrip;
  if (cs && Array.isArray(cs.panels)) cs.panels.forEach((p, i) => add(p.image, "comicStrip", `panels[${i}]`, [p.title, p.caption].filter(Boolean).join(": ")));
  if (beat.chapterInterstitial) add(beat.chapterInterstitial.image, "chapterInterstitial", "image", [beat.chapterInterstitial.title, beat.chapterInterstitial.subtitle].filter(Boolean).join(" — "));
  return out;
}

const FRAMING = {
  mechanismChain: "one clear step of a process, a single concrete moment that shows",
  diagram: "a single explanatory editorial picture that shows how",
  beforeAfterWipe: "the same place or object shown in its",
  comicStrip: "one panel of a short sequence, a single concrete deed:",
  chapterInterstitial: "an establishing view of the world of",
};
/** a Flux prompt for one explain slot (drafted; the author can rewrite it in an assetRequest) */
function draftAssetPrompt(beat, slot) {
  const lead = FRAMING[slot.device] || "an editorial picture of";
  const ctx = claimOf(beat);
  const subject = slot.subject || ctx;
  const tail = ctx && ctx !== subject ? `, in the moment where ${ctx.replace(/[.!?]+$/, "")}` : "";
  return clip(`${lead} ${subject}${tail}, the moving part in sharp focus, uncluttered composition, no text, no letters`, 360);
}

// ── Character / Place Bible lock ──────────────────────────────────────────────────────────────────────────────
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const named = (text, n) => !!n && n.length > 2 && new RegExp(`\\b${esc(n.toLowerCase())}\\b`).test(text);
/** the bible entities a prompt (or its beat) names -> [{ kind, key, name, look }] (stable order: place, cast, object) */
// first-name keys that are not names (2026-12-04 foundation: "the King of Anacreon" put its look on ~200 of 228 prompts)
const NAME_STOP = new Set(["the", "a", "an", "of", "and", "mr", "mrs", "ms", "miss", "dr", "sir", "lady", "lord", "king", "queen", "prince", "princess", "emperor", "envoy", "father", "mother", "old", "young", "captain", "general", "master"]);
function bibleRefs(prompt, beat, bible, { minorHarm = false } = {}) {
  if (!bible || typeof bible !== "object") return [];
  const text = String(prompt || "").toLowerCase();
  const refs = [];
  for (const [key, p] of Object.entries(bible.places || {})) {
    if (!p || !p.look) continue;
    const hit = (beat && beat.place === key) || named(text, key.replace(/[-_]/g, " ")) || named(text, p.name);
    if (hit) refs.push({ kind: "place", key, name: p.name || key.replace(/[-_]/g, " "), look: clip(p.look, 90) });
  }
  if (!minorHarm) {
    for (const [key, c] of Object.entries(bible.cast || {})) {
      if (!c || !c.look) continue;
      const first = String(c.name || "").split(/\s+/).find((w) => !NAME_STOP.has(w.toLowerCase().replace(/[^a-z]/g, ""))) || "";
      if (named(text, key) || named(text, c.name) || named(text, first)) refs.push({ kind: "cast", key, name: c.name || key, look: clip(c.look, 90) });
    }
  }
  for (const o of bible.signatureObjects || []) {
    if (!o || !o.key || !o.look) continue;
    if (named(text, o.key) || named(text, o.name)) refs.push({ kind: "object", key: o.key, name: o.name || o.key, look: clip(o.look, 90) });
  }
  return refs;
}
/** the fixed continuity tail for a prompt: same entity -> same words, every time. "" when nothing applies */
function continuityOf(prompt, beat, bible, opts = {}) {
  // A CUTOUT is one isolated subject on flat white: its prompt also carries the artLock and a 149-char cutout tail inside
  // Flux's 800 chars (foundation: 18/34 cutouts blew the cap), and a place or an era has no place on a white sheet. So a
  // cutout keeps at most ONE named cast / object look (<= 110 chars) and no `world:` / place words.
  const isCutout = opts.isCutout === true;
  let refs = bibleRefs(prompt, beat, bible, opts).filter((r) => !String(prompt).toLowerCase().includes(r.look.toLowerCase().slice(0, 40)));
  if (isCutout) refs = refs.filter((r) => r.kind !== "place").slice(0, 1).map((r) => ({ ...r, look: clip(r.look, 110) }));
  const era = !isCutout && bible && bible.world && bible.world.era ? clip(bible.world.era, 70) : "";
  const parts = refs.slice(0, 3).map((r) => `${r.name}: ${r.look}`);
  if (era && !String(prompt).toLowerCase().includes(era.toLowerCase().slice(0, 30))) parts.push(`world: ${era}`);
  return { tail: parts.length ? `; continuity — ${parts.join("; ")}` : "", refs: refs.slice(0, 3).map((r) => `${r.kind}:${r.key}`) };
}

// ── mechanismSpec draft ─────────────────────────────────────────────────────────────────────────────────────
const CAUSAL = /\b(because|so that|which (?:leads|led) to|leads to|led to|causes?|caused|results? in|resulted in|so|therefore|until|which means)\b/i;
/** {cause, mechanism[], effect} from the device (steps / panels / labels), else from the narration; null if nothing */
function draftMechanismSpec(beat) {
  const seq = beat.mechanismChain && Array.isArray(beat.mechanismChain.steps) ? beat.mechanismChain.steps.map((s) => s.label)
    : beat.comicStrip && Array.isArray(beat.comicStrip.panels) ? beat.comicStrip.panels.map((p) => p.title)
      : beat.diagram && Array.isArray(beat.diagram.labels) && beat.diagram.labels.length >= 3 ? beat.diagram.labels : null;
  if (seq && seq.filter(Boolean).length >= 3) {
    const s = seq.filter(Boolean).map((x) => clip(x, 60));
    return { cause: s[0], mechanism: s.slice(1, -1).slice(0, 5), effect: s[s.length - 1], from: "device" };
  }
  const n = String(beat.narration || "");
  const m = n.match(CAUSAL);
  if (m) {
    const [a, b] = [n.slice(0, m.index), n.slice(m.index + m[0].length)].map((x) => clip(x.replace(/^[\s,;:]+|[\s,;:.!?]+$/g, ""), 70));
    if (a && b) {
      const effectFirst = /^because$/i.test(m[0]);
      return { cause: effectFirst ? b : a, mechanism: [clip(m[0].toLowerCase(), 20) + " (name the moving part)"], effect: effectFirst ? a : b, from: "narration" };
    }
  }
  return null;
}

// ── worklist ────────────────────────────────────────────────────────────────────────────────────────────────
/** per explain beat that is not explain-ready: problems + drafted spec + pictures to add */
function explainWorklist(beats, { slug = "book", bible = null, minorHarm = false } = {}) {
  const items = [];
  let explain = 0, ready = 0;
  (beats || []).forEach((beat, idx) => {
    if (!beat || typeof beat !== "object") return;
    const row = EL.lintScene(beat, idx);
    if (!row) return;
    explain++;
    if (row.ready) { ready++; return; }
    const id = beat.i != null ? beat.i : beat.id != null ? beat.id : idx;
    const spec = beat.shotIntent && beat.shotIntent.mechanismSpec ? null : draftMechanismSpec(beat);
    const pictures = explainSlots(beat).filter((s) => !s.ref).map((s, k) => {
      const prompt = draftAssetPrompt(beat, s);
      const c = continuityOf(prompt, beat, bible, { minorHarm });
      return { device: s.device, where: s.where, path: `scenes/${slug}/b${id}-${s.device}-${k + 1}.png`, prompt: prompt + c.tail };
    });
    items.push({ beat: id, job: row.job, problems: row.problems, ...(spec ? { draftSpec: spec } : {}), pictures });
  });
  // P1-5: the narration explains, the stage only shows a place / person — the author may restage it (never automatic)
  const opportunities = [];
  (beats || []).forEach((beat, idx) => {
    const o = beat && typeof beat === "object" ? EL.causalOpportunity(beat) : null;
    if (o) opportunities.push({ beat: beat.i != null ? beat.i : beat.id != null ? beat.id : idx, staged: beat.cutoutStage ? "cutoutStage" : beat.annotatedScene ? "annotatedScene" : beat.type || "beat", ...o, narration: String(beat.narration || "").slice(0, 160) });
  });
  return { explainBeats: explain, ready, share: explain ? Math.round((ready / explain) * 1000) / 1000 : null, items, opportunities };
}

function worklistMd(w, slug) {
  const L = [`# Explain beats — author worklist (${slug})`, "", `Explain-ready: **${w.ready}/${w.explainBeats}**${w.share != null ? ` (${Math.round(w.share * 100)} %)` : ""}. Report only — written by \`storyboard.js merge\`;`,
    "accept a draft by copying it into the beat (`shotIntent.mechanismSpec`, the device's `image` + an `assetRequests` entry), then merge again.", ""];
  for (const it of w.items) {
    L.push(`## beat ${it.beat} · ${it.job}`);
    for (const p of it.problems) L.push(`- ${p}`);
    if (it.draftSpec) L.push(`- draft mechanismSpec (${it.draftSpec.from}): \`${JSON.stringify({ cause: it.draftSpec.cause, mechanism: it.draftSpec.mechanism, effect: it.draftSpec.effect })}\``);
    for (const pic of it.pictures) L.push(`- picture for \`${pic.device}.${pic.where}\` → \`${pic.path}\`: ${pic.prompt}`);
    L.push("");
  }
  if ((w.opportunities || []).length) {
    L.push(`## The narration explains, the stage shows a place (${w.opportunities.length})`, "",
      "Foundation's blind test: cutoutStage beats 0/10 EXPLAINS, beforeAfterWipe 5/5. Each beat below SAYS why or how something changed;",
      "restage it if the picture can show that change (your call — the merge never restages):", "");
    for (const o of w.opportunities) L.push(`- beat ${o.beat} · ${o.staged} · "${o.cue}" (${o.kind}) → ${o.suggest} — "${o.narration}"`);
    L.push("");
  }
  return L.join("\n");
}

module.exports = { explainSlots, draftAssetPrompt, bibleRefs, continuityOf, draftMechanismSpec, explainWorklist, worklistMd };
