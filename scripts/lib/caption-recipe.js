/**
 * caption-recipe.js — Phase 6B (2026-12-02): allocate a book's six-axis caption recipe (the engine side is
 * src/engines/antidote/components/captionRecipe.ts; test-antidote-phase6b-captions.js keeps the two axis tables equal).
 *
 * face × size × block × align × mark × edge. A recipe a book's fonts cannot draw (an italic face on a family without an
 * italic cut) is never offered. Allocation: among valid recipes, those differing on >= MIN_AXES axes from every book in
 * the recent WINDOW are kept; of those the one farthest from the channel (largest minimum axis distance) wins; the
 * book's seed breaks ties. Pure, deterministic.
 */
"use strict";

const AXES = {
  face: ["bodyRoman", "bodyItalic", "displayRoman", "displayItalic", "displayCaps", "bodyCaps"],
  size: [38, 41, 44, 46],
  block: ["shadow", "box", "strip", "rule", "gradient", "label", "tape"],
  align: ["center", "left", "lowerThird"],
  mark: ["color", "underline", "highlight", "weight", "outline", "dimRest"],
  edge: ["none", "leftBar", "topRule", "bottomRule", "cornerTicks", "accentDot"],
};
const AXIS_IDS = Object.keys(AXES);
/** families with a drawn italic (mirror of dnaFonts.ts FONT_CAPS[f].italic != null) */
const ITALIC_FAMILIES = ["Cormorant Garamond", "Work Sans", "EB Garamond", "Lora", "Fraunces", "DM Serif Display", "Crimson Pro", "Josefin Sans", "Inter", "IBM Plex Mono", "Libre Baskerville"];
const MIN_AXES = 3;
const WINDOW = 24;
/** candidates examined after the first one that clears the window (deterministic bound) */
const LOOK_AFTER_PASS = 1500;

function seedOf(s) { let h = 2166136261; for (const ch of String(s)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return ((h >>> 0) % 100000) / 100000; }
const famOf = (css) => { const m = String(css || "").match(/^\s*["']?([^"',]+)["']?/); return m ? m[1].trim() : ""; };

/** can these fonts draw this face? */
function faceOk(face, fonts = {}) {
  if (face === "bodyItalic") return ITALIC_FAMILIES.includes(famOf(fonts.body));
  if (face === "displayItalic") return ITALIC_FAMILIES.includes(famOf(fonts.display));
  return true;
}
/** every recipe the fonts can draw */
function allRecipes(fonts = {}) {
  const out = [];
  for (const face of AXES.face) { if (!faceOk(face, fonts)) continue;
    for (const size of AXES.size) for (const block of AXES.block) for (const align of AXES.align) for (const mark of AXES.mark) for (const edge of AXES.edge) out.push({ face, size, block, align, mark, edge }); }
  return out;
}
/** how many axes two recipes differ on (0..6) */
function recipeDistance(a, b) { let d = 0; for (const k of AXIS_IDS) if (!a || !b || a[k] !== b[k]) d++; return d; }
const keyOf = (r) => AXIS_IDS.map((k) => r[k]).join(".");

/**
 * films: [{slug, captionRecipe}] oldest first (visual-dna orderedFilms order). -> { recipe, windowMin, nearest, meetsTarget }
 * Bounded: the candidate list is walked in seed order and stops at the first recipe that is MIN_AXES+ from the window
 * and as far as possible from the channel (6 = differs on every axis).
 */
function allocateCaptionRecipe({ slug, fonts = {}, films = [] }) {
  const recs = films.map((f) => f && f.captionRecipe).filter(Boolean);
  const win = recs.slice(-WINDOW);
  const cands = allRecipes(fonts);
  const seed = seedOf(`${slug}:caption`);
  const start = Math.floor(seed * cands.length);
  let best = null, looked = 0;
  for (let i = 0; i < cands.length; i++) {
    const c = cands[(start + i * 7919) % cands.length]; // a stride prime to the count walks every recipe once, seed-ordered
    let winMin = 6; for (const r of win) { const d = recipeDistance(c, r); if (d < winMin) winMin = d; if (d < MIN_AXES) break; }
    if (win.length && winMin < MIN_AXES) { if (!best || (!best.ok && winMin > best.winMin)) best = { c, winMin, allMin: winMin, ok: false }; continue; }
    let allMin = 6; for (const r of recs) { const d = recipeDistance(c, r); if (d < allMin) allMin = d; if (best && best.ok && allMin <= best.allMin) break; }
    if (!best || !best.ok || allMin > best.allMin) best = { c, winMin: win.length ? winMin : null, allMin, ok: true };
    if (best.ok && best.allMin >= 6) break;
    if (best.ok && ++looked > LOOK_AFTER_PASS) break; // bounded: the channel grows, "farthest" saturates long before 18k
  }
  let nearest = { slug: null, axes: null };
  for (const f of films) if (f && f.captionRecipe) { const d = recipeDistance(best.c, f.captionRecipe); if (nearest.axes === null || d < nearest.axes) nearest = { slug: f.slug, axes: d }; }
  return { recipe: { ...best.c }, windowMin: win.length ? best.winMin : null, nearest, meetsTarget: best.ok };
}

module.exports = { AXES, AXIS_IDS, ITALIC_FAMILIES, MIN_AXES, WINDOW, faceOk, allRecipes, recipeDistance, keyOf, allocateCaptionRecipe };
