#!/usr/bin/env node
/**
 * plan-visual-dna.js — Phase 5a BookVisualDNA (lib/visual-dna.js).
 *
 *   node scripts/plan-visual-dna.js plan  --slug=<slug> [--medium=<id>] [--frame=fullBleed16x9|matBoard]
 *                                         [--caption=<style>] [--polarity=dark|light] [--write]
 *        the book's DNA (medium, palette allocated away from every registered film, frame, caption); --write puts it in
 *        books/<slug>/book.json "visualDna" and registers the book (data/visual-dna-registry.json)
 *   node scripts/plan-visual-dna.js check --slug=<slug>          the DNA against the registry (exit 1 on a problem)
 *   node scripts/plan-visual-dna.js measure --dir=<stills raw dir> [--dir=…]   register films' MEASURED colour
 *        fingerprints from visual-sameness stills (<film>-f<frame>.png): the mean 64-bin histogram per film
 *   node scripts/plan-visual-dna.js list                          the registry
 *   node scripts/plan-visual-dna.js simulate [--books=100]        Phase 6A acceptance: plan N books in a row, count
 *        role-matched triad collisions (ΔE2000 < 13.5) inside the 24-book window (exit 1 on any)
 * Phase 6A (2026-12-02): palettes are OKLCH layers allocated by CIEDE2000 against the registry PLUS every DNA planned in
 * this checkout and in sibling ../wt-book-* worktrees (lib/visual-dna.js readRegistryWithWorktrees).
 * storyboard.js prep calls `plan --write` for a new cinema book that has no DNA yet.
 */
"use strict";
const fs = require("fs");
const path = require("path");
const DNA = require("./lib/visual-dna");

const ROOT = path.resolve(__dirname, "..");
const argv = process.argv.slice(3);
const args = {};
for (const a of argv) { const m = a.match(/^--([^=]+)=(.*)$/); if (m) { if (m[1] === "dir") (args.dir = args.dir || []).push(m[2]); else args[m[1]] = m[2]; } else args[a.replace(/^--/, "")] = true; }
const cmd = process.argv[2];
const readJSON = (p, d = null) => { try { return JSON.parse(fs.readFileSync(p, "utf8").replace(/^﻿/, "")); } catch { return d; } };
const pct = (x) => `${Math.round(x * 100)} %`;

function writeRegistry(reg) {
  const out = { note: "Phase 5a (2026-12-01): every film's colour fingerprint (64-bin RGB, L1) — `measured` from stills or `planned` from a BookVisualDNA palette; lib/visual-dna.js allocates new palettes away from these.", films: reg.films };
  fs.mkdirSync(path.dirname(DNA.REGISTRY_FILE(ROOT)), { recursive: true });
  fs.writeFileSync(DNA.REGISTRY_FILE(ROOT), JSON.stringify(out, null, 1) + "\n");
}

function plan(slug, { write = false } = {}) {
  const bookPath = path.join(ROOT, "books", slug, "book.json");
  const book = readJSON(bookPath, null);
  if (!book) { console.error(`✗ books/${slug}/book.json missing`); process.exit(1); }
  // Phase 6A: the registry + every DNA already planned here and in sibling book worktrees
  const reg = DNA.readRegistryWithWorktrees(ROOT);
  const today = new Date().toISOString().slice(0, 10);
  const dna = DNA.planDna({ slug, book, registry: reg, opts: { medium: args.medium, frame: args.frame, caption: args.caption, polarity: args.polarity, at: write ? today : undefined } });
  console.log(`── visual DNA · ${slug}`);
  console.log(`   medium   ${dna.medium} — ${dna.label}`);
  console.log(`   Flux     "${dna.artLock}"`);
  console.log(`   palette  ${dna.polarity} · bg ${dna.palette.bg} · surface ${dna.palette.surface} · ink ${dna.palette.ink} · accent ${dna.palette.accent}`);
  console.log(`   nearest  ${dna.nearest.slug || "-"} ΔE2000 ${dna.nearest.deltaE ?? "-"} · window min ${dna.windowMin ?? "-"} over the last ${dna.windowSize} book(s) (target >= ${DNA.TRIAD_TARGET})${dna.meetsTarget ? "" : "  ⚠ under target"}`);
  console.log(`   frame    ${dna.frame} · caption ${dna.caption} · recipe ${dna.captionRecipe ? Object.values(dna.captionRecipe).join(".") : "-"} · texture ${dna.texture} · fonts ${dna.fonts.display} / ${dna.fonts.body} · light ${dna.light}`);
  if (write) {
    book.visualDna = dna;
    fs.writeFileSync(bookPath, JSON.stringify(book, null, 2) + "\n");
    writeRegistry(DNA.registerFilm(DNA.readRegistry(ROOT), slug, { source: "planned", medium: dna.medium, caption: dna.caption, captionRecipe: dna.captionRecipe, cinematography: dna.cinematography, frame: dna.frame, light: dna.light, palette: dna.palette, triad: dna.triad, hist: dna.fingerprint, at: today }));
    console.log(`✓ books/${slug}/book.json visualDna · data/visual-dna-registry.json`);
  }
  return dna;
}

if (cmd === "plan") {
  if (!args.slug) { console.error("usage: plan --slug=<slug> [--write]"); process.exit(2); }
  plan(String(args.slug), { write: !!args.write });
} else if (cmd === "check") {
  const book = readJSON(path.join(ROOT, "books", String(args.slug), "book.json"), {}) || {};
  const probs = DNA.dnaProblems(book.visualDna, DNA.readRegistryWithWorktrees(ROOT), String(args.slug));
  if (!book.visualDna) { console.log(`· ${args.slug}: no visualDna (a book before Phase 5a)`); process.exit(0); }
  probs.forEach((p) => console.error(`  ✗ ${p}`));
  console.log(probs.length ? `✗ ${probs.length} DNA problem(s)` : "✓ DNA ok");
  process.exit(probs.length ? 1 : 0);
} else if (cmd === "measure") {
  const VS = require("./lib/visual-sameness");
  const dirs = args.dir || [];
  if (!dirs.length) { console.error("usage: measure --dir=<raw stills dir> [--dir=…]"); process.exit(2); }
  const films = {};
  for (const d of dirs) for (const f of fs.readdirSync(d).filter((x) => x.endsWith(".png"))) {
    const m = f.match(/^(.+)-f\d+\.png$/); if (!m) continue;
    try { (films[m[1]] = films[m[1]] || []).push(VS.frameOf(fs.readFileSync(path.join(d, f))).hist); } catch (e) { console.error(`  ✗ ${f}: ${e.message}`); }
  }
  let reg = DNA.readRegistry(ROOT);
  for (const [slug, hs] of Object.entries(films)) {
    const mean = new Array(64).fill(0); for (const h of hs) for (let i = 0; i < 64; i++) mean[i] += h[i] / hs.length;
    const prev = (reg.films || {})[slug];
    if (prev && prev.source === "planned") continue; // a planned book is re-measured only once it is rendered (explicit)
    reg = DNA.registerFilm(reg, slug, { source: "measured", frames: hs.length, hist: mean.map((v) => Math.round(v * 10000) / 10000), at: new Date().toISOString().slice(0, 10) });
    console.log(`  ✓ ${slug}: ${hs.length} frames`);
  }
  writeRegistry(reg);
  console.log(`✓ data/visual-dna-registry.json — ${Object.keys(reg.films).length} film(s)`);
} else if (cmd === "simulate") {
  // Phase 6A acceptance: plan N books in a row on top of the registry; count role-matched triad collisions in the window
  const n = Number(args.books) || 100;
  let reg = DNA.readRegistry(ROOT); const books = []; const t0 = Date.now();
  for (let i = 0; i < n; i++) { const slug = `sim-${i}`, at = `2099-${String(1 + Math.floor(i / 28)).padStart(2, "0")}-${String(1 + (i % 28)).padStart(2, "0")}`; const d = DNA.planDna({ slug, registry: reg, opts: { at } }); books.push(d); reg = DNA.registerFilm(reg, slug, { source: "planned", medium: d.medium, caption: d.caption, captionRecipe: d.captionRecipe, frame: d.frame, light: d.light, palette: d.palette, triad: d.triad, at }); }
  const CR = require("./lib/caption-recipe");
  let coll = 0, minD = Infinity, comp = 0, capColl = 0;
  for (let i = 0; i < n; i++) for (let j = Math.max(0, i - DNA.WINDOW); j < i; j++) { const x = DNA.triadDistance(books[i].triad, books[j].triad); minD = Math.min(minD, x); if (x < DNA.TRIAD_TARGET) coll++; if (CR.recipeDistance(books[i].captionRecipe, books[j].captionRecipe) < CR.MIN_AXES) capColl++; comp = Math.max(comp, DNA.dnaSimilarity(books[i], books[j])); }
  console.log(`── DNA simulation · ${n} books · window ${DNA.WINDOW} · ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  console.log(`   collisions (triad ΔE2000 < ${DNA.TRIAD_TARGET}): ${coll} · window min ΔE ${minD.toFixed(1)} · media used ${new Set(books.map((b) => b.medium)).size}/${DNA.MEDIUM_IDS.length} · max composite likeness ${comp}`);
  console.log(`   captions: ${new Set(books.map((b) => CR.keyOf(b.captionRecipe))).size}/${n} distinct recipes · window pairs closer than ${CR.MIN_AXES} axes: ${capColl} · recipe space ${CR.allRecipes({ display: '"Inter"', body: '"Inter"' }).length}`);
  process.exit(coll || capColl ? 1 : 0);
} else if (cmd === "list") {
  const reg = DNA.readRegistry(ROOT);
  for (const [slug, f] of Object.entries(reg.films || {})) console.log(`  ${slug.padEnd(40)} ${String(f.source).padEnd(9)} ${f.medium || ""} ${f.caption || ""}`);
} else {
  console.error("usage: node scripts/plan-visual-dna.js plan|check|measure|simulate|list …"); process.exit(2);
}

module.exports = { plan };
