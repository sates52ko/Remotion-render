#!/usr/bin/env node
/**
 * portrait-grounding.js — does every announced part of the recording talk about the person its prompt named?
 * (2026-12-05, North Woods: "Portrait seven, Lillian S." told the nurse Ana's story; Lillian's own chapters were never told.)
 *
 *   node scripts/portrait-grounding.js --slug=<slug> [--book-root=<checkout>]            → books/<slug>/portrait-grounding.json (exit 1 on REVIEW)
 *   node scripts/portrait-grounding.js --slug=<slug> --dry                                 measure only, write nothing
 *   node scripts/portrait-grounding.js --slug=<slug> --accept="<operator's words>"        the operator keeps a REVIEW recording (recorded)
 *   node scripts/portrait-grounding.js --vtt=<file.vtt> --form=<key> --parts="A|B|C" --brief=<source-brief.md>   a recording that is not a book yet (report only)
 *
 * Reads public/captions/<slug>.vtt, books/<slug>/book.json (form.parts = the titles the prompt gave) and, when it is
 * there, books/<slug>/source-brief.md (people the recording never names are listed — report only).
 * Text only: seconds, no model, no network. The verdict is the operator's to override; it never edits a film.
 * Method: scripts/lib/portrait-grounding.js.
 */
const fs = require("fs");
const path = require("path");
const PG = require("./lib/portrait-grounding");

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const m = a.match(/^--([^=]+)=(.*)$/s); return m ? [m[1], m[2]] : [a.replace(/^--/, ""), true]; }));
const ROOT = path.resolve(typeof args["book-root"] === "string" ? args["book-root"] : path.join(__dirname, ".."));
const readJson = (p) => { try { return JSON.parse(fs.readFileSync(p, "utf8").replace(/^﻿/, "")); } catch { return null; } };

if (typeof args.brief === "string") { try { var briefArg = fs.readFileSync(args.brief, "utf8"); } catch {} }
let vtt = typeof args.vtt === "string" ? args.vtt : null, form = typeof args.form === "string" ? args.form : null, parts = typeof args.parts === "string" ? args.parts.split("|").map((s) => s.trim()).filter(Boolean) : null, brief = briefArg || null;
const slug = typeof args.slug === "string" ? args.slug : null;
if (slug) {
  const book = readJson(path.join(ROOT, "books", slug, "book.json")) || {};
  vtt = vtt || [`${slug}.vtt`, `${slug}.clean.vtt`].map((f) => path.join(ROOT, "public", "captions", f)).find((p) => fs.existsSync(p)) || null;
  form = form || (book.form && book.form.key) || null;
  parts = parts || (book.form && book.form.parts) || [];
  try { brief = fs.readFileSync(path.join(ROOT, "books", slug, "source-brief.md"), "utf8"); } catch {}
}
if (!vtt || !fs.existsSync(vtt) || !form) { console.error("usage: node scripts/portrait-grounding.js --slug=<slug> [--accept=\"…\"] | --vtt=<file.vtt> --form=<key> --parts=\"A|B|C\"   (a book needs its recording + book.json form)"); process.exit(2); }

// captions → one text per cue, the word-timing tags and the rolling duplicates of auto-captions removed
const cues = [];
for (const block of fs.readFileSync(vtt, "utf8").replace(/^﻿/, "").split(/\r?\n\r?\n/)) {
  const m = block.match(/\d{1,2}:\d{2}(?::\d{2})?[.,]\d{3}\s*-->[^\n]*\n([\s\S]*)/);
  if (!m) continue;
  const lines = m[1].split(/\r?\n/).map((l) => l.replace(/<[^>]+>/g, "").trim()).filter(Boolean);
  const last = lines[lines.length - 1];
  if (last && cues[cues.length - 1] !== last) cues.push(last);
}

const r = PG.groundParts({ cues, form, parts: parts || [], brief });
console.log(`── portrait grounding · ${slug || path.basename(vtt)} · form ${form} · ${r.parts.length} part(s) checked`);
for (const p of r.parts) console.log(p.person ? `   ${p.weak ? "✗" : "·"} part ${String(p.n).padStart(2)}  "${p.title}"  = ${p.person}: rank ${p.rank}/${p.of}, fit ${p.ratio} of the best (${p.bestFit}), named ${p.mentions}×${p.weak ? "  ← the span fits someone else" : ""}` : `   · part ${String(p.n).padStart(2)}  "${p.title}"  (${p.note})`);
if (brief) { const nn = PG.neverNamed(brief, cues); if (nn.length) console.log(`   people of the source brief the recording never names (report only): ${nn.join(", ")}`); }

if (slug && !args.dry) {
  const input = PG.inputHash(ROOT, slug), prev = PG.readRecord(ROOT, slug);
  const accept = typeof args.accept === "string" && args.accept.trim().length >= 10 ? { by: "operator", words: args.accept.trim(), at: new Date().toISOString() } : null;
  if (typeof args.accept === "string" && !accept) { console.error("✗ --accept needs the operator's own words (≥ 10 characters)"); process.exit(2); }
  const rec = { slug, at: new Date().toISOString(), input, form, verdict: r.status, weak: r.weak, parts: r.parts, reason: r.reason,
    ...(accept ? { accepted: accept } : prev && prev.accepted && prev.input && input && prev.input.sha256 === input.sha256 ? { accepted: prev.accepted } : {}) };
  PG.writeRecord(ROOT, slug, rec);
  console.log(`   → ${path.relative(ROOT, PG.recordPath(ROOT, slug)).replace(/\\/g, "/")}${rec.accepted ? ` · accepted by the operator (${rec.accepted.at.slice(0, 10)}): "${rec.accepted.words}"` : ""}`);
}
if (r.status === "n/a") { console.log(`ℹ️  n/a — ${r.reason}`); process.exit(0); }
console.log(r.status === "REVIEW"
  ? `❌ REVIEW — ${r.reason}. The hosts folded two people together or told another person's story under this name: a new recording (name the person and their own scenes in that part's line), or the operator's --accept="<why>"`
  : `✅ OK — ${r.reason}`);
process.exit(r.status === "REVIEW" && !(typeof args.accept === "string") ? 1 : 0);
