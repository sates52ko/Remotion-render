#!/usr/bin/env node
"use strict";
/**
 * youtube-sync-vtt.js — captions + chapter times for a film that is OFF the composition clock (2026-12-05).
 *
 * clean.vtt is timed to the source narration = the composition clock (frame / fps). A split film whose chunk joins were
 * NOT repaired (repair-joins refused: "the film runs N s longer than its frames", verify-render-output clock OFF) plays
 * every join's held frame + inserted audio, so a source-timed caption drifts (foundation: 0.06 s → 6.4 s by the end).
 * Three books needed this by hand (2026-11-09 five films, remains-of-the-day, foundation); this is that method as a tool:
 *
 *   1. the video map from the film itself: SORTED video packet pts (B-frames make them unordered) — source time t lands
 *      at pts[floor(t·fps)] + (t − frame/fps);
 *   2. the audio offset against that map MEASURED, never assumed: film audio vs the source narration, cross-correlated
 *      in windows that never straddle a join (1 s into a chunk, 4 s long, ~12 chunks over the film) → median offset;
 *   3. it refuses (exit 3, nothing written) unless every window correlates (r ≥ 0.5) and sits within ±30 ms of the
 *      median — a caption inside one video frame of the voice. A film ON the clock needs nothing: clean.vtt is valid.
 *
 * Writes public/captions/<slug>.youtube-sync.vtt (upload it instead of clean.vtt), books/<slug>/youtube-sync.chapters.txt
 * (the description's chapter lines, mapped the same way) and books/<slug>/youtube-sync.json (the measurement).
 *
 *   node scripts/youtube-sync-vtt.js --slug=<slug> [--book-root=<book worktree>] [--check] [--force]
 *        [--film=<mp4>] [--source=<narration>] [--vtt=<vtt>] [--out=<vtt>] [--json]
 * Exit: 0 written / not needed · 2 input missing · 3 refused (the measurement does not support a mapping).
 */
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const m = a.match(/^--([^=]+)=(.*)$/); return m ? [m[1], m[2]] : [a.replace(/^--/, ""), true]; }));
const ROOT = path.resolve(args["book-root"] || path.join(__dirname, ".."));
const slug = args.slug || null;
if (!slug && !(args.film && args.source && args.vtt)) { console.error("usage: node scripts/youtube-sync-vtt.js --slug=<slug> [--book-root=<dir>] [--check] [--force] [--film= --source= --vtt= --out=]"); process.exit(2); }

const SR = 8000, WIN = 4, INTO = 1, SEARCH = 0.5, TOL = 0.03, MIN_R = 0.5, WANT = 12, MIN_WINDOWS = 6;

const readJSON = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } };
const BOOK = slug ? path.join(ROOT, "books", slug) : null;
const cfg = BOOK ? readJSON(path.join(BOOK, "config.antidote.json")) || readJSON(path.join(BOOK, "config.vox.json")) : null;
const FPS = Number(args.fps) || (cfg && cfg.meta && Number(cfg.meta.fps)) || 30;
const film = path.resolve(args.film || path.join(ROOT, "out", `${slug}.mp4`));
const vttIn = path.resolve(args.vtt || path.join(ROOT, "public", "captions", `${slug}.clean.vtt`));
const out = path.resolve(args.out || path.join(ROOT, "public", "captions", `${slug}.youtube-sync.vtt`));
function sourceFile() {
  if (args.source) return path.resolve(args.source);
  const cands = [path.join(ROOT, "public", "audio", `${slug}.mastered.m4a`)];
  try { const AS = require("./lib/audio-source"); for (const r of AS.rawCandidates(ROOT, slug)) cands.push(path.join(ROOT, r)); } catch { /* fallbacks below */ }
  for (const e of ["mp3", "m4a"]) cands.push(path.join(ROOT, "public", "audio", `${slug}.${e}`));
  return cands.find((f) => fs.existsSync(f)) || cands[0];
}
const source = sourceFile();
for (const [what, f] of [["film", film], ["captions", vttIn], ["source narration", source]]) {
  if (!fs.existsSync(f)) { console.error(`❌ ${what} not found: ${f}`); process.exit(2); }
}

// ── 1. the video map ─────────────────────────────────────────────────────────
const pr = spawnSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "packet=pts_time", "-of", "csv=p=0", film], { encoding: "utf8", maxBuffer: 1 << 28 });
const pts = pr.stdout.trim().split(/\r?\n/).map(Number).filter(Number.isFinite).sort((a, b) => a - b);
const n = pts.length;
if (!n) { console.error("❌ no video packets in the film"); process.exit(2); }
const fd = 1 / FPS;
const stretch = pts[n - 1] + fd - n * fd;
const starts = [0];
for (let i = 1; i < n; i++) if (pts[i] - pts[i - 1] > 1.5 * fd) starts.push(i);
const videoMap = (t) => { const f = Math.max(0, Math.min(n - 1, Math.floor(t * FPS + 1e-9))); return pts[f] - pts[0] + (t - f * fd); };
const report = { slug, film: path.relative(ROOT, film), source: path.relative(ROOT, source), fps: FPS, frames: n, stretchSec: +stretch.toFixed(3), holds: starts.length - 1 };
const say = (o) => { if (args.json) console.log(JSON.stringify(o, null, 2)); };

if (stretch <= 2 * fd && !args.force) {
  console.log(`✅ ${slug || path.basename(film)}: the film is ON the composition clock (stretch ${report.stretchSec}s ≤ 2 frames) — clean.vtt is valid as it is; no sync VTT needed`);
  say({ ...report, needed: false }); process.exit(0);
}

// ── 2. measure the audio offset against the map ─────────────────────────────
function decode(file, from, dur) {
  const r = spawnSync("ffmpeg", ["-v", "error", "-ss", Math.max(0, from).toFixed(4), "-t", dur.toFixed(4), "-i", file, "-map", "0:a:0", "-ac", "1", "-ar", String(SR), "-f", "s16le", "-"], { maxBuffer: 1 << 26 });
  const b = r.stdout || Buffer.alloc(0);
  return new Int16Array(b.buffer, b.byteOffset, b.length >> 1);
}
function corrAt(A, S, L, stride) {
  let s = 0, u = 0, v = 0;
  for (let i = 0; i < S.length; i += stride) { const a = A[i + L], b = S[i]; if (a === undefined) continue; s += a * b; u += a * a; v += b * b; }
  return s / Math.sqrt(u * v || 1);
}
const chunkStartSec = starts.map((i) => i * fd);
const total = n * fd;
// every window start that stays inside one chunk (1 s past its join, then every WIN + 1 s), WANT of them evenly spread
const cand = [];
chunkStartSec.forEach((s, k) => {
  const end = k + 1 < chunkStartSec.length ? chunkStartSec[k + 1] : total;
  for (let t = s + INTO; t + WIN <= end - 0.1; t += WIN + 1) cand.push(+t.toFixed(4));
});
const picks = cand.length <= WANT ? cand : Array.from({ length: WANT }, (_, k) => cand[Math.round((k * (cand.length - 1)) / (WANT - 1))]);

const windows = [];
for (const t of picks) {
  const S = decode(source, t, WIN);
  let rms = 0; for (const x of S) rms += x * x; rms = Math.sqrt(rms / (S.length || 1));
  if (S.length < SR * WIN * 0.9 || rms < 300) { windows.push({ t, skipped: "quiet source window" }); continue; }
  const P = videoMap(t), from = Math.max(0, P - SEARCH);
  const A = decode(film, from, WIN + 2 * SEARCH);
  const base = Math.round((P - from) * SR);
  let best = [0, -2];
  for (let L = -base; L <= base; L += 4) { const c = corrAt(A, S, base + L, 4); if (c > best[1]) best = [L, c]; }
  for (let L = best[0] - 4; L <= best[0] + 4; L++) { const c = corrAt(A, S, base + L, 1); if (c > best[1]) best = [L, c]; }
  windows.push({ t, offsetSec: +(best[0] / SR).toFixed(4), r: +best[1].toFixed(3) });
}
const good = windows.filter((w) => w.offsetSec !== undefined);
const offs = good.map((w) => w.offsetSec).sort((a, b) => a - b);
const lag = offs.length ? offs[Math.floor(offs.length / 2)] : 0;
for (const w of good) w.residualMs = +((w.offsetSec - lag) * 1000).toFixed(1);
const bad = good.filter((w) => w.r < MIN_R || Math.abs(w.residualMs) > TOL * 1000);
Object.assign(report, { audioOffsetSec: +lag.toFixed(4), windows, tolMs: TOL * 1000, minR: MIN_R });
const maxRes = good.length ? Math.max(...good.map((w) => Math.abs(w.residualMs))) : null;
console.log(`  film ${report.stretchSec}s off the composition clock (${report.holds} join holds); audio sits ${(lag * 1000).toFixed(1)} ms after the video map; ${good.length} windows, max residual ${maxRes} ms, min r ${good.length ? Math.min(...good.map((w) => w.r)) : "-"}`);
if (good.length < MIN_WINDOWS || bad.length) {
  const why = good.length < MIN_WINDOWS ? `only ${good.length} usable windows (need ${MIN_WINDOWS})` : `${bad.length} window(s) off: ${bad.slice(0, 4).map((w) => `t=${w.t}s residual ${w.residualMs} ms r ${w.r}`).join("; ")}`;
  console.error(`❌ not written — the film audio does not follow one mapping (${why}). Is --source the narration this film was rendered from?`);
  say({ ...report, ok: false, why }); process.exit(3);
}

// ── 3. map the captions and the chapters ─────────────────────────────────────
const filmTime = (t) => videoMap(t) + lag;
const parseTs = (s) => { const p = s.split(":").map(Number); return p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p[0] * 60 + p[1]; };
const fmtTs = (x) => { x = Math.max(0, x); const ms = Math.round(x * 1000); const h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000), s = Math.floor((ms % 60000) / 1000); return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(ms % 1000).padStart(3, "0")}`; };
const CUE = /^((?:\d+:)?\d{1,2}:\d{2}\.\d{3})\s+-->\s+((?:\d+:)?\d{1,2}:\d{2}\.\d{3})(.*)$/;
let cues = 0, maxShift = 0, prevEnd = 0;
const lines = fs.readFileSync(vttIn, "utf8").split(/\r?\n/).map((l) => {
  const m = CUE.exec(l.trim());
  if (!m) return l;
  const a = parseTs(m[1]), b = parseTs(m[2]);
  let A = filmTime(a), B = filmTime(b);
  if (B <= A) B = A + 0.05;
  prevEnd = B; cues++; maxShift = Math.max(maxShift, A - a);
  return `${fmtTs(A)} --> ${fmtTs(B)}${m[3]}`;
});
const meta = BOOK ? readJSON(path.join(BOOK, "youtube-meta.json")) : null;
const chapters = ((meta && meta.chapters) || []).filter((c) => Number.isFinite(c.t)).map((c) => {
  const ft = c.t === 0 ? 0 : Math.floor(filmTime(c.t));
  return `${Math.floor(ft / 60)}:${String(ft % 60).padStart(2, "0")} ${c.label}`;
});
Object.assign(report, { cues, maxShiftSec: +maxShift.toFixed(3), chapters, output: path.relative(ROOT, out) });
console.log(`  ${cues} cues mapped (shift grows to ${report.maxShiftSec}s)${chapters.length ? `, ${chapters.length} chapter times` : ""}`);
if (args.check) { console.log("  --check: nothing written"); say({ ...report, ok: true, check: true }); process.exit(0); }
fs.writeFileSync(out, lines.join("\n"));
if (BOOK && fs.existsSync(BOOK)) {
  if (chapters.length) fs.writeFileSync(path.join(BOOK, "youtube-sync.chapters.txt"), chapters.join("\n") + "\n");
  fs.writeFileSync(path.join(BOOK, "youtube-sync.json"), JSON.stringify({ at: new Date().toISOString(), ...report }, null, 2) + "\n");
}
console.log(`✅ ${path.relative(ROOT, out)} — upload THIS file to YouTube instead of clean.vtt${chapters.length ? `; replace the description's chapter lines with books/${slug}/youtube-sync.chapters.txt:\n    ${chapters.join("\n    ")}` : ""}`);
say({ ...report, ok: true });
