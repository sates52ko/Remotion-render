#!/usr/bin/env node
// Pre-render check: every asset a config references must exist in public/.
//
// Melies 1C: this used to look only at beat.images[].{path,cut}. A film also points at pictures in props.cinema.{right,
// cut, cuts}, meta.places / meta.placeImages (the book's own backdrops), meta.artDirection.bgImage, ... — all missed, so
// a missing plate surfaced as a blank frame on the runner. It now walks the WHOLE config like render-bundle.js's
// assetsFromConfig (every string that ends in an asset extension), for a Vox or an Antidote config alike.
const fs = require("fs");
const path = require("path");
const { rel } = require("./lib/paths");

// the same pattern as lib/render-bundle.js (ASSET_RE): an image / video / audio file name
const ASSET_RE = /\.(png|jpe?g|webp|gif|svg|mp4|webm|mov|m4a|mp3|wav)$/i;
const BG = "broll-ocean-tanker/mo-photoshop-background.png";

/** every public/-relative asset path a config names (a string anywhere in it that ends in an asset extension) */
function assetsFromConfig(cfg) {
  const found = new Set();
  (function walk(v) {
    if (typeof v === "string") {
      const s = v.trim().split("\\").join("/");
      if (!ASSET_RE.test(s) || /^[a-z]+:\/\//i.test(s) || s.startsWith("data:") || s.includes("\n")) return;
      found.add(s.replace(/^public\//, ""));
    } else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  })(cfg);
  return found;
}

/** { refs, missing } for a parsed config; `pub` = the public/ directory */
function verify(cfg, pub, { vox = Array.isArray(cfg && cfg.beats) } = {}) {
  const refs = assetsFromConfig(cfg);
  if (vox) refs.add(BG); // every Vox film draws the shared desk background
  const missing = [];
  for (const r of refs) {
    const p = path.join(pub, r);
    if (!fs.existsSync(p) || fs.statSync(p).size < 100) missing.push(r);
  }
  return { refs, missing };
}

module.exports = { assetsFromConfig, verify };

if (require.main === module) {
  const cfgPath = process.argv[2] || rel.voxConfig("single-dad-dilemma");
  const cfg = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
  const pub = path.join(__dirname, "..", "public");
  const { refs, missing } = verify(cfg, pub);
  console.log(`refs: ${refs.size}  missing: ${missing.length}`);
  if (missing.length) { missing.slice(0, 40).forEach((m) => console.log("  MISSING " + m)); process.exit(1); }
  console.log("✓ all referenced assets present");
}
