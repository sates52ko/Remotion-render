/**
 * phone-legibility.js — authored sizes that are too small to read on a PHONE (2026-12-05, operator: "cep telefonunda
 * izlersen bazı resimler ve yazılar ufak kalıyor, okunmuyor").
 *
 * A 1920 px frame is ~390 px wide on an upright phone (× 0.2). Measured on foundation's devices at that width
 * (audit/mobile-legibility): cutoutStage props authored 110–130 px wide and a person 280 px tall were stamps; the
 * engine's type floor (src/engines/antidote/legibility.ts) fixes the TEXT, but a picture's size is the author's decision
 * (invariant 1: an authored decision reaches the screen unchanged), so it comes back to the author as a report line.
 * Report only — nothing is resized, no gate, no bar.
 */
"use strict";

const PHONE_MIN = { actorHeight: 400, propWidth: 260, steps: 4, panels: 4 };

/** one beat / scene → [{ where, msg }] */
function phoneFindings(beat) {
  const out = [];
  if (!beat || typeof beat !== "object") return out;
  const cs = beat.cutoutStage;
  if (cs) {
    for (const a of cs.actors || []) {
      if (a && Number.isFinite(a.height) && a.height < PHONE_MIN.actorHeight) out.push({ where: `cutoutStage.actors.${a.id || "?"}`, msg: `a person ${a.height} px tall is a stamp on a phone — height ≥ ${PHONE_MIN.actorHeight}` });
    }
    for (const p of cs.props || []) {
      const w = Number.isFinite(p && p.width) ? p.width : null;
      if (w != null && w < PHONE_MIN.propWidth) out.push({ where: `cutoutStage.props.${(p && (p.id || p.label)) || "?"}`, msg: `an object ${w} px wide cannot be read on a phone — width ≥ ${PHONE_MIN.propWidth}` });
    }
  }
  const mc = beat.mechanismChain;
  if (mc && Array.isArray(mc.steps) && mc.steps.length > PHONE_MIN.steps) out.push({ where: "mechanismChain.steps", msg: `${mc.steps.length} steps shrink each picture — at most ${PHONE_MIN.steps} (split the chain over two beats)` });
  const cs2 = beat.comicStrip;
  if (cs2 && Array.isArray(cs2.panels) && cs2.panels.length > PHONE_MIN.panels) out.push({ where: "comicStrip.panels", msg: `${cs2.panels.length} panels — at most ${PHONE_MIN.panels}` });
  return out;
}

/** beats → [{ beat, where, msg }] */
function phoneReport(beats) {
  const out = [];
  (beats || []).forEach((b, idx) => { for (const f of phoneFindings(b)) out.push({ beat: b && b.i != null ? b.i : idx, ...f }); });
  return out;
}

module.exports = { PHONE_MIN, phoneFindings, phoneReport };
