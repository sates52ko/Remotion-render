/**
 * captionRecipe.ts — Phase 6B (2026-12-02): a book's own subtitle hand, as SIX independent axes instead of six fixed
 * styles. face x size x block x align x mark x edge = 6 x 4 x 7 x 3 x 6 x 6 = 18 144 recipes (> 500 after the italic
 * faces a family cannot draw are removed). scripts/lib/caption-recipe.js allocates one per book, away from the recent
 * window; this module turns a recipe + the book palette into the styles CaptionLayer draws.
 *
 * Invariants (tested, scripts/test-antidote-phase6b-captions.js):
 *  - the block's top edge never rises above y 832 (CAPTION_TOP_MIN) — even at three lines: the size shrinks to fit
 *    and the block is clipped at three lines (a caption on the picture would put the narration's words into the blind
 *    mute test's frame);
 *  - every text colour is WCAG-adaptive: >= 7:1 against the block it sits on (a picture under a shadow-only caption is
 *    assumed dark: that style carries a dark halo), the spoken-word mark >= 4.5:1 (colour) or >= 3:1 (a rule / outline).
 * Pure (no React): esbuild-testable.
 */
import { capsOf, weightFor } from "./dnaFonts";

export const CAPTION_AXES = {
  face: ["bodyRoman", "bodyItalic", "displayRoman", "displayItalic", "displayCaps", "bodyCaps"],
  size: [38, 41, 44, 46],
  block: ["shadow", "box", "strip", "rule", "gradient", "label", "tape"],
  align: ["center", "left", "lowerThird"],
  mark: ["color", "underline", "highlight", "weight", "outline", "dimRest"],
  edge: ["none", "leftBar", "topRule", "bottomRule", "cornerTicks", "accentDot"],
} as const;
export type CaptionRecipe = { face: string; size: number; block: string; align: string; mark: string; edge: string };
export const CAPTION_TOP_MIN = 832;
export const CAPTION_LINE_HEIGHT = 1.22;
export const CAPTION_MAX_LINES = 3;
const FRAME_H = 1080;

// ── colour (WCAG 2.x relative luminance) ──────────────────────────────────────────────────────────────────────────────
const rgb = (h0: string): [number, number, number] => {
  let h = String(h0 || "#000").replace("#", "").slice(0, 6);
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  const n = parseInt(h.padEnd(6, "0"), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const hexOf = (c: number[]) => `#${c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("").toUpperCase()}`;
export const luminance = (h: string) => {
  const [r, g, b] = rgb(h).map((v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrastOf = (a: string, b: string) => { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const mix = (a: string, b: string, t: number) => { const A = rgb(a), B = rgb(b); return hexOf(A.map((v, i) => v + (B[i] - v) * t)); };
/** alpha-composite fg (alpha 0..1) over bg */
const over = (fg: string, alpha: number, bg: string) => mix(bg, fg, alpha);
/** the colour itself if it reaches `min` on bg; else moved toward white or black (whichever side the ground is not) */
export function ensureContrast(fg: string, bg: string, min: number): string {
  if (contrastOf(fg, bg) >= min) return hexOf(rgb(fg));
  const toward = luminance(bg) < 0.18 ? "#FFFFFF" : "#000000";
  for (let t = 0.08; t <= 1.0001; t += 0.08) { const c = mix(fg, toward, t); if (contrastOf(c, bg) >= min) return c; }
  return toward;
}
/** of the candidates, the one with the most contrast on bg */
const bestOn = (bg: string, ...c: string[]) => c.reduce((b, x) => (contrastOf(x, bg) > contrastOf(b, bg) ? x : b), c[0]);

export type RecipePalette = { bg: string; bgAlt: string; surface: string; surfaceBorder: string; ink: string; muted: string; accent: string };
const LIGHT_INK = "#F7F3EA", DARK_INK = "#121212", HALO = "#141414";

/** geometry of a recipe's block (px): bottom offset, vertical padding, borders + edge rules, max width */
export function recipeGeometry(r: CaptionRecipe) {
  const pads: Record<string, number[]> = { shadow: [0, 0], box: [12, 12], strip: [14, 14], rule: [12, 6], gradient: [20, 10], label: [10, 10], tape: [12, 12] };
  const pad = pads[r.block] || [0, 0];
  const border = r.block === "label" ? 6 : r.block === "rule" ? 3 : 0;
  const edgeV = r.edge === "topRule" || r.edge === "bottomRule" ? 12 : 0;
  const bottom = r.block === "strip" ? 22 : 30;
  const maxWidth = r.align === "lowerThird" ? 1100 : r.align === "left" ? 1400 : 1560;
  return { bottom, padTop: pad[0], padBottom: pad[1], border, edgeV, maxWidth };
}
/** the y of the block's top edge at `lines` lines of `size` px */
export function blockTop(r: CaptionRecipe, lines: number, size = r.size): number {
  const g = recipeGeometry(r);
  return FRAME_H - g.bottom - (lines * size * CAPTION_LINE_HEIGHT + g.padTop + g.padBottom + g.border + g.edgeV);
}
/** the size a caption of `chars` characters is set at: the recipe's size, smaller only when it would need > 3 lines */
export function fitSize(r: CaptionRecipe, chars: number): number {
  const g = recipeGeometry(r);
  const k = r.face.endsWith("Caps") ? 0.62 : 0.52; // mean advance / em
  const usable = g.maxWidth - 2 * (r.block === "shadow" || r.block === "gradient" ? 0 : 28);
  let s = r.size;
  while (s > 28 && Math.ceil((chars * s * k) / usable) > CAPTION_MAX_LINES) s -= 1;
  return s;
}

/** the full style set for a recipe on a palette (fonts = the DNA's display / body CSS values) */
export function resolveRecipe(r: CaptionRecipe, pal: RecipePalette, fonts: { display: string; body: string }, light: boolean) {
  const display = r.face.startsWith("display");
  const font = display ? fonts.display : fonts.body;
  const caps = capsOf(font);
  const italic = r.face.endsWith("Italic") && !!caps.italic; // never a faked oblique
  const upper = r.face.endsWith("Caps");
  const weight = weightFor(font, upper ? 700 : 600, italic);
  // the colour the words actually sit on
  const blockBg = r.block === "box" || r.block === "label" ? pal.surface
    : r.block === "strip" ? (light ? pal.bgAlt : mix(pal.bg, "#000000", 0.35))
    : r.block === "tape" ? pal.ink
    : r.block === "gradient" ? over("#000000", 0.74, pal.bg)
    : HALO; // shadow / rule over the picture: the dark halo is the ground
  const text = ensureContrast(bestOn(blockBg, pal.ink, LIGHT_INK, DARK_INK, pal.bg), blockBg, 7);
  const accentOn = (min: number) => ensureContrast(pal.accent, blockBg, min);
  const box: Record<string, string | number> = {};
  if (r.block === "box") Object.assign(box, { background: `${pal.surface}F0`, padding: "12px 28px", borderRadius: 4 });
  if (r.block === "strip") Object.assign(box, { background: blockBg, padding: "14px 48px" });
  if (r.block === "rule") Object.assign(box, { borderTop: `3px solid ${accentOn(3)}`, padding: "12px 8px 6px" });
  if (r.block === "gradient") Object.assign(box, { padding: "20px 40px 10px" });
  if (r.block === "label") Object.assign(box, { background: pal.surface, border: `3px solid ${accentOn(3)}`, padding: "10px 26px", borderRadius: 6, boxShadow: "0 8px 0 rgba(0,0,0,0.35)" });
  if (r.block === "tape") Object.assign(box, { background: pal.ink, padding: "12px 32px", transform: "rotate(-0.6deg)", boxShadow: `10px 10px 0 ${pal.accent}55` });
  const haloed = r.block === "shadow" || r.block === "rule";
  const shadow = haloed ? `0 0 3px ${HALO}, 0 2px 6px ${HALO}F2, 0 0 22px ${HALO}CC` : r.block === "gradient" ? "0 2px 6px rgba(0,0,0,0.8)" : "none";
  // the spoken word
  const markOn: Record<string, string | number> =
    r.mark === "color" ? { color: accentOn(4.5) }
    : r.mark === "underline" ? { boxShadow: `inset 0 -4px 0 ${accentOn(3)}` }
    : r.mark === "highlight" ? { background: `${pal.accent}40`, borderRadius: 3 }
    : r.mark === "weight" ? { fontWeight: weightFor(font, 800, italic) }
    : r.mark === "outline" ? { outline: `2px solid ${accentOn(3)}`, outlineOffset: 2, borderRadius: 3 }
    : {}; // dimRest: the spoken word is plain; the others recede
  const markOff: Record<string, string | number> = r.mark === "dimRest" ? { opacity: 0.7 } : {};
  const edgeColor = accentOn(3);
  const g = recipeGeometry(r);
  const markContrast = r.mark === "color" ? contrastOf(accentOn(4.5), blockBg)
    : r.mark === "highlight" ? contrastOf(text, over(pal.accent, 0.25, blockBg))
    : r.mark === "dimRest" ? contrastOf(over(text, 0.7, blockBg), blockBg)
    : r.mark === "weight" ? contrastOf(text, blockBg)
    : contrastOf(edgeColor, blockBg);
  return { font, italic, upper, weight, text, blockBg, box, shadow, markOn, markOff, edgeColor, geometry: g, contrast: { text: contrastOf(text, blockBg), mark: markContrast } };
}

/** a recipe a renderer can trust (unknown axis values → the first value of that axis) */
export function normalizeRecipe(x: Partial<CaptionRecipe> | null | undefined): CaptionRecipe | null {
  if (!x || typeof x !== "object") return null;
  const pick = (axis: readonly (string | number)[], v: unknown) => (axis.includes(v as string | number) ? v : axis[0]);
  return {
    face: pick(CAPTION_AXES.face, x.face) as string, size: pick(CAPTION_AXES.size, x.size) as number, block: pick(CAPTION_AXES.block, x.block) as string,
    align: pick(CAPTION_AXES.align, x.align) as string, mark: pick(CAPTION_AXES.mark, x.mark) as string, edge: pick(CAPTION_AXES.edge, x.edge) as string,
  };
}
