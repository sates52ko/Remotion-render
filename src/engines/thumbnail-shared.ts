/**
 * thumbnail-shared.ts — shared thumbnail layout system for Vox + Antidote.
 *
 * 6 layout variants × 2 engine styles = visual diversity without manual work.
 * The layout is picked deterministically from slug hash + book.json override.
 *
 * Brand lock (the 15% that never changes):
 *   - Grain + vignette texture
 *   - Typography pair (Arial Black + Playfair)
 *   - Channel spine (bottom-left monogram bar)
 *   - 4px ink stroke around cutout subjects
 */

import { z } from "zod";

// ── LAYOUT ENUM ──────────────────────────────────────────────────────────────
export const THUMB_LAYOUTS = [
  "cinematic-bleed",  // HIGH-CTR 16:9 full-bleed cinematic image + left scrim + giant bold typography
  "portrait-right",   // cutout right, text left (current default, improved)
  "split-face",       // subject fills left half hard-crop, hook on solid right
  "full-bleed",       // photo full-frame (graded, uncrushed), hook on the text side
  "magazine-cover",   // Vox: clean masthead band (28%) + full-width hero below
  "object-hero",      // NO face — iconic object on saturated ground
  "two-subject-vs",   // two cutouts facing each other + divider
  "text-poster",      // NO image — giant hook on torn-paper texture
  "scene-still",      // Antidote: frozen frame of the book's own scene + hook panel
  "editorial-cover-10x", // Antidote 10x: full-bleed artwork + editorial masthead band
  "split-poster-10x",    // Antidote 10x: zero-letterbox typographic + artwork split
  "cutout-hero-10x",     // Antidote 10x: book-specific rembg cutout character + editorial hook
  "diagram-hook-10x",    // Antidote 10x: frozen visual scene/diagram card + contrasting hook column
  "poster-drama-10x",    // Antidote 10x: full-bleed dramatic scene/art + polarity-inverted high-contrast scrim
] as const;

export type ThumbLayout = typeof THUMB_LAYOUTS[number];

export const thumbLayoutSchema = z.enum(THUMB_LAYOUTS as unknown as [string, ...string[]]);

// ── HIGH-CTR COLOR CONSTANTS ────────────────────────────────────────────────
export const CTR_YELLOW = "#FFE500"; // Electric Yellow — highest eye-tracking priority on YouTube dark feeds
export const CTR_RED = "#FF2E2E";    // Vibrant Fire Red
export const CTR_CYAN = "#00E5FF";   // High-voltage Cyan
export const CTR_WHITE = "#FFFFFF";  // Crisp Pure White

// ── DETERMINISTIC LAYOUT FROM SLUG ──────────────────────────────────────────
export function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967295;
}

/**
 * Pick a layout for a book. Explicit override wins; otherwise the slug hash
 * rotates through the engine's auto pool. (It used to return "cinematic-bleed"
 * unconditionally, which collapsed every thumbnail on the channel into one
 * template — white/yellow text left, image right.)
 */
export function pickLayout(slug: string, override?: string, engine: ThumbEngine = "vox"): ThumbLayout {
  if (override && THUMB_LAYOUTS.includes(override as ThumbLayout)) {
    return override as ThumbLayout;
  }
  return defaultGrammar(slug, engine).layout;
}

// ── THUMBNAIL GRAMMAR ───────────────────────────────────────────────────────
// A thumbnail is a point in a small design space. Every axis is pure CSS, so
// variety costs no LLM call and no extra Flux image. The channel-aware picker
// (scripts/lib/thumbnail-grammar.js) chooses the point farthest from the last
// few videos and writes it to youtube-meta.json → thumbnail.grammar; the hash
// default below only covers a book that never ran the picker.
export type ThumbEngine = "vox" | "antidote";
export const TEXT_POSITIONS = ["left", "right", "bottom"] as const;
export const TYPE_STYLES = ["block", "editorial", "label"] as const;
export const TREATMENTS = ["color", "duotone", "mono"] as const;
export const ACCENT_KEYS = ["red", "gold"] as const;
export type TextPos = typeof TEXT_POSITIONS[number];
export type TypeStyle = typeof TYPE_STYLES[number];
export type Treatment = typeof TREATMENTS[number];
export type AccentKey = typeof ACCENT_KEYS[number];

export type ThumbGrammar = {
  layout: ThumbLayout;
  textPos: TextPos;
  type: TypeStyle;
  treatment: Treatment;
  accent: AccentKey;
  /** Antidote scene-still: which config scene to freeze (default: auto-picked). */
  sceneId?: string;
  /** Antidote scene-still: 0 = best hero scene, 1/2 = next distinct ones (Test & Compare variants). */
  sceneRank?: number;
};
export const thumbGrammarSchema = z
  .object({
    layout: z.string(),
    textPos: z.string(),
    type: z.string(),
    treatment: z.string(),
    accent: z.string(),
    sceneId: z.string(),
    sceneRank: z.number(),
  })
  .partial();
export type ThumbGrammarInput = z.infer<typeof thumbGrammarSchema>;

/**
 * Layouts the auto picker may choose per engine. Vox: photoreal Flux hero.
 * Antidote: "scene-still" — a frozen frame of the book's OWN flat-vector world,
 * so the thumbnail promises exactly the film the viewer gets. two-subject-vs
 * (mirrors one hero) and object-hero (generic motif) stay opt-in only.
 * Keep in sync with scripts/lib/thumbnail-grammar.js.
 */
export const AUTO_LAYOUTS: Record<ThumbEngine, ThumbLayout[]> = {
  vox: ["cinematic-bleed", "split-face", "full-bleed", "portrait-right", "magazine-cover"],
  antidote: ["scene-still", "scene-still", "scene-still", "text-poster"],
};
/** Treatments that make sense per engine (flat vector is already stylised). */
export const AUTO_TREATMENTS: Record<ThumbEngine, Treatment[]> = {
  vox: ["color", "duotone", "mono"],
  antidote: ["color"],
};

function pickFrom<T>(arr: readonly T[], seed: string): T {
  return arr[Math.floor(hashStr(seed) * arr.length) % arr.length];
}

export function defaultGrammar(slug: string, engine: ThumbEngine = "vox"): ThumbGrammar {
  return {
    layout: pickFrom(AUTO_LAYOUTS[engine], `${slug}:layout`),
    textPos: pickFrom(TEXT_POSITIONS, `${slug}:pos`),
    type: pickFrom(TYPE_STYLES, `${slug}:type`),
    treatment: pickFrom(AUTO_TREATMENTS[engine], `${slug}:treat`),
    accent: pickFrom(ACCENT_KEYS, `${slug}:accent`),
  };
}

const oneOf = <T extends string>(arr: readonly T[], v: unknown): v is T =>
  typeof v === "string" && (arr as readonly string[]).includes(v);

/** Merge: authored grammar > legacy `layout` field > slug-hash default. */
export function resolveGrammar(
  slug: string,
  engine: ThumbEngine,
  grammar?: ThumbGrammarInput | null,
  legacyLayout?: string,
): ThumbGrammar {
  const base = defaultGrammar(slug, engine);
  const g = grammar ?? {};
  const layout = g.layout ?? legacyLayout;
  return {
    layout: oneOf(THUMB_LAYOUTS, layout) ? layout : base.layout,
    textPos: oneOf(TEXT_POSITIONS, g.textPos) ? g.textPos : base.textPos,
    type: oneOf(TYPE_STYLES, g.type) ? g.type : base.type,
    treatment: oneOf(TREATMENTS, g.treatment) ? g.treatment : base.treatment,
    accent: oneOf(ACCENT_KEYS, g.accent) ? g.accent : base.accent,
    sceneId: g.sceneId,
    sceneRank: typeof g.sceneRank === "number" ? g.sceneRank : 0,
  };
}

// ── CONTRAST UTILITIES ──────────────────────────────────────────────────────
function hexToRgb(hex: string): [number, number, number] {
  const m = hex.replace("#", "");
  const n = parseInt(
    m.length === 3 ? m.split("").map((c) => c + c).join("") : m,
    16,
  );
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function sRGBLuminance([r, g, b]: [number, number, number]): number {
  const f = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

/** WCAG contrast ratio between two hex colors. */
export function contrastRatio(a: string, b: string): number {
  const la = sRGBLuminance(hexToRgb(a));
  const lb = sRGBLuminance(hexToRgb(b));
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
}

/** Is this hex color perceptually "dark"? */
export function isDark(hex: string): boolean {
  return sRGBLuminance(hexToRgb(hex)) < 0.18;
}

/**
 * For thumbnail use: given a background color, return the best text color
 * from [ink, paper] that gives ≥7:1 contrast. If neither hits 7:1, pick
 * the better one and boost it (pure white or pure black).
 */
export function pickTextColor(bg: string, ink: string, paper: string): string {
  const crInk = contrastRatio(bg, ink);
  const crPaper = contrastRatio(bg, paper);
  if (crInk >= 7) return ink;
  if (crPaper >= 7) return paper;
  // neither is great — go extreme
  return isDark(bg) ? "#FFFFFF" : "#0A0A0A";
}

/** Blend a hex colour toward white (amt > 0) or black (amt < 0). */
export function shade(hex: string, amt: number): string {
  const [r, g, b] = hexToRgb(hex);
  const to = amt >= 0 ? 255 : 0;
  const a = Math.abs(amt);
  return "#" + [r, g, b].map((c) => Math.round(c + (to - c) * a).toString(16).padStart(2, "0")).join("");
}

/**
 * The book's own accent, made legible on `bg`: the preferred palette hue, else
 * the other one, else the preferred one lightened/darkened until it clears
 * `min`. Replaces the fixed CTR_YELLOW so every book keeps its own colour.
 */
export function legibleAccent(preferred: string, other: string, bg: string, min = 4.5): string {
  if (contrastRatio(preferred, bg) >= min) return preferred;
  if (contrastRatio(other, bg) >= min) return other;
  const dir = isDark(bg) ? 1 : -1;
  for (let i = 1; i <= 9; i++) {
    const c = shade(preferred, dir * i * 0.1);
    if (contrastRatio(c, bg) >= min) return c;
  }
  return isDark(bg) ? "#FFFFFF" : "#0A0A0A";
}

/**
 * First candidate that reads on `bg` (≥ minBg) AND differs visibly from the
 * body text colour (≥ minBase), so the emphasised word never melts into
 * either. Falls back to legibleAccent on the first candidate.
 */
export function emphasisColor(candidates: string[], bg: string, base: string, minBg = 3, minBase = 1.8): string {
  for (const c of candidates) {
    if (contrastRatio(c, bg) >= minBg && contrastRatio(c, base) >= minBase) return c;
  }
  return legibleAccent(candidates[0], candidates[1] ?? candidates[0], bg, minBg);
}

/**
 * Pick the strongest accent for the thumbnail ground.
 * Thumbnails need saturated backgrounds, not the muted paper.
 * Returns either the red/accent or a darkened/saturated variant.
 */
export function thumbGround(
  paper: string,
  ink: string,
  red: string,
): { bg: string; text: string } {
  // if paper is light/muted (the usual case), use ink as bg + paper as text
  const paperLum = sRGBLuminance(hexToRgb(paper));
  if (paperLum > 0.3) {
    // light paper → dark ground (ink)
    return { bg: ink, text: paper };
  }
  // dark paper (rare, e.g. project-hail-mary) → use red on paper
  return { bg: paper, text: red };
}

// ── EMPHASIS ────────────────────────────────────────────────────────────────
/**
 * Smart emphasis: highlight ONE meaningful word per hook, not every other word.
 * Priority: longest word → first noun-shaped word → last word.
 */
const STOP_WORDS = new Set([
  "the","a","an","is","was","are","were","it","its","in","on","to","of","for",
  "and","but","or","not","no","so","up","by","at","if","he","she","we","they",
  "his","her","our","my","me","him","us","you","your","do","did","has","had",
  "how","what","who","why","when","this","that","with","from","into","just",
  "than","then","will","can","i","be","been","am","all","each","every",
]);

export function emphasisIndex(hook: string): number {
  const words = hook.split(/\s+/);
  if (words.length <= 1) return 0;

  // find longest non-stop word
  let best = -1;
  let bestLen = 0;
  for (let i = 0; i < words.length; i++) {
    const w = words[i].toLowerCase().replace(/[^a-z]/g, "");
    if (!STOP_WORDS.has(w) && w.length > bestLen) {
      best = i;
      bestLen = w.length;
    }
  }
  if (best >= 0) return best;
  // fallback: last word
  return words.length - 1;
}

// ── BRAND SPINE ─────────────────────────────────────────────────────────────
export const CHANNEL_MONOGRAM = "BS"; // Book Summary — change once
export const SPINE_HEIGHT = 36;
export const SPINE_FONT = "'Arial Black', Arial, sans-serif";

// ── HEADLINE FONTS ──────────────────────────────────────────────────────────
export const HEADLINE = "'Arial Black', 'Helvetica Neue', Arial, sans-serif";
export const SERIF = "'Playfair Display', Georgia, serif";

// ── FLUX PROMPT STYLES (for gen-thumbnail.py) ───────────────────────────────
// Rotated per book so two adjacent videos never share the same photographic feel.
export const FLUX_STYLES = [
  "cinematic studio portrait, professional lighting, medium close-up, vivid colors, sharp focus",
  "vintage 70mm film still, warm grain, golden hour, Kodak Portra, shallow DOF",
  "stark editorial photograph, high contrast, desaturated, single strong shadow",
  "dramatic chiaroscuro, Rembrandt lighting, deep blacks, painterly quality",
  "bright commercial portrait, clean background, pop of color, lifestyle feel",
  "cold blue moonlit scene, moody atmosphere, muted tones, cinematic anamorphic",
] as const;
