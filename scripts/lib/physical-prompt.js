"use strict";
/**
 * physical-prompt.js - Melies Law 5 for Flux prompts: name the PHYSICAL CAUSE of a picture, never its mood (Step 2C).
 *
 * A prompt that says "cinematic, filmic, atmospheric, 8k, moody low-key lighting" tells Flux nothing it can obey: every
 * channel's pictures converge on the same stock look (YPP: repetitive content). A prompt that says WHERE the camera stands,
 * WHICH lamp is the key and on WHICH side, how the subject separates from its ground and how the edges are drawn gives a
 * picture with a cause - and the same cause on the next shot of the same place, so cut-ins and reverses match.
 *
 *   [stand / distance & framing] of [subject / blocking], [motivated key: source + side + hardness],
 *   [figure-ground tonal separation], [clean / dirty edges], [palette pigment lock], [NO_TEXT]
 *
 * Pure functions (plan-vox.js builds its prompts with them; scripts/test-melies-prompt-grammar.js pins them), plus the
 * rules text both rules.md blocks carry (cinema-rules.js for Antidote, vox-cinema.js for Vox) and the shape check for the
 * additive story-bible fields (places[].light / .stand, world.colorContract, heroMoments[].shots).
 */

/** vague mood filler: never in a prompt we write, banned in what authors write (the rules say so) */
const BANNED_FILLER = ["cinematic lighting", "dramatic atmosphere", "lonely", "patterned", "8k", "masterpiece", "pops"];
/** the filler the planner itself used to add (a prompt it assembles must not contain any of it) */
const BUZZ_RE = /\b(cinematic(?:\s+lighting)?|filmic|atmospheric|dramatic\s+atmosphere|8k|masterpiece|moody(?:\s+low-key\s+lighting)?|low-key\s+lighting)\b/gi;

const BUZZ_TEST = new RegExp(BUZZ_RE.source, "i"); // (the g-flag one keeps state; this one only tests)
const NO_TEXT = "no text, no words, no letters, no writing, no typography, no labels, no captions, no titles";

/** the physical key a colour contract's `baseLight` names (BookVisualDNA cinematography.colorContract.baseLight) */
const KEY_FOR = {
  lowKey: "one hard key from camera-left, the far side of the face and room falling to shadow",
  softDaylight: "soft window light from camera-left, open shadows, gentle fall-off",
  warmPractical: "a warm practical lamp in frame as the key, camera-right, low fall-off",
  coolOverhead: "a cool overhead panel as the key, hard top-down shadows under brows and objects",
  hardSide: "a hard side key from camera-left at ninety degrees, one-sided shadow",
  neonPractical: "a coloured neon practical in frame as the key, camera-right, saturated spill",
  motivated: "one motivated key from camera-left, soft fall-off",
};
/** with no contract: the key follows the genre (the old mood words, said as a lamp) */
const GENRE_KEY = (genre) => (["thriller", "mystery", "horror"].includes(genre) ? KEY_FOR.lowKey : genre === "romance" ? KEY_FOR.warmPractical : KEY_FOR.softDaylight);
const GENRE_PALETTE = (genre) => (["thriller", "mystery", "horror"].includes(genre) ? "desaturated cool tones" : genre === "romance" ? "warm earthy muted tones" : "muted natural tones");

/** an author's subject, minus any mood buzzword (the planner never forwards another word of filler) */
function scrub(text) {
  return String(text || "").replace(BUZZ_RE, " ").replace(/\s{2,}/g, " ").replace(/\s+([.,;:])/g, "$1").replace(/^[\s,;:]+/, "").trim();
}

/**
 * ctx = { genre, slugPalette?, dna?, era?, contract? }  (contract = world.colorContract of the bible: { basePalette, contrastStrand? })
 * -> { key, palette, era }
 */
function resolveLook(ctx = {}) {
  const dna = ctx.dna || null;
  const cc = dna && dna.cinematography && dna.cinematography.colorContract ? dna.cinematography.colorContract : null;
  const key = (cc && KEY_FOR[cc.baseLight]) || GENRE_KEY(ctx.genre);
  const contract = ctx.contract && typeof ctx.contract === "object" ? ctx.contract : null;
  const palette = (contract && typeof contract.basePalette === "string" && contract.basePalette.trim())
    || ctx.slugPalette
    || (dna && typeof dna.paletteWords === "string" && dna.paletteWords)
    || GENRE_PALETTE(ctx.genre);
  const era = ctx.era && typeof ctx.era === "string" && ctx.era.trim() ? ctx.era.trim() : "";
  return { key, palette, era };
}

/** a beat's image: card (a place / scene) or cutout (one isolated subject) */
function imagePrompt(subject, style, ctx = {}) {
  const L = resolveLook(ctx);
  const s = scrub(subject);
  if (style === "cutout") {
    return `full-figure view, eye level, the subject centered with generous margin on a plain seamless studio sheet, of ${s}, ${L.key}, `
      + `strong tonal separation between subject and sheet, crisp clean outer edge, ${L.palette}${L.era ? `, period details of ${L.era}` : ""}, ${NO_TEXT}, no watermark`;
  }
  return `eye-level medium shot of ${s}, ${L.key}, `
    + `the subject separated from its background by a clear tonal step (light against dark, or the reverse), clean sharp edges on the subject over a softly out-of-focus ground, `
    + `${L.palette}${L.era ? `, period details of ${L.era}` : ""}, ${NO_TEXT}, no watermark`;
}

/**
 * a book's place: an empty establishing view. `placeObj` = a plain look string (legacy) or { look, light?, stand? } from the
 * story bible: `light` = a physical source / side / hour ("cold north window light from camera-left at dawn"), `stand` = the
 * camera's distance and framing ("wide eye-level 35mm"). Absent = the genre's key and a wide eye-level view, as before.
 */
function placePrompt(look, placeObj, ctx = {}) {
  const o = placeObj && typeof placeObj === "object" ? placeObj : {};
  const text = String(look || o.look || "").trim();
  const L = resolveLook(ctx);
  const stand = typeof o.stand === "string" && o.stand.trim() ? o.stand.trim() : "wide eye-level establishing view";
  const light = typeof o.light === "string" && o.light.trim() ? o.light.trim() : L.key;
  return `${stand} of an empty place: ${scrub(text)}. No people, no figures, nobody. ${light}. Wide composition, calm open middle third, details at the edges, `
    + `a clear tonal step between the walls and the floor, clean edges on the architecture, ${L.palette}${L.era ? `, period details of ${L.era}` : ""}, painterly matte, `
    + `no text, no words, no letters, no signs with writing, no watermark`;
}

// ── the additive story-bible fields ───────────────────────────────────────────────────────────────────────────────────
const SHOT_ROLES = ["establishing", "detail", "insert", "reaction", "payoff", "reverse"];
/** shape problems of the optional physical fields (a bible that omits them has none) -> string[] */
function bibleProblems(b) {
  const out = [];
  if (!b || typeof b !== "object") return out;
  for (const [id, p] of Object.entries(b.places || {})) {
    if (!p || typeof p !== "object") continue;
    for (const f of ["light", "stand"]) if (p[f] != null && (typeof p[f] !== "string" || p[f].trim().length < 6)) out.push(`places.${id}.${f} must be a physical phrase (a string of at least 6 characters)${f === "light" ? ' - e.g. "cold north window light from camera-left at dawn"' : ' - e.g. "wide eye-level 35mm"'}`);
    for (const f of ["light", "stand"]) if (typeof p[f] === "string" && BUZZ_TEST.test(p[f])) out.push(`places.${id}.${f} "${p[f]}" is a mood word, not a cause - name the source, side and hardness`);
  }
  const cc = b.world && b.world.colorContract;
  if (cc != null) {
    if (typeof cc !== "object" || Array.isArray(cc)) out.push("world.colorContract must be { basePalette, contrastStrand? }");
    else {
      if (typeof cc.basePalette !== "string" || cc.basePalette.trim().length < 6) out.push("world.colorContract.basePalette must be a string naming the film's colours (pigments, not mood)");
      if (cc.contrastStrand != null && (typeof cc.contrastStrand !== "string" || !cc.contrastStrand.trim())) out.push("world.colorContract.contrastStrand must be a string (the colour a rival / flashback / act threshold turns to)");
    }
  }
  (Array.isArray(b.heroMoments) ? b.heroMoments : []).forEach((h, i) => {
    if (!h || h.shots == null) return;
    if (!Array.isArray(h.shots) || h.shots.length < 2 || h.shots.length > 3) out.push(`heroMoments[${i}].shots must list 2-3 shots (establishing -> detail/insert -> reaction/payoff)`);
    else h.shots.forEach((s, k) => {
      const role = s && (typeof s === "string" ? s.split(/[:\s-]/)[0] : s.role);
      if (!s || (typeof s === "string" ? s.trim().length < 6 : !(typeof s.desc === "string" && s.desc.trim()) )) out.push(`heroMoments[${i}].shots[${k}] needs a description of the shot`);
      else if (typeof s === "object" && s.role != null && !SHOT_ROLES.includes(role)) out.push(`heroMoments[${i}].shots[${k}].role "${role}" - one of ${SHOT_ROLES.join(" | ")}`);
    });
  });
  return out;
}

// ── the rules text (both engines) ────────────────────────────────────────────────────────────────────────────────────
/** the Flux cutout subject budget: 800 - artLock - 2 - the 149-char cutout tail (generate-assets.py CUTOUT_TAIL) */
const CUTOUT_TAIL_CHARS = 149;
const cutoutBudget = (artLockLen = 220) => 800 - artLockLen - 2 - CUTOUT_TAIL_CHARS;

/** the compact physical prompt rules both rules.md blocks carry (lines, without a heading) */
function physicalRulesLines() {
  return [
    "**Physical prompts (Melies law 5: say the CAUSE of the picture, never its mood).** Every Flux prompt fills five slots:",
    "`Stand/Distance -> Framing/Glass -> Motivated Key (source + side + hardness) -> Blocking & Figure-Ground (squint separation) -> Clean/Dirty Edges`",
    "- *Stand/Distance*: where the camera is and how far (\"wide eye-level 35mm\", \"close, chest height\"). *Framing/Glass*: what is in the frame and the lens.",
    "- *Motivated Key*: the lamp or window the light comes FROM, its side, its hardness (\"cold north window light from camera-left, hard\").",
    "- *Blocking & Figure-Ground*: who stands where, and the tonal step that separates the subject from the ground at a squint (light on dark, or the reverse).",
    "- *Clean/Dirty Edges*: a clean edge reads as a thing, a dirty one (smoke, grime, motion) as a place - say which.",
    "- **Banned filler** (it carries no cause and makes every film look alike): \"cinematic lighting\", \"dramatic atmosphere\", \"lonely\", \"patterned\", \"8k\", \"masterpiece\", \"pops\" - and \"cinematic\", \"filmic\", \"atmospheric\", \"moody\".",
    "- **No readable text in a Flux picture**: never prompt a word, a sign, a label, a speech balloon or a caption - all text is drawn by the engine (DOM / SVG), and Flux spells badly.",
    "- **One key side per place.** A cut-in, an insert and a reverse of the same place keep the SAME key side and source (the 180-degree axis: the camera stays on one side of the action;",
    "  a reverse flips the framing, never the lamp) and match height and size - or the cut reads as a different room.",
    `- **Cutout budget (Flux's 800 characters):** the prompt carries the book's artLock and a ${CUTOUT_TAIL_CHARS}-character isolation tail, so a cutout subject is at most`,
    `  \`maxSubjectChars = 800 - artLock.length - 2 - ${CUTOUT_TAIL_CHARS}\` (about ${cutoutBudget(220)} with a 220-character artLock). Name one subject, its key, its tonal separation; leave the place out.`,
    "- The story bible may carry `places[id].light` / `.stand`, `world.colorContract` and `heroMoments[].shots`; the planner uses them - write them as causes, not moods.",
  ];
}

module.exports = {
  BANNED_FILLER, BUZZ_RE, NO_TEXT, KEY_FOR, GENRE_KEY, GENRE_PALETTE, SHOT_ROLES, CUTOUT_TAIL_CHARS,
  scrub, resolveLook, imagePrompt, placePrompt, bibleProblems, cutoutBudget, physicalRulesLines,
};
