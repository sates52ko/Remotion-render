"use strict";
/**
 * stills-assets.js — the public/ images a stills manifest's frames need (Phase 6a, 2026-12-02).
 * visual-sameness.js renders frames of OTHER books on GitHub Actions; the stills bundle carries code, not public/, so
 * every Flux image a sampled scene reads has to travel with the manifest or the cloud frame shows an empty slot.
 *
 *   collectStillAssets({ engine, config, frames, publicRoot, codeRoot, margin }) → { extra, extraFiles, images, missing }
 *     - Antidote: referencedImages(scene) (lib/v2-narrative-lint.js — the ONE list of 10x image fields) + every
 *       cutoutStage.actors[].poses[].image;  Vox: beats[].images[].{path,cut} + bgImage;  both: any other string field
 *       that names a public/ image file (a catch-all for fields added later).
 *     - only scenes/beats within `margin` frames of a sampled frame (a film has 100–200 images; 24 frames need few).
 *     - only files that exist under publicRoot; a file inside codeRoot travels as manifest `extra` (repo path), one
 *       outside it (a book in its own worktree) as `extraFiles` {"public/<rel>": "<absolute source>"}.
 */
const fs = require("fs");
const path = require("path");

const IMG_RE = /\.(png|jpe?g|webp|gif|svg)$/i;

function antidoteSceneImages(scene) {
  const out = new Set();
  try { for (const r of require("./v2-narrative-lint").referencedImages(scene)) out.add(r); } catch { /* lint unavailable: catch-all below */ }
  for (const a of scene?.cutoutStage?.actors ?? []) for (const p of a?.poses ?? []) if (typeof p?.image === "string" && p.image.trim()) out.add(p.image.trim());
  return out;
}
function voxBeatImages(beat) {
  const out = new Set();
  const add = (p) => { if (typeof p === "string" && p.trim()) out.add(p.trim()); };
  for (const im of Array.isArray(beat?.images) ? beat.images : []) { add(im?.path); add(im?.cut); }
  add(beat?.bgImage?.path); add(beat?.image); add(beat?.props?.image); add(beat?.props?.asset);
  return out;
}
/** every string value that looks like a public/-relative image path (skips urls and data: uris) */
function walkImageStrings(node, out, depth = 0) {
  if (depth > 12 || node == null) return out;
  if (typeof node === "string") { const s = node.trim(); if (IMG_RE.test(s) && !/^(https?:|data:)/i.test(s) && s.length < 300) out.add(s); return out; }
  if (Array.isArray(node)) { for (const v of node) walkImageStrings(v, out, depth + 1); return out; }
  if (typeof node === "object") for (const v of Object.values(node)) walkImageStrings(v, out, depth + 1);
  return out;
}

function collectStillAssets({ engine, config, frames = null, publicRoot, codeRoot, margin = 90 } = {}) {
  const units = engine === "antidote" ? (config?.scenes || []) : (config?.beats || []);
  const near = (u) => {
    if (!Array.isArray(frames) || !frames.length) return true;
    const a = Number(u?.fromFrame), d = Number(u?.durationFrames);
    if (!Number.isFinite(a) || !Number.isFinite(d)) return true;
    return frames.some((f) => f >= a - margin && f <= a + d + margin);
  };
  const refs = new Set();
  for (const u of units) {
    if (!u || typeof u !== "object" || !near(u)) continue;
    for (const r of engine === "antidote" ? antidoteSceneImages(u) : voxBeatImages(u)) refs.add(r);
    walkImageStrings(u, refs);
  }
  const extra = [], extraFiles = {}, images = [], missing = [];
  const code = path.resolve(codeRoot) + path.sep;
  for (const r of [...refs].sort()) {
    const rel = r.replace(/\\/g, "/").replace(/^\/+/, "").replace(/^public\//, "");
    if (rel.split("/").includes("..")) continue;
    const abs = path.resolve(publicRoot, rel);
    let ok = false; try { ok = fs.statSync(abs).isFile(); } catch {}
    if (!ok) { missing.push(rel); continue; }
    images.push(rel);
    if ((abs + "").toLowerCase().startsWith(code.toLowerCase())) extra.push(path.relative(codeRoot, abs).split(path.sep).join("/"));
    else extraFiles[`public/${rel}`] = abs;
  }
  return { extra, extraFiles, images, missing };
}

module.exports = { collectStillAssets, antidoteSceneImages, voxBeatImages, walkImageStrings };
