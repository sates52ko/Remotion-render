"use strict";
/**
 * cloud-extra-assets.js — the files a cloud still render needs beyond the config: every picture the SAMPLED scenes /
 * beats (and the scene they cross-fade from) reference, plus the film-level pictures a still can show anywhere.
 * Moved out of mute-test.js (Melies 1C) so it can be tested; mute-test.js requires it.
 *
 * Before 1C a Vox film's stills rendered with holes on the runner: meta.placeImages / meta.places (the book's own
 * backdrops), meta.artDirection.bgImage and the shared photoshop background were never uploaded, and a scene whose
 * transition blends the PREVIOUS scene in (transition.frames > 0, not only depthCarry) lacked that scene's pictures.
 */
const fs = require("fs");
const path = require("path");

const ASSET_RX = /^(?:public\/)?((?:scenes|images|assets|cutouts|media)\/[^\s"'<>]+\.(?:png|jpe?g|webp|svg))$/i;
const VOX_SHARED_BG = "public/broll-ocean-tanker/mo-photoshop-background.png";

function collectCloudExtraAssets(rootDir, config, sampledIds) {
  const isVox = Array.isArray(config?.beats);
  const list = Array.isArray(config?.scenes) ? config.scenes : isVox ? config.beats : [];
  const targets = [];
  list.forEach((sc, idx) => {
    if (!sc || !sampledIds.has(String(sc.id))) return;
    targets.push(sc);
    // a scene that blends the previous one in (a crossfade / depth carry) draws that scene's pictures too
    const blendsPrev = (sc.depthCarry || (sc.transition && Number(sc.transition.frames) > 0)) && idx > 0 && list[idx - 1];
    if (blendsPrev) targets.push(list[idx - 1]);
  });
  const found = new Set();
  const addIfThere = (rel) => {
    const abs = path.join(rootDir, "public", rel);
    if (fs.existsSync(abs) && fs.statSync(abs).isFile()) found.add(`public/${rel}`);
  };
  const walk = (v) => {
    if (!v) return;
    if (typeof v === "string") {
      const m = v.trim().split("\\").join("/").match(ASSET_RX);
      if (m) addIfThere(m[1]);
      return;
    }
    if (Array.isArray(v)) { v.forEach(walk); return; }
    if (typeof v === "object") Object.values(v).forEach(walk);
  };
  targets.forEach(walk);

  // film-level pictures (any sampled frame may show them): the book's places, its art-direction background
  const meta = config?.meta || {};
  const direct = (p) => {
    if (typeof p !== "string" || !p.trim()) return;
    addIfThere(p.trim().split("\\").join("/").replace(/^public\//, ""));
  };
  for (const p of Array.isArray(meta.placeImages) ? meta.placeImages : []) direct(p && typeof p === "object" ? p.path : p);
  for (const p of Object.values(meta.places && typeof meta.places === "object" ? meta.places : {})) direct(typeof p === "object" && p ? p.path : p);
  direct(meta.artDirection && meta.artDirection.bgImage && (typeof meta.artDirection.bgImage === "object" ? meta.artDirection.bgImage.path : meta.artDirection.bgImage));
  if (isVox) direct(VOX_SHARED_BG);
  return [...found].sort();
}

module.exports = { collectCloudExtraAssets, VOX_SHARED_BG };
