#!/usr/bin/env node
/**
 * test-10x-asset-guards.js — the 10x Flux asset path after the american-psycho audit (2026-11-30). Seconds, no network:
 *   - generate-assets.py: the cache key of an existing prompt is unchanged (no cached image regenerated), the no-text
 *     suffix goes on new records only and fits the 800-char guard, CONTENT_FILTERED never resends an identical prompt
 *     (suffix dropped -> shared Vox soften table -> smaller size), history is appended, a retry success goes through
 *     cutout, an unchanged filtered prompt is not retried, a missing asset exits 2 (FLUX_MOCK=1, CUTOUT_PY stub).
 *   - antidote-10x-assets.js names the missing asset and the scene that uses it, exits 2 (--allow-missing: 0).
 *   - build-10x-prompts.js merge-time warnings: text-prone subject, Flux refusal trigger, violence beat on an empty place.
 *   - hard-gate.js: chapter violations print (no "undefined"); rule 7 counts the recomputed VIG in non-blocking mode.
 * Usage: node scripts/test-10x-asset-guards.js
 */
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { spawnSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const GEN = path.join(ROOT, "scripts", "antidote-v2-pilot", "generate-assets.py");
const NO_TEXT = ", no text, no letters, no writing, no typography, no watermark";
let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); pass++; console.log(`  ✓ ${name}`); }
  catch (e) { fail++; console.log(`  ✗ ${name}\n    ${e && e.stack ? e.stack.split("\n").slice(0, 6).join("\n    ") : e}`); }
}
const sha16 = (s) => crypto.createHash("sha256").update(s).digest("hex").slice(0, 16);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "10x-guards-"));
const SLUG = `zz-10x-guards-${process.pid}`;
const OUTDIR = `scenes/${SLUG}`;
const PUB = path.join(ROOT, "public", OUTDIR);
const BOOK = path.join(ROOT, "books", SLUG);
const cutStub = path.join(tmp, "cut_stub.py");
fs.writeFileSync(cutStub, "import shutil, sys\nshutil.copyfile(sys.argv[1], sys.argv[2])\n");

function py(code) {
  const r = spawnSync("python", ["-c", code], { cwd: ROOT, encoding: "utf8", env: { ...process.env, FLUX_MOCK: "1" } });
  if (r.status !== 0) throw new Error(`python failed: ${r.stderr}`);
  return JSON.parse(r.stdout.trim().split("\n").pop());
}
const IMPORT = `import importlib.util, json, sys
spec = importlib.util.spec_from_file_location("ga", ${JSON.stringify(GEN)}); ga = importlib.util.module_from_spec(spec); spec.loader.exec_module(ga)
`;
function runGen(promptsFile, extra = []) {
  const r = spawnSync("python", [GEN, `--prompts=${promptsFile}`, ...extra], { cwd: ROOT, encoding: "utf8", env: { ...process.env, FLUX_MOCK: "1", CUTOUT_PY: cutStub } });
  return { status: r.status, out: (r.stdout || "") + (r.stderr || "") };
}
const report = () => JSON.parse(fs.readFileSync(path.join(PUB, "assets.report.json"), "utf8"));

try {
  console.log("generate-assets.py (pure functions)");
  test("cache key = the pre-2026-11-30 sent prompt (subject. artLock [+cutout tail]); suffix NOT in it", () => {
    const P = { artLock: "editorial ink, cool palette, grain", scenes: [{ id: "a", prompt: "an old desk" }, { id: "b", prompt: "a lamp", cutout: true }] };
    const r = py(IMPORT + `P=json.loads(${JSON.stringify(JSON.stringify(P))})
print(json.dumps([[ga.full_prompt(P, s, True), ga.prompt_sha(ga.full_prompt(P, s, True)), ga.with_no_text(P, s)[0]] for s in P["scenes"]]))`);
    assert.strictEqual(r[0][0], "an old desk. editorial ink, cool palette, grain");
    assert.strictEqual(r[0][1], sha16("an old desk. editorial ink, cool palette, grain"), "sha must equal the old record's sha");
    assert.ok(r[0][2].endsWith(NO_TEXT), "new record is sent with the no-text suffix");
    assert.ok(!r[0][0].includes("no text"), "suffix is not part of the key");
    assert.ok(r[1][0].includes("pure flat solid white") && !r[1][0].includes("no text"));
  });
  test("no-text suffix fits 800 chars by trimming artLock clauses (never the subject); off when noTextSuffix:false", () => {
    const subject = "x".repeat(700);
    const P = { artLock: "editorial ink illustration, cool palette, film grain, deep shadows", scenes: [{ id: "a", prompt: subject }] };
    const r = py(IMPORT + `P=json.loads(${JSON.stringify(JSON.stringify(P))})
s=P["scenes"][0]; sent,v,note=ga.with_no_text(P, s); P2=dict(P); P2["noTextSuffix"]=False
print(json.dumps([sent, v, note, len(sent), ga.with_no_text(P2, s)[1]]))`);
    assert.ok(r[3] <= 800, `sent ${r[3]} > 800`);
    assert.ok(r[0].startsWith(subject + ". editorial ink"), "subject kept whole");
    assert.strictEqual(r[1], 1);
    assert.ok(/artLock trimmed/.test(r[2]), r[2]);
    assert.strictEqual(r[4], 0, "noTextSuffix:false sends no suffix");
    const P3 = { artLock: "a", scenes: [{ id: "a", prompt: "y".repeat(760) }] };
    const r3 = py(IMPORT + `P=json.loads(${JSON.stringify(JSON.stringify(P3))})
sent,v,note=ga.with_no_text(P, P["scenes"][0]); print(json.dumps([len(sent), v, note]))`);
    assert.ok(r3[0] <= 800 && r3[1] === 0 && /no room/.test(r3[2]), JSON.stringify(r3));
  });
  test("filter chain reuses the Vox _SOFTEN table (read from gen-vox-images.py, not copied) and never repeats a (prompt,size)", () => {
    const r = py(IMPORT + `base="a man with a gun in an empty office. ink"
ch=ga.filter_chain(base, base + ga.NO_TEXT, ga.SIZES[0])
print(json.dumps({"n": len(ga.SOFTEN), "chain": [[p, list(s), v] for p, s, v in ch]}))`);
    assert.ok(r.n >= 10, "soften table loaded from gen-vox-images.py");
    assert.deepStrictEqual(r.chain.map((c) => c[2]), ["no-text-suffix-dropped", "softened", "smaller-size"]);
    assert.ok(/kit bag/.test(r.chain[1][0]) && !/\bgun\b/.test(r.chain[1][0]), r.chain[1][0]);
    const keys = new Set(r.chain.map((c) => c[0] + "|" + c[1].join("x")));
    assert.strictEqual(keys.size, r.chain.length, "no identical resend");
    const src = fs.readFileSync(GEN, "utf8");
    assert.ok(!/kit bag/.test(src), "generate-assets.py must not carry a copy of the soften table");
  });

  console.log("generate-assets.py (FLUX_MOCK runs)");
  fs.mkdirSync(PUB, { recursive: true });
  const promptsFile = path.join(tmp, "prompts.json");
  const base = { outDir: OUTDIR, artLock: "editorial ink", scenes: [
    { id: "ok1", prompt: "a quiet harbour at dawn" },
    { id: "sfx", prompt: "a hallway MOCKSUFFIXFILTER" },
    { id: "bad", prompt: "MOCKFILTER a man with a gun", cutout: true },
    { id: "cut", prompt: "a lamp MOCKSUFFIXFILTER", cutout: true },
    { id: "old", prompt: "an old record" },
  ] };
  fs.writeFileSync(promptsFile, JSON.stringify(base));
  // an existing record written before 2026-11-30 (sha of the prompt without suffix) + its image on disk
  fs.writeFileSync(path.join(PUB, "old.png"), "x");
  fs.writeFileSync(path.join(PUB, "assets.report.json"), JSON.stringify({ images: { old: { sha: sha16("an old record. editorial ink"), attempts: [{ result: "ok" }], outcome: "ok" } } }));

  const r1 = runGen(promptsFile);
  test("run 1: existing record is a CACHE hit (0 calls for it); missing asset -> exit 2", () => {
    assert.ok(/\[CACHE\] old/.test(r1.out), r1.out);
    assert.strictEqual(r1.status, 2, r1.out);
    assert.deepStrictEqual(report().missing, ["bad"]);
  });
  test("run 1: new record sent with the suffix, suffixVersion 1, key without it", () => {
    const rec = report().images.ok1;
    assert.strictEqual(rec.outcome, "ok");
    assert.strictEqual(rec.attempts.length, 1);
    assert.ok(rec.sentPrompt.endsWith(NO_TEXT));
    assert.strictEqual(rec.suffixVersion, 1);
    assert.strictEqual(rec.sha, sha16("a quiet harbour at dawn. editorial ink"));
  });
  test("run 1: refusal of the suffixed prompt -> retried WITHOUT the suffix (not resent)", () => {
    const rec = report().images.sfx;
    assert.deepStrictEqual(rec.attempts.map((a) => a.variant), ["no-text-suffix", "no-text-suffix-dropped"]);
    assert.strictEqual(rec.outcome, "ok");
  });
  test("run 1: a filtered prompt is never resent identically: suffix dropped -> softened -> smaller size", () => {
    const rec = report().images.bad;
    assert.deepStrictEqual(rec.attempts.map((a) => a.variant), ["no-text-suffix", "no-text-suffix-dropped", "softened", "smaller-size"]);
    assert.strictEqual(rec.outcome, "filtered");
    assert.ok(/kit bag/.test(rec.softenedPrompt), rec.softenedPrompt);
  });
  test("run 1: a retry success of a cutout asset goes through cutout (raw + cut written)", () => {
    const rec = report().images.cut;
    assert.strictEqual(rec.outcome, "ok");
    assert.strictEqual(rec.cutout, true);
    assert.ok(fs.existsSync(path.join(PUB, "cut.raw.png")) && fs.existsSync(path.join(PUB, "cut.png")));
  });
  const r2 = runGen(promptsFile);
  test("run 2: unchanged filtered prompt is not retried (0 calls), still exit 2; runs[] appended", () => {
    assert.ok(/\[FILTERED-UNCHANGED\] bad/.test(r2.out), r2.out);
    assert.strictEqual(r2.status, 2);
    const rep = report();
    assert.strictEqual(rep.lastRun.calls, 0);
    assert.strictEqual(rep.runs.length, 2);
  });
  test("run 3: --retry-failed retries it; the earlier record is kept in history", () => {
    const r3 = runGen(promptsFile, ["--retry-failed"]);
    assert.strictEqual(r3.status, 2);
    const rec = report().images.bad;
    assert.strictEqual((rec.history || []).length, 1);
    assert.strictEqual(rec.history[0].outcome, "filtered");
  });
  test("run 4: re-authored prompt generates; history grows to 2; exit 0", () => {
    const P = JSON.parse(fs.readFileSync(promptsFile, "utf8"));
    P.scenes[2].prompt = "a dropped mop in a marble lobby";
    fs.writeFileSync(promptsFile, JSON.stringify(P));
    const r4 = runGen(promptsFile);
    assert.strictEqual(r4.status, 0, r4.out);
    const rec = report().images.bad;
    assert.strictEqual(rec.outcome, "ok");
    assert.strictEqual(rec.history.length, 2);
    assert.strictEqual(rec.cutout, true);
  });

  console.log("antidote-10x-assets.js (missing asset is a named failure)");
  test("exit 2 names the missing asset, why, and the scene that uses it; --allow-missing exits 0", () => {
    fs.mkdirSync(BOOK, { recursive: true });
    const P = JSON.parse(fs.readFileSync(promptsFile, "utf8"));
    P.scenes.push({ id: "gone", prompt: "MOCKFILTER a knife on a table" });
    fs.writeFileSync(path.join(BOOK, "prompts.10x.json"), JSON.stringify(P));
    fs.writeFileSync(path.join(BOOK, "config.antidote.json"), JSON.stringify({ scenes: [{ id: "scene-7", annotatedScene: { image: `${OUTDIR}/gone.png` } }] }));
    const env = { ...process.env, FLUX_MOCK: "1", CUTOUT_PY: cutStub };
    const w = spawnSync(process.execPath, [path.join(ROOT, "scripts", "antidote-10x-assets.js"), `--slug=${SLUG}`], { cwd: ROOT, encoding: "utf8", env });
    const out = (w.stdout || "") + (w.stderr || "");
    assert.strictEqual(w.status, 2, JSON.stringify(out.slice(-1500)));
    assert.ok(/MISSING gone: CONTENT_FILTERED/.test(out) && /scene-7/.test(out), out);
    assert.ok(/Flux pre-flight/.test(out) && /"knife"/.test(out), "pre-flight trigger warning printed");
    const w2 = spawnSync(process.execPath, [path.join(ROOT, "scripts", "antidote-10x-assets.js"), `--slug=${SLUG}`, "--allow-missing"], { cwd: ROOT, encoding: "utf8", env });
    assert.strictEqual(w2.status, 0, (w2.stdout || "") + (w2.stderr || ""));
    assert.ok(/FILTERED-UNCHANGED\] gone/.test(w2.stdout + w2.stderr));
  });
} finally {
  for (const d of [PUB, BOOK, tmp]) { try { fs.rmSync(d, { recursive: true, force: true }); } catch {} }
}

console.log("build-10x-prompts.js (merge-time warnings, never a block)");
const { buildPrompts10x, violenceEmptyPlaceWarning } = require("./lib/build-10x-prompts");
test("text-prone subject + negated 'no legible text' warn", () => {
  const r = buildPrompts10x({ slug: "t", beats: [{ i: 1, assetRequests: [{ id: "card", prompt: "a business card on marble, no legible text" }] }], pack: { artLock: "ink" } });
  assert.strictEqual(r.scenes.length, 1, "never blocks");
  assert.ok(r.warnings.some((w) => /text-prone subject "business card"/.test(w) && /strip "no legible text"/.test(w)), r.warnings.join("\n"));
  assert.ok(r.advisories.some((a) => a.kind === "text-prone"));
});
test("Flux refusal trigger pre-flight warns (vox-image-recovery TRIGGERS)", () => {
  const r = buildPrompts10x({ slug: "t", beats: [{ i: 2, assetRequests: [{ id: "g", prompt: "a revolver on a desk" }] }], pack: { artLock: "ink" } });
  assert.strictEqual(r.scenes.length, 1);
  assert.ok(r.warnings.some((w) => /Flux pre-flight/.test(w) && /"revolver"/.test(w)), r.warnings.join("\n"));
});
test("violence beat on an empty Flux place without a title naming the act warns; with a told title it does not", () => {
  const beat = { i: 186, narration: "He shoots the watchman, then turns to the janitor.", annotatedScene: { image: "scenes/t/lobby.png", banner: { text: "The watchman, then the janitor" } },
    assetRequests: [{ id: "lobby", prompt: "Empty marble lobby at night, a mop abandoned, deserted" }] };
  const r = buildPrompts10x({ slug: "t", beats: [beat], pack: { artLock: "ink" } });
  assert.ok(r.warnings.some((w) => /violence beat 186/.test(w) && /"shoots"/.test(w)), r.warnings.join("\n"));
  const titled = { ...beat, told: { stage: { layout: "solo", who: ["bateman"] }, events: [{ on: "shoots", do: "title", text: "He opens fire" }] } };
  assert.strictEqual(violenceEmptyPlaceWarning(titled, new Map()), null);
  const calm = { ...beat, narration: "He walks through the lobby at night." };
  assert.strictEqual(violenceEmptyPlaceWarning(calm, new Map()), null, "no violent verb, no warning");
  const notEmpty = { ...beat, assetRequests: [{ id: "lobby", prompt: "a marble lobby at night with a night watchman at the desk" }] };
  assert.strictEqual(violenceEmptyPlaceWarning(notEmpty, new Map()), null, "not an empty place");
});

console.log("hard-gate.js (printer + rule 7)");
const { describeViolation, lowVigCountOf } = require("./hard-gate");
test("chapter violation prints what is missing, never 'undefined'", () => {
  const line = describeViolation({ system: "Chapters", chapterNumber: "07", title: "Station 6", scenesRange: "96..113", missing: ["MACRO_QUESTION"] });
  assert.ok(!/undefined/.test(line), line);
  assert.ok(/chapter 07 'Station 6' \(scenes 96\.\.113\) missing MACRO_QUESTION/.test(line), line);
  assert.strictEqual(describeViolation({ rule: "Gate 10B: Propositional Integrity" }), "Gate 10B: Propositional Integrity");
  assert.ok(!/undefined/.test(describeViolation({ system: "X", foo: 1 })));
});
test("rule 7 non-blocking counts the recomputed per-scene VIG, blocking path reads the stored score as before", () => {
  const scenes = [{ vigScore: 3 }, { vigScore: 3 }, { vigScore: 3 }, { vigScore: 3 }];
  const used = [1, 1, 1.19, 4];
  assert.strictEqual(lowVigCountOf(scenes, used, true), 2);
  assert.strictEqual(lowVigCountOf(scenes, used, false), 0, "blocking path unchanged (stored scores)");
  assert.strictEqual(lowVigCountOf([{}, { vigScore: 2 }], [5, 5], false), 1, "blocking path: missing stored score counts as 1");
});

console.log(`\n${fail ? "FAIL" : "PASS"}: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
