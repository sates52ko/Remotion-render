#!/usr/bin/env node
/**
 * cinema-audit.js — Phase 4 "Single-World Cinema" (2026-11-30): the craft report next to the mute test (it never
 * touches a mute bar, the sameness bar or a firewall rule). Deterministic, read-only, seconds.
 *
 *   node scripts/cinema-audit.js --slug=<slug> [--config=<path>] [--json] [--out=<file>]
 *
 * Eight areas (Area 8, Melies 3C: lib/qa-melies-craft.js, report only) (lib/cinema-metrics.js, lib/text-hygiene.js, lib/cinema-rules.js, lib/qa-layout-geometry.js):
 *   1. single world   — illustrated book: no flat rig; Flux images graded into the book's palette (artDirection)
 *   2. illustrated share + Flux images on screen (an illustrated book: >= 50 %, goal 60–75 %)
 *   3. composition    — shot-scale / place entropy, same shot+place runs (<= 2), one place <= 25 %
 *   4. text hygiene   — VO echo, name-plate repeats, structure leaks, overlap / edge / crop violations
 *   5. hero moments   — the bible's 5–8 moments, each staged in >= 2 consecutive picture beats
 *   6. card legibility — text cards <= 25 %
 * Writes books/<slug>/cinema-audit.json (make-book step, lookdev-preview). Exit 0 always unless --strict (then 1 on
 * any finding of a cinema book).
 */
"use strict";
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const args = Object.fromEntries(process.argv.slice(2).map((a) => { const m = a.match(/^--([^=]+)=(.*)$/); return m ? [m[1], m[2]] : [a.replace(/^--/, ""), true]; }));
const readJSON = (p, d = null) => { try { return JSON.parse(fs.readFileSync(p, "utf8").replace(/^﻿/, "")); } catch { return d; } };

const CM = require("./lib/cinema-metrics");
const TH = require("./lib/text-hygiene");
const CR = require("./lib/cinema-rules");
let GEO = null; try { GEO = require("./lib/qa-layout-geometry"); } catch { GEO = null; }

/** hero moment coverage: each moment's beat range holds >= 2 consecutive picture scenes (illustrated, or a rich told/cutout) */
function heroCoverage(config, bible) {
  const hero = CR.heroMomentsOf(bible);
  const scenes = Array.isArray(config && config.scenes) ? config.scenes : [];
  const idx = (s) => { const m = String(s.id || "").match(/(\d+)$/); return m ? Number(m[1]) : null; };
  const out = hero.map((h) => {
    if (!h.beats) return { title: h.title, covered: false, why: "no beat range" };
    const inRange = scenes.filter((s) => { const i = idx(s); return i != null && i >= h.beats[0] && i <= h.beats[1]; });
    let best = 0, run = 0;
    for (const s of inRange) {
      const k = CM.sceneKind(s);
      const picture = k === "illustrated" || (s.cutoutStage && s.cutoutStage.actors) || (k === "told" && CM.shotOf(s) !== "wide");
      run = picture ? run + 1 : 0; best = Math.max(best, run);
    }
    const textOnly = inRange.length && inRange.every((s) => ["textCard", "graphic"].includes(CM.sceneKind(s)));
    return { title: h.title, beats: h.beats, scenes: inRange.length, pictureRun: best, covered: best >= 2 && !textOnly, ...(textOnly ? { why: "carried by cards only" } : best < 2 ? { why: `longest picture run ${best} (< 2)` } : {}) };
  });
  return { count: hero.length, covered: out.filter((x) => x.covered).length, moments: out };
}

function audit(config, { book = null, bible = null, prompts = null } = {}) {
  const comp = CM.compositionOf(config);
  const findings = CM.compositionFindings(config, book).map((f) => ({ area: "composition", ...f }));
  const text = TH.textHygieneOf(config);
  for (const f of text.findings) findings.push({ area: "text", code: f.code, message: f.message });
  const geo = GEO ? GEO.layoutGeometry(config) : { violations: [], note: "qa-layout-geometry not available" };
  for (const v of geo.violations || []) findings.push({ area: "geometry", code: v.code, message: v.message });
  const hero = heroCoverage(config, bible);
  // Phase 5b: motion pacing (report)
  const motion = require("./lib/qa-motion-pacing").motionPacing(config);
  for (const f of motion.findings) findings.push({ area: "motion", code: f.code, message: f.message });
  // Area 8 (Melies 3C, report only): the wrong-cousin tells
  const craft = require("./lib/qa-melies-craft").meliesCraft(config, { prompts });
  for (const f of craft.findings) findings.push({ area: "meliesCraft", code: f.code, message: f.message });
  const cinema4 = Number(config && config.meta && config.meta.cinema) >= 4;
  if (cinema4 && hero.count < 5) findings.push({ area: "hero", code: "HERO_MOMENTS_MISSING", message: `${hero.count} hero moment(s) in the bible (5–8)` });
  for (const m of hero.moments) if (!m.covered) findings.push({ area: "hero", code: "HERO_MOMENT_THIN", message: `hero moment "${m.title}"${m.beats ? ` (beats ${m.beats[0]}–${m.beats[1]})` : ""}: ${m.why || "not staged as >= 2 picture beats"}` });
  const ad = (config && config.meta && config.meta.artDirection) || {};
  const illustrated = CM.isIllustratedBook(config, book);
  const summary = {
    singleWorld: { illustratedBook: illustrated, flatRigScenes: (comp.kinds.told || 0) + (comp.kinds.figure || 0), paletteGrade: ad.paletteGrade !== false },
    illustrated: { share: Number(comp.illustratedShare.toFixed(3)), fluxImages: comp.fluxImages, goal: CM.TARGETS.illustratedShareGoal },
    composition: { shots: comp.shots, shotEntropy: comp.shotEntropy, placeEntropy: comp.placeEntropy, topPlace: comp.topPlace, sameShotRuns: comp.runs.length, toldShare: Number(comp.toldShare.toFixed(3)) },
    text: { voEcho: text.echo, structureLeaks: text.structure, namePlateRepeatShare: Number(text.plates.share.toFixed(3)), geometryViolations: (geo.violations || []).length },
    hero: { count: hero.count, covered: hero.covered },
    cards: { textCardShare: Number(comp.textCardShare.toFixed(3)), max: CM.TARGETS.textCardShareMax },
    motion: { eventsPerMin: motion.eventsPerMin, deadStretches: motion.dead, kenBurnsRuns: motion.kenBurnsRuns },
    meliesCraft: craft.summary,
  };
  return { cinema: cinema4 ? 4 : 0, summary, hero, findings, geometry: geo };
}

function printAudit(r, label) {
  const s = r.summary, pc = (x) => `${Math.round((x || 0) * 100)}%`;
  console.log(`── cinema audit · ${label}${r.cinema ? " (cinema 4: binding in qa)" : " (advisory: book predates Phase 4)"}`);
  console.log(`  1 single world   ${s.singleWorld.illustratedBook ? `illustrated book · flat-rig scenes ${s.singleWorld.flatRigScenes}` : "vector-rig book"}`);
  console.log(`  2 illustrated    ${pc(s.illustrated.share)} of scenes · ${s.illustrated.fluxImages} Flux image(s)`);
  console.log(`  3 composition    shot entropy ${s.composition.shotEntropy} · place entropy ${s.composition.placeEntropy} · told ${pc(s.composition.toldShare)} · top place ${s.composition.topPlace ? `${s.composition.topPlace.id} ${pc(s.composition.topPlace.share)}` : "-"} · same-shot runs ${s.composition.sameShotRuns}`);
  console.log(`  4 text           VO echo ${s.text.voEcho.count}/${s.text.voEcho.of} (short echo ${s.text.voEcho.short.count}/${s.text.voEcho.short.of}) · plate repeats ${pc(s.text.namePlateRepeatShare)} · structure leaks ${s.text.structureLeaks} · geometry ${s.text.geometryViolations}`);
  console.log(`  5 hero moments   ${s.hero.covered}/${s.hero.count} staged as picture sequences`);
  console.log(`  6 cards          text cards ${pc(s.cards.textCardShare)} (max ${pc(s.cards.max)})`);
  if (s.motion) console.log(`  7 motion         ${s.motion.eventsPerMin} visual events / min · ${s.motion.deadStretches} dead stretch(es) > 4 s · ${s.motion.kenBurnsRuns} drift-only run(s)`);
  if (s.meliesCraft) console.log(`  8 melies craft   hard cuts ${pc(s.meliesCraft.hardCutShare)} of ${s.meliesCraft.transitions} transitions · marked looks ${pc(s.meliesCraft.markedShare)} (run ${s.meliesCraft.longestMarkedRun}) · axis flips ${s.meliesCraft.axisFlips} · dead on non-hero ${s.meliesCraft.deadOnNonHero} · buzzword prompts ${s.meliesCraft.buzzwordPrompts} · explain-ready ${pc(s.meliesCraft.readyOfAll)} of beats, ${s.meliesCraft.causalOpportunities} causal opportunit${s.meliesCraft.causalOpportunities === 1 ? "y" : "ies"}`);
  const by = {}; for (const f of r.findings) by[f.code] = (by[f.code] || 0) + 1;
  console.log(`  findings: ${r.findings.length}${r.findings.length ? ` — ${Object.entries(by).map(([k, n]) => `${k} ×${n}`).join(", ")}` : ""}`);
}

if (require.main === module) {
  const slug = args.slug ? String(args.slug) : null;
  const cfgPath = args.config ? path.resolve(String(args.config)) : slug ? path.join(ROOT, "books", slug, "config.antidote.json") : null;
  if (!cfgPath || !fs.existsSync(cfgPath)) { console.error("usage: node scripts/cinema-audit.js --slug=<slug> [--config=<path>] [--json] [--out=<file>] [--strict]"); process.exit(2); }
  const config = readJSON(cfgPath);
  const B = path.dirname(cfgPath);
  const book = readJSON(path.join(B, "book.json"), null) || (slug ? readJSON(path.join(ROOT, "books", slug, "book.json"), null) : null);
  const bible = readJSON(path.join(B, "story-bible.json"), null) || (slug ? readJSON(path.join(ROOT, "books", slug, "story-bible.json"), null) : null);
  const prompts = readJSON(path.join(B, "prompts.10x.json"), null) || (slug ? readJSON(path.join(ROOT, "books", slug, "prompts.10x.json"), null) : null);
  const r = audit(config, { book, bible, prompts });
  const out = args.out ? path.resolve(String(args.out)) : slug && !args.config ? path.join(ROOT, "books", slug, "cinema-audit.json") : null;
  if (out) { fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, JSON.stringify({ at: new Date().toISOString(), config: path.relative(ROOT, cfgPath).replace(/\\/g, "/"), ...r }, null, 2) + "\n"); }
  if (args.json) console.log(JSON.stringify(r, null, 2)); else printAudit(r, slug || path.basename(cfgPath));
  if (out && !args.json) console.log(`  → ${path.relative(ROOT, out).replace(/\\/g, "/")}`);
  process.exit(args.strict && r.cinema && r.findings.length ? 1 : 0);
}

module.exports = { audit, heroCoverage, printAudit };
