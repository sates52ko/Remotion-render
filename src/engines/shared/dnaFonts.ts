/**
 * dnaFonts.ts — Phase 5a BookVisualDNA (scripts/lib/visual-dna.js MEDIA): the type families a medium can name, loaded
 * on demand (Google Fonts through @remotion/google-fonts; a render waits for the font — no fallback flash).
 * Only a family a book's DNA names is loaded; a book without DNA loads nothing new.
 *
 * Phase 6B (2026-12-02): FONT_CAPS — what each family really ships (measured from @remotion/google-fonts getInfo):
 * the weights loaded, the italic weights (null = the family has no italic; a caption recipe must not ask for one —
 * the browser would fake a slant), and whether the family is a caps-native display face. The italic cut is loaded
 * next to the roman one, so a serifItalic caption is the drawn italic, never a synthesized oblique.
 * scripts/lib/caption-recipe.js mirrors the italic table (test-antidote-phase6b-captions.js keeps them equal).
 */
import { loadFont as cormorant } from "@remotion/google-fonts/CormorantGaramond";
import { loadFont as workSans } from "@remotion/google-fonts/WorkSans";
import { loadFont as ebGaramond } from "@remotion/google-fonts/EBGaramond";
import { loadFont as lora } from "@remotion/google-fonts/Lora";
import { loadFont as archivoBlack } from "@remotion/google-fonts/ArchivoBlack";
import { loadFont as spaceGrotesk } from "@remotion/google-fonts/SpaceGrotesk";
import { loadFont as fraunces } from "@remotion/google-fonts/Fraunces";
import { loadFont as dmSerif } from "@remotion/google-fonts/DMSerifDisplay";
import { loadFont as crimson } from "@remotion/google-fonts/CrimsonPro";
import { loadFont as bebas } from "@remotion/google-fonts/BebasNeue";
import { loadFont as josefin } from "@remotion/google-fonts/JosefinSans";
import { loadFont as inter } from "@remotion/google-fonts/Inter";
import { loadFont as plexMono } from "@remotion/google-fonts/IBMPlexMono";
import { loadFont as anton } from "@remotion/google-fonts/Anton";
import { loadFont as baskerville } from "@remotion/google-fonts/LibreBaskerville";
import { loadFont as syne } from "@remotion/google-fonts/Syne";
import { loadFont as specialElite } from "@remotion/google-fonts/SpecialElite";

export type FontCaps = { weights: string[]; italic: string[] | null; capsNative: boolean };
/** per family: weights loaded, italic weights (null = none drawn), caps-native display face */
export const FONT_CAPS: Record<string, FontCaps> = {
  "Cormorant Garamond": { weights: ["500", "600", "700"], italic: ["500", "600", "700"], capsNative: false },
  "Work Sans": { weights: ["500", "600", "700"], italic: ["500", "600", "700"], capsNative: false },
  "EB Garamond": { weights: ["500", "600", "700"], italic: ["500", "600", "700"], capsNative: false },
  Lora: { weights: ["500", "600", "700"], italic: ["500", "600", "700"], capsNative: false },
  "Archivo Black": { weights: ["400"], italic: null, capsNative: true },
  "Space Grotesk": { weights: ["500", "600", "700"], italic: null, capsNative: false },
  Fraunces: { weights: ["500", "600", "800"], italic: ["500", "600", "800"], capsNative: false },
  "DM Serif Display": { weights: ["400"], italic: ["400"], capsNative: false },
  "Crimson Pro": { weights: ["500", "600", "700"], italic: ["500", "600", "700"], capsNative: false },
  "Bebas Neue": { weights: ["400"], italic: null, capsNative: true },
  "Josefin Sans": { weights: ["500", "600", "700"], italic: ["500", "600", "700"], capsNative: false },
  Inter: { weights: ["500", "600", "700"], italic: ["500", "600", "700"], capsNative: false },
  "IBM Plex Mono": { weights: ["500", "600", "700"], italic: ["500", "600"], capsNative: false },
  Anton: { weights: ["400"], italic: null, capsNative: true },
  "Libre Baskerville": { weights: ["400", "600", "700"], italic: ["400", "600"], capsNative: false },
  Syne: { weights: ["500", "600", "800"], italic: null, capsNative: false },
  "Special Elite": { weights: ["400"], italic: null, capsNative: false },
};

type Style = "normal" | "italic";
type LoadFn = (style: Style, opts: { weights: string[]; subsets: string[] }) => unknown;
const FNS: Record<string, unknown> = {
  "Cormorant Garamond": cormorant, "Work Sans": workSans, "EB Garamond": ebGaramond, Lora: lora, "Archivo Black": archivoBlack,
  "Space Grotesk": spaceGrotesk, Fraunces: fraunces, "DM Serif Display": dmSerif, "Crimson Pro": crimson, "Bebas Neue": bebas,
  "Josefin Sans": josefin, Inter: inter, "IBM Plex Mono": plexMono, Anton: anton, "Libre Baskerville": baskerville, Syne: syne,
  "Special Elite": specialElite,
};
const loaded = new Set<string>();

/** the family name inside a CSS font value ('"Bebas Neue", sans-serif' → Bebas Neue) */
export const familyOf = (css?: string | null): string | null => {
  if (!css) return null;
  const m = String(css).match(/^\s*["']?([^"',]+)["']?/);
  return m ? m[1].trim() : null;
};

/** what a family ships (unknown family → treated as roman-only, no italic) */
export const capsOf = (css?: string | null): FontCaps => FONT_CAPS[familyOf(css) || ""] || { weights: ["400", "700"], italic: null, capsNative: false };

/** the loaded weight nearest a wanted one (600 on a 400-only family → "400"; never a synthesized bold) */
export function weightFor(css: string | null | undefined, want: number, italic = false): number {
  const c = capsOf(css);
  const set = (italic && c.italic ? c.italic : c.weights).map(Number);
  return set.reduce((b, w) => (Math.abs(w - want) < Math.abs(b - want) ? w : b), set[0]);
}

function loadFamily(f: string): void {
  const fn = FNS[f] as LoadFn | undefined, caps = FONT_CAPS[f];
  if (!fn || !caps) return;
  try { fn("normal", { weights: caps.weights, subsets: ["latin"] }); } catch { /* a font that cannot load falls back to the stack */ }
  if (caps.italic) { try { fn("italic", { weights: caps.italic, subsets: ["latin"] }); } catch { /* roman only */ } }
}

/** load the DNA's display / body families once — roman AND italic cuts (no-op for any other font) */
export function ensureDnaFonts(fontDisplay?: string | null, fontBody?: string | null): void {
  for (const f of [familyOf(fontDisplay), familyOf(fontBody)]) {
    if (!f || loaded.has(f) || !FONT_CAPS[f]) continue;
    loaded.add(f);
    loadFamily(f);
  }
}

export const DNA_FONT_FAMILIES = Object.keys(FONT_CAPS);
