#!/usr/bin/env node
"use strict";
// test-youtube-sync-vtt.js — the sync-VTT fallback for a film off the composition clock (2026-12-05).
// Real ffmpeg fixtures (seconds): chunks with ADTS audio concatenated by -c copy → every join holds a frame and inserts
// the AAC priming, exactly the unrepaired split-film geometry (test-join-repair.js builds the same).
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

let failed = 0, passed = 0;
const t = (name, ok, info) => { console.log(`${ok ? "  ✓" : "  ✗"} ${name}${!ok && info ? `  (${String(info).slice(0, 500)})` : ""}`); ok ? passed++ : failed++; };
const TOOL = path.join(__dirname, "youtube-sync-vtt.js");
const D = fs.mkdtempSync(path.join(os.tmpdir(), "yt-sync-"));
const ff = (a) => { const r = spawnSync("ffmpeg", ["-v", "error", "-y", ...a], { encoding: "utf8" }); if (r.status !== 0) throw new Error(r.stderr); };
const run = (extra) => spawnSync(process.execPath, [TOOL, ...extra], { encoding: "utf8" });
try {
  const CH = 11, K = 3; // 3 chunks of 11 s (2 join-free windows each)
  const src = path.join(D, "src.wav"), other = path.join(D, "other.wav");
  ff(["-f", "lavfi", "-i", `anoisesrc=d=${CH * K}:c=pink:r=48000:a=0.3:seed=7`, "-ac", "1", src]);
  ff(["-f", "lavfi", "-i", `anoisesrc=d=${CH * K}:c=pink:r=48000:a=0.3:seed=99`, "-ac", "1", other]);
  const list = [];
  for (let k = 0; k < K; k++) {
    ff(["-ss", String(k * CH), "-t", String(CH), "-i", src, "-c:a", "aac", "-b:a", "128k", "-ar", "48000", "-f", "adts", path.join(D, `a${k}.aac`)]);
    ff(["-f", "lavfi", "-i", `testsrc2=size=160x90:rate=30:duration=${CH}`, "-i", path.join(D, `a${k}.aac`), "-map", "0:v", "-map", "1:a", "-c:v", "libx264", "-bf", "2", "-g", "15", "-pix_fmt", "yuv420p", "-c:a", "copy", path.join(D, `c${k}.mp4`)]);
    list.push(`file 'c${k}.mp4'`);
  }
  fs.writeFileSync(path.join(D, "l.txt"), list.join("\n"));
  const film = path.join(D, "film.mp4");
  ff(["-f", "concat", "-safe", "0", "-i", path.join(D, "l.txt"), "-c", "copy", film]);
  const vtt = path.join(D, "c.vtt");
  fs.writeFileSync(vtt, "WEBVTT\n\n1\n00:00:00.500 --> 00:00:02.000\nfirst\n\n2\n00:00:30.000 --> 00:00:32.500\nlast line\n");
  const out = path.join(D, "out.vtt");

  let r = run([`--film=${film}`, `--source=${src}`, `--vtt=${vtt}`, `--out=${out}`, "--json", "--force"]); // 2 joins = 0.06 s, inside the 2-frame clock tolerance: forced
  const j = (() => { try { return JSON.parse(r.stdout.slice(r.stdout.indexOf("{"))); } catch { return {}; } })();
  // expected: source 30.0 s sits in chunk 2 → after 2 joins; measured offset ≈ AAC priming (1024 samples = 21.3 ms)
  const pts = spawnSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "packet=pts_time", "-of", "csv=p=0", film], { encoding: "utf8" }).stdout.trim().split(/\r?\n/).map(Number).sort((a, b) => a - b);
  const expect30 = pts[900] + j.audioOffsetSec;
  const got = (fs.existsSync(out) ? fs.readFileSync(out, "utf8") : "").match(/^(\d\d):(\d\d):(\d\d)\.(\d{3}) --> /gm) || [];
  const sec = (s) => { const m = /(\d\d):(\d\d):(\d\d)\.(\d{3})/.exec(s); return +m[1] * 3600 + +m[2] * 60 + +m[3] + +m[4] / 1000; };
  t("off-clock film: written, every window agrees, offset ≈ AAC priming (21 ms)", r.status === 0 && j.ok && j.holds === 2 && Math.abs(j.audioOffsetSec - 1024 / 48000) < 0.003, r.stdout + r.stderr);
  t("a cue at source 30.0 s lands at video pts(frame 900) + the measured offset", got.length === 2 && Math.abs(sec(got[1]) - expect30) < 0.0015, `${got} vs ${expect30}`);
  t("the first cue moves only by the offset (before any join)", got.length === 2 && Math.abs(sec(got[0]) - (0.5 + j.audioOffsetSec)) < 0.0015, got[0]);
  t("cue text and numbering are kept", fs.existsSync(out) && /first/.test(fs.readFileSync(out, "utf8")) && /\nlast line\n/.test(fs.readFileSync(out, "utf8")));

  fs.rmSync(out, { force: true });
  r = run([`--film=${film}`, `--source=${other}`, `--vtt=${vtt}`, `--out=${out}`, "--force"]);
  t("another recording as --source → refused (exit 3), nothing written", r.status === 3 && !fs.existsSync(out) && /not written/.test(r.stderr), r.stdout + r.stderr);

  const one = path.join(D, "one.mp4");
  ff(["-f", "lavfi", "-i", "testsrc2=size=160x90:rate=30:duration=8", "-i", src, "-t", "8", "-map", "0:v", "-map", "1:a", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", one]);
  r = run([`--film=${one}`, `--source=${src}`, `--vtt=${vtt}`, `--out=${out}`]);
  t("a film ON the composition clock → nothing needed, nothing written", r.status === 0 && /ON the composition clock/.test(r.stdout) && !fs.existsSync(out), r.stdout + r.stderr);

  r = run([`--film=${path.join(D, "missing.mp4")}`, `--source=${src}`, `--vtt=${vtt}`]);
  t("a missing film → exit 2", r.status === 2);
} finally {
  fs.rmSync(D, { recursive: true, force: true });
}
console.log(failed ? `\n${failed} failed, ${passed} passed` : `\nAll ${passed} youtube-sync-vtt tests passed.`);
process.exit(failed ? 1 : 0);
