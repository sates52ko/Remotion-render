#!/usr/bin/env node
/**
 * test-antidote-phase5c-sound.js — Phase 5c: the channel's own soft room tone, its level and ducking, bundle shipping,
 * the look-dev clips with sound, retention-diagnose pooling. Pure node (seconds).
 */
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const assert = require("assert");
const ROOT = path.resolve(__dirname, "..");
const esbuild = require(require.resolve("esbuild", { paths: [ROOT] }));

let passed = 0, failed = 0;
const tests = [];
const test = (n, f) => tests.push([n, f]);

const readWav = (p) => { const b = fs.readFileSync(p); const n = (b.length - 44) / 2, x = new Float64Array(n); for (let i = 0; i < n; i++) x[i] = b.readInt16LE(44 + i * 2) / 32768; return { sr: b.readUInt32LE(24), ch: b.readUInt16LE(22), x }; };

test("1. ambient beds: deterministic, seamless loops, no clipping, -24 dBFS RMS, own licence", () => {
  const G = require("./gen-ambient-beds");
  const a = fs.mkdtempSync(path.join(os.tmpdir(), "beds-a-")), b = fs.mkdtempSync(path.join(os.tmpdir(), "beds-b-"));
  G.build(a); G.build(b);
  for (const id of Object.keys(G.BEDS)) {
    const A = fs.readFileSync(path.join(a, `${id}.wav`)), B = fs.readFileSync(path.join(b, `${id}.wav`));
    assert.ok(A.equals(B), `${id} is deterministic`);
    const w = readWav(path.join(a, `${id}.wav`));
    assert.strictEqual(w.sr, G.SR); assert.strictEqual(w.ch, 1);
    let peak = 0; for (const v of w.x) peak = Math.max(peak, Math.abs(v)); assert.ok(peak <= 0.72, `${id} peak ${peak.toFixed(2)}`);
    const rms = Math.sqrt(w.x.reduce((s, v) => s + v * v, 0) / w.x.length), db = 20 * Math.log10(rms);
    assert.ok(db > -27 && db < -21, `${id} RMS ${db.toFixed(1)} dBFS`);
    const jump = Math.abs(w.x[0] - w.x[w.x.length - 1]); assert.ok(jump < 0.05, `${id} loops without a click (${jump.toFixed(3)})`);
    const committed = path.join(ROOT, "public", "sfx", "beds", `${id}.wav`);
    assert.ok(fs.existsSync(committed) && fs.readFileSync(committed).equals(A), `${id}: the committed file is the generator's output`);
  }
  assert.ok(/no third-party audio/.test(fs.readFileSync(path.join(ROOT, "public/sfx/beds/LICENSE.txt"), "utf8")));
  fs.rmSync(a, { recursive: true, force: true }); fs.rmSync(b, { recursive: true, force: true });
});

test("2. MusicBed level: fades in/out, ducks under every caption with a ramp, never above the bed gain", () => {
  const code = esbuild.buildSync({ entryPoints: [path.join(ROOT, "src/engines/antidote/components/MusicBed.tsx")], bundle: true, write: false, platform: "node", format: "cjs", jsx: "automatic", external: ["react", "remotion"], logLevel: "silent" }).outputFiles[0].text;
  const mod = { exports: {} }; new Function("module", "exports", "require", code)(mod, mod.exports, (id) => (id === "remotion" ? {} : require(require.resolve(id, { paths: [ROOT] }))));
  const { bedVolume, BED_GAIN, DUCK } = mod.exports;
  const caps = [{ startFrame: 300, endFrame: 600 }];
  assert.strictEqual(bedVolume(0, 3000, caps), 0, "silent at frame 0 (fade in)");
  assert.ok(Math.abs(bedVolume(200, 3000, caps) - BED_GAIN) < 1e-9, "full bed gain between captions");
  assert.ok(Math.abs(bedVolume(450, 3000, caps) - BED_GAIN * DUCK) < 1e-9, "ducked under the narration");
  const ramp = bedVolume(294, 3000, caps); assert.ok(ramp < BED_GAIN && ramp > BED_GAIN * DUCK, "the duck ramps (no pumping)");
  assert.ok(bedVolume(2999, 3000, caps) < 0.01, "faded out at the end");
  for (let f = 0; f < 3000; f += 37) assert.ok(bedVolume(f, 3000, caps) <= BED_GAIN + 1e-9);
  assert.ok(BED_GAIN <= 0.32 && DUCK <= 0.6, "the operator's 'çok soft': -10 dB under the file, -5 dB more under speech");
});

test("3. wiring: DNA suggests a bed; plan-antidote writes meta.musicBed ONLY on book.json opt-in; index mounts it; sfx stays off", () => {
  const DNA = require("./lib/visual-dna");
  const d = DNA.planDna({ slug: "z", registry: { films: {} }, opts: { medium: "pastelNoir" } });
  assert.ok(["noirLow", "warmPad", "coldAir", "nightRain"].includes(d.bed));
  const pa = fs.readFileSync(path.join(ROOT, "scripts/plan-antidote.js"), "utf8");
  assert.ok(/OPT-IN only/.test(pa) && /musicBed: mb/.test(pa) && !/man\.visualDna && man\.visualDna\.bed/.test(pa), "the bed is opt-in, never the DNA's on its own");
  const ix = fs.readFileSync(path.join(ROOT, "src/engines/antidote/index.tsx"), "utf8");
  assert.ok(/<MusicBed bed=\{/.test(ix));
  assert.ok(/if \(!\(config\.meta as \{ sfx\?: boolean \}\)\.sfx\) return null;/.test(fs.readFileSync(path.join(ROOT, "src/engines/antidote/components/AudioEngine.tsx"), "utf8")), "meta.sfx stays opt-in");
});

test("4. the render bundle ships the bed; stills / silent clips never ask for it; an audio clip keeps it", () => {
  const RB = require("./lib/render-bundle");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "rb-bed-"));
  const w = (p, c) => { fs.mkdirSync(path.dirname(path.join(root, p)), { recursive: true }); fs.writeFileSync(path.join(root, p), c); };
  w("books/zz/config.antidote.json", JSON.stringify({ meta: { audio: "audio/zz.mastered.m4a", musicBed: "noirLow" }, scenes: [] }));
  w("public/audio/zz.mp3", "x"); w("public/sfx/beds/noirLow.wav", "x");
  const r = RB.resolveFiles("zz", { root });
  const files = [...(r.files || r)].map(String);
  assert.ok(files.some((f) => f.includes("sfx/beds/noirLow.wav")), "bed shipped");
  fs.rmSync(root, { recursive: true, force: true });
  const rs = fs.readFileSync(path.join(ROOT, "scripts/render-stills.js"), "utf8");
  assert.ok(/muted: !j\.clip\.audio/.test(rs) && /musicBed: undefined/.test(rs));
});

test("5. look-dev: room tone only on explicit opt-in; three 15 s clips", () => {
  const LP = require("./lookdev-preview");
  const c = LP.buildLookdevConfig({ slug: "bk", book: { stylePack: "editorialNoir", visualDna: { bed: "warmPad" } }, frames: [{ id: "a", role: "hookPoster", scene: { hookPoster: {} } }] });
  assert.strictEqual(c.meta.musicBed, undefined, "off by default even when the DNA suggests a bed");
  assert.strictEqual(LP.buildLookdevConfig({ slug: "bk", book: { musicBed: "warmPad" }, frames: [{ id: "a", role: "hookPoster", scene: {} }] }).meta.musicBed, "warmPad", "explicit opt-in");
  const src = fs.readFileSync(path.join(ROOT, "scripts/lookdev-preview.js"), "utf8");
  assert.ok(/\["cold-open", 0\], \["people"/.test(src) && /audio: !!bedFile/.test(src));
});

test("6. retention-diagnose: per-film normalised index pooled over films", () => {
  const RD = require("./retention-diagnose");
  const film = (rows) => ({ byDim: Object.fromEntries(RD.DIMENSIONS.map((d) => [d, d === "kind" ? rows : []])) });
  const t = RD.pool([film([{ kind: "told", seconds: 600, dropPerMin: 0.02 }, { kind: "illustrated", seconds: 600, dropPerMin: 0.01 }]), film([{ kind: "told", seconds: 300, dropPerMin: 0.04 }, { kind: "illustrated", seconds: 300, dropPerMin: 0.02 }])], 60);
  const told = t.kind.find((r) => r.label === "told"), ill = t.kind.find((r) => r.label === "illustrated");
  assert.ok(Math.abs(told.index - 1.33) < 0.01 && Math.abs(ill.index - 0.67) < 0.01, JSON.stringify(t.kind));
  const lab = RD.labelsOf({ id: "s", durationFrames: 300, annotatedScene: { image: "x", spotlights: [], traces: [], stickers: [], cameraTour: false }, lighting: "neonNight", atmosphere: "rain" });
  assert.deepStrictEqual([lab.kind, lab.motion, lab.lighting, lab.atmosphere], ["illustrated", "dead > 4 s", "neonNight", "rain"]);
});

(async () => {
  for (const [n, f] of tests) { try { await f(); passed++; console.log(`  PASS  ${n}`); } catch (e) { failed++; console.log(`  FAIL  ${n}\n        ${String(e && e.stack || e).split("\n").slice(0, 4).join("\n        ")}`); } }
  console.log(failed ? `\n${failed} of ${passed + failed} Phase 5c sound tests FAILED` : `\nAll ${passed} Antidote 10x Phase 5c (sound + look-dev clips + retention) tests passed.`);
  process.exit(failed ? 1 : 0);
})();
