#!/usr/bin/env node
/**
 * retention-diagnose.js — Phase 5c (2026-12-01): which KINDS of picture lose viewers, across every published Antidote
 * film with a retention curve (yt-analytics.js data) and its config in this checkout. Report only; it writes nothing
 * into any book.
 *
 *   node scripts/retention-diagnose.js [--slugs=a,b] [--json] [--min-seconds=120]
 *
 * For each film the retention curve is laid over its scenes (lib/yt-channel retentionByScene, the same attribution as
 * retention-map.js: a bucket's drop shared by the scenes inside it by time). Each scene is labelled along several
 * dimensions — scene kind (told / illustrated / text card / graphic / figure, lib/cinema-metrics.js), device, the
 * transition into it, whether it holds a > 4 s stretch with no visual event (lib/qa-motion-pacing.js), lighting,
 * atmosphere — and each label's drop per minute on screen is divided by the film's own average, so films of different
 * strength can be pooled: an index of 1.0 = average for its film, 1.3 = loses viewers 30 % faster than the rest of it.
 * Honest about resolution: one retention point covers ~20–25 s, several scenes. Read it as a direction, never a verdict.
 */
"use strict";
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const args = Object.fromEntries(process.argv.slice(2).map((a) => { const m = a.match(/^--([^=]+)=(.*)$/); return m ? [m[1], m[2]] : [a.replace(/^--/, ""), true]; }));
const readJSON = (p) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return null; } };

const CM = require("./lib/cinema-metrics");
const MP = require("./lib/qa-motion-pacing");

/** the labels of one scene along each dimension */
function labelsOf(scene) {
  const ev = MP.eventsOf(scene), D = scene.durationFrames || 0, stops = [...ev, D];
  let dead = false; for (let i = 1; i < stops.length; i++) if (stops[i] - stops[i - 1] > MP.DEAD_FRAMES) dead = true;
  return {
    kind: CM.sceneKind(scene),
    device: CM.deviceOf(scene) || (scene.told ? "told" : "figure"),
    transitionIn: (scene.transition && scene.transition.type) || "cut",
    motion: dead ? "dead > 4 s" : "moving",
    lighting: scene.lighting || "none",
    atmosphere: scene.atmosphere || "none",
  };
}
const DIMENSIONS = ["kind", "device", "transitionIn", "motion", "lighting", "atmosphere"];

/** pooled index table: { dim: [{label, films, seconds, index}] } — pure, for tests */
function pool(perFilm, minSeconds = 120) {
  const out = {};
  for (const dim of DIMENSIONS) {
    const acc = new Map();
    for (const f of perFilm) {
      const rows = f.byDim[dim] || [];
      const totalDrop = rows.reduce((s, r) => s + (r.dropPerMin || 0) * r.seconds, 0), totalSec = rows.reduce((s, r) => s + r.seconds, 0);
      const avg = totalSec ? totalDrop / totalSec : 0;
      if (!(avg > 0)) continue;
      for (const r of rows) {
        if (r.dropPerMin === null || r.dropPerMin === undefined) continue;
        const a = acc.get(r.kind) || { label: r.kind, films: 0, seconds: 0, w: 0 };
        a.films += 1; a.seconds += r.seconds; a.w += (r.dropPerMin / avg) * r.seconds;
        acc.set(r.kind, a);
      }
    }
    out[dim] = [...acc.values()].filter((a) => a.seconds >= minSeconds).map((a) => ({ label: a.label, films: a.films, seconds: Math.round(a.seconds), index: Number((a.w / a.seconds).toFixed(2)) })).sort((x, y) => y.index - x.index);
  }
  return out;
}

// ── Phase 6D: the HOOK (t = 0..60 s) and the film's DNA ─────────────────────────────────────────────────────────────
/** retention (audience watch ratio) at `sec` from a curve of [elapsed ratio, watch ratio] points (linear between) */
function retentionAt(curve, sec, durationSec) {
  if (!curve || !curve.length || !(durationSec > 0)) return null;
  const x = sec / durationSec, pts = curve.slice().sort((a, b) => a[0] - b[0]);
  if (x <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) if (x <= pts[i][0]) { const [x0, y0] = pts[i - 1], [x1, y1] = pts[i]; return y0 + ((y1 - y0) * (x - x0)) / Math.max(1e-9, x1 - x0); }
  return pts[pts.length - 1][1];
}
/** the first minute of one film: retention at 30 / 60 s, the share lost by 60 s, what kinds of picture filled it */
function hookOf(curve, durationSec, scenes = [], fps = 30) {
  const r0 = retentionAt(curve, 0, durationSec), r30 = retentionAt(curve, 30, durationSec), r60 = retentionAt(curve, 60, durationSec);
  const kinds = {};
  for (const s of scenes) {
    const a = s.fromFrame / fps, b = (s.fromFrame + s.durationFrames) / fps, sec = Math.max(0, Math.min(60, b) - Math.max(0, a));
    if (sec > 0) { const k = CM.sceneKind(s); kinds[k] = Math.round(((kinds[k] || 0) + sec) * 10) / 10; }
  }
  const r = (x) => (x == null ? null : Math.round(x * 1000) / 1000);
  return { ret0: r(r0), ret30: r(r30), ret60: r(r60), lost60: r0 && r60 != null ? r(1 - r60 / r0) : null, kinds };
}
/** the book's identity labels (BookVisualDNA telemetry) */
function dnaOf(book) {
  const d = book && book.visualDna;
  return { dna: d ? "dna" : "no-dna", medium: (d && d.medium) || "none", caption: d ? (d.captionRecipe ? "recipe" : "arch") : "channel", frame: (d && d.frame) || "none" };
}
/** hook rows grouped by a DNA label: mean retention at 30 / 60 s per group (pure, for tests) */
function hookTable(films, key = "dna") {
  const g = new Map();
  for (const f of films) { if (!f.hook || f.hook.ret60 == null) continue; const k = f.dna[key]; const a = g.get(k) || { label: k, films: 0, r30: 0, r60: 0, lost: 0 }; a.films++; a.r30 += f.hook.ret30; a.r60 += f.hook.ret60; a.lost += f.hook.lost60 || 0; g.set(k, a); }
  return [...g.values()].map((a) => ({ label: a.label, films: a.films, ret30: Number((a.r30 / a.films).toFixed(3)), ret60: Number((a.r60 / a.films).toFixed(3)), lost60: Number((a.lost / a.films).toFixed(3)) })).sort((x, y) => y.ret60 - x.ret60);
}

function main() {
  const auth = require("./lib/yt-auth");
  const ch = require("./lib/yt-channel");
  const data = path.join(auth.storeDir(), "data");
  const map = readJSON(path.join(data, "video-map.json")), vids = readJSON(path.join(data, "videos.json"));
  if (!map || !vids) throw new Error("no channel data yet: run  node scripts/yt-analytics.js all");
  const only = typeof args.slugs === "string" ? new Set(args.slugs.split(",")) : null;
  const perFilm = [];
  for (const m of map.matches || []) {
    if (only && !only.has(m.slug)) continue;
    const cfg = readJSON(path.join(ROOT, "books", m.slug, "config.antidote.json"));
    if (!cfg || !Array.isArray(cfg.scenes)) continue;
    const an = readJSON(path.join(data, "analytics", `${m.videoId}.json`));
    const video = (vids.videos || []).find((v) => v.id === m.videoId);
    if (!an || !an.retention || !an.retention.length || !video) continue;
    const fps = (cfg.meta && cfg.meta.fps) || 30;
    const curve = an.retention.map((r) => [r[0], r[1]]);
    const scenes = cfg.scenes.filter((s) => Number.isFinite(s.fromFrame) && Number.isFinite(s.durationFrames)).map((s) => ({ s, l: labelsOf(s) }));
    const byDim = {};
    for (const dim of DIMENSIONS) {
      const res = ch.retentionByScene(curve, scenes.map(({ s, l }) => ({ id: s.id, startSec: s.fromFrame / fps, endSec: (s.fromFrame + s.durationFrames) / fps, kind: l[dim] })), video.durationSec);
      byDim[dim] = res.byKind;
    }
    let book = readJSON(path.join(ROOT, "books", m.slug, "book.json"));
    if (!book) book = readJSON(path.join(path.dirname(ROOT), `wt-book-${m.slug}`, "books", m.slug, "book.json"));
    perFilm.push({ slug: m.slug, byDim, hook: hookOf(curve, video.durationSec, scenes.map(({ s }) => s), fps), dna: dnaOf(book) });
  }
  const table = pool(perFilm, Number(args["min-seconds"]) || 120);
  const hooks = { byDna: hookTable(perFilm, "dna"), byMedium: hookTable(perFilm, "medium"), byCaption: hookTable(perFilm, "caption") };
  if (args.json) { console.log(JSON.stringify({ films: perFilm.map((f) => ({ slug: f.slug, hook: f.hook, dna: f.dna })), table, hooks }, null, 2)); return; }
  console.log(`── retention diagnose · ${perFilm.length} Antidote film(s) with a curve and a config`);
  console.log("   index = drop per minute on screen ÷ the film's own average (1.00 = average; higher loses viewers faster)\n");
  for (const dim of DIMENSIONS) {
    console.log(`  ${dim}`);
    for (const r of table[dim]) console.log(`    ${String(r.label).padEnd(22)} ${r.index.toFixed(2).padStart(5)}  ${String(r.films).padStart(3)} film(s)  ${String(Math.round(r.seconds / 60)).padStart(4)} min`);
  }
  console.log("\n  HOOK (t = 0..60 s) — retention at 30 / 60 s; lost60 = share of the starting audience gone by 1:00");
  for (const f of perFilm.slice().sort((a, b) => (b.hook.ret60 || 0) - (a.hook.ret60 || 0))) {
    const top = Object.entries(f.hook.kinds).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([k, v]) => `${k} ${Math.round(v)} s`).join(", ");
    console.log(`    ${f.slug.padEnd(40)} 30 s ${f.hook.ret30 == null ? "—" : f.hook.ret30.toFixed(2)} · 60 s ${f.hook.ret60 == null ? "—" : f.hook.ret60.toFixed(2)} · lost ${f.hook.lost60 == null ? "—" : Math.round(f.hook.lost60 * 100) + " %"} · ${f.dna.medium} · ${top}`);
  }
  for (const [name, rows] of Object.entries(hooks)) { if (!rows.length) continue; console.log(`  hook ${name}: ${rows.map((r) => `${r.label} 60 s ${r.ret60.toFixed(2)} (${r.films})`).join(" · ")}`); }
  console.log("\n   Direction, not verdict: one retention point spans ~20–25 s; a label seen in few films is noise.");
}

if (require.main === module) { try { main(); } catch (e) { console.error(`retention-diagnose: ${e.message}`); process.exit(1); } }
module.exports = { labelsOf, pool, DIMENSIONS, retentionAt, hookOf, dnaOf, hookTable };
