#!/usr/bin/env node
/**
 * explains-lint.js — Phase 6C: which explain beats draw HOW the thing works (lib/explains-lint.js). Report only.
 *   node scripts/explains-lint.js --slug=<slug> [--book-root=<checkout>] [--json] [--strict]
 * --strict exits 1 when a finding remains (for a caller that chooses to gate on it; nothing does by default —
 * EXPLAINS is "measured" in data/quality-policy.json).
 */
"use strict";
const fs = require("fs");
const path = require("path");
const L = require("./lib/explains-lint");

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const m = a.match(/^--([^=]+)(?:=(.*))?$/); return m ? [m[1], m[2] === undefined ? true : m[2]] : [a, true]; }));
const root = path.resolve(args["book-root"] || path.join(__dirname, ".."));
const slug = args.slug;
if (!slug) { console.error("usage: node scripts/explains-lint.js --slug=<slug> [--book-root=<checkout>] [--json] [--strict]"); process.exit(2); }
const file = path.join(root, "books", slug, "config.antidote.json");
let cfg;
try { cfg = JSON.parse(fs.readFileSync(file, "utf8").replace(/^﻿/, "")); } catch (e) { console.error(`cannot read ${file}: ${e.message}`); process.exit(2); }
const r = L.lintConfig(cfg);
if (args.json) { console.log(JSON.stringify(r, null, 2)); process.exit(args.strict && r.findings.length ? 1 : 0); }
console.log(`── explains lint · ${slug} · ${r.explainBeats}/${r.beats} explain beats · ready ${r.ready}${r.share == null ? "" : ` (${Math.round(r.share * 100)} %)`} · explain-ready of all beats ${Math.round(r.readyOfAll * 100)} %`);
for (const f of r.findings) console.log(`   · ${f.id} [${f.job}] ${f.problems.join(" | ")}`);
if (!r.findings.length) console.log("   every explain beat draws its mechanism");
console.log("   (report only — EXPLAINS is measured by the blind mute test; nothing here changes a bar)");
process.exit(args.strict && r.findings.length ? 1 : 0);
