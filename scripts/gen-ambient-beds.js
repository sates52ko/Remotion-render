#!/usr/bin/env node
/**
 * gen-ambient-beds.js — Phase 5c (2026-12-01): the channel's OWN ambient beds, synthesised here — no third-party music,
 * so no licence and no Content ID claim is possible. Operator: "tamam ama çok soft, hafif ve rahatsız etmemeli".
 *
 *   node scripts/gen-ambient-beds.js [--out=public/sfx/beds] [--seconds=32]
 *
 * Four 32 s seamless loops, mono 22.05 kHz 16-bit WAV, deterministic (a fixed-seed noise, integer-cycle partials, a
 * 1 s cross-fade into the start): noirLow (a low A drone, dark), warmPad (a soft C-major pad), coldAir (airy high band),
 * nightRain (soft rain hiss over a low hum). No melody, no rhythm, no hit — a room tone the narration sits on.
 * Each is normalised to -24 dBFS RMS; the engine plays it at -10 dB more and ducks it under speech (AudioEngine MusicBed).
 */
"use strict";
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const args = Object.fromEntries(process.argv.slice(2).map((a) => { const m = a.match(/^--([^=]+)=(.*)$/); return m ? [m[1], m[2]] : [a.replace(/^--/, ""), true]; }));
const SR = 22050, L = Number(args.seconds) || 32, N = SR * L, XF = SR; // 1 s loop cross-fade

function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
/** a frequency rounded to complete an integer number of cycles in the loop (seamless) */
const fit = (f) => Math.max(1, Math.round(f * L)) / L;
/** slow amplitude swell: integer cycles per loop so it loops seamlessly */
const swell = (i, cycles, depth, phase = 0) => 1 - depth * 0.5 * (1 - Math.cos((2 * Math.PI * cycles * i) / N + phase));

function noise(seed, lp) { // one-pole low-passed white noise
  const r = rng(seed), out = new Float64Array(N); let y = 0;
  for (let i = 0; i < N + XF; i++) { y += lp * ((r() * 2 - 1) - y); if (i < N) out[i] = y; else out[i - N] = out[i - N] * ((i - N) / XF) + y * (1 - (i - N) / XF); }
  return out;
}

const BEDS = {
  noirLow: () => { const n = noise(11, 0.02), o = new Float64Array(N); const f = [55, 82.41, 110.2].map(fit);
    for (let i = 0; i < N; i++) { const t = i / SR; o[i] = 0.55 * Math.sin(2 * Math.PI * f[0] * t) * swell(i, 1, 0.4) + 0.3 * Math.sin(2 * Math.PI * f[1] * t) * swell(i, 2, 0.6, 1) + 0.12 * Math.sin(2 * Math.PI * f[2] * t) * swell(i, 1, 0.8, 2) + 0.5 * n[i]; } return o; },
  warmPad: () => { const n = noise(23, 0.01), o = new Float64Array(N); const f = [130.81, 164.81, 196.0, 261.63].map(fit);
    for (let i = 0; i < N; i++) { const t = i / SR; let v = 0; f.forEach((fr, k) => { v += (0.3 / (k + 1)) * Math.sin(2 * Math.PI * fr * t) * swell(i, 1 + (k % 2), 0.5, k); v += (0.08 / (k + 1)) * Math.sin(2 * Math.PI * fit(fr * 2.003) * t); }); o[i] = v + 0.25 * n[i]; } return o; },
  coldAir: () => { const n1 = noise(37, 0.18), n2 = noise(41, 0.02), o = new Float64Array(N); const f = [440, 659.25].map(fit);
    for (let i = 0; i < N; i++) { const t = i / SR; o[i] = 0.5 * (n1[i] - n2[i]) * swell(i, 2, 0.5) + 0.05 * Math.sin(2 * Math.PI * f[0] * t) * swell(i, 1, 0.9) + 0.04 * Math.sin(2 * Math.PI * f[1] * t) * swell(i, 1, 0.9, 2); } return o; },
  nightRain: () => { const n1 = noise(53, 0.45), n2 = noise(59, 0.03), o = new Float64Array(N); const f = fit(49);
    for (let i = 0; i < N; i++) { const t = i / SR; o[i] = 0.55 * n1[i] * swell(i, 3, 0.2) + 0.35 * n2[i] + 0.2 * Math.sin(2 * Math.PI * f * t); } return o; },
};

function normalise(x, dbfs = -24) {
  let s = 0; for (const v of x) s += v * v;
  const rms = Math.sqrt(s / x.length) || 1, g = Math.pow(10, dbfs / 20) / rms;
  let peak = 0; for (const v of x) peak = Math.max(peak, Math.abs(v * g));
  const lim = peak > 0.7 ? 0.7 / peak : 1;
  return x.map((v) => v * g * lim);
}

function wav(x) {
  const buf = Buffer.alloc(44 + x.length * 2);
  buf.write("RIFF", 0); buf.writeUInt32LE(36 + x.length * 2, 4); buf.write("WAVE", 8); buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write("data", 36); buf.writeUInt32LE(x.length * 2, 40);
  for (let i = 0; i < x.length; i++) buf.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(x[i] * 32767))), 44 + i * 2);
  return buf;
}

function build(out = path.join(ROOT, "public", "sfx", "beds")) {
  fs.mkdirSync(out, { recursive: true });
  const made = [];
  for (const [id, fn] of Object.entries(BEDS)) { const x = normalise(fn()); fs.writeFileSync(path.join(out, `${id}.wav`), wav(x)); made.push(id); }
  fs.writeFileSync(path.join(out, "LICENSE.txt"), "These ambient beds are synthesised by scripts/gen-ambient-beds.js in this repository (no third-party audio). Public domain / CC0-1.0.\n");
  return made;
}

if (require.main === module) { const made = build(args.out ? path.resolve(String(args.out)) : undefined); console.log(`✓ ${made.length} ambient beds (${L} s, ${SR} Hz mono): ${made.join(", ")}`); }
module.exports = { BEDS, build, SR };
