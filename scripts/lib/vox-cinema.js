/**
 * vox-cinema.js — the Vox cinema modes an author can choose (2026-12-05). src/engines/vox/cinema.tsx had four full-frame
 * scenes since the 2026-11-24 pilot (the book's own photograph fills the frame, a slow camera move, a sentence set over
 * the scene) but no author could reach them: storyboard merge refused the types, plan-vox never planned them, and the
 * engine drew them only when the whole film switched to meta.artDirection (measured on the-remains-of-the-day stills
 * at phone size: under that switch the ordinary beats lost contrast). Now a cinema beat is per-beat and opt-in:
 * designs.json `type` + `image.subject` (the plate) + `cinema` props; every other beat is unchanged.
 */
"use strict";

const CINEMA_TYPES = ["cinemaPanel", "cinemaSplit", "cinemaStatement", "cinemaAnnotatedSplit"];
const CAMERAS = ["pushIn", "pullOut", "panLeft", "panRight", "static"]; // static = locked off (the tableau / hero stillness)
const MATCH_AXES = ["horizon", "table", "eyeline", "vertical"];
const words = (s) => String(s || "").trim().split(/\s+/).filter(Boolean).length;

/** an authored Vox design → ["what is missing"] (empty for a non-cinema type) */
function cinemaDesignProblems(d) {
  const out = [];
  if (!d || !CINEMA_TYPES.includes(d.type)) return out;
  const c = d.cinema && typeof d.cinema === "object" ? d.cinema : {};
  if (!(d.image && String(d.image.subject || "").trim())) out.push(`${d.type}: image.subject missing — the full-frame plate is the beat (a described photograph)`);
  if (c.camera != null && !CAMERAS.includes(c.camera)) out.push(`${d.type}: cinema.camera "${c.camera}" — ${CAMERAS.join(" | ")}`);
  if (d.type === "cinemaSplit" || d.type === "cinemaAnnotatedSplit") {
    if (!(c.right && String(c.right.subject || "").trim())) out.push(`${d.type}: cinema.right.subject missing — the second half's photograph (then / now, here / there)`);
    if (!c.leftLabel || !(c.right && c.right.label)) out.push(`${d.type}: cinema.leftLabel and cinema.right.label name the two halves (a year, a place: 1–3 words)`);
  }
  if (d.type === "cinemaStatement") {
    const n = words(c.card);
    if (!n) out.push("cinemaStatement: cinema.card missing — the sentence set over the scene");
    else if (n > 12) out.push(`cinemaStatement: cinema.card has ${n} words — at most 12 (it is read on a phone, over a photograph)`);
  }
  if (d.type === "cinemaAnnotatedSplit" && !((c.leftNotes || []).length || (c.rightNotes || []).length)) out.push("cinemaAnnotatedSplit: leftNotes / rightNotes missing — {x, y (% of that half), text} for what the viewer should look at");
  for (const side of ["leftNotes", "rightNotes"]) for (const n of c[side] || []) {
    if (!(n && Number.isFinite(n.x) && Number.isFinite(n.y) && String(n.text || "").trim())) out.push(`${d.type}: cinema.${side} entries are {x, y, text}`);
    else if (words(n.text) > 5) out.push(`${d.type}: cinema.${side} "${n.text}" — at most 5 words`);
  }
  // Melies 3A (2D craft): each is optional; a wrong shape is named
  if (c.matchAxis != null) {
    if (!MATCH_AXES.includes(c.matchAxis)) out.push(`${d.type}: cinema.matchAxis "${c.matchAxis}" — ${MATCH_AXES.join(" | ")}`);
    if (d.type !== "cinemaSplit" && d.type !== "cinemaAnnotatedSplit") out.push(`${d.type}: cinema.matchAxis is for the splits (one horizon / eyeline across the seam)`);
  }
  if (c.seamPos != null && !(Number.isFinite(c.seamPos) && c.seamPos >= 20 && c.seamPos <= 80)) out.push(`${d.type}: cinema.seamPos is a % of the frame between 20 and 80 (default 50)`);
  if (c.right && c.right.focus != null && !(Array.isArray(c.right.focus) && c.right.focus.length === 2 && c.right.focus.every((v) => Number.isFinite(v) && v >= 0 && v <= 100))) out.push(`${d.type}: cinema.right.focus is [x, y] in % of that half`);
  if (c.rackFocus != null) {
    if (typeof c.rackFocus !== "boolean") out.push(`${d.type}: cinema.rackFocus is true / false`);
    else if (c.rackFocus && !(Array.isArray(c.notes) && c.notes.length >= 1 && c.notes.length <= 3)) out.push(`${d.type}: cinema.rackFocus needs cinema.notes - 1 to 3 {x, y, text}: where the light moves to, in order`);
  }
  if (c.notes != null) for (const n of Array.isArray(c.notes) ? c.notes : [null]) {
    if (!(n && Number.isFinite(n.x) && Number.isFinite(n.y) && String(n.text || "").trim())) out.push(`${d.type}: cinema.notes entries are {x, y (% of the frame), text}`);
    else if (words(n.text) > 5) out.push(`${d.type}: cinema.notes "${n.text}" — at most 5 words`);
  }
  const cutsAll = [c.cut, ...(Array.isArray(c.cuts) ? c.cuts : [])].filter(Boolean);
  if (cutsAll.length > 2) out.push(`${d.type}: cinema.cut + cinema.cuts hold ${cutsAll.length} objects - at most 2`);
  for (const k of cutsAll) {
    if (k.depth != null && !(Number.isFinite(k.depth) && k.depth >= 1.1 && k.depth <= 2)) out.push(`${d.type}: a cut's depth is 1.1-2 (mid 1.25, near 1.85; default 1.6)`);
    if (k.silhouette != null && typeof k.silhouette !== "boolean") out.push(`${d.type}: a cut's silhouette is true / false`);
    if (k.backlight != null && !/^#[0-9a-f]{6}$/i.test(String(k.backlight))) out.push(`${d.type}: a cut's backlight is a 6-digit hex colour`);
  }
  return out;
}

/** the rules.md block for Vox authors */
function cinemaRulesBlock() {
  return `
## Cinema beats — the book's photograph fills the frame (optional, 2026-12-05)
For the moments that should feel like a film, not a card: the plate (\`image.subject\`, a described photograph, wide)
fills the whole frame with one slow camera move. Use them for the book's strongest images — 25–45% of the visual beats (prefer
\`cinemaStatement\` for beats that tell someone's story over their photograph, \`cinemaPanel\` / \`cinemaSplit\` for the dramatic turns).
- \`"type": "cinemaPanel"\` — the plate alone. \`"cinema": { "camera": "pushIn|pullOut|panLeft|panRight|static" }\` (\`static\` = locked off: the
  tableau, the hero stillness); optional
  \`"cut": { "subject": "one object, isolated", "x": 66, "y": 52 }\` (an object on its own plane, in % of the frame).
- \`"type": "cinemaSplit"\` — two photographs side by side (then / now, his room / hers):
  \`"cinema": { "leftLabel": "1922", "right": { "subject": "a described photograph", "label": "1956" } }\`.
- \`"type": "cinemaStatement"\` — one sentence (≤ 12 words, NOT the narration's words) set over the plate:
  \`"cinema": { "card": "…", "by": "optional attribution" }\`.
- \`"type": "cinemaAnnotatedSplit"\` — a split whose halves point at what to look at:
  \`"leftNotes"/"rightNotes": [{ "x": 40, "y": 30, "text": "≤ 5 words" }]\` (x, y in % of that half).
Craft options (all optional):
- **Match split** (\`cinemaSplit\`): \`"matchAxis": "horizon|table|eyeline|vertical"\`, \`"seamPos": 50\`, \`"right": { "focus": [x, y] }\` — both halves share ONE height and scale,
  the seam is a hairline, so the horizon / table edge / eyeline runs across it unbroken (shoot the two plates with the same horizon).
- **Rack focus** (\`cinemaPanel\`): \`"rackFocus": true, "notes": [{ "x": 30, "y": 40, "text": "≤ 5 words" }, …]\` (1–3, in % of the frame) — as each note appears a
  light-and-dark scrim glides to it: attention moves on the beat, nothing is blurred.
- **Shadow box** (\`cinemaPanel\`): \`"cut": { …, "depth": 1.6, "silhouette": true, "backlight": "#E8A24A" }\` — an object on its own plane (depth 1.25 mid, 1.85 near);
  \`silhouette\` draws it as a crisp dark shape against the \`backlight\`. \`"cuts": [ … ]\` adds one more object (two in all).
- An \`imagefocus\` beat may carry \`"annotations": [{ "x": 40, "y": 30, "text": "≤ 5 words", "at": 90 }]\` (1–3 spatial callouts, x / y in % of the frame).
The merge checks each one has what it needs to draw.

## Prompts — name the cause, not the mood (Melies law 5)
${require("./physical-prompt").physicalRulesLines().join("\n")}
`;
}

/**
 * textOnlyPeople({ beats:[{i, design, narration}], cast }) → [{ i, who }] (2026-12-07, north-woods retrospective)
 * Text beats with no picture whose narration NAMES a person of the story bible. North Woods: 50 text beats without a
 * picture, 19 name a cast member and 24 more say only "he / she" — 5 of the 8 weak frames of its blind mute test were
 * such beats (forest + "NATIVE", cabin + "BROTH": the words carried everything, the picture nothing). The rules ask
 * for 15-30 % text treatments; this names the ones whose line is someone's story, so the author can set it over that
 * person's photograph (cinemaStatement). Named only — a pronoun is too unsure to report. Report only.
 */
const TEXT_TYPES = new Set(["statement", "quote", "list", "question", "punchline", "reveal", "stat", "checklist", "title"]);
const NAME_STOP = new Set(["the", "mr", "mrs", "miss", "major", "captain", "doctor", "lady", "lord", "mother", "father", "sister", "brother"]);
function castTokens(cast) {
  const out = [];
  for (const c of Object.values(cast || {})) {
    const name = String((c && c.name) || "");
    for (const w of name.toLowerCase().replace(/[^a-z' ]/g, " ").split(/\s+/)) if (w.length >= 4 && !NAME_STOP.has(w)) out.push({ w, name });
  }
  return out;
}
function textOnlyPeople({ beats = [], cast = {} } = {}) {
  const toks = castTokens(cast), out = [];
  if (!toks.length) return out;
  for (const b of beats) {
    const d = b.design || {};
    if (!TEXT_TYPES.has(d.type) || (d.image && String(d.image.subject || "").trim()) || d.compare) continue;
    const t = String(b.narration || "").toLowerCase();
    const who = [...new Set(toks.filter((k) => new RegExp(`\\b${k.w}\\b`).test(t)).map((k) => k.name))];
    if (who.length) out.push({ i: b.i, who });
  }
  return out;
}
function textOnlyPeopleLine(list, total) {
  if (!list.length) return null;
  return `text over no picture: ${list.length} of ${total} beats narrate a person of the book as words alone (beats ${list.slice(0, 10).map((x) => `${x.i} ${x.who[0]}`).join(", ")}${list.length > 10 ? " …" : ""}) — a muted viewer reads the word, not whose story it is: set the line over that person's photograph (cinemaStatement, rules.md "Coverage"); keep plain text for a real question, list or quotation (report only)`;
}

module.exports = { CINEMA_TYPES, CAMERAS, cinemaDesignProblems, cinemaRulesBlock, textOnlyPeople, textOnlyPeopleLine };
