/**
 * visual-sameness.js — how alike two FILMS look, frame for frame, the way a frame embedding sees a channel
 * (2026-11-23, YPP "inauthentic content"; S-CTS reads "Pulsar visual embeddings" next to the transcript).
 *
 * No model, no GPU: every sampled frame gets
 *   - a perceptual hash (pHash: grey → 32×32 box-average → DCT-II → the 8×8 low band without DC, median threshold →
 *     64 bits) — the frame's LAYOUT, robust to small moves and colour;
 *   - a colour histogram (4×4×4 RGB bins, L1-normalised) — the frame's PALETTE;
 *   - its dark share (pixels under 48/255) — the channel's black frames and cards.
 * Film against film: for each frame of A the nearest frame of B by Hamming distance (0…64 → 1…0), averaged both ways
 * ("layout"), and the mean histogram cosine over the same nearest pairs ("palette"). `alike` = (layout + palette) / 2.
 * Pure given decoded frames; the stills come from scripts/visual-sameness.js (render-stills on GitHub Actions).
 */
const PNG = require("./png-lite");
const CS = require("./color-science");

const N = 32;
const COS = (() => { const t = []; for (let u = 0; u < N; u++) { t[u] = []; for (let x = 0; x < N; x++) t[u][x] = Math.cos(((2 * x + 1) * u * Math.PI) / (2 * N)); } return t; })();

/** decoded image → { gray: Float64Array(32*32), hist: Float64Array(64), dark: number } */
function features(img) {
  const { width, height, channels, data } = img;
  const gray = new Float64Array(N * N), count = new Float64Array(N * N), hist = new Float64Array(64);
  let dark = 0;
  for (let y = 0; y < height; y++) {
    const by = Math.min(N - 1, Math.floor((y * N) / height));
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * channels;
      const r = data[i], g = channels >= 3 ? data[i + 1] : r, b = channels >= 3 ? data[i + 2] : r;
      const l = 0.299 * r + 0.587 * g + 0.114 * b;
      const bx = Math.min(N - 1, Math.floor((x * N) / width)), k = by * N + bx;
      gray[k] += l; count[k] += 1;
      hist[(r >> 6) * 16 + (g >> 6) * 4 + (b >> 6)] += 1;
      if (l < 48) dark++;
    }
  }
  for (let k = 0; k < N * N; k++) gray[k] = count[k] ? gray[k] / count[k] : 0;
  const px = width * height || 1;
  for (let k = 0; k < 64; k++) hist[k] /= px;
  return { gray, hist, dark: dark / px };
}

/**
 * Phase 6A: an 8×8×8 CIELAB histogram (512 bins, L1) of a decoded image — sampled every 3rd pixel, sRGB→Lab cached per
 * 6-bit colour. The 64-bin RGB histogram puts every dark film in the same few bins; Lab separates hue at equal lightness.
 */
const LAB_BIN_CACHE = new Map();
function histLab512(img) {
  const { width, height, channels, data } = img;
  const h = new Float64Array(512); let n = 0;
  for (let y = 1; y < height; y += 3) for (let x = 1; x < width; x += 3) {
    const i = (y * width + x) * channels;
    const r = data[i], g = channels >= 3 ? data[i + 1] : r, b = channels >= 3 ? data[i + 2] : r;
    const key = ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2);
    let k = LAB_BIN_CACHE.get(key);
    if (k === undefined) { k = CS.labBin(CS.labOfRgb((r >> 2) * 4 + 2, (g >> 2) * 4 + 2, (b >> 2) * 4 + 2)); LAB_BIN_CACHE.set(key, k); }
    h[k] += 1; n++;
  }
  for (let k = 0; k < 512; k++) h[k] /= n || 1;
  return h;
}
/** the same histogram with its a/b plane turned 180° (same lightness structure, opposite hues) — the palette's chance floor */
function rotateLab(h) { const o = new Float64Array(512); for (let k = 0; k < 512; k++) { const L = Math.floor(k / 64), a = Math.floor(k / 8) % 8, b = k % 8; o[L * 64 + (7 - a) * 8 + (7 - b)] = h[k]; } return o; }
const meanOf = (hs) => { const m = new Float64Array(hs[0].length); for (const h of hs) for (let k = 0; k < m.length; k++) m[k] += h[k] / hs.length; return m; };

/** 64-bit pHash as an array of 64 bits (0/1) */
function phash(gray) {
  // DCT-II rows then columns, only the 8×8 low band is needed
  const tmp = new Float64Array(N * 8);
  for (let y = 0; y < N; y++) for (let u = 0; u < 8; u++) { let s = 0; for (let x = 0; x < N; x++) s += gray[y * N + x] * COS[u][x]; tmp[y * 8 + u] = s; }
  const low = new Float64Array(64);
  for (let v = 0; v < 8; v++) for (let u = 0; u < 8; u++) { let s = 0; for (let y = 0; y < N; y++) s += tmp[y * 8 + u] * COS[v][y]; low[v * 8 + u] = s; }
  const vals = Array.from(low).slice(1); // without DC
  const sorted = vals.slice().sort((a, b) => a - b), med = sorted[sorted.length >> 1];
  return Array.from(low).map((v, i) => (i === 0 ? 0 : v > med ? 1 : 0));
}
const hamming = (a, b) => { let d = 0; for (let i = 0; i < 64; i++) if (a[i] !== b[i]) d++; return d; };
const cosine = (a, b) => { let d = 0, na = 0, nb = 0; for (let i = 0; i < a.length; i++) { d += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; } return na && nb ? d / Math.sqrt(na * nb) : 0; };

/**
 * Phase 5a (2026-12-01): an EDGE-ORIENTATION signature — 4×4 cells of the 32×32 grey frame, 8 gradient-direction bins
 * each (magnitude-weighted, 128 values): the framing and the drawing medium (a 2.39 matte, a split, ink hatching vs flat
 * fills) as a frame embedding sees them, independent of colour.
 */
function edgeSig(gray) {
  const out = new Float64Array(128);
  for (let y = 1; y < N - 1; y++) for (let x = 1; x < N - 1; x++) {
    const gx = gray[y * N + x + 1] - gray[y * N + x - 1], gy = gray[(y + 1) * N + x] - gray[(y - 1) * N + x];
    const m = Math.hypot(gx, gy); if (m < 4) continue;
    const a = (Math.atan2(gy, gx) + Math.PI) % Math.PI; // orientation, not direction
    const bin = Math.min(7, Math.floor((a / Math.PI) * 8)), cell = Math.min(3, Math.floor((y * 4) / N)) * 4 + Math.min(3, Math.floor((x * 4) / N));
    out[cell * 8 + bin] += m;
  }
  return out;
}

/** PNG buffer → one frame record */
function frameOf(buf) { const img = PNG.decode(buf); const f = features(img); return { hash: phash(f.gray), hist: f.hist, dark: f.dark, edge: edgeSig(f.gray), lab: histLab512(img) }; }

/**
 * Phase 6A: chance-corrected palette likeness of two films from their mean Lab histograms: the cosine above what any film
 * with the same lightness structure and opposite hues would score (every dark film shares its darkest bins).
 */
function excessPaletteOf(A, B) {
  if (!A.length || !B.length || !A[0].lab || !B[0].lab) return null;
  const ma = meanOf(A.map((f) => f.lab)), mb = meanOf(B.map((f) => f.lab));
  const pal = cosine(ma, mb), nul = (cosine(ma, rotateLab(mb)) + cosine(rotateLab(ma), mb)) / 2;
  return { paletteLab: pal, paletteLabChance: nul, excessPalette: clamp01((pal - nul) / Math.max(1e-6, 1 - nul)) };
}

// ── Phase 5a CALIBRATED sameness (report only; the old layout / palette / alike and their bar are unchanged) ──────────
// The old `layout` is a nearest-of-N Hamming similarity: two films with nothing in common still score ~0.55–0.65 on it
// (measured on the channel's own films), so `alike` can never approach 0. The calibrated measures subtract CHANCE,
// computed per pair from the films themselves: the same nearest-of-N search against B's frames with their hash bits
// (layout) / edge cells (edge) put through a fixed permutation — the bit and energy statistics kept, the structure gone.
const PERM64 = Array.from({ length: 64 }, (_, i) => (i === 0 ? 0 : 1 + ((i * 37 + 11) % 63)));
const PERM16 = [5, 10, 15, 0, 9, 14, 3, 4, 13, 2, 7, 8, 1, 6, 11, 12];
const permHash = (h) => PERM64.map((j) => h[j]);
const permEdge = (e) => { const o = new Float64Array(128); for (let c = 0; c < 16; c++) for (let b = 0; b < 8; b++) o[PERM16[c] * 8 + b] = e[c * 8 + b]; return o; };
const clamp01 = (x) => Math.max(0, Math.min(1, x));
/** the weights of trueSameness (documented in AGENT_LOG 2026-12-01; equal thirds — no measured reason to favour one) */
const TRUE_WEIGHTS = { layout: 1 / 3, palette: 1 / 3, edge: 1 / 3 };

function calibrated(A, B) {
  if (!A.length || !B.length) return null;
  const nearestLay = (X, Y, hashOf) => { let s = 0; for (const x of X) { let best = 65; for (const y of Y) { const d = hamming(x.hash, hashOf(y)); if (d < best) best = d; } s += 1 - best / 64; } return s / X.length; };
  const nearestEdge = (X, Y, edgeOf) => { let s = 0; for (const x of X) { let best = -1; for (const y of Y) { const c = cosine(x.edge, edgeOf(y)); if (c > best) best = c; } s += best; } return s / X.length; };
  const hasEdge = A[0].edge && B[0].edge;
  const lay = (nearestLay(A, B, (y) => y.hash) + nearestLay(B, A, (y) => y.hash)) / 2;
  const layNull = (nearestLay(A, B, (y) => permHash(y.hash)) + nearestLay(B, A, (y) => permHash(y.hash))) / 2;
  const edge = hasEdge ? (nearestEdge(A, B, (y) => y.edge) + nearestEdge(B, A, (y) => y.edge)) / 2 : null;
  const edgeNull = hasEdge ? (nearestEdge(A, B, (y) => permEdge(y.edge)) + nearestEdge(B, A, (y) => permEdge(y.edge))) / 2 : null;
  const excessLayout = clamp01((lay - layNull) / Math.max(1e-6, 1 - layNull));
  const excessEdge = hasEdge ? clamp01((edge - edgeNull) / Math.max(1e-6, 1 - edgeNull)) : null;
  return { layNull, excessLayout, edge, edgeNull, excessEdge };
}

/** two films (arrays of frame records) → { layout, palette, alike } */
function compareFilms(A, B) {
  if (!A.length || !B.length) return { layout: 0, palette: 0, alike: 0 };
  const oneWay = (X, Y) => {
    let lay = 0, pal = 0;
    for (const x of X) { let best = 65, who = Y[0]; for (const y of Y) { const d = hamming(x.hash, y.hash); if (d < best) { best = d; who = y; } } lay += 1 - best / 64; pal += cosine(x.hist, who.hist); }
    return { lay: lay / X.length, pal: pal / X.length };
  };
  const ab = oneWay(A, B), ba = oneWay(B, A);
  const layout = (ab.lay + ba.lay) / 2, palette = (ab.pal + ba.pal) / 2;
  const r3 = (x) => Math.round(x * 1000) / 1000;
  const c = calibrated(A, B);
  const extra = c ? {
    layoutChance: r3(c.layNull), excessLayout: r3(c.excessLayout),
    ...(c.excessEdge != null ? { edge: r3(c.edge), edgeChance: r3(c.edgeNull), excessEdge: r3(c.excessEdge) } : {}),
    trueSameness: r3(c.excessEdge != null ? TRUE_WEIGHTS.layout * c.excessLayout + TRUE_WEIGHTS.palette * palette + TRUE_WEIGHTS.edge * c.excessEdge : (c.excessLayout + palette) / 2),
  } : {};
  // Phase 6A: trueSamenessV2 = (excessLayout + excessPalette + excessEdge) / 3 — every axis chance-corrected (target <= 0.10)
  const xp = c ? excessPaletteOf(A, B) : null;
  if (xp) {
    Object.assign(extra, { paletteLab: r3(xp.paletteLab), paletteLabChance: r3(xp.paletteLabChance), excessPalette: r3(xp.excessPalette) });
    if (c.excessEdge != null) extra.trueSamenessV2 = r3((c.excessLayout + xp.excessPalette + c.excessEdge) / 3);
  }
  return { layout: r3(layout), palette: r3(palette), alike: r3((layout + palette) / 2), ...extra };
}

/** films: { id: [frames] } → { pairs: [{a, b, layout, palette, alike}], nearest: { id: {to, alike} }, dark: { id } } */
function compareAll(films) {
  const ids = Object.keys(films), pairs = [], nearest = {}, dark = {};
  for (const id of ids) { nearest[id] = { to: null, alike: 0 }; dark[id] = films[id].length ? Math.round((films[id].reduce((s, f) => s + f.dark, 0) / films[id].length) * 1000) / 1000 : 0; }
  for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
    const r = compareFilms(films[ids[i]], films[ids[j]]);
    pairs.push({ a: ids[i], b: ids[j], ...r });
    if (r.alike > nearest[ids[i]].alike) nearest[ids[i]] = { to: ids[j], alike: r.alike };
    if (r.alike > nearest[ids[j]].alike) nearest[ids[j]] = { to: ids[i], alike: r.alike };
  }
  return { pairs: pairs.sort((x, y) => y.alike - x.alike), nearest, dark };
}

const TRUE_TARGET_V2 = 0.1;
module.exports = { features, phash, hamming, cosine, frameOf, compareFilms, compareAll, edgeSig, calibrated, TRUE_WEIGHTS, N, histLab512, rotateLab, excessPaletteOf, TRUE_TARGET_V2 };
