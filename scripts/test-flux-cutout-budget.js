#!/usr/bin/env node
"use strict";
/**
 * test-flux-cutout-budget.js - Melies Step 1C: the Flux 800-char budget for cutouts, the deep reference scan, and the
 * Vox generation hardening (cinema.* reconcile, circuit breaker, thumbnail fail-fast). Node + python, no network, no Flux.
 *   - continuityOf({isCutout}) drops `world:` / place words, keeps <= 1 look of <= 110 chars
 *   - buildPrompts10x enforces subject + ". " + artLock (+ 149-char cutout tail) <= 800, or PROMPT_OVER_BUDGET { id, length, limit }
 *   - collectReferencedImages scans cutoutStage.actors[].poses[].image
 *   - generate-assets.py: ONE is_cutout definition shared by assemble() and the job list
 *   - gen-vox-images.py / cutout.py clear a dangling props.cinema.{right,cut,cuts}; 4 network failures open a breaker
 *   - render-thumbnails.js fails fast on a declared hero / cut that is not on disk
 */
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const EA = require("./lib/explain-assets");
const B = require("./lib/build-10x-prompts");

let passed = 0, failed = 0;
const test = (name, fn) => {
  try { fn(); passed++; console.log(`  PASS  ${name}`); }
  catch (e) { failed++; console.log(`  FAIL  ${name}\n        ${e && e.stack ? e.stack.split("\n").slice(0, 4).join("\n        ") : e}`); }
};
const PY = ["python", "python3"].find((p) => spawnSync(p, ["-c", "import requests"], { encoding: "utf8" }).status === 0);

const BIBLE = {
  world: { era: "1930s Dust Bowl Oklahoma, drought and dust" },
  places: { kitchen: { name: "the Joad kitchen", look: "a bare plank kitchen with one oil lamp and a cracked blue enamel pot on a tin stove" } },
  cast: { tom: { name: "Tom Joad", look: "a lean sunburnt man in a battered grey cap and a pressed-down black suit jacket worn over a work shirt" } },
  signatureObjects: [{ key: "pot", name: "enamel pot", look: "a chipped blue enamel pot with a dented lid and a wire handle" }],
};

console.log("\nMelies Step 1C - Flux budget, cutout continuity, Vox generation hardening\n");

test("continuityOf: a normal prompt keeps place + cast + `world:`; a cutout keeps one look (<= 110) and no world / place", () => {
  const prompt = "Tom Joad stands in the Joad kitchen holding the enamel pot";
  const beat = { place: "kitchen" };
  const full = EA.continuityOf(prompt, beat, BIBLE, {});
  assert.ok(/world: 1930s/.test(full.tail) && /Tom Joad:/.test(full.tail) && /Joad kitchen:/.test(full.tail), `normal tail: ${full.tail}`);
  const cut = EA.continuityOf(prompt, beat, BIBLE, { isCutout: true });
  assert.ok(!/world:/.test(cut.tail), "no world: era on a cutout");
  assert.ok(!/kitchen/.test(cut.tail) && !cut.refs.some((r) => r.startsWith("place:")), "no place on a cutout");
  assert.strictEqual(cut.refs.length, 1, "at most one named cast / object look");
  const look = cut.tail.replace(/^; continuity — [^:]+: /, "");
  assert.ok(look.length <= 110, `look <= 110 chars (${look.length})`);
  assert.strictEqual(EA.continuityOf("a quiet street", {}, BIBLE, { isCutout: true }).tail, "", "nothing named: nothing added");
});

const PACK = { artLock: "editorial gouache and fine-line ink illustration, warm earthy grain, muted ochre and slate color palette" };
const mk = (req, extra = {}) => ({ i: 0, place: "kitchen", assetRequests: [req], ...extra });
const build = (beats, opts = {}) => B.buildPrompts10x({ slug: "demo", beats, pack: PACK, bible: BIBLE, ...opts });

test("buildPrompts10x: the 800-char budget = limit - artLock - 2 (- 149 for a cutout); the continuity tail is trimmed first", () => {
  const artLen = B.conciseArtLock(PACK.artLock).length;
  const cutLimit = 800 - artLen - 2 - 149;
  // a subject that fits only WITHOUT the continuity tail
  const base = "Tom Joad in the Joad kitchen with the enamel pot, ".padEnd(cutLimit - 30, "x");
  const r = build([mk({ id: "joad-cut", prompt: base, mode: "cutout" })]);
  assert.strictEqual(r.rejected.length, 0, JSON.stringify(r.rejected));
  const sc = r.scenes.find((s) => s.id === "joad-cut");
  assert.ok(sc && sc.prompt.length <= cutLimit, `cutout prompt ${sc && sc.prompt.length} <= ${cutLimit}`);
  assert.ok(!/world:/.test(sc.prompt), "no world: on a cutout");
  // the same text as a plain picture: limit has no cutout tail, the tail is allowed
  const plain = build([mk({ id: "joad-plain", prompt: "Tom Joad in the Joad kitchen with the enamel pot" })]);
  assert.ok(/world: 1930s/.test(plain.scenes[0].prompt), "a plain picture keeps its continuity");
  assert.ok(plain.scenes[0].prompt.length <= 800 - artLen - 2);
});

test("buildPrompts10x: an over-long subject is PROMPT_OVER_BUDGET with { id, length, limit } — never silently shipped", () => {
  const artLen = B.conciseArtLock(PACK.artLock).length;
  const long = "a man at a table ".repeat(70);
  const r = build([mk({ id: "too-long", prompt: long, mode: "cutout" }), mk({ id: "also-long", prompt: long })]);
  assert.strictEqual(r.scenes.length, 0, "neither is emitted");
  const rj = r.rejected.find((x) => x.id === "too-long");
  assert.ok(rj && rj.code === "PROMPT_OVER_BUDGET", JSON.stringify(rj));
  assert.strictEqual(rj.limit, 800 - artLen - 2 - 149, "cutout limit");
  assert.ok(rj.length > rj.limit);
  assert.strictEqual(r.rejected.find((x) => x.id === "also-long").limit, 800 - artLen - 2, "plain limit (no cutout tail)");
  assert.ok(r.warnings.some((w) => /PROMPT_OVER_BUDGET "too-long"/.test(w)), "named in the warnings");
  // cutout via the boolean flag counts the same as mode: "cutout"
  const flag = build([mk({ id: "flag", prompt: long, cutout: true })]);
  assert.strictEqual(flag.rejected[0].limit, 800 - artLen - 2 - 149);
});

test("collectReferencedImages: cutoutStage.actors[].poses[].image (array or map, string or { image }) is scanned", () => {
  const beat = { cutoutStage: { backdrop: { image: "scenes/d/bg.png" }, actors: [
    { id: "a", image: "scenes/d/a.png", poses: [{ image: "scenes/d/a-nod.png" }, { image: "scenes/d/a-point.png" }] },
    { id: "b", image: "scenes/d/b.png", poses: { shrug: { image: "scenes/d/b-shrug.png" }, wave: "scenes/d/b-wave.png" } },
  ] } };
  const refs = B.collectReferencedImages([beat]);
  for (const p of ["scenes/d/bg.png", "scenes/d/a.png", "scenes/d/a-nod.png", "scenes/d/a-point.png", "scenes/d/b-shrug.png", "scenes/d/b-wave.png"]) assert.ok(refs.includes(p), `${p} collected`);
});

test("generate-assets.py: assemble() and the job list share ONE is_cutout definition (mode: cutout counts)", () => {
  assert.ok(PY, "python with requests");
  const code = `
import importlib.util, json, sys
spec = importlib.util.spec_from_file_location("ga", ${JSON.stringify(path.join(ROOT, "scripts/antidote-v2-pilot/generate-assets.py"))})
m = importlib.util.module_from_spec(spec); sys.argv = ["x"]; spec.loader.exec_module(m)
out = {}
for k, s in {"cutout": {"cutout": True}, "mode": {"mode": "cutout"}, "plain": {}}.items():
    out[k] = [m.is_cutout_scene(s), m.CUTOUT_TAIL in m.assemble("subj", "lock", s)]
out["limit"] = m.PROMPT_LIMIT; out["tail"] = len(m.CUTOUT_TAIL)
print(json.dumps(out))`;
  const r = spawnSync(PY, ["-c", code], { encoding: "utf8", env: { ...process.env, PYTHONIOENCODING: "utf-8" } });
  assert.strictEqual(r.status, 0, r.stderr);
  const o = JSON.parse(r.stdout.trim().split("\n").pop());
  assert.deepStrictEqual(o.cutout, [true, true]); assert.deepStrictEqual(o.mode, [true, true]); assert.deepStrictEqual(o.plain, [false, false]);
  assert.strictEqual(o.limit, B.FLUX_PROMPT_LIMIT, "JS and Python agree on 800");
  assert.strictEqual(o.tail, B.CUTOUT_TAIL_LEN, "JS and Python agree on the 149-char cutout tail");
  const src = fs.readFileSync(path.join(ROOT, "scripts/antidote-v2-pilot/generate-assets.py"), "utf8");
  assert.strictEqual((src.match(/s\.get\("mode"\) == "cutout"/g) || []).length, 1, "the definition exists once (inside is_cutout_scene), nowhere inline");
});

// ── gen-vox-images.py: cinema reconcile + circuit breaker (a dead endpoint, no real network) ─────────────────────────
function voxFixture(n) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "melies1c-"));
  fs.mkdirSync(path.join(root, "books", "demo"), { recursive: true });
  fs.mkdirSync(path.join(root, "public", "scenes", "demo"), { recursive: true });
  const keep = "scenes/demo/keep-b.png";
  fs.writeFileSync(path.join(root, "public", keep), Buffer.alloc(12000, 1));
  const beats = [];
  for (let i = 0; i < n; i++) {
    beats.push({ id: `beat-${i}`, images: [{ path: `scenes/demo/b${i}.png`, prompt: `a quiet table ${i}`, style: "card" }],
      props: { cinema: { right: { label: "R", path: i === 0 ? keep : `scenes/demo/b${i}-b.png` }, cut: { x: 1, path: `scenes/demo/b${i}-obj-cut.png` }, cuts: [{ path: `scenes/demo/b${i}-c1.png` }, { path: keep }] } } });
  }
  fs.writeFileSync(path.join(root, "books", "demo", "config.vox.json"), JSON.stringify({ meta: {}, beats }, null, 2));
  return root;
}
test("gen-vox-images.py: a dropped image also clears dangling props.cinema.{right,cut,cuts}; a file that exists stays", () => {
  assert.ok(PY);
  const root = voxFixture(2);
  const r = spawnSync(PY, [path.join(ROOT, "scripts/gen-vox-images.py"), "books/demo/config.vox.json", `--root=${root}`], {
    encoding: "utf8", timeout: 120000,
    env: { ...process.env, NVIDIA_API_KEY: "test-key-not-real", FLUX_INVOKE_URL_FOR_TESTS: "http://127.0.0.1:9/none", PYTHONIOENCODING: "utf-8" },
  });
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  const cfg = JSON.parse(fs.readFileSync(path.join(root, "books", "demo", "config.vox.json"), "utf8"));
  for (const b of cfg.beats) assert.deepStrictEqual(b.images, [], "failed images dropped");
  const c0 = cfg.beats[0].props.cinema, c1 = cfg.beats[1].props.cinema;
  assert.ok(c0.right && c0.right.path === "scenes/demo/keep-b.png", "an existing cinema.right plate stays");
  assert.ok(!("cut" in c0) && !("cut" in c1), "dangling cinema.cut cleared");
  assert.ok(!("right" in c1), "dangling cinema.right cleared");
  assert.deepStrictEqual(c0.cuts, [{ path: "scenes/demo/keep-b.png" }], "cuts keeps only what exists");
  assert.deepStrictEqual(c1.cuts, [{ path: "scenes/demo/keep-b.png" }], "the dangling cut dropped from the list");
  fs.rmSync(root, { recursive: true, force: true });
});

test("gen-vox-images.py: four network failures in a row open the circuit breaker; the rest is not attempted", () => {
  const root = voxFixture(6);
  const r = spawnSync(PY, [path.join(ROOT, "scripts/gen-vox-images.py"), "books/demo/config.vox.json", `--root=${root}`], {
    encoding: "utf8", timeout: 120000,
    env: { ...process.env, NVIDIA_API_KEY: "test-key-not-real", FLUX_INVOKE_URL_FOR_TESTS: "http://127.0.0.1:9/none", PYTHONIOENCODING: "utf-8" },
  });
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  assert.ok(/\[BREAKER\] 4 network failures in a row/.test(r.stdout), r.stdout.slice(-400));
  const rep = JSON.parse(fs.readFileSync(path.join(root, "books", "demo", "images.report.json"), "utf8"));
  const calls = Number((/Flux calls this run: (\d+)/.exec(r.stdout) || [])[1]);
  assert.ok(calls <= 4, `no more than 4 requests were sent (${calls}), not 6 beats x 3 attempts`);
  assert.ok(rep.images.some((x) => x.outcome === "not-attempted-breaker"), "the unattempted are recorded as such");
  fs.rmSync(root, { recursive: true, force: true });
});

test("gen-vox-images.py: --concurrency is validated, forced to 1 under the test server, 60 s request timeout, thread-safe call counter", () => {
  const src = fs.readFileSync(path.join(ROOT, "scripts/gen-vox-images.py"), "utf8");
  assert.ok(/CONCURRENCY = 3/.test(src) && /FLUX_INVOKE_URL_FOR_TESTS"\):\s*\n\s*CONCURRENCY = 1/.test(src));
  assert.ok(/ThreadPoolExecutor\(max_workers=CONCURRENCY\)/.test(src) && /timeout=REQUEST_TIMEOUT/.test(src) && /REQUEST_TIMEOUT = 60/.test(src));
  assert.ok(/with _lock:[\s\S]{0,400}calls \+= 1/.test(src), "calls reserved under the lock");
  const bad = spawnSync(PY, [path.join(ROOT, "scripts/gen-vox-images.py"), "x.json", "--concurrency=0"], { encoding: "utf8", env: { ...process.env, NVIDIA_API_KEY: "k" } });
  assert.strictEqual(bad.status, 2);
});

test("cutout.py: a cut-out that could not be made also clears props.cinema.cut / cuts (stub rembg, nothing downloaded)", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "melies1c-cut-"));
  fs.mkdirSync(path.join(tmp, "stub"), { recursive: true });
  fs.writeFileSync(path.join(tmp, "stub", "rembg.py"), "def new_session(n): return None\ndef remove(img, **k): return img\n");
  const cfgPath = path.join(tmp, "config.vox.json");
  fs.writeFileSync(cfgPath, JSON.stringify({ beats: [{ id: "b0", images: [{ path: "scenes/zz-melies-1c/none.png", cut: "scenes/zz-melies-1c/none-cut.png" }],
    props: { cinema: { cut: { path: "scenes/zz-melies-1c/none-cut.png" }, cuts: [{ path: "scenes/zz-melies-1c/none-cut.png" }], right: { path: "kept.png" } } } }] }));
  const r = spawnSync(PY, [path.join(ROOT, "scripts/cutout.py"), cfgPath], { encoding: "utf8", env: { ...process.env, PYTHONPATH: path.join(tmp, "stub"), PYTHONIOENCODING: "utf-8" }, timeout: 60000 });
  fs.rmSync(path.join(ROOT, "public", "scenes", "zz-melies-1c"), { recursive: true, force: true });
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  const cfg = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
  const b = cfg.beats[0];
  assert.ok(!("cut" in b.images[0]), "the image's own cut ref dropped (as before)");
  assert.ok(!("cut" in b.props.cinema) && !("cuts" in b.props.cinema), "cinema.cut / cuts cleared");
  assert.deepStrictEqual(b.props.cinema.right, { path: "kept.png" }, "cutout.py never touches cinema.right");
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("gen-thumbnail.py: the main checkout's .env fallback is ported (never copied, never printed)", () => {
  const src = fs.readFileSync(path.join(ROOT, "scripts/gen-thumbnail.py"), "utf8");
  assert.ok(/def _main_checkout_env\(\)/.test(src) && /--git-common-dir/.test(src) && /load_dotenv\(_main_env, override=False\)/.test(src));
  assert.ok(src.indexOf("def _main_checkout_env") < src.indexOf('API_KEY = os.environ.get("NVIDIA_API_KEY")'), "tried BEFORE the key check");
  assert.ok(!/print\([^)]*API_KEY\)/.test(src), "the key is never printed");
});

test("render-thumbnails.js: a declared hero / cut that is not on disk fails fast (names the file); --allow-missing-image opts out", () => {
  const src = fs.readFileSync(path.join(ROOT, "scripts/render-thumbnails.js"), "utf8");
  assert.ok(/declares "\$\{v\}" but public\//.test(src) && /process\.exit\(1\)/.test(src) && /allow-missing-image/.test(src), "fail-fast block present");
  assert.ok(src.indexOf("allow-missing-image") < src.indexOf("bundleFor([SLUG])"), "checked BEFORE the (slow) bundle");
  assert.ok(/THUMB_TIMEOUT = \{ timeout: 120000, attempts: 2 \}/.test(src) && (src.match(/THUMB_TIMEOUT\)/g) || []).length === 2, "both stills use the per-attempt timeout guard");
  // behaviour: a temp book with a declared-but-missing hero
  const slug = "zz-melies-1c-thumb";
  const dir = path.join(ROOT, "books", slug);
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "youtube-meta.json"), JSON.stringify({ thumbnail: { hook: "X", image: `scenes/${slug}/nope.png` } }));
    const r = spawnSync(process.execPath, [path.join(ROOT, "scripts/render-thumbnails.js"), `--slug=${slug}`, "--operator-local"], { encoding: "utf8", timeout: 60000 });
    assert.strictEqual(r.status, 1, `exit 1 (got ${r.status}): ${r.stdout}${r.stderr}`);
    assert.ok(/does not exist/.test(r.stderr) && r.stderr.includes(`scenes/${slug}/nope.png`), "names the missing file");
    assert.ok(!/Registry has no current entry/.test(r.stdout), "refused BEFORE the registry regeneration (no tracked file touched)");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

console.log(`\n${passed}/${passed + failed} passed`);
process.exit(failed ? 1 : 0);
