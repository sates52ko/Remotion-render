#!/usr/bin/env node
/**
 * test-foundation-engine-fixes.js — the engine fixes from the foundation pilot (2026-12-04): hard-gate auto-repairs a
 * lone failing gate diagnostic, a mid-beat "?" is a question, the Flux palette / pre-flight know "garnet" and "violet",
 * the bible continuity never keys a person on "the", a lookdev approval prints, generate-assets.py survives a network
 * timeout, the look-dev cuts out actor images. Pure node + one mock python run (seconds).
 * Run: node scripts/test-foundation-engine-fixes.js
 */
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const ROOT = path.resolve(__dirname, "..");
let passed = 0, failed = 0;
const t = (name, ok, info) => { if (ok) { passed++; console.log(`  ✓ ${name}`); } else { failed++; console.log(`  ✗ ${name}${info ? `\n    ${info}` : ""}`); } };

// 1. hard-gate trigger
const hg = fs.readFileSync(path.join(ROOT, "scripts/hard-gate.js"), "utf8");
t("hard-gate: any failing gate diagnostic starts the auto-repair (not only score < 95)", /diagFailed\.length\) && autoFix/.test(hg) && /Object\.entries\(audit\.diagnostics/.test(hg));

// 1b. question detection
const NR = fs.readFileSync(path.join(ROOT, "scripts/lib/antidote-narrative-rules.js"), "utf8");
const re = new RegExp(NR.match(/const QUESTION_RE = \/(.+)\/i;/)[1], "i");
t("a '?' mid-beat is a question", re.test("So what is left for one person to decide? We return to Terminus."));
t("a '?' at the end still is; a quoted one too", re.test("Who rules Terminus?") && re.test('He asks, "who rules?" and waits.'));
t("no '?' and no question word -> not a question", !re.test("Hardin smiles at the regent."));

// 2. palette + pre-flight
const CS = fs.readFileSync(path.join(ROOT, "scripts/lib/color-science.js"), "utf8");
const pigments = CS.slice(CS.indexOf("const PIGMENTS"), CS.indexOf("const PIGMENT_LAB"));
t("palette lexicon carries no 'garnet' / 'violet' name", !/garnet|violet/i.test(pigments));
const VR = require("./lib/vox-image-recovery");
const trig = VR.triggersIn ? VR.triggersIn("a bearded scholar in a violet robe beside a garnet lamp") : null;
t("pre-flight flags 'violet' and 'garnet'", Array.isArray(trig) && trig.includes("violet"), JSON.stringify(trig));

// 3. bible continuity keys
const EA = require("./lib/explain-assets");
const bible = { cast: { lepold: { name: "the King of Anacreon", look: "a pale young king in a gold circlet" }, hardin: { name: "Salvor Hardin", look: "a lean mayor in a grey coat" } } };
const none = EA.bibleRefs("the harbour at dawn, the ships at anchor", {}, bible);
t("a cast name starting with 'the' does not match every 'the'", !none.some((r) => r.key === "lepold"), JSON.stringify(none));
const yes = EA.bibleRefs("Anacreon's palace hall", {}, bible).map((r) => r.key);
t("the real name word (Anacreon) still matches", yes.includes("lepold"), JSON.stringify(yes));
t("a normal first name still matches (Salvor)", EA.bibleRefs("Salvor waits in the vault", {}, bible).some((r) => r.key === "hardin"));

// 4. describe() on a lookdev approval
const OA = require("./lib/operator-approvals");
let line = null; try { line = OA.describe({ id: "appr-9", scope: "lookdev", limits: {}, words: "görünümü onaylıyorum" }); } catch (e) { line = `THROW ${e.message}`; }
t("describe() prints a lookdev approval (no files / beats)", typeof line === "string" && !/THROW/.test(line) && /appr-9 lookdev/.test(line), line);

// 5. generate-assets.py: network timeout per image (MOCK mode)
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "fnd-ga-"));
const outDir = `scenes/__test-fnd-${process.pid}`;
const prompts = path.join(tmp, "p.json");
fs.writeFileSync(prompts, JSON.stringify({ slug: "x", outDir, artLock: "gouache", scenes: [{ id: "a", prompt: "a teacup MOCKTIMEOUT" }, { id: "b", prompt: "a lamp on a desk" }] }));
const r = spawnSync("python", [path.join(ROOT, "scripts/antidote-v2-pilot/generate-assets.py"), `--prompts=${prompts}`], { cwd: ROOT, encoding: "utf8", env: { ...process.env, FLUX_MOCK: "1", NO_SLEEP: "1" } });
const pub = path.join(ROOT, "public", outDir);
const rep = fs.existsSync(path.join(pub, "assets.report.json")) ? JSON.parse(fs.readFileSync(path.join(pub, "assets.report.json"), "utf8")) : null;
t("one timeout does not kill the run: the next image is still made, the failed one is 'network'",
  rep && rep.images.a && rep.images.a.outcome === "network" && fs.existsSync(path.join(pub, "b.png")) && r.status === 2 && rep.lastRun.network.includes("a"),
  `status ${r.status} ${(r.stdout || "").slice(-300)} ${(r.stderr || "").slice(-300)}`);
try { fs.rmSync(pub, { recursive: true, force: true }); fs.rmSync(tmp, { recursive: true, force: true }); } catch {}

// 5b. a cutout job cached from before mode "cutout" was honoured is cut NOW, from the image on disk, without Flux
{
  const tmp2 = fs.mkdtempSync(path.join(os.tmpdir(), "fnd-recut-"));
  const outDir2 = `scenes/__test-recut-${process.pid}`;
  const pub2 = path.join(ROOT, "public", outDir2);
  const p2 = path.join(tmp2, "p.json");
  const fakeCut = path.join(tmp2, "fakecut.py");
  fs.writeFileSync(fakeCut, "import sys,shutil\nshutil.copyfile(sys.argv[1], sys.argv[2])\nopen(sys.argv[2]+'.cutmark','w').write('cut')\n");
  fs.writeFileSync(p2, JSON.stringify({ slug: "x", outDir: outDir2, artLock: "gouache", scenes: [{ id: "actor", mode: "cutout", prompt: "a man in a grey coat, full figure" }, { id: "set", prompt: "an empty hall" }] }));
  const env = { ...process.env, FLUX_MOCK: "1", NO_SLEEP: "1", CUTOUT_PY: fakeCut };
  const GA = path.join(ROOT, "scripts/antidote-v2-pilot/generate-assets.py");
  spawnSync("python", [GA, `--prompts=${p2}`], { cwd: ROOT, encoding: "utf8", env });
  // simulate the pre-fix record: same sha, image on disk, no cutout mark
  const repPath = path.join(pub2, "assets.report.json");
  const rep0 = JSON.parse(fs.readFileSync(repPath, "utf8"));
  delete rep0.images.actor.cutout;
  for (const f of ["actor.raw.png", "actor.png.cutmark"]) try { fs.rmSync(path.join(pub2, f)); } catch {}
  fs.writeFileSync(repPath, JSON.stringify(rep0, null, 2));
  const before = fs.readFileSync(path.join(pub2, "actor.png"));
  const r2 = spawnSync("python", [GA, `--prompts=${p2}`], { cwd: ROOT, encoding: "utf8", env });
  const rep1 = JSON.parse(fs.readFileSync(repPath, "utf8"));
  t("cached uncut cutout -> [RECUT] from disk: cut, marked, raw kept, no Flux call",
    /\[RECUT\] actor/.test(r2.stdout) && /\[CACHE\] set/.test(r2.stdout) && rep1.images.actor.cutout === true && fs.existsSync(path.join(pub2, "actor.png.cutmark"))
      && fs.readFileSync(path.join(pub2, "actor.raw.png")).equals(before) && rep1.images.actor.attempts.length === rep0.images.actor.attempts.length,
    `${r2.status} ${(r2.stdout || "").slice(-300)} ${(r2.stderr || "").slice(-300)}`);
  const r3 = spawnSync("python", [GA, `--prompts=${p2}`], { cwd: ROOT, encoding: "utf8", env });
  t("a cut cutout is cached afterwards (no second recut)", /\[CACHE\] actor/.test(r3.stdout) && !/RECUT/.test(r3.stdout), r3.stdout.slice(-200));
  try { fs.rmSync(pub2, { recursive: true, force: true }); fs.rmSync(tmp2, { recursive: true, force: true }); } catch {}
}

// 6. look-dev cutout
const LP = fs.readFileSync(path.join(ROOT, "scripts/lookdev-preview.js"), "utf8");
t("look-dev marks cutoutStage actor images for cutout.py", /actorImgs/.test(LP) && /isCut\(s\) \? \{ cutout: true \}/.test(LP));

console.log(failed ? `\n${failed} failed, ${passed} passed` : `\nAll ${passed} foundation engine-fix tests passed.`);
process.exit(failed ? 1 : 0);
