/**
 * build-10x-prompts.js — Auto-builds `books/<slug>/prompts.10x.json` from
 * merged `assetRequests` across storyboard chunks.
 *
 * Budgets (Operator Decisions #1 & #2, 2026-11-27):
 *  - Standard (`minorHarm: false`): default 80, duration-scaled (~2/min) up to cap 90.
 *  - `minorHarm: true` (Seçenek 2A): strictly 0% human/child/harm/violence/captivity/photoreal
 *    Flux; up to max 25 symbolic, human-free, child-free atmospheric place/object editorial
 *    illustrations matching the book's non-photoreal `artLock`, ONLY on full-stage 10x devices
 *    (`hookPoster`, `annotatedScene`, `editorialSpread`, `evidenceBoard`, `upClose`) or the
 *    book's thumbnail hero — NEVER over Everyman characters (Single-World Law).
 */
const fs = require("fs");
const path = require("path");

// historical (superseded 2026-12-01 — no cap for non-minorHarm books); kept exported for old callers / tests
const DEFAULT_FLUX_BUDGET = 80;
const MAX_FLUX_BUDGET = 90;
const MINOR_HARM_MAX_FLUX = 25;

const MINOR_HARM_ALLOWED_DEVICES = new Set([
  "hookPoster",
  "annotatedScene",
  "editorialSpread",
  "evidenceBoard",
  "upClose",
]);

const FORBIDDEN_HUMAN_RE = /\b(child|children|child-?sized|kid|kids|teen|teenager|teenaged|preteen|adolescent|juvenile|underage|girl|girls|boy|boys|minor|minors|infant|baby|babies|toddler|youth|orphan|daughter|son|sister|brother|mom|dad|mama|papa|husband|wife|student|schoolgirl|schoolboy|schoolchildren|schoolkid|schoolbag|playground|swing\s+set|crib|cradle|nursery|doll|dollhouse|teddy|small\s+shoes|little\s+shoes|human|humans|person|persons|people|man|men|woman|women|lady|guy|guys|figure|figures|character|characters|actor|actors|portrait|portraits|headshot|selfie|face|faces|eye|eyes|hand|hands|body|bodies|silhouette|silhouettes|crowd|mother|father|parent|parents|teacher|doctor|nurse|policeman|cop|stranger|predator|abductor|kidnapper|abuser|captor|killer|murderer|stalker|victim|detective|officer|suspect|couple|family|pedestrian|bystander|protagonist|narrator|hero|villain|someone|somebody)\b/i;

const FORBIDDEN_HARM_RE = /\b(abuse|abused|abduct|abducted|abduction|kidnap|kidnapped|kidnapping|captive|captivity|cage|dungeon|chains?|shackles?|handcuffs?|blood|bloody|bleed|bleeding|gore|wound|bruise|bruised|scarred|injury|dead|corpse|coffin|grave|murder|kill|killing|assault|violence|violent|beaten|beating|strangle|choke|stab|weapon|gun|pistol|rifle|bullet|knife|blade|dagger|rope|noose|tied\s+up|bound|bedroom|bed|mattress|nude|naked|undress|intimate|sexual|molest|rape|traffick\w*|trauma|torture|suicide|self-?harm|overdose|hanging|scream|screaming|crying|terrified|hostage|prisoner)\b/i;

const FORBIDDEN_PHOTOREAL_RE = /\b(photoreal|photorealistic|photograph|photographic|photo|hyperrealistic|ultra-?realistic|dslr|85mm|50mm|35mm\s+lens|raw\s+photo|bokeh\s+portrait|candid\s+photo|live-?action|film\s+still)\b/i;

/**
 * The Flux call budget of a book. OPERATOR 2026-12-01: "Flux bütçende sınır yok" — a non-minorHarm book has NO cap
 * (Infinity; the old 80..90 is gone): as many images as an original film needs. An explicit maxCalls (an operator's
 * --image-max-calls) is honoured as given. minorHarm books keep their SAFETY cap (symbolic places / objects only, 25):
 * that is a child-safety posture, not a budget. `durationMin` is kept for callers; it no longer scales anything.
 */
function computeFluxBudget({ durationMin = 40, minorHarm = false, maxCalls = null } = {}) {
  void durationMin;
  if (minorHarm) {
    const req = maxCalls != null && Number.isFinite(Number(maxCalls)) ? Number(maxCalls) : MINOR_HARM_MAX_FLUX;
    return Math.max(1, Math.min(MINOR_HARM_MAX_FLUX, Math.round(req)));
  }
  if (maxCalls != null && Number.isFinite(Number(maxCalls)) && Number(maxCalls) > 0) return Math.round(Number(maxCalls));
  return Infinity;
}

/**
 * Deterministic fail-closed prompt guard for `minorHarm: true` books.
 * Rejects ANY human/child/person/face/harm/violence/captivity/photoreal token
 * and any cutout/poses2x2 mode. Runs on the raw prompt before any negative suffix.
 */
function validateMinorHarmSafePrompt(prompt, req = {}) {
  const reasons = [];
  const raw = String(prompt || "").trim();
  if (!raw) reasons.push("empty prompt");
  if (req && (req.mode === "cutout" || req.mode === "poses2x2" || req.cutout === true || req.grid)) {
    reasons.push(`forbidden mode "${req.mode || (req.cutout ? "cutout" : "grid")}" on minorHarm book`);
  }
  const humanHit = raw.match(FORBIDDEN_HUMAN_RE);
  if (humanHit) reasons.push(`forbidden human/child token "${humanHit[0]}"`);
  const harmHit = raw.match(FORBIDDEN_HARM_RE);
  if (harmHit) reasons.push(`forbidden harm/captivity/bed token "${harmHit[0]}"`);
  const photoHit = raw.match(FORBIDDEN_PHOTOREAL_RE);
  if (photoHit) reasons.push(`forbidden photoreal token "${photoHit[0]}"`);
  return { ok: reasons.length === 0, reasons };
}

/**
 * Split an art lock into { clauses, palette }: the trailing "... color palette" phrase (BookVisualDNA, it holds commas:
 * "deep teal, pale amber and ivory color palette") stays ONE unit; the rest is comma clauses, clause 0 = the medium.
 */
function splitArtLock(raw) {
  const s = String(raw || "").trim();
  const m = s.match(/,\s*([^,]+,\s*[^,]+?\s+and\s+[^,]+?\s+colou?r palette)\s*$/i) || s.match(/,\s*([^,]+?\s+colou?r palette)\s*$/i);
  const palette = m ? m[1].trim() : "";
  const body = m ? s.slice(0, m.index) : s;
  return { clauses: body.split(",").map((c) => c.trim()).filter(Boolean), palette };
}

/**
 * Phase 6A (P0): the concise Flux style lock. It used to keep ONLY the text before the first comma — the medium's name —
 * so the medium's texture clauses AND the BookVisualDNA palette words never reached Flux (every book's images came back
 * in Flux's own colours). Now: the medium clause and the trailing "... color palette" phrase are ALWAYS kept; the middle
 * texture clauses are added in order while the lock stays within maxLen.
 */
function fitArtLock(raw, maxLen = 220) {
  const { clauses, palette } = splitArtLock(raw);
  if (!clauses.length) return palette;
  const join = (cs) => [...cs, ...(palette ? [palette] : [])].join(", ");
  const keep = [clauses[0]];
  for (const c of clauses.slice(1)) if (join([...keep, c]).length <= maxLen) keep.push(c);
  let out = join(keep);
  if (out.length > maxLen && keep[0].length > 140) out = join([keep[0].slice(0, 140).trim()]);
  return out;
}

// generate-assets.py PROMPT_LIMIT and CUTOUT_TAIL (", isolated single subject … no cast shadow", 149 chars)
const FLUX_PROMPT_LIMIT = 800;
const CUTOUT_TAIL_LEN = 149;

function conciseArtLock(artLock, { minorHarm = false, maxLen = 220 } = {}) {
  const raw = String(artLock || "").trim();
  const base = raw ? fitArtLock(raw, maxLen) : "editorial gouache and fine-line ink architectural illustration";
  if (minorHarm) {
    const safeBase = validateMinorHarmSafePrompt(base, { mode: "scene" }).ok
      ? base
      : "editorial gouache and fine-line ink architectural illustration";
    return `${safeBase}, non-photoreal editorial gouache and ink, uninhabited atmospheric place or still-life object`;
  }
  return base;
}

function collectReferencedImages(beats) {
  const refs = new Set();
  for (const b of beats || []) {
    if (!b || typeof b !== "object") continue;
    const add = (p) => { if (typeof p === "string" && p.trim()) refs.add(p.trim()); };
    add(b.bgImage?.path);
    add(b.annotatedScene?.image);
    add(b.editorialSpread?.image);
    add(b.upClose?.image);
    add(b.evidenceBoard?.image);
    add(b.realAnchor?.image);
    add(b.cohortGrid?.insetImage?.path);
    add(b.hookPoster?.beforeImage);
    add(b.hookPoster?.afterImage);
    add(b.cutoutStage?.backdrop?.image);
    for (const a of b.cutoutStage?.actors ?? []) {
      add(a.image);
      // every pose picture of an actor (a { image } or a plain path) — a missing pose frame blanked the actor mid-beat
      for (const po of Array.isArray(a.poses) ? a.poses : Object.values(a.poses || {})) add(po && typeof po === "object" ? po.image : po);
    }
    for (const p of b.cutoutStage?.props ?? []) add(p.image);
    add(b.beforeAfterWipe?.before?.image);
    add(b.beforeAfterWipe?.after?.image);
    for (const c of b.comparisonGrid?.columns ?? []) add(c.image);
    for (const pn of b.comicStrip?.panels ?? []) add(pn.image);
    for (const nd of b.visualEquation?.nodes ?? []) add(nd.image);
    // Phase 6C: explain-device pictures (a string or {path})
    const ip = (x) => (x && typeof x === "object" ? x.path : x);
    for (const st of b.mechanismChain?.steps ?? []) add(ip(st.image));
    if (b.diagram && typeof b.diagram === "object") add(ip(b.diagram.image));
    add(b.chapterInterstitial?.image);
  }
  return [...refs];
}

function beatAllowedForMinorHarmFlux(beat, req) {
  if (req && (req.mode === "cutout" || req.mode === "poses2x2" || req.cutout === true || req.grid)) return false;
  if (req && (req.target === "thumbnail" || req.id === "thumbnail-hero")) return true;
  if (!beat || typeof beat !== "object") return false;
  // Single-World Law: NEVER place Everyman characters or told stages over Flux.
  if (beat.told) return false;
  if (Array.isArray(beat.cast) && beat.cast.length > 0) return false;
  if (Array.isArray(beat.characters) && beat.characters.length > 0) return false;
  if (Array.isArray(beat.who) && beat.who.length > 0) return false;
  if (Array.isArray(beat.actors) && beat.actors.length > 0) return false;
  for (const dk of MINOR_HARM_ALLOWED_DEVICES) {
    if (beat[dk] != null) return true;
  }
  return false;
}

// ── merge-time asset advisories (2026-11-30, american-psycho audit): WARNINGS ONLY, never a block ─────────────
// Text-prone subjects: Flux klein-4b draws pseudo-letters on cards / signs / screens (3 business-card regenerations on
// american-psycho). The engine prints crisp real text: stage the words as an own drawing or a told word over a blank surface.
const TEXT_PRONE_RE = /\b(business cards?|cards?|signs?|signage|signboards?|newspapers?|headlines?|menus?|labels?|posters?|book covers?|letters?|notes?|screens?)\b/i;
// a negated "no legible text" inside the subject still names text and primes Flux toward lettering (generate-assets.py
// adds its own no-text suffix to new records)
const NEGATED_TEXT_RE = /\bno\s+(legible\s+|readable\s+)?(text|letters|lettering|writing|words|typography)\b/i;
// what the NARRATION says was done (not the vox-image-recovery TRIGGERS: those were built for Flux refusals)
const VIOLENT_ACT_RE = /\b(shoots?|shooting|shot|fires|fired|firing|opens fire|kills?|killed|killing|murders?|murdered|murdering|stabs?|stabbed|stabbing|strangles?|strangled|strangling|beats|beating|beaten|bludgeon\w*|slaughter\w*|massacre\w*)\b/i;
// on-screen words that name the act
const ACT_NAMED_RE = /\b(shoot\w*|shot|fires?|fired|firing|opens? fire|gun\w*|kill\w*|murder\w*|stab\w*|strangl\w*|beat(s|en|ing)|bludgeon\w*|slaughter\w*|massacre\w*|spree|attack\w*|violen\w*|dead|death|body|bodies|victims?)\b/i;
// a Flux picture of a place with nobody in it / only what was left behind
const EMPTY_PLACE_RE = /\b(empty|deserted|abandoned|vacant|unoccupied|uninhabited|no one|nobody|no people|no figures?|unpeopled|left behind|aftermath)\b/i;
const ON_SCREEN_KEYS = new Set(["text", "label", "title", "caption", "headline", "callout", "banner", "subtitle", "kicker", "tag", "word", "quote", "line"]);
const OFF_SCREEN_KEYS = new Set(["narration", "storyboard", "assetRequests", "shotIntent", "explainedBy", "noVisual", "concept", "image", "path", "prompt"]);

function textProneWarning(prompt) {
  const raw = String(prompt || "");
  const hit = raw.match(TEXT_PRONE_RE);
  const neg = raw.match(NEGATED_TEXT_RE);
  if (!hit && !neg) return null;
  const parts = [];
  if (hit) parts.push(`text-prone subject "${hit[0]}": Flux draws pseudo-letters on it; keep the Flux surface blank and put the words on screen as an own drawing or a told word / title (the engine renders real text)`);
  if (neg) parts.push(`strip "${neg[0]}" from the subject: naming text primes Flux toward lettering (the generator adds its own no-text suffix)`);
  return parts.join("; ");
}

function fluxTriggerWarning(prompt) {
  let trig = [];
  try { trig = require("./vox-image-recovery").triggersIn(prompt); } catch { return null; }
  if (!trig.length) return null;
  return `Flux pre-flight: refusal trigger word(s) ${trig.map((t) => `"${t}"`).join(", ")} (vox-image-recovery TRIGGERS, may be a false positive); if refused, show the aftermath, the object or the place instead of the act`;
}

/** Pre-flight warnings for one prompts.10x.json scene / assetRequest (never blocks). */
function promptPreflight(req) {
  const out = [];
  const t = textProneWarning(req && req.prompt);
  if (t) out.push(t);
  const f = fluxTriggerWarning(req && req.prompt);
  if (f) out.push(f);
  return out;
}

/** Every on-screen string an authored beat carries (callout, told titles / words / labels, device labels and banners). */
function onScreenStrings(beat) {
  const out = [];
  const walk = (v, key, depth) => {
    if (depth > 8 || v == null) return;
    if (typeof v === "string") { if (ON_SCREEN_KEYS.has(key)) out.push(v); return; }
    if (Array.isArray(v)) { for (const x of v) walk(x, key, depth + 1); return; }
    if (typeof v === "object") for (const [k, x] of Object.entries(v)) { if (!OFF_SCREEN_KEYS.has(k) && !k.startsWith("_")) walk(x, k, depth + 1); }
  };
  walk(beat, "", 0);
  return out;
}

/**
 * A violence beat that shows an EMPTY PLACE from Flux and names the act nowhere on screen reads as the place only
 * (american-psycho run3 scene-184 / scene-187 WRONG: "Empty office ... shooting spree not shown"). Warning only.
 */
function violenceEmptyPlaceWarning(beat, promptByPath = new Map()) {
  if (!beat || typeof beat !== "object") return null;
  const narr = String(beat.narration ?? beat._narration ?? beat.text ?? "");
  const verb = narr.match(VIOLENT_ACT_RE);
  if (!verb) return null;
  const empty = [];
  for (const p of collectReferencedImages([beat])) {
    const pr = promptByPath.get(p);
    if (pr && EMPTY_PLACE_RE.test(pr.prompt) && !empty.includes(pr.id)) empty.push(pr.id);
  }
  for (const r of beat.assetRequests || []) {
    if (r && r.id && r.prompt && EMPTY_PLACE_RE.test(r.prompt) && !empty.includes(String(r.id).trim())) empty.push(String(r.id).trim());
  }
  if (!empty.length) return null;
  if (onScreenStrings(beat).some((t) => ACT_NAMED_RE.test(t))) return null;
  return `violence beat ${beat.i ?? beat.id ?? "?"}: the narration says "${verb[0]}" but its Flux image ${empty.map((x) => `"${x}"`).join(", ")} is an empty place and nothing on screen names the act; a muted viewer reads only the place (american-psycho run3 184/187 WRONG). Name the act in a told title / word on the verb's word and put the aftermath object in focus (an own drawing, blind-checked); never draw the deed.`;
}

// Phase 4 Single-World Cinema (2026-11-30): a violent adult book (engineProfile.violence "central" / "some") on the cinema
// rules (cinema >= 4) never asks Flux for the deed: a prompt naming blood, a weapon, a wound or a body is REJECTED (named,
// re-author it as aftermath / object / place / face), and every prompt carries the implied-tension tail. Older books:
// unchanged (no tail, no rejection — their cached images keep their prompt hash).
const GORE_RE = /\b(blood\w*|bloody|gore|gory|corpses?|dead bod(y|ies)|bod(y|ies) (on|in|of)|wounds?|wounded|stab\w*|slash\w*|severed|decapitat\w*|dismember\w*|guns?|pistols?|revolvers?|rifles?|shotguns?|firearms?|knife|knives|axes?|chainsaws?|nail ?guns?|weapons?|murder\w*|killing|killed|corpse)\b/i;
const IMPLIED_TAIL = ", quiet cinematic psychological tension, clean blank unlabelled surfaces, wordless editorial art";
function impliedViolence(violence, cinema) { return (violence === "central" || violence === "some") && Number(cinema) >= 4; }

function buildPrompts10x({ slug, beats, pack, minorHarm = false, maxCalls = null, durationMin = 40, publicRoot = null, violence = null, cinema = 0, bible = null } = {}) {
  const EA = require("./explain-assets");
  const IMPLIED = impliedViolence(violence, cinema);
  const isMinorHarm = Boolean(minorHarm || (pack && pack.minorHarmSafe === true));
  const budget = computeFluxBudget({ durationMin, minorHarm: isMinorHarm, maxCalls });
  const artLock = conciseArtLock(pack?.artLock, { minorHarm: isMinorHarm });
  const byId = new Map();
  const warnings = [];
  const rejected = [];
  const advisories = [];

  for (const b of beats || []) {
    for (const req of b?.assetRequests ?? []) {
      if (!req || !req.id || !req.prompt) continue;
      const id = String(req.id).trim();
      if (byId.has(id)) continue;

      if (isMinorHarm) {
        if (!beatAllowedForMinorHarmFlux(b, req)) {
          const msg = `minorHarm guard rejected "${id}" (beat ${b.i ?? b.id ?? "?"}): Flux only allowed on ${[...MINOR_HARM_ALLOWED_DEVICES].join("/")} or thumbnail-hero, never over Everyman cast`;
          rejected.push({ id, reason: msg });
          warnings.push(msg);
          continue;
        }
        const check = validateMinorHarmSafePrompt(req.prompt, req);
        if (!check.ok) {
          const msg = `minorHarm prompt guard rejected "${id}": ${check.reasons.join("; ")}`;
          rejected.push({ id, reason: msg });
          warnings.push(msg);
          continue;
        }
      }

      if (IMPLIED && GORE_RE.test(String(req.prompt))) {
        const hit = String(req.prompt).match(GORE_RE)[0];
        const msg = `implied-violence guard rejected "${id}" (beat ${b.i ?? b.id ?? "?"}): "${hit}" — this book never shows the deed; re-author as the aftermath object, the place after, or the face before (rules.md "Violence is implied")`;
        rejected.push({ id, reason: msg });
        warnings.push(msg);
        continue;
      }
      // Phase 6C (#6): the Character / Place Bible lock — a prompt naming a story-bible place / person / signature object
      // carries that entity's fixed look (same words every time); `continuity: false` on the request opts out
      const isCutout = req.cutout === true || req.mode === "cutout";
      const cont0 = req.continuity === false ? { tail: "", refs: [] } : EA.continuityOf(req.prompt, b, bible, { minorHarm: isMinorHarm, isCutout });
      // the 800-char Flux budget: subject + ". " + artLock (+ the 149-char cutout tail) must fit — the Python generator
      // refuses an over-long prompt, so catch it HERE with the id named, after trying without the continuity tail
      const limit = FLUX_PROMPT_LIMIT - artLock.length - 2 - (isCutout ? CUTOUT_TAIL_LEN : 0);
      const compose = (c) => {
        const base = String(req.prompt).trim() + c.tail;
        return IMPLIED && !base.includes(IMPLIED_TAIL.slice(2)) ? base + IMPLIED_TAIL : base;
      };
      let cont = cont0;
      let finalPrompt = compose(cont);
      if (finalPrompt.length > limit && cont.tail) { cont = { tail: "", refs: [] }; finalPrompt = compose(cont); }
      if (finalPrompt.length > limit) {
        const msg = `PROMPT_OVER_BUDGET "${id}" (beat ${b.i ?? b.id ?? "?"}): ${finalPrompt.length} chars > ${limit} (${FLUX_PROMPT_LIMIT} - artLock ${artLock.length} - 2${isCutout ? ` - cutout tail ${CUTOUT_TAIL_LEN}` : ""}); shorten the subject`;
        rejected.push({ id, code: "PROMPT_OVER_BUDGET", length: finalPrompt.length, limit, reason: msg });
        warnings.push(msg);
        continue;
      }
      byId.set(id, {
        id,
        path: req.path ? String(req.path).trim() : `scenes/${slug}/${id}.png`,
        prompt: finalPrompt,
        ...(cont.refs.length ? { continuity: cont.refs } : {}),
        ...(req.mode ? { mode: req.mode } : {}),
        ...(req.cutout != null ? { cutout: !!req.cutout } : {}),
        ...(req.grid ? { grid: req.grid } : {}),
        ...(isMinorHarm ? { minorHarmSafe: true } : {}),
      });
      for (const w of promptPreflight(req)) {
        const msg = `10x prompt "${id}" (beat ${b.i ?? b.id ?? "?"}): ${w}`;
        advisories.push({ kind: /^Flux pre-flight/.test(w) ? "flux-trigger" : "text-prone", id, beat: b.i ?? b.id ?? null, message: msg });
        warnings.push(msg);
      }
    }
  }
  // Phase 6C (#2): a picture an explain device REFERENCES (step / diagram / wipe side / comic panel / chapter bridge)
  // that no assetRequest declares and that is not on disk gets a DRAFTED prompt from the device's own words — the
  // same guards apply; the beat itself is never changed (authorship), and the record says it was drafted.
  {
    const declared = new Set([...byId.values()].map((x) => x.path));
    for (const b of beats || []) {
      if (!b || typeof b !== "object") continue;
      for (const slot of EA.explainSlots(b)) {
        const ref = slot.ref;
        if (!ref || !ref.startsWith(`scenes/${slug}/`) || declared.has(ref)) continue;
        if (publicRoot && fs.existsSync(path.join(publicRoot, ref))) continue;
        const id = path.basename(ref).replace(/\.[a-z0-9]+$/i, "");
        if (byId.has(id)) continue;
        const draft = EA.draftAssetPrompt(b, slot);
        if (isMinorHarm) {
          const ok = beatAllowedForMinorHarmFlux(b, { id }) && validateMinorHarmSafePrompt(draft, {}).ok;
          if (!ok) { const msg = `minorHarm guard: no drafted picture for "${ref}" (beat ${b.i ?? b.id ?? "?"}) — draw it as an own icon`; rejected.push({ id, reason: msg }); warnings.push(msg); continue; }
        }
        if (IMPLIED && GORE_RE.test(draft)) { const msg = `implied-violence guard: no drafted picture for "${ref}" (beat ${b.i ?? b.id ?? "?"}) — author its prompt as aftermath / object / place`; rejected.push({ id, reason: msg }); warnings.push(msg); continue; }
        const cont = EA.continuityOf(draft, b, bible, { minorHarm: isMinorHarm });
        byId.set(id, { id, path: ref, prompt: draft + cont.tail + (IMPLIED ? IMPLIED_TAIL : ""), drafted: `${slot.device}.${slot.where}`, ...(cont.refs.length ? { continuity: cont.refs } : {}), ...(isMinorHarm ? { minorHarmSafe: true } : {}) });
        declared.add(ref);
        const msg = `10x drafted prompt "${id}" for ${slot.device}.${slot.where} (beat ${b.i ?? b.id ?? "?"}) — no assetRequest declared it; rewrite it in an assetRequest to override`;
        advisories.push({ kind: "drafted", id, beat: b.i ?? b.id ?? null, message: msg });
        warnings.push(msg);
      }
    }
  }
  const promptByPath = new Map([...byId.values()].map((x) => [x.path, x]));
  for (const b of beats || []) {
    if (!b || typeof b !== "object") continue;
    const w = violenceEmptyPlaceWarning(b, promptByPath);
    if (w) { advisories.push({ kind: "violence-empty-place", beat: b.i ?? b.id ?? null, message: w }); warnings.push(w); }
  }

  const scenes = [...byId.values()];
  if (isMinorHarm && scenes.length === 0 && rejected.length === 0) {
    return {
      skipped: true,
      reason: "minorHarm/vectorRig — no symbolic place/object assetRequests declared",
      scenes: [],
      warnings: [],
      rejected: [],
      advisories: [],
      missingRefs: [],
      maxCalls: budget,
    };
  }
  if (scenes.length > budget) {
    warnings.push(`prompts.10x.json declares ${scenes.length} assets, exceeding maxCalls=${budget} by ${scenes.length - budget}`);
  }
  const declaredPaths = new Set(scenes.map((s) => s.path));
  const missingRefs = [];
  for (const ref of collectReferencedImages(beats)) {
    if (!ref.startsWith(`scenes/${slug}/`)) continue;
    if (declaredPaths.has(ref)) continue;
    if (publicRoot && fs.existsSync(path.join(publicRoot, ref))) continue;
    missingRefs.push(ref);
  }
  return {
    skipped: false,
    generatedBy: "storyboard-merge",
    slug,
    outDir: `scenes/${slug}`,
    stylePack: pack?.id || null,
    artLock,
    minorHarm: isMinorHarm,
    maxCalls: budget,
    scenes,
    warnings,
    rejected,
    advisories,
    missingRefs,
  };
}

module.exports = {
  buildPrompts10x,
  computeFluxBudget,
  validateMinorHarmSafePrompt,
  conciseArtLock,
  fitArtLock,
  splitArtLock,
  collectReferencedImages,
  FLUX_PROMPT_LIMIT,
  CUTOUT_TAIL_LEN,
  promptPreflight,
  textProneWarning,
  GORE_RE,
  IMPLIED_TAIL,
  impliedViolence,
  violenceEmptyPlaceWarning,
  onScreenStrings,
  TEXT_PRONE_RE,
  VIOLENT_ACT_RE,
  DEFAULT_FLUX_BUDGET,
  MAX_FLUX_BUDGET,
  MINOR_HARM_MAX_FLUX,
  MINOR_HARM_ALLOWED_DEVICES,
};
