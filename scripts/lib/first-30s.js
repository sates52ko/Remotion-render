/**
 * first-30s.js — Phase 6D (2026-12-02): what does a viewer HEAR in the first 30 seconds? (report, never a block)
 *
 * The retention curves (retention-diagnose.js) lose most viewers before 0:30, and the YPP reviewer's sample starts at
 * 0:00: a narration that opens with show banter ("Welcome back to the deep dive", "So today we're looking at…",
 * "Right. Exactly.") is the channel's repeated template in the one place everybody hears. This lint reads the first
 * 30 s of the captions and reports:
 *   - banter: show-host openers, meta talk about the episode, affirmation tokens (right / exactly / yeah / absolutely);
 *   - the HOOK: the first second at which the narration names something of the book (a proper name that is not the
 *     show's furniture, a number, or a word of the book's title) — target <= 10 s;
 *   - a verdict: OK, or REVIEW with the reasons. Nothing refuses a recording (the operator decides: re-record or keep).
 */
"use strict";

const WINDOW_S = 30;
const HOOK_TARGET_S = 10;
const BANTER = [
  /\bwelcome (back )?(to|everyone|everybody)\b/, /\bdeep dive\b/, /\b(today|in this episode) (we'?re|we are|we will|we'?ll)\b/, /\bso,? today\b/,
  /\bour (show|episode|podcast)\b/, /\b(let'?s|we'?re going to) (get started|dive in|jump in|unpack)\b/, /\bunpack\b/, /\bstack of (sources|notes|articles)\b/,
  /\byou'?ve (sent|shared|given) us\b/, /\bthanks? for (joining|tuning)\b/, /\b(hey|hi|hello) (everyone|everybody|there)\b/, /\bbuckle up\b/,
];
const AFFIRM = /\b(right|exactly|yeah|absolutely|totally|mm-?hmm|precisely|okay|ok)\b/g;
const FURNITURE = new Set(["So", "And", "But", "Right", "Exactly", "Yeah", "Okay", "Well", "Now", "I", "We", "You", "It", "That", "This", "Absolutely", "Today", "Welcome", "Hi", "Hey", "The", "A", "What", "And", "Oh", "Yes", "No", "Totally", "English", "American", "British", "French", "German", "Latin", "God", "Christmas", "Monday"]);

/**
 * cues: [{ t, end?, text }] (seconds). book: { title?, author?, names?: string[] } -> report
 */
function lintFirst30(cues, book = {}) {
  const first = (cues || []).filter((c) => c && c.t < WINDOW_S);
  const text = first.map((c) => c.text).join(" ");
  const low = text.toLowerCase();
  const banter = BANTER.filter((re) => re.test(low)).map((re) => (low.match(re) || [""])[0]);
  const affirm = (low.match(AFFIRM) || []).length;
  const words = low.split(/\s+/).filter(Boolean).length;
  const titleWords = String(book.title || "").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 3 && !["the", "and", "with", "from"].includes(w));
  const names = (book.names || []).map((n) => String(n).toLowerCase()).filter(Boolean);
  const authorLast = String(book.author || "").trim().split(/\s+/).pop().toLowerCase();
  let hookAt = null, hookBy = null;
  for (const c of first) {
    const raw = c.text, l = raw.toLowerCase();
    const proper = (raw.match(/(?<![.!?]\s)(?<!^)\b[A-Z][a-z]{2,}\b/g) || []).filter((w) => !FURNITURE.has(w));
    const why = names.find((n) => l.includes(n)) || titleWords.find((w) => new RegExp(`\\b${w}\\b`).test(l)) || (/\b\d[\d,.]*\b/.test(raw) ? (raw.match(/\b\d[\d,.]*\b/) || [""])[0] : null) || proper[0] || null;
    if (why && why !== authorLast) { hookAt = c.t; hookBy = why; break; }
  }
  const reasons = [];
  if (banter.length) reasons.push(`show banter in the first ${WINDOW_S} s: ${banter.map((b) => `"${b}"`).join(", ")}`);
  if (words && affirm / words > 0.04) reasons.push(`${affirm} affirmation tokens in ${words} words (${Math.round((affirm / words) * 100)} %)`);
  if (hookAt === null) reasons.push(`nothing of the book is named in the first ${WINDOW_S} s`);
  else if (hookAt > HOOK_TARGET_S) reasons.push(`the book is first named at ${hookAt.toFixed(1)} s (target <= ${HOOK_TARGET_S} s)`);
  return { window: WINDOW_S, words, banter, affirm, hookAt, hookBy, status: reasons.length ? "REVIEW" : "OK", reasons };
}

/** VTT text -> cues [{ t, end, text }] (word-timing tags and rolling auto-caption duplicates removed) */
function cuesFromVtt(vttText) {
  const sec = (s) => { const p = s.split(":").map(Number); return p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p[0] * 60 + p[1]; };
  const cues = [];
  for (const block of String(vttText || "").replace(/^\uFEFF/, "").split(/\r?\n\r?\n/)) {
    const m = block.match(/(\d{1,2}:\d{2}(?::\d{2})?[.,]\d{3})\s*-->\s*(\d{1,2}:\d{2}(?::\d{2})?[.,]\d{3})[^\n]*\n([\s\S]*)/);
    if (!m) continue;
    const lines = m[3].split(/\r?\n/).map((l) => l.replace(/<[^>]+>/g, "").trim()).filter(Boolean);
    const last = lines[lines.length - 1];
    if (last && (!cues.length || cues[cues.length - 1].text !== last)) cues.push({ t: sec(m[1].replace(",", ".")), end: sec(m[2].replace(",", ".")), text: last });
  }
  return cues;
}

module.exports = { WINDOW_S, HOOK_TARGET_S, BANTER, lintFirst30, cuesFromVtt };
