#!/usr/bin/env node
/**
 * clean-vtt.js — turn a raw YouTube auto-caption VTT (inline <c> word-timing tags +
 * duplicated "rolling" lines) into a clean, sequential, non-overlapping VTT that
 * YouTube's manual caption uploader accepts ("with timing").
 *
 * Supports permanent proper-noun name protection via `--slug=<slug>` or `--names=<path>`
 * (or auto-loads `books/<inferred-slug>/names.json` if present). Only cue text is normalized;
 * VTT timestamps are never modified by name replacements.
 *
 * Usage:
 *   node scripts/clean-vtt.js public/captions/sway.vtt public/captions/sway.clean.vtt [--slug=sway] [--names=...]
 */
const fs = require("fs");
const path = require("path");
const { loadNameMap, applyNamesToText } = require("./lib/vtt-names");

const ROOT = path.join(__dirname, "..");
const argv = process.argv.slice(2);
const positional = [];
const flags = {};
for (const a of argv) {
  const m = a.match(/^--([^=]+)=(.*)$/);
  if (m) flags[m[1]] = m[2];
  else if (a.startsWith("--")) flags[a.slice(2)] = true;
  else positional.push(a);
}

const [inPath, outPath] = positional;
if (!inPath || !outPath) {
  console.error("Usage: node scripts/clean-vtt.js <in.vtt> <out.vtt> [--slug=<slug>] [--names=<path>]");
  process.exit(1);
}

const inferredSlug = flags.slug || path.basename(inPath, ".vtt");
const { file: namesFile, pairs: namePairs } = loadNameMap({
  root: ROOT,
  slug: inferredSlug,
  namesPath: typeof flags.names === "string" ? flags.names : undefined,
});

const raw = fs.readFileSync(inPath, "utf8").replace(/\r\n/g, "\n");
const blocks = raw.split(/\n\n+/);
const stripTags = (s) => s.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
const cues = [];
// Rolling ASR format (YouTube auto-captions): each cue repeats the previous line and adds a word-tagged new one, and a
// ~10 ms "carry" block holds the finished line alone. Joining a block's lines (the old fallback) printed every
// sentence twice — YouTube showed/rejected it (2026-10-28, TFS). In that format only the NEW line of a block counts.
const ROLLING = /<\d\d:\d\d:\d\d\.\d+>/.test(raw);
let nameFixCount = 0;
for (const b of blocks) {
  const lines = b.split("\n");
  const tl = lines.find((l) => l.includes("-->"));
  if (!tl) continue;
  const m = tl.match(/(\d\d:\d\d:\d\d\.\d+)\s*-->\s*(\d\d:\d\d:\d\d\.\d+)/);
  if (!m) continue;
  // Prefer the line that carries inline word-timing tags (the "new" spoken content);
  // fall back to the last non-empty payload line.
  const payload = lines.slice(lines.indexOf(tl) + 1);
  const tagged = payload.filter((l) => /<\d\d:\d\d:\d\d\.\d+>/.test(l));
  const lastLine = payload.filter((l) => l.trim()).slice(-1);
  if (ROLLING && !tagged.length && toSec(m[2]) - toSec(m[1]) < 0.05) continue; // the carry block: nothing new
  const src = tagged.length ? tagged.join(" ") : ROLLING ? lastLine.join(" ") : payload.join(" ");
  let text = stripTags(src);
  if (!text) continue;
  if (namePairs.length) {
    const fixed = applyNamesToText(text, namePairs);
    text = fixed.text;
    nameFixCount += fixed.total;
  }
  cues.push({ start: m[1], end: m[2], startN: toSec(m[1]), endN: toSec(m[2]), text });
}
function toSec(t) {
  const [h, mnt, s] = t.split(":");
  return (+h) * 3600 + (+mnt) * 60 + parseFloat(s);
}
function fmt(sec) {
  const h = String(Math.floor(sec / 3600)).padStart(2, "0");
  const m = String(Math.floor((sec % 3600) / 60)).padStart(2, "0");
  const s = (sec % 60).toFixed(3).padStart(6, "0");
  return `${h}:${m}:${s}`;
}
// De-duplicate consecutive identical text, drop zero/negative-length cues,
// and force strictly increasing, non-overlapping timings with a small min duration.
const clean = [];
let prevEnd = 0;
for (const c of cues) {
  const prev = clean[clean.length - 1]?.text;
  if (prev && (c.text === prev || prev.endsWith(" " + c.text))) continue;
  let start = Math.max(c.startN, prevEnd);
  let end = Math.max(c.endN, start + 0.4);
  if (end - start < 0.4) end = start + 0.4;
  clean.push({ start, end, text: c.text });
  prevEnd = end;
}
let out = "WEBVTT\n\n";
clean.forEach((c, i) => {
  out += `${i + 1}\n${fmt(c.start)} --> ${fmt(c.end)}\n${c.text}\n\n`;
});
fs.writeFileSync(outPath, out);
const v = require("./lib/vtt-validate").validateUploadVtt(out);
if (!v.ok) { console.error(`✗ ${outPath} — written, but NOT an upload file:\n  ${v.errors.join("\n  ")}`); process.exit(1); }
const nameNote = namePairs.length ? `, ${nameFixCount} name fix(es) via ${path.basename(namesFile)}` : "";
console.log(`✓ ${outPath} — ${clean.length} clean cues (from ${cues.length} raw${nameNote}), upload-valid`);
