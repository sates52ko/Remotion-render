/**
 * visual-dna.js — Phase 5a "Original identity" (2026-12-01): every NEW Antidote book gets its own BookVisualDNA — a
 * physical MEDIUM (which sets the Flux art lock AND the engine's surface texture, fonts and default light from ONE
 * source, so the painted images and the drawn stage can never be two styles), a PALETTE allocated away from every film
 * already on the channel, a FRAME (16:9 full bleed or a 2.39:1 anamorphic matte) and a CAPTION style.
 *
 * Why: 29 fixed style packs rotated over 30 books; the channel's flat-rig films measure 25–52 % calibrated sameness to
 * each other (visual-sameness.js trueSameness), the painted american-psycho 7–16 %. The colour histogram is half of the
 * old `alike`, and every dark film falls into the same darkest bins — a new palette must leave them.
 *
 * Captions stay in the bottom band (y >= 820, under the v1 mute crop) in every style: a caption on the picture would put
 * the narration's words into the blind test's frame. Pure, deterministic (no Math.random): the same book gets the same
 * DNA for the same registry.
 */
"use strict";
const fs = require("fs");
const path = require("path");
const CS = require("./color-science");
const CR = require("./caption-recipe");

/** 20 physical media (Phase 6A: +4). artLock = the Flux style phrase (concise: long locks drew false CONTENT_FILTERED). */
const MEDIA = {
  ukiyoeWoodblock: { label: "ukiyo-e woodblock print", artLock: "ukiyo-e woodblock print, flat bold color areas, carved outlines, washi paper grain", texture: "paperFiber", fonts: ["Cormorant Garamond", "Work Sans"], light: "warmDaylight", sat: 0.55 },
  charcoalSanguine: { label: "charcoal and red chalk drawing", artLock: "charcoal and red sanguine chalk drawing on toned paper, expressive smudged strokes", texture: "charcoalTooth", fonts: ["EB Garamond", "Lora"], light: "candlelight", sat: 0.35 },
  swissRiso: { label: "1960s Swiss risograph print", artLock: "1960s Swiss risograph print, two spot inks, misregistered overprint, bold geometric shapes", texture: "risoSpeckle", fonts: ["Archivo Black", "Space Grotesk"], light: "auto", sat: 0.85 },
  inkWatercolor: { label: "wet watercolor and ink", artLock: "loose wet watercolor and ink illustration, soft flowing washes, fine pen linework", texture: "paperFiber", fonts: ["Fraunces", "Lora"], light: "warmDaylight", sat: 0.5 },
  oilImpasto: { label: "oil impasto painting", artLock: "thick oil impasto painting, heavy visible brush strokes, rich chiaroscuro", texture: "canvasWeave", fonts: ["DM Serif Display", "Crimson Pro"], light: "noirSpotlight", sat: 0.6 },
  linocutMono: { label: "black-and-white linocut", artLock: "black and white linocut print, carved gouge marks, stark high contrast", texture: "woodGrainPrint", fonts: ["Bebas Neue", "Work Sans"], light: "starkContrast", sat: 0.15 },
  pastelNoir: { label: "pastel noir", artLock: "soft pastel noir illustration, chalky gradients, deep shadow shapes, moody rim light", texture: "charcoalTooth", fonts: ["Josefin Sans", "Inter"], light: "neonNight", sat: 0.45 },
  cyanotype: { label: "architectural cyanotype", artLock: "cyanotype blueprint print, prussian blue ground, white line drawing, sun-exposed paper", texture: "blueprintGrid", fonts: ["IBM Plex Mono", "Space Grotesk"], light: "coldFluorescent", sat: 0.7, hue: 212 },
  tornCollage: { label: "torn paper collage", artLock: "torn paper collage with newsprint fragments, cut shapes, layered paper shadows", texture: "collageTorn", fonts: ["Anton", "Work Sans"], light: "auto", sat: 0.6 },
  gildedMiniature: { label: "gilded miniature fresco", artLock: "gilded medieval miniature fresco, gold leaf accents, flat perspective, cracked plaster", texture: "gildedCrackle", fonts: ["Cormorant Garamond", "EB Garamond"], light: "candlelight", sat: 0.65 },
  anamorphicCinema: { label: "anamorphic cinema frame", artLock: "anamorphic widescreen cinema frame, painterly cinematic lighting, shallow depth, lens bloom", texture: "filmGrain", fonts: ["Bebas Neue", "Inter"], light: "noirSpotlight", sat: 0.5 },
  copperEngraving: { label: "copper engraving in sepia", artLock: "copperplate engraving, fine cross-hatching, sepia ink on cream laid paper", texture: "copperEngraving", fonts: ["Libre Baskerville", "Crimson Pro"], light: "warmDaylight", sat: 0.3 },
  gouachePoster: { label: "mid-century gouache poster", artLock: "mid-century gouache travel poster, matte flat shapes, limited palette, soft gradients", texture: "gouacheMatte", fonts: ["Syne", "Work Sans"], light: "warmDaylight", sat: 0.7 },
  graphiteAccent: { label: "graphite with one accent color", artLock: "monochrome graphite drawing with a single bright accent color, precise shading", texture: "graphiteSheen", fonts: ["Space Grotesk", "Inter"], light: "starkContrast", sat: 0.2 },
  silkscreenPop: { label: "silkscreen pop art", artLock: "silkscreen pop art print, halftone dots, bold flat color blocks, offset registration", texture: "silkscreenDots", fonts: ["Archivo Black", "Inter"], light: "auto", sat: 0.95 },
  pencilStoryboard: { label: "pencil storyboard sketch", artLock: "pencil storyboard sketch, gestural lines, grey marker tones, film framing marks", texture: "pencilTooth", fonts: ["Special Elite", "IBM Plex Mono"], light: "auto", sat: 0.15 },
  sumiInkWash: { label: "sumi-e ink wash", artLock: "sumi-e ink wash painting, expressive single brush strokes, rice paper, generous empty space", texture: "paperFiber", fonts: ["Cormorant Garamond", "Work Sans"], light: "auto", sat: 0.25 },
  artDecoLithograph: { label: "art deco lithograph", artLock: "art deco lithograph poster, streamlined geometric forms, fine metallic gold lines, airbrushed gradients", texture: "gouacheMatte", fonts: ["DM Serif Display", "Josefin Sans"], light: "warmDaylight", sat: 0.65 },
  pointillistDots: { label: "pointillist painting", artLock: "pointillist painting, tiny dabs of pure color, luminous optical mixing, soft outdoor light", texture: "canvasWeave", fonts: ["Libre Baskerville", "Work Sans"], light: "warmDaylight", sat: 0.75 },
  scratchboardEtching: { label: "scratchboard etching", artLock: "scratchboard illustration, fine white lines on black, dense hatching, dramatic light", texture: "copperEngraving", fonts: ["Bebas Neue", "IBM Plex Mono"], light: "starkContrast", sat: 0.2 },
};
const MEDIUM_IDS = Object.keys(MEDIA);

// matBoard: the whole picture scaled to 90 % inside the book's textured mat (nothing is covered — a 2.39 matte would hide
// the top titles of 7 devices; a true anamorphic frame needs per-device safe zones: Phase 5b)
const FRAMES = { fullBleed16x9: { scale: 1 }, matBoard: { scale: 0.9 }, anamorphic239: { scale: 1, matte: 138 } };
/** 6 caption styles — ALL in the bottom band (top edge >= 820) */
const CAPTIONS = ["cinemaSubtitle", "editorialBar", "typewriterStrip", "serifItalicPlain", "condensedCaps", "inkLabel"];

// ── colour (deterministic HSL → hex, the 64-bin RGB fingerprint the visual-sameness measure uses) ────────────────────
function hsl(h, s, l) {
  h = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  const to = (v) => Math.round((v + m) * 255).toString(16).padStart(2, "0");
  return `#${to(r)}${to(g)}${to(b)}`.toUpperCase();
}
const rgbOf = (hex) => { const n = parseInt(String(hex).replace("#", ""), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const lum = (hex) => { const [r, g, b] = rgbOf(hex).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const bin = (hex) => { const [r, g, b] = rgbOf(hex); return (r >> 6) * 16 + (g >> 6) * 4 + (b >> 6); };
const cosine = (a, b) => { let d = 0, na = 0, nb = 0; for (let i = 0; i < a.length; i++) { d += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; } return na && nb ? d / Math.sqrt(na * nb) : 0; };

/** a colour's plain English name for a Flux prompt ("deep violet", "pale teal", "charcoal") */
function colorName(hex) {
  const [r, g, b] = rgbOf(hex).map((v) => v / 255);
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  if (s < 0.15) return l < 0.25 ? "charcoal" : l > 0.8 ? "ivory" : "grey";
  let h = d === 0 ? 0 : mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  const names = [[15, "red"], [40, "orange"], [55, "amber"], [70, "yellow"], [95, "lime"], [150, "green"], [175, "teal"], [195, "cyan"], [220, "azure"], [255, "blue"], [285, "violet"], [320, "magenta"], [345, "rose"], [361, "red"]];
  const name = names.find(([lim]) => h < lim)[1];
  return `${l < 0.3 ? "deep " : l > 0.72 ? "pale " : ""}${name}`;
}

/** the share of the frame each palette role covers in a typical 10x film (for the predicted fingerprint) */
const ROLE_SHARE = { bg: 0.46, bgAlt: 0.16, surface: 0.12, ink: 0.08, muted: 0.04, accent: 0.07, accent2: 0.04, surfaceBorder: 0.03 };
/** a palette → its predicted 64-bin colour fingerprint (L1-normalised) */
function fingerprintOf(palette) {
  const h = new Array(64).fill(0);
  for (const [role, w] of Object.entries(ROLE_SHARE)) if (palette[role]) h[bin(palette[role])] += w;
  const s = h.reduce((a, b) => a + b, 0) || 1;
  return h.map((v) => v / s);
}

/** a full ArtPalette from a base hue / accent hue / polarity / saturation, readable (ink contrast >= 7) */
function paletteFrom({ hue, accentHue, polarity, sat, inkL = null }) {
  const dark = polarity === "dark";
  const s = Math.max(0.12, Math.min(0.9, sat));
  // dark grounds are lifted out of the darkest bin (one channel >= 64): the channel's dark films all sit at bin 0
  const bg = dark ? hsl(hue, Math.max(0.45, s), 0.2) : hsl(hue, s * 0.55, 0.86);
  const bgAlt = dark ? hsl(hue, Math.max(0.4, s * 0.9), 0.27) : hsl(hue, s * 0.5, 0.78);
  const surface = dark ? hsl(hue, Math.max(0.35, s * 0.8), 0.32) : hsl(hue, s * 0.35, 0.93);
  const surfaceBorder = dark ? hsl(hue, 0.3, 0.42) : hsl(hue, 0.25, 0.7);
  // the ink is tinted with the book's hue (a pure white / black ink is in every film's histogram)
  const ink = dark ? hsl(hue, (inkL ?? 0.94) >= 0.9 ? 0.35 : 0.62, inkL ?? 0.94) : hsl(hue, 0.45, inkL ?? 0.1);
  const muted = dark ? hsl(hue, 0.2, 0.74) : hsl(hue, 0.3, 0.32);
  const accent = dark ? hsl(accentHue, 0.8, 0.62) : hsl(accentHue, 0.75, 0.38);
  const accent2 = dark ? hsl(accentHue + 40, 0.6, 0.7) : hsl(accentHue + 40, 0.6, 0.34);
  const danger = hsl(accentHue + 180 > 330 || accentHue + 180 < 30 ? 205 : 355, 0.75, dark ? 0.6 : 0.42);
  const positive = hsl(145, 0.55, dark ? 0.58 : 0.33);
  return { bg, bgAlt, surface, surfaceBorder, ink, muted, accent, accent2, danger, positive };
}

// ── the registry: every film already on the channel, as a colour fingerprint ─────────────────────────────────────────
const REGISTRY_FILE = (root) => path.join(root, "data", "visual-dna-registry.json");
function readRegistry(root) { try { return JSON.parse(fs.readFileSync(REGISTRY_FILE(root), "utf8").replace(/^\uFEFF/, "")); } catch { return { note: "", films: {} }; } }

/** the nearest registered film by fingerprint cosine → { slug, cosine } */
function nearestFilm(fp, registry, exclude = null) {
  let best = { slug: null, cosine: 0 };
  for (const [slug, f] of Object.entries((registry && registry.films) || {})) {
    if (slug === exclude || !Array.isArray(f.hist) || f.hist.length !== 64) continue;
    const c = cosine(fp, f.hist);
    if (c > best.cosine) best = { slug, cosine: c };
  }
  return best;
}

/** small deterministic hash of a string (book slug) → 0..1 */
function seedOf(s) { let h = 2166136261; for (const ch of String(s)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return ((h >>> 0) % 100000) / 100000; }

const PALETTE_TARGET = 0.08; // (Phase 5a, legacy) predicted 64-bin fingerprint cosine — v1 DNAs only

// ── Phase 6A (2026-12-02): OKLCH layers + CIEDE2000 allocation ────────────────────────────────────────────────────────
// The 64-bin RGB allocator collapsed by the 4th book: with bg weighted 0.46 and 4 levels per channel, every dark ground
// fell in the same few bins and "farthest" stopped meaning anything. Palettes are now built from 4 OKLCH lightness
// layers whose dark/light pairs are each >= 7:1 WCAG (a mutedMid layer at L 0.5–0.6 gave 0 WCAG candidates and is not
// used), and allocated by CIEDE2000 on the colours that carry a frame's identity.
const LAYERS = { deepDark: 0.2, midDark: 0.3, tintedLight: 0.81, brightLight: 0.9 };
/** the minimum role-matched triad ΔE2000 to every book in the recent window, and the window length */
const TRIAD_TARGET = 13.5;
const WINDOW = 24;

/** a full ArtPalette from OKLCH layers: hue / accent hue / polarity / chroma (every ink pairing >= 7:1) */
function paletteOklch({ hue, accentHue, polarity, chroma = 0.08, accentChroma = 0.14, accentL = 0 }) {
  const dark = polarity === "dark", c = Math.max(0.012, Math.min(0.2, chroma)), ac = Math.max(0.05, Math.min(0.24, accentChroma));
  const L = LAYERS;
  const bg = dark ? CS.oklch(L.deepDark, c * 0.75, hue) : CS.oklch(L.brightLight, c * 0.4, hue);
  const bgAlt = dark ? CS.oklch(0.25, c * 0.7, hue) : CS.oklch(L.tintedLight + 0.04, c * 0.45, hue);
  const surface = dark ? CS.oklch(L.midDark, c * 0.65, hue) : CS.oklch(0.95, c * 0.25, hue);
  const surfaceBorder = dark ? CS.oklch(0.4, c * 0.5, hue) : CS.oklch(0.72, c * 0.4, hue);
  const ink = dark ? CS.oklch(L.brightLight + 0.04, c * 0.25, hue) : CS.oklch(L.deepDark, c * 0.55, hue);
  const muted = dark ? CS.oklch(L.tintedLight, c * 0.35, hue) : CS.oklch(L.midDark + 0.04, c * 0.5, hue);
  const accent = dark ? CS.oklch(0.74 + 0.07 * accentL, ac, accentHue) : CS.oklch(0.47 + 0.07 * accentL, ac, accentHue);
  const accent2 = dark ? CS.oklch(0.8, ac * 0.7, accentHue + 40) : CS.oklch(0.42, ac * 0.75, accentHue + 40);
  const danger = CS.oklch(dark ? 0.68 : 0.5, 0.17, Math.abs(((accentHue + 180) % 360) - 25) < 40 ? 250 : 25);
  const positive = CS.oklch(dark ? 0.72 : 0.48, 0.13, 150);
  return { bg, bgAlt, surface, surfaceBorder, ink, muted, accent, accent2, danger, positive };
}
const readable = (p) => CS.contrast(p.ink, p.bg) >= 7 && CS.contrast(p.ink, p.surface) >= 4.5 && CS.contrast(p.muted, p.bg) >= 4.5 && CS.contrast(p.accent, p.bg) >= 3;

/** the colours that carry a frame's identity: ground, surface, accent */
const triadOf = (palette) => [palette.bg, palette.surface, palette.accent];
/** a measured film without a palette: its dominant bins (ground, second, most chromatic with >= 2 %) as a triad */
function triadFromHist(hist) {
  const centre = (k) => CS.hexOf([((k >> 4) & 3) * 64 + 32, ((k >> 2) & 3) * 64 + 32, (k & 3) * 64 + 32]);
  const order = hist.map((v, k) => [v, k]).sort((a, b) => b[0] - a[0]);
  const chromatic = order.filter(([v]) => v >= 0.02).map(([, k]) => [k, CS.oklchOf(centre(k)).C]).sort((a, b) => b[1] - a[1]);
  return [centre(order[0][1]), centre(order[1] ? order[1][1] : order[0][1]), centre(chromatic.length ? chromatic[0][0] : order[2] ? order[2][1] : order[0][1])];
}
function filmTriad(f) {
  if (!f) return null;
  if (Array.isArray(f.triad) && f.triad.length === 3) return f.triad;
  if (f.palette && f.palette.bg && f.palette.accent) return triadOf(f.palette);
  if (Array.isArray(f.hist) && f.hist.length === 64) return triadFromHist(f.hist);
  return null;
}
const labCache = new Map();
const labC = (hex) => { let v = labCache.get(hex); if (!v) { v = CS.labOf(hex); labCache.set(hex, v); } return v; };
/** role-matched triad distance: the mean CIEDE2000 of ground↔ground, surface↔surface, accent↔accent */
function triadDistance(A, B) { let s = 0; for (let i = 0; i < 3; i++) s += CS.deltaE2000(labC(A[i]), labC(B[i])); return s / 3; }

/** the registry's films in order (oldest first; `at` date, then insertion), each with its triad */
function orderedFilms(registry, exclude = null) {
  return Object.entries((registry && registry.films) || {}).map(([slug, f], i) => ({ slug, f, i, triad: filmTriad(f) }))
    .filter((x) => x.slug !== exclude && x.triad).sort((a, b) => String(a.f.at || "").localeCompare(String(b.f.at || "")) || a.i - b.i);
}

/**
 * Allocate a palette (dual horizon): among readable OKLCH candidates, those whose triad is >= TRIAD_TARGET ΔE2000 from
 * every book in the last WINDOW are kept; of those the one FARTHEST from the whole channel (min ΔE to any film) wins;
 * ties by the book's seed. No candidate passing → the one with the largest window minimum (meetsTarget false).
 * -> { palette, polarity, hue, accentHue, triad, nearest {slug, deltaE}, windowMin, windowSize, meetsTarget, fingerprint }
 */
const CAND_CACHE = new Map();
function allocateUniquePalette({ slug, medium, registry, polarity = null }) {
  const m = MEDIA[medium] || MEDIA.inkWatercolor;
  const seed = seedOf(slug);
  const films = orderedFilms(registry, slug), win = films.slice(-WINDOW);
  const hues = m.hue != null ? [m.hue - 16, m.hue - 8, m.hue, m.hue + 8, m.hue + 16] : Array.from({ length: 36 }, (_, i) => i * 10);
  const pols = polarity ? [polarity] : ["dark", "light"];
  const chroma = 0.03 + m.sat * 0.11, accentChroma = 0.08 + m.sat * 0.1;
  // candidates: hue × accent offset × accent lightness × chroma scale (the readable palettes are built once per medium +
  // polarity set and cached; only the seed tie-break is per book)
  const key = `${medium}|${pols.join(",")}`;
  if (!CAND_CACHE.has(key)) {
    const list = [];
    for (const pol of pols) for (const h0 of hues) for (const off of [180, 150, 210, 120, 240, 90, 270]) for (const accL of [0, -1, 1]) for (const cs of [1, 0.6, 1.5]) {
      const hue = (h0 + 360) % 360;
      const pal = paletteOklch({ hue, accentHue: (hue + off) % 360, polarity: pol, chroma: chroma * cs, accentChroma, accentL: accL });
      if (!readable(pal)) continue;
      list.push({ pal, pol, hue, accentHue: (hue + off) % 360, tri: triadOf(pal), t0: (hue / 360 + off / 1000 + accL * 0.0003 + cs * 0.0001 + (pol === "dark" ? 0 : 0.5)) % 1 });
    }
    CAND_CACHE.set(key, list);
  }
  const cands = CAND_CACHE.get(key).map((c) => ({ ...c, tie: Math.abs(c.t0 - seed) }));
  cands.sort((a, b) => a.tie - b.tie); // the book's own seed decides among equals: the first found wins a tie
  // pass 1: candidates clear of the whole window (early exit at the first violation); the farthest from the channel wins
  let best = null;
  for (const c of cands) {
    let ok = true, winMin = Infinity;
    for (const x of win) { const d = triadDistance(c.tri, x.triad); if (d < TRIAD_TARGET) { ok = false; break; } if (d < winMin) winMin = d; }
    if (!ok) continue;
    let allMin = Math.min(winMin, 60), near = null;
    const bound = best ? best.allMin : -1;
    for (const x of films) { const d = triadDistance(c.tri, x.triad); if (d < allMin) { allMin = d; near = x.slug; } if (allMin <= bound) break; }
    if (!films.length) allMin = 60;
    if (!best || allMin > best.allMin) best = { ...c, allMin, winMin, near };
  }
  // pass 2 (no candidate clears the window): the largest window minimum
  if (!best) for (const c of cands) {
    let winMin = Infinity; for (const x of win) { const d = triadDistance(c.tri, x.triad); if (d < winMin) winMin = d; if (best && winMin <= best.winMin) break; }
    if (!best || winMin > best.winMin) best = { ...c, winMin, allMin: winMin, near: null };
  }
  let nearest = { slug: null, deltaE: null };
  for (const x of films) { const d = triadDistance(best.tri, x.triad); if (nearest.deltaE === null || d < nearest.deltaE) nearest = { slug: x.slug, deltaE: d }; }
  const r1 = (x) => (Number.isFinite(x) ? Math.round(x * 10) / 10 : null);
  return { palette: best.pal, polarity: best.pol, hue: best.hue, accentHue: best.accentHue, triad: best.tri, nearest: { slug: nearest.slug, deltaE: r1(nearest.deltaE) }, windowMin: win.length ? r1(best.winMin) : null, windowSize: win.length, meetsTarget: !win.length || best.winMin >= TRIAD_TARGET, fingerprint: fingerprintOf(best.pal) };
}

/** composite DNA likeness 0..1 (report): palette closeness + same medium / frame / light / caption */
function dnaSimilarity(a, b) {
  if (!a || !b) return 0;
  const ta = filmTriad(a), tb = filmTriad(b);
  const pal = ta && tb ? Math.max(0, 1 - triadDistance(ta, tb) / 40) : 0;
  const old = Math.round((0.4 * pal + 0.25 * (a.medium && a.medium === b.medium ? 1 : 0) + 0.1 * (a.frame && a.frame === b.frame ? 1 : 0) + 0.1 * (a.light && a.light === b.light ? 1 : 0) + 0.15 * (a.captionRecipe && b.captionRecipe ? 1 - CR.recipeDistance(a.captionRecipe, b.captionRecipe) / 6 : a.caption && a.caption === b.caption ? 1 : 0)) * 1000) / 1000;
  // Melies 2B: when both films carry a cinematography, how alike they are cut / moved / graded is part of the sameness
  // (10 %); a film without one scores exactly as before
  if (!(a.cinematography && b.cinematography)) return old;
  const ca = a.cinematography, cb = b.cinematography, xa = ca.colorContract || {}, xb = cb.colorContract || {};
  const cin = (ca.editingStyle === cb.editingStyle ? 0.4 : 0) + (ca.cameraTempo === cb.cameraTempo ? 0.2 : 0) + (xa.flashbackGrade === xb.flashbackGrade ? 0.2 : 0) + (xa.actShiftHueDelta === xb.actShiftHueDelta ? 0.2 : 0);
  return Math.round((0.9 * old + 0.1 * cin) * 1000) / 1000;
}

/**
 * The registry PLUS every BookVisualDNA already planned in this checkout and in sibling book worktrees
 * (../wt-book-<slug>/books/<slug>/book.json): a book started in its own worktree is not in this checkout's registry
 * yet, and two books planned the same day must still get different palettes.
 */
function readRegistryWithWorktrees(root) {
  const reg = readRegistry(root);
  const films = { ...(reg.films || {}) };
  const dirs = [path.join(root, "books")];
  try { for (const d of fs.readdirSync(path.dirname(root))) if (/^wt-book-/.test(d)) dirs.push(path.join(path.dirname(root), d, "books")); } catch { /* no siblings */ }
  for (const dir of dirs) {
    let slugs = []; try { slugs = fs.readdirSync(dir); } catch { continue; }
    for (const slug of slugs) {
      const p = path.join(dir, slug, "book.json");
      let book = null; try { book = JSON.parse(fs.readFileSync(p, "utf8").replace(/^﻿/, "")); } catch { continue; }
      const dna = book && book.visualDna;
      if (!dna || !dna.palette) continue;
      let at = dna.plannedAt || null; if (!at) { try { at = fs.statSync(p).mtime.toISOString().slice(0, 10); } catch { at = ""; } }
      const prev = films[slug];
      if (prev && prev.palette && prev.at && (!at || prev.at >= at)) continue;
      films[slug] = { ...(prev || {}), source: (prev && prev.source) || "planned", medium: dna.medium, caption: dna.caption, frame: dna.frame, light: dna.light, palette: dna.palette, triad: triadOf(dna.palette), ...(dna.captionRecipe ? { captionRecipe: dna.captionRecipe } : {}), ...(dna.cinematography ? { cinematography: dna.cinematography } : {}), at: at || (prev && prev.at) || "" };
    }
  }
  return { ...reg, films };
}

/** the medium for a book: the one farthest (in the registry's recent media) from what the channel used last */
function pickMedium({ slug, registry, minorHarm = false, prefer = null }) {
  if (prefer && MEDIA[prefer]) return prefer;
  const used = Object.values((registry && registry.films) || {}).map((f) => f.medium).filter(Boolean);
  const recent = used.slice(-8);
  const counts = Object.fromEntries(MEDIUM_IDS.map((id) => [id, used.filter((u) => u === id).length + recent.filter((u) => u === id).length * 3]));
  const seed = seedOf(slug);
  let candidates = MEDIUM_IDS.slice();
  if (minorHarm) {
    try { const { validateMinorHarmSafePrompt } = require("./build-10x-prompts"); candidates = candidates.filter((id) => validateMinorHarmSafePrompt(MEDIA[id].artLock, { mode: "scene" }).ok); } catch { /* keep all */ }
  }
  candidates.sort((a, b) => counts[a] - counts[b] || Math.abs(MEDIUM_IDS.indexOf(a) / 16 - seed) - Math.abs(MEDIUM_IDS.indexOf(b) / 16 - seed));
  return candidates[0];
}

// ── Melies 2B: the book's CINEMATOGRAPHY (how it is cut, how the camera behaves, how its colour turns) ─────────────────
const EDITING_STYLES = ["classicalCut", "kineticEditorial", "contemplativeHold", "documentaryJump"];
const CAMERA_TEMPOS = ["measured", "driving", "observational"];
const FLASHBACK_GRADES = ["desaturated", "sepia", "coolFade", "highContrastMono"];
const ACT_HUE_SHIFTS = [-24, -14, 12, 22];
const SPOT_ACCENTS = ["accent", "accent2"];
/** the allowed pairs: a "contemplativeHold" film is never "driving", a "kineticEditorial" one is never "observational" */
const TEMPO_FOR = { classicalCut: ["measured", "driving"], kineticEditorial: ["driving", "measured"], contemplativeHold: ["observational", "measured"], documentaryJump: ["observational", "driving"] };
const COLOR_BASE_LIGHT = { noirSpotlight: "lowKey", neonNight: "neonPractical", candlelight: "warmPractical", warmDaylight: "softDaylight", coldFluorescent: "coolOverhead", starkContrast: "hardSide", auto: "motivated" };

/** the value of `values` least used by the last WINDOW films (ties: the seed decides) */
function leastUsed(values, used, seedKey) {
  const count = (v) => used.filter((u) => u === v).length;
  const min = Math.min(...values.map(count));
  const pool = values.filter((v) => count(v) === min);
  return pool[Math.floor(seedOf(seedKey) * pool.length) % pool.length];
}
/**
 * cinematography: { editingStyle, cameraTempo, colorContract: { baseLight, actShiftHueDelta, flashbackGrade, spotAccent } },
 * allocated away from the last WINDOW (24) films of the registry on each axis independently (deterministic from the slug +
 * the registry), so two neighbouring films are not cut, moved or graded alike. Read by edit-director.js.
 */
function allocateCinematography({ slug, registry, light = "auto" }) {
  const recent = orderedFilms(registry, slug).slice(-WINDOW).map((x) => x.f && x.f.cinematography).filter(Boolean);
  const editingStyle = leastUsed(EDITING_STYLES, recent.map((c) => c.editingStyle), `${slug}:edit`);
  const tempos = TEMPO_FOR[editingStyle];
  const cameraTempo = leastUsed(tempos, recent.map((c) => c.cameraTempo), `${slug}:tempo`);
  const cc = recent.map((c) => c.colorContract || {});
  return {
    editingStyle, cameraTempo,
    colorContract: {
      baseLight: COLOR_BASE_LIGHT[light] || "motivated",
      actShiftHueDelta: leastUsed(ACT_HUE_SHIFTS, cc.map((c) => c.actShiftHueDelta), `${slug}:hue`),
      flashbackGrade: leastUsed(FLASHBACK_GRADES, cc.map((c) => c.flashbackGrade), `${slug}:flash`),
      spotAccent: leastUsed(SPOT_ACCENTS, cc.map((c) => c.spotAccent), `${slug}:spot`),
    },
  };
}

/**
 * The whole DNA for a book (deterministic). opts: { medium?, frame?, caption?, polarity? } — an author / operator choice wins.
 * -> { version, medium, label, artLock, texture, fonts {display, body}, light, palette, polarity, frame, matte, caption,
 *      fingerprint, nearest, meetsTarget }
 */
function planDna({ slug, book = {}, registry = { films: {} }, opts = {} }) {
  const minorHarm = !!(book.engineProfile && book.engineProfile.minorHarm);
  const medium = pickMedium({ slug, registry, minorHarm, prefer: opts.medium });
  const m = MEDIA[medium];
  const pal = allocateUniquePalette({ slug, medium, registry, polarity: opts.polarity || null });
  const seed = seedOf(slug + ":frame");
  // Phase 5b: the 2.39 anamorphic frame only for a PAINTED book (its devices keep their words under the matte; a flat-rig
  // told stage puts its titles at y 96–160, under the matte)
  let illustrated = false;
  try { const { STYLE_PACKS } = require("./style-packs"); const p = book.stylePack && STYLE_PACKS[book.stylePack]; illustrated = !!(p && p.castMode === "illustrated") && !minorHarm; } catch { illustrated = false; }
  // Melies 2B: a VOX film has no mat and no anamorphic matte (its beats are full-frame paper / photo scenes): always full bleed
  const isVox = !!book && book.engine === "vox";
  const frame = isVox ? "fullBleed16x9" : opts.frame && FRAMES[opts.frame] ? opts.frame
    : illustrated && (medium === "anamorphicCinema" || medium === "pastelNoir" || medium === "oilImpasto") ? "anamorphic239"
    : (["copperEngraving", "gildedMiniature", "ukiyoeWoodblock", "inkWatercolor", "charcoalSanguine"].includes(medium) || seed > 0.6 ? "matBoard" : "fullBleed16x9");
  const usedCaps = Object.values(registry.films || {}).map((f) => f.caption).filter(Boolean).slice(-5);
  const caption = opts.caption && CAPTIONS.includes(opts.caption) ? opts.caption : CAPTIONS.slice().sort((a, b) => usedCaps.filter((u) => u === a).length - usedCaps.filter((u) => u === b).length || (CAPTIONS.indexOf(a) + Math.floor(seedOf(slug + ":cap") * 6)) % 6 - (CAPTIONS.indexOf(b) + Math.floor(seedOf(slug + ":cap") * 6)) % 6)[0];
  // Phase 6B: the book's own six-axis caption recipe, away from the recent window (>= 3 of 6 axes differ)
  const fontsCss = { display: `"${m.fonts[0]}"`, body: `"${m.fonts[1]}"` };
  const cap6 = opts.captionRecipe && typeof opts.captionRecipe === "object"
    ? { recipe: opts.captionRecipe, windowMin: null, nearest: { slug: null, axes: null }, meetsTarget: true }
    : CR.allocateCaptionRecipe({ slug, fonts: fontsCss, films: orderedFilms(registry, slug).map((x) => ({ slug: x.slug, captionRecipe: x.f.captionRecipe })) });
  // ONE SOURCE, colours too (Phase 5a proof r2: the three DNA films still shared 46–56 % of their colour histogram —
  // the Flux images carry most of a frame's colour, and they were drawn in Flux's own greys and marble whites): the
  // palette is named in every Flux prompt, so the images are painted in the book's colours
  // Phase 6A: painter pigments (nearest by CIEDE2000) — "Prussian blue, ochre gold and bone white color palette"
  const paletteWords = `${CS.pigmentName(pal.palette.bg)}, ${CS.pigmentName(pal.palette.accent)} and ${CS.pigmentName(pal.palette.ink)} color palette`;
  // Phase 5c: the book's room tone (scripts/gen-ambient-beds.js), chosen from the medium's light
  const bed = { noirSpotlight: "noirLow", neonNight: "nightRain", candlelight: "warmPad", warmDaylight: "warmPad", coldFluorescent: "coldAir", starkContrast: "noirLow" }[m.light] || "warmPad";
  return {
    version: 2, bed, medium, label: m.label, artLock: `${m.artLock}, ${paletteWords}`, mediumLock: m.artLock, paletteWords, texture: m.texture, fonts: { display: m.fonts[0], body: m.fonts[1] }, light: m.light,
    palette: pal.palette, polarity: pal.polarity, hue: pal.hue, accentHue: pal.accentHue, frame, frameScale: FRAMES[frame].scale, caption, captionRecipe: cap6.recipe, captionNearest: cap6.nearest,
    cinematography: opts.cinematography && typeof opts.cinematography === "object" ? opts.cinematography : allocateCinematography({ slug, registry, light: m.light }),
    triad: pal.triad, fingerprint: pal.fingerprint.map((v) => Math.round(v * 1000) / 1000), nearest: pal.nearest, windowMin: pal.windowMin, windowSize: pal.windowSize, meetsTarget: pal.meetsTarget,
    ...(opts.at ? { plannedAt: opts.at } : {}),
  };
}

/** problems with a DNA against the registry (the check a merge / qa runs) */
function dnaProblems(dna, registry, slug = null) {
  const out = [];
  if (!dna || !MEDIA[dna.medium]) out.push(`visualDna.medium "${dna && dna.medium}" is not one of ${MEDIUM_IDS.join(", ")}`);
  if (dna && !FRAMES[dna.frame]) out.push(`visualDna.frame "${dna.frame}" — ${Object.keys(FRAMES).join(" | ")}`);
  if (dna && !CAPTIONS.includes(dna.caption)) out.push(`visualDna.caption "${dna.caption}" — ${CAPTIONS.join(" | ")}`);
  if (dna && dna.captionRecipe) {
    for (const k of CR.AXIS_IDS) if (!CR.AXES[k].includes(dna.captionRecipe[k])) out.push(`visualDna.captionRecipe.${k} "${dna.captionRecipe[k]}" — ${CR.AXES[k].join(" | ")}`);
    if (dna.fonts && !CR.faceOk(dna.captionRecipe.face, { display: dna.fonts.display, body: dna.fonts.body })) out.push(`visualDna.captionRecipe.face "${dna.captionRecipe.face}": the font has no italic cut`);
  }
  if (dna && dna.palette) {
    // Phase 6A: role-matched triad CIEDE2000 against the recent window (v1 DNAs keep their old fingerprint check)
    if (dna.version >= 2) {
      const tri = triadOf(dna.palette);
      for (const x of orderedFilms(registry, slug).slice(-WINDOW)) { const d = triadDistance(tri, x.triad); if (d < TRIAD_TARGET) out.push(`visualDna palette is ΔE2000 ${d.toFixed(1)} from ${x.slug} (target >= ${TRIAD_TARGET} within the last ${WINDOW} books)`); }
    } else {
      const near = nearestFilm(fingerprintOf(dna.palette), registry, slug);
      if (near.cosine > PALETTE_TARGET) out.push(`visualDna palette is ${Math.round(near.cosine * 100)} % like ${near.slug}'s colours (target <= ${PALETTE_TARGET * 100} %)`);
    }
    if (contrast(dna.palette.ink, dna.palette.bg) < 7) out.push("visualDna palette: ink on bg contrast < 7:1");
  }
  return out;
}

/** the book's DNA as artDirection fields (plan-antidote merges them; absent DNA = nothing changes) */
function artDirectionOf(dna) {
  if (!dna || !MEDIA[dna.medium]) return {};
  return {
    style: dna.artLock, palette: dna.palette, polarity: dna.polarity, fontDisplay: `"${dna.fonts.display}"`, fontBody: `"${dna.fonts.body}"`,
    dnaMedium: dna.medium, dnaTexture: dna.texture, frame: dna.frame, captionArch: dna.caption,
    ...(dna.captionRecipe ? { captionRecipe: dna.captionRecipe } : {}),
    ...(dna.cinematography ? { cinematography: dna.cinematography } : {}),
  };
}

/**
 * Melies 2B: the DNA as the VOX film's own look (plan-vox meta). The Vox art direction is { paper, ink, accent }: the DNA's
 * ground becomes the PAPER (bg -> paper), plus the second accent, the type families (CSS values), the caption recipe and
 * the cinematography the edit director reads.
 */
function voxArtFromDna(dna) {
  if (!dna || !dna.palette) return null;
  const p = dna.palette;
  return {
    paper: p.bg, ink: p.ink, accent: p.accent, accent2: p.accent2 || p.accent,
    fonts: dna.fonts ? { display: `"${dna.fonts.display}"`, body: `"${dna.fonts.body}"` } : null,
    captionRecipe: dna.captionRecipe || null,
    cinematography: dna.cinematography || null,
  };
}

/** a style pack with the DNA's Flux lock (what storyboard merge hands to build-10x-prompts) */
function packWithDna(pack, book) {
  const dna = book && book.visualDna;
  if (!dna || !MEDIA[dna.medium]) return pack;
  return { ...(pack || {}), artLock: dna.artLock };
}

/** register a book (its DNA, or a measured film histogram) */
function registerFilm(registry, slug, entry) {
  const films = { ...((registry && registry.films) || {}) };
  films[slug] = { ...(films[slug] || {}), ...entry };
  return { ...(registry || {}), films };
}

const pigmentName = CS.pigmentName;
module.exports = { allocateCinematography, voxArtFromDna, EDITING_STYLES, CAMERA_TEMPOS, FLASHBACK_GRADES, colorName, pigmentName, LAYERS, TRIAD_TARGET, WINDOW, paletteOklch, triadOf, triadFromHist, filmTriad, triadDistance, orderedFilms, dnaSimilarity, readRegistryWithWorktrees, MEDIA, MEDIUM_IDS, FRAMES, CAPTIONS, PALETTE_TARGET, ROLE_SHARE, hsl, contrast, fingerprintOf, paletteFrom, readRegistry, REGISTRY_FILE, nearestFilm, allocateUniquePalette, pickMedium, planDna, dnaProblems, artDirectionOf, packWithDna, registerFilm, seedOf };
