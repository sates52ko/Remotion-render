#!/usr/bin/env node
/**
 * export-ypp-dossier.js — Phase 6D (2026-12-02): one READ-ONLY dossier of what is original in each film, for the
 * operator's YPP re-application (the 2026-11-23 appeal was rejected for "reused / repetitive content").
 *
 *   node scripts/export-ypp-dossier.js [--slugs=a,b,c | --published | --all] [--root=<checkout>] [--out=<dir>]
 *
 * Per book (from books/<slug>/ in --root and in every sibling ../wt-book-<slug>/ — the newest record wins): engine,
 * narrative form + opening + graphic skin, BookVisualDNA (medium, palette in pigment words, caption recipe, frame), the
 * number of the book's OWN images the film draws, authored storyboard beats, the sealed blind mute test (WRONG / dead /
 * ADDS / EXPLAINS), explain-ready beats (explains-lint), the producer's note, the title angles, the film length.
 * Channel: distinct media / caption recipes and the smallest palette ΔE2000 between DNA films, and the latest
 * visual-sameness report's closest pair. Writes <out>/dossier.md + dossier.json (default audit/ypp-dossier/<date>/;
 * audit/ is not committed). Never writes under books/, never edits a published book, never calls a model.
 */
"use strict";
const fs = require("fs");
const path = require("path");

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const m = a.match(/^--([^=]+)(?:=(.*))?$/); return m ? [m[1], m[2] === undefined ? true : m[2]] : [a, true]; }));
const ROOT = path.resolve(typeof args.root === "string" ? args.root : path.join(__dirname, ".."));
const PARENT = path.dirname(ROOT);
const rj = (p) => { try { return JSON.parse(fs.readFileSync(p, "utf8").replace(/^﻿/, "")); } catch { return null; } };
const today = new Date().toISOString().slice(0, 10);

/** every place a book's folder lives: this checkout, the main checkout, the book worktrees */
function bookDirs(slug) {
  const c = [path.join(ROOT, "books", slug), path.join(PARENT, `wt-book-${slug}`, "books", slug), path.join(PARENT, "test", "books", slug)];
  try { for (const d of fs.readdirSync(PARENT)) if (d.startsWith(`wt-book-${slug}`)) c.push(path.join(PARENT, d, "books", slug)); } catch { /* none */ }
  return [...new Set(c)].filter((d) => fs.existsSync(path.join(d, "book.json")));
}
function newest(slug) {
  const ds = bookDirs(slug);
  if (!ds.length) return null;
  return ds.map((d) => { let t = 0; try { t = fs.statSync(path.join(d, "book.json")).mtimeMs; } catch { /* 0 */ } const cfg = fs.existsSync(path.join(d, "config.antidote.json")) ? 1 : 0; return { d, t: t + cfg * 1e13 }; }).sort((a, b) => b.t - a.t)[0].d;
}
function publishedSlugs() {
  try { return [...new Set([...fs.readFileSync(path.join(ROOT, "PUBLISHED_BOOKS.md"), "utf8").matchAll(/\|\s*\d+\s*\|\s*`([a-z0-9-]+)`/g)].map((m) => m[1]))]; } catch { return []; }
}
function allSlugs() {
  const s = new Set();
  const scan = (dir) => { try { for (const d of fs.readdirSync(dir)) if (fs.existsSync(path.join(dir, d, "book.json"))) s.add(d); } catch { /* none */ } };
  scan(path.join(ROOT, "books")); scan(path.join(PARENT, "test", "books"));
  try { for (const d of fs.readdirSync(PARENT)) { const m = /^wt-book-(.+?)(-10x)?$/.exec(d); if (m) scan(path.join(PARENT, d, "books")); } } catch { /* none */ }
  return [...s].sort();
}

/** the distinct Flux / book images a config draws */
function imagesOf(cfg) {
  const set = new Set();
  const walk = (o, d = 0) => { if (!o || d > 12) return; if (typeof o === "string") { if (/^(scenes|images|flux|books)\/.+\.(png|jpe?g|webp)$/i.test(o) || /public\/scenes\//.test(o)) set.add(o); return; } if (Array.isArray(o)) { o.forEach((x) => walk(x, d + 1)); return; } if (typeof o === "object") for (const v of Object.values(o)) walk(v, d + 1); };
  walk(cfg && cfg.scenes);
  return set.size;
}
function authoredBeats(dir) {
  let n = 0;
  try { for (const f of fs.readdirSync(path.join(dir, "storyboard"))) if (/^authored-\d+\.json$/.test(f)) { const a = rj(path.join(dir, "storyboard", f)); n += Array.isArray(a) ? a.length : Array.isArray(a && a.beats) ? a.beats.length : 0; } } catch { /* none */ }
  return n;
}
function muteOf(dir) {
  const m = rj(path.join(dir, "mute-test.json"));
  const runs = (m && m.runs) || [];
  const r = runs.filter((x) => x && x.sealed).pop() || runs.pop();
  if (!r) return null;
  const T = r.totals || {};
  return { label: r.label, n: r.n, wrong: T.WRONG || 0, dead: r.dead ?? null, adds: T.ADDS || 0, explains: T.EXPLAINS ?? null, pass: !!r.pass, sealed: !!r.sealed };
}

function record(slug) {
  const dir = newest(slug);
  if (!dir) return { slug, missing: true };
  const book = rj(path.join(dir, "book.json")) || {};
  const cfg = rj(path.join(dir, "config.antidote.json")) || rj(path.join(dir, "config.vox.json"));
  const meta = rj(path.join(dir, "youtube-meta.json")) || {};
  const dna = book.visualDna || null;
  let explains = null;
  try { if (cfg && cfg.scenes) { const r = require("./lib/explains-lint").lintConfig(cfg); explains = { readyOfAll: r.readyOfAll, explainBeats: r.explainBeats, ready: r.ready }; } } catch { /* report without it */ }
  const lastFrame = cfg && Array.isArray(cfg.scenes) ? cfg.scenes.reduce((m, s) => Math.max(m, (s.fromFrame || 0) + (s.durationFrames || 0)), 0) : cfg && Array.isArray(cfg.beats) ? cfg.beats.reduce((m, b) => Math.max(m, (b.fromFrame || 0) + (b.durationFrames || 0)), 0) : 0;
  return {
    slug, source: path.relative(PARENT, dir).replace(/\\/g, "/"), title: book.title || null, author: book.author || null, engine: book.engine || null,
    form: (book.form && book.form.key) || null, opening: book.opening ? [book.opening.hook, book.opening.naming, book.opening.promise].filter(Boolean).join("/") : null,
    skin: book.skin ? [book.skin.caption, book.skin.plate, book.skin.font].filter(Boolean).join("/") : null,
    dna: dna ? { medium: dna.medium, palette: dna.paletteWords || null, caption: dna.captionRecipe ? Object.values(dna.captionRecipe).join(".") : dna.caption || null, frame: dna.frame } : null,
    ownImages: cfg ? imagesOf(cfg) : 0, authoredBeats: authoredBeats(dir), mute: muteOf(dir), explains,
    producerNote: !!(cfg && cfg.meta && cfg.meta.take && cfg.meta.take.note), titleAngles: Array.isArray(meta.titleAngles) ? meta.titleAngles.length : 0,
    minutes: lastFrame ? Math.round((lastFrame / 30 / 60) * 10) / 10 : null,
  };
}

function channel(rows) {
  const DNA = require("./lib/visual-dna");
  const dnaRows = rows.filter((r) => r.dna);
  const pals = dnaRows.map((r) => { const b = rj(path.join(PARENT, r.source, "book.json")); return b && b.visualDna && b.visualDna.palette ? { slug: r.slug, tri: DNA.triadOf(b.visualDna.palette) } : null; }).filter(Boolean);
  let minDE = null, pair = null;
  for (let i = 0; i < pals.length; i++) for (let j = i + 1; j < pals.length; j++) { const d = DNA.triadDistance(pals[i].tri, pals[j].tri); if (minDE === null || d < minDE) { minDE = d; pair = [pals[i].slug, pals[j].slug]; } }
  let sameness = null;
  try {
    const base = path.join(ROOT, "audit", "visual-sameness");
    const files = fs.readdirSync(base).map((d) => path.join(base, d, "visual-sameness.json")).filter((f) => fs.existsSync(f)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
    const v = files.length ? rj(files[0]) : null;
    const pairs = (v && v.pairs) || [];
    const top = pairs.filter((p) => typeof p.trueSamenessV2 === "number").sort((a, b) => b.trueSamenessV2 - a.trueSamenessV2)[0];
    if (top) sameness = { report: path.relative(ROOT, files[0]).replace(/\\/g, "/"), pair: [top.a, top.b], trueSamenessV2: top.trueSamenessV2 };
  } catch { /* no report */ }
  return { books: rows.length, dnaBooks: dnaRows.length, media: new Set(dnaRows.map((r) => r.dna.medium)).size, captionRecipes: new Set(dnaRows.map((r) => r.dna.caption)).size, minPaletteDeltaE: minDE === null ? null : Math.round(minDE * 10) / 10, closestPalettes: pair, sameness };
}

function md(rows, ch) {
  const pct = (x) => (x == null ? "—" : `${Math.round(x * 100)} %`);
  const L = [`# YPP dossier — what is original in each film (${today})`, "", "Read-only export (scripts/export-ypp-dossier.js). Every number below is read from the book's own records.", "",
    "## Channel", "", `- Books: ${ch.books} · with their own BookVisualDNA: ${ch.dnaBooks} · distinct media: ${ch.media} · distinct caption hands: ${ch.captionRecipes}`,
    `- Smallest palette distance between two DNA films: ${ch.minPaletteDeltaE == null ? "—" : `ΔE2000 ${ch.minPaletteDeltaE}`}${ch.closestPalettes ? ` (${ch.closestPalettes.join(" ↔ ")})` : ""}`,
    `- Closest pair in the latest frame-sameness report: ${ch.sameness ? `${ch.sameness.pair.join(" ↔ ")} — trueSamenessV2 ${pct(ch.sameness.trueSamenessV2)} (${ch.sameness.report})` : "—"}`, "",
    "## Films", "", "| Book | Engine | Form / opening | Own visual identity | Own images | Authored beats | Blind mute test (sealed) | Explain-ready | Note | Angles | Min |", "|---|---|---|---|---|---|---|---|---|---|---|"];
  for (const r of rows) {
    if (r.missing) { L.push(`| \`${r.slug}\` | — | not found in any checkout | | | | | | | | |`); continue; }
    const m = r.mute ? `${r.mute.pass ? "PASS" : "FAIL"} · WRONG ${r.mute.wrong} · dead ${r.mute.dead ?? "—"} · ADDS ${r.mute.adds}/${r.mute.n} · EXPLAINS ${r.mute.explains ?? "—"}` : "—";
    const id = r.dna ? `${r.dna.medium}; ${r.dna.palette || ""}; caption ${r.dna.caption}; ${r.dna.frame}` : r.skin ? `skin ${r.skin}` : "—";
    L.push(`| **${r.title || r.slug}** — ${r.author || ""} | ${r.engine || "—"} | ${[r.form, r.opening].filter(Boolean).join(" · ") || "—"} | ${id} | ${r.ownImages} | ${r.authoredBeats} | ${m} | ${r.explains ? pct(r.explains.readyOfAll) : "—"} | ${r.producerNote ? "yes" : "—"} | ${r.titleAngles} | ${r.minutes ?? "—"} |`);
  }
  L.push("", "_Nothing here is a verdict: the bars live in data/quality-policy.json; this is the evidence of what each film made for itself._");
  return L.join("\n");
}

function main() {
  const slugs = typeof args.slugs === "string" ? args.slugs.split(",").map((s) => s.trim()).filter(Boolean) : args.all ? allSlugs() : publishedSlugs();
  if (!slugs.length) { console.error("no books (use --slugs=a,b | --published | --all)"); process.exit(2); }
  const rows = slugs.map(record);
  const ch = channel(rows.filter((r) => !r.missing));
  const out = path.resolve(typeof args.out === "string" ? args.out : path.join(ROOT, "audit", "ypp-dossier", today));
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, "dossier.json"), JSON.stringify({ at: today, channel: ch, films: rows }, null, 2) + "\n");
  fs.writeFileSync(path.join(out, "dossier.md"), md(rows, ch) + "\n");
  console.log(`✓ YPP dossier · ${rows.length} book(s) (${rows.filter((r) => r.missing).length} not found) · DNA ${ch.dnaBooks} · → ${path.relative(ROOT, out) || out}/dossier.{md,json}`);
}

if (require.main === module) main();
module.exports = { record, channel, md, imagesOf, publishedSlugs, allSlugs };
