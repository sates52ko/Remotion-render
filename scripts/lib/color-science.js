"use strict";
/**
 * color-science.js — Phase 6A (2026-12-02): pure-JS colour maths for BookVisualDNA.
 *   OKLCH / OKLab <-> sRGB (gamut-mapped by chroma reduction), sRGB -> CIELAB (D65), CIEDE2000, WCAG contrast,
 *   an 8×8×8 CIELAB histogram (512 bins) and painter-pigment names (nearest by ΔE2000).
 * No dependency; every function is deterministic.
 */

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const toLin = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const toGam = (v) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);

function rgbOf(hex) { const n = parseInt(String(hex).replace("#", ""), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
function hexOf([r, g, b]) { const t = (v) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, "0"); return `#${t(r)}${t(g)}${t(b)}`.toUpperCase(); }

/** OKLab (L 0..1) -> linear sRGB */
function oklabToLinear(L, a, b) {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b, m_ = L - 0.1055613458 * a - 0.0638541728 * b, s_ = L - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ ** 3, m = m_ ** 3, s = s_ ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
}
function linearToOklab(r, g, b) {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
const inGamut = (rgb) => rgb.every((v) => v >= -1e-4 && v <= 1 + 1e-4);

/** OKLCH (L 0..1, C ~0..0.37, h degrees) -> hex; out-of-gamut colours keep L and h and lose chroma (binary search) */
function oklch(L, C, h) {
  const at = (c) => { const r = (h * Math.PI) / 180; return oklabToLinear(L, c * Math.cos(r), c * Math.sin(r)); };
  let rgb = at(C);
  if (!inGamut(rgb)) { let lo = 0, hi = C; for (let i = 0; i < 22; i++) { const mid = (lo + hi) / 2; if (inGamut(at(mid))) lo = mid; else hi = mid; } rgb = at(lo); }
  return hexOf(rgb.map((v) => toGam(clamp(v, 0, 1)) * 255));
}
function oklchOf(hex) { const [L, a, b] = linearToOklab(...rgbOf(hex).map((v) => toLin(v / 255))); return { L, C: Math.hypot(a, b), h: ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360 }; }

/** sRGB hex -> CIELAB (D65 / 2°) */
function labOfRgb(r8, g8, b8) {
  const [r, g, b] = [r8, g8, b8].map((v) => toLin(v / 255));
  const X = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047, Y = 0.2126729 * r + 0.7151522 * g + 0.072175 * b, Z = (0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883;
  const f = (t) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
  const fx = f(X), fy = f(Y), fz = f(Z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}
const labOf = (hex) => labOfRgb(...rgbOf(hex));

/** CIEDE2000 colour difference (Sharma et al. 2005 reference formulation) */
function deltaE2000(lab1, lab2) {
  const [L1, a1, b1] = lab1, [L2, a2, b2] = lab2;
  const rad = Math.PI / 180, deg = 180 / Math.PI;
  const C1 = Math.hypot(a1, b1), C2 = Math.hypot(a2, b2), Cb = (C1 + C2) / 2;
  const G = 0.5 * (1 - Math.sqrt(Cb ** 7 / (Cb ** 7 + 25 ** 7)));
  const a1p = (1 + G) * a1, a2p = (1 + G) * a2;
  const C1p = Math.hypot(a1p, b1), C2p = Math.hypot(a2p, b2);
  const h = (b, a) => (a === 0 && b === 0 ? 0 : (Math.atan2(b, a) * deg + 360) % 360);
  const h1p = h(b1, a1p), h2p = h(b2, a2p);
  const dLp = L2 - L1, dCp = C2p - C1p;
  let dhp = 0;
  if (C1p * C2p !== 0) { dhp = h2p - h1p; if (dhp > 180) dhp -= 360; else if (dhp < -180) dhp += 360; }
  const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin((dhp / 2) * rad);
  const Lbp = (L1 + L2) / 2, Cbp = (C1p + C2p) / 2;
  let hbp = h1p + h2p;
  if (C1p * C2p !== 0) { if (Math.abs(h1p - h2p) > 180) hbp += h1p + h2p < 360 ? 360 : -360; hbp /= 2; }
  const T = 1 - 0.17 * Math.cos((hbp - 30) * rad) + 0.24 * Math.cos(2 * hbp * rad) + 0.32 * Math.cos((3 * hbp + 6) * rad) - 0.2 * Math.cos((4 * hbp - 63) * rad);
  const dTheta = 30 * Math.exp(-(((hbp - 275) / 25) ** 2));
  const Rc = 2 * Math.sqrt(Cbp ** 7 / (Cbp ** 7 + 25 ** 7));
  const Sl = 1 + (0.015 * (Lbp - 50) ** 2) / Math.sqrt(20 + (Lbp - 50) ** 2), Sc = 1 + 0.045 * Cbp, Sh = 1 + 0.015 * Cbp * T;
  const Rt = -Math.sin(2 * dTheta * rad) * Rc;
  return Math.sqrt((dLp / Sl) ** 2 + (dCp / Sc) ** 2 + (dHp / Sh) ** 2 + Rt * (dCp / Sc) * (dHp / Sh));
}
const deltaE = (hexA, hexB) => deltaE2000(labOf(hexA), labOf(hexB));

/** WCAG 2.x relative luminance and contrast ratio */
const luminance = (hex) => { const [r, g, b] = rgbOf(hex).map((v) => toLin(v / 255)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

/** 8×8×8 CIELAB histogram bin (L 0..100, a/b -100..100) */
function labBin([L, a, b]) {
  const q = (v, lo, hi) => clamp(Math.floor(((v - lo) / (hi - lo)) * 8), 0, 7);
  return q(L, 0, 100.0001) * 64 + q(a, -100, 100) * 8 + q(b, -100, 100);
}
/** a bin's centre colour as CIELAB */
function labBinCentre(k) { const L = Math.floor(k / 64), a = Math.floor(k / 8) % 8, b = k % 8; return [(L + 0.5) * 12.5, -100 + (a + 0.5) * 25, -100 + (b + 0.5) * 25]; }

/**
 * Painter pigments (60). Names only: Flux reads them as colour words. No name carries a word that has drawn a false
 * CONTENT_FILTERED (e.g. "blood"). 2026-12-04 measured on NVIDIA Flux: every prompt with "garnet" (4/4) or "violet" (3/3) was
 * refused, so the oxblood family is "maroon" and the violets are "cobalt lilac" / "manganese purple".
 */
const PIGMENTS = [
  ["Prussian blue", "#003153"], ["ultramarine", "#2A3A9C"], ["cobalt blue", "#0047AB"], ["cerulean", "#2A7AB8"], ["smalt", "#1F3F99"], ["indigo", "#2E2A6B"],
  ["midnight blue", "#191970"], ["Payne's grey", "#536878"], ["slate blue", "#6A5ACD"], ["lavender grey", "#C4C3D0"], ["verdigris teal", "#43B3AE"], ["deep teal", "#014D4E"],
  ["turquoise", "#30D5C8"], ["aquamarine", "#7FD8C4"], ["viridian", "#40826D"], ["phthalo green", "#123524"], ["bottle green", "#006A4E"], ["jade", "#00A86B"],
  ["emerald", "#50C878"], ["malachite", "#1F9E5A"], ["celadon sage", "#ACE1AF"], ["terre verte", "#6E8E6B"], ["moss green", "#8A9A5B"], ["sap green", "#507D2A"],
  ["olive ochre", "#8F8436"], ["chartreuse", "#B5D334"], ["lemon yellow", "#FFF44F"], ["cadmium yellow", "#FFE135"], ["Naples yellow", "#FADA5E"], ["saffron", "#F4C430"],
  ["Indian yellow", "#E3A857"], ["yellow ochre", "#CB9D06"], ["ochre gold", "#CC7722"], ["gold leaf", "#D4AF37"], ["raw sienna", "#C67C45"], ["burnt sienna", "#8A3324"],
  ["cadmium orange", "#ED872D"], ["terracotta", "#E2725B"], ["coral", "#F88379"], ["vermilion", "#E34234"], ["cadmium red", "#D10A1E"], ["Venetian red", "#A8211A"],
  ["alizarin crimson", "#B0263A"], ["carmine", "#960018"], ["maroon", "#5A0A14"], ["rose madder", "#D4507A"], ["shell pink", "#F2C9C2"], ["quinacridone magenta", "#8E3A59"],
  ["cobalt lilac", "#9C4DCC"], ["manganese purple", "#7A3F9E"], ["dioxazine purple", "#4B2C5E"], ["mauve", "#D8B4F0"], ["raw umber", "#826644"], ["burnt umber", "#6E260E"],
  ["sepia", "#704214"], ["Van Dyke brown", "#4E3524"], ["copper", "#B87333"], ["bronze", "#9C6B30"], ["parchment", "#F1E9D2"], ["bone white", "#F9F6EE"],
  ["lead white", "#EDEAE0"], ["pewter", "#8E9196"], ["graphite", "#41424C"], ["charcoal", "#36454F"], ["lamp black", "#242424"],
];
const PIGMENT_LAB = PIGMENTS.map(([name, hex]) => [name, labOf(hex)]);

/** the nearest painter pigment by ΔE2000, with "deep" / "pale" when the colour is much darker / lighter than it */
function pigmentName(hex) {
  const lab = labOf(hex);
  let best = null;
  for (const [name, plab] of PIGMENT_LAB) { const d = deltaE2000(lab, plab); if (!best || d < best.d) best = { name, d, L: plab[0] }; }
  const dl = lab[0] - best.L;
  const mod = best.d > 10 && dl < -12 && !/^(deep|midnight|lamp|charcoal|graphite)/.test(best.name) ? "deep " : best.d > 10 && dl > 12 && !/(white|parchment|pale)/.test(best.name) ? "pale " : "";
  return `${mod}${best.name}`;
}

module.exports = { rgbOf, hexOf, oklch, oklchOf, labOf, labOfRgb, deltaE2000, deltaE, luminance, contrast, labBin, labBinCentre, PIGMENTS, pigmentName };
