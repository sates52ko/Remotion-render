/**
 * vox-subject-lint.js — a Vox image subject that frames a body PART instead of the person (2026-12-07, north-woods
 * retrospective). Report only: the subject is the author's (invariant 1), the merge names it.
 *
 * Measured on north-woods: 9 of 224 image subjects lead with hands / gloved hands / fingers, often with "no face" or
 * "eyes out of frame" written in. Both that the blind mute test sampled read NONE ("abstract hand, no man" — beat 77;
 * "hands painting, braces not shown" — beat 110): a muted viewer cannot tell WHOSE hand or what the moment is. A face
 * turned away or in shadow keeps the person; a hand alone loses them.
 */
"use strict";

const LEAD = /^(?:(?:a|an|the|two|three|close[- ]?up(?: shot)?(?: of)?|extreme close[- ]?up(?: of)?|macro(?: shot)?(?: of)?|pairs? of)\s+)*(?:[\w'-]+(?:'s)?\s+){0,3}?(hands?|fingers?|fingertips|palms?|fists?|eyes?|feet|foot|lips|mouth)\b/i;
const PREFIX = /^(?:cinematic editorial still|photograph|photo|still)\s*:\s*/i;

/** subject → the body part it leads with, or null */
function leadingBodyPart(subject) {
  const s = String(subject || "").trim().replace(PREFIX, "");
  const m = LEAD.exec(s);
  if (!m) return null;
  // "a man rubs his eyes": a possessive before the part means the person is already in the picture
  if (/\b(his|her|their)\b/i.test(m[0].slice(0, m[0].length - m[1].length))) return null;
  return m[1].toLowerCase();
}

/** [{ i, design }] → [{ i, part, subject }] */
function bodyPartSubjects(beats = []) {
  const out = [];
  for (const b of beats) {
    const d = b && b.design;
    const subs = [d && d.image && d.image.subject, d && d.compare && d.compare.left && d.compare.left.subject, d && d.compare && d.compare.right && d.compare.right.subject].filter(Boolean);
    for (const s of subs) { const part = leadingBodyPart(s); if (part) { out.push({ i: b.i, part, subject: String(s) }); break; } }
  }
  return out;
}

function bodyPartLine(list) {
  if (!list.length) return null;
  return `body part, not the person: ${list.length} image subject(s) lead with ${[...new Set(list.map((x) => x.part))].join(" / ")} (beats ${list.slice(0, 10).map((x) => x.i).join(", ")}${list.length > 10 ? " …" : ""}) — a muted viewer cannot tell whose hand or what the moment is: frame the person in their look doing the deed (face turned away or in shadow is fine); keep a close-up only when an OBJECT is the beat (rules.md "The image test", report only)`;
}

module.exports = { leadingBodyPart, bodyPartSubjects, bodyPartLine };
