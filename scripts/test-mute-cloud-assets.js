#!/usr/bin/env node
"use strict";
/**
 * test-mute-cloud-assets.js - Melies Step 1C: asset-verification gaps that only showed up on the runner or after upload.
 *   - collectCloudExtraAssets (mute-test cloud stills): a Vox film's places / bgImage / shared background, and the scene a
 *     transition blends in
 *   - voxImageCoverage (preview-ready): meta.placeImages / meta.places and props.cinema.{right,cut,cuts} on disk + authored
 *   - verify-assets.js: a deep config walk (props.cinema.*, meta.places, ...), not just images[]
 *   - explains-lint: scene.upClose counts as a picture
 *   - storyboard prep stops writing the tracked visual-dna registry; preview-state skips the flat-rig entities stage for
 *     an illustrated cinema book
 * Pure node, a temp public/ tree, no network, no render.
 */
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
let passed = 0, failed = 0;
const test = (name, fn) => {
  try { fn(); passed++; console.log(`  PASS  ${name}`); }
  catch (e) { failed++; console.log(`  FAIL  ${name}\n        ${e && e.stack ? e.stack.split("\n").slice(0, 4).join("\n        ") : e}`); }
};

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "melies1c-assets-"));
const put = (rel, bytes = 12000) => { const p = path.join(tmp, "public", rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, Buffer.alloc(bytes, 7)); };
for (const rel of [
  "scenes/demo/b1.png", "scenes/demo/b2.png", "scenes/demo/place-kitchen.png", "scenes/demo/place-road.png", "scenes/demo/ad-bg.png",
  "scenes/demo/b1-b.png", "scenes/demo/b1-obj-cut.png", "broll-ocean-tanker/mo-photoshop-background.png", "scenes/demo/prev-only.png", "scenes/demo/not-sampled.png",
]) put(rel);

const { collectCloudExtraAssets } = require("./lib/cloud-extra-assets");

console.log("\nMelies Step 1C - cloud assets, preview-ready coverage, verify-assets, explains-lint\n");

const VOX = {
  meta: {
    placeImages: [{ id: "kitchen", path: "scenes/demo/place-kitchen.png", prompt: "x" }, { id: "road", path: "scenes/demo/place-road.png", prompt: "y" }],
    places: { kitchen: "scenes/demo/place-kitchen.png", ghost: "scenes/demo/never-generated.png" },
    artDirection: { bgImage: "scenes/demo/ad-bg.png" },
  },
  beats: [
    { id: "beat-000", images: [{ path: "scenes/demo/prev-only.png" }], transition: { type: "fade", frames: 0 } },
    { id: "beat-001", images: [{ path: "scenes/demo/b1.png" }], transition: { type: "fade", frames: 12 }, props: { cinema: { right: { path: "scenes/demo/b1-b.png" }, cut: { path: "scenes/demo/b1-obj-cut.png" } } } },
    { id: "beat-002", images: [{ path: "scenes/demo/b2.png" }] },
    { id: "beat-003", images: [{ path: "scenes/demo/not-sampled.png" }] },
  ],
};

test("collectCloudExtraAssets (Vox): meta places, artDirection bgImage and the shared background ride along; a missing file never does", () => {
  const got = collectCloudExtraAssets(tmp, VOX, new Set(["beat-002"]));
  for (const p of ["public/scenes/demo/place-kitchen.png", "public/scenes/demo/place-road.png", "public/scenes/demo/ad-bg.png", "public/broll-ocean-tanker/mo-photoshop-background.png", "public/scenes/demo/b2.png"]) assert.ok(got.includes(p), `${p} collected: ${got.join(", ")}`);
  assert.ok(!got.includes("public/scenes/demo/never-generated.png"), "a place that never generated is not shipped");
  assert.ok(!got.includes("public/scenes/demo/not-sampled.png"), "an unsampled beat's own pictures stay out");
});

test("collectCloudExtraAssets: the scene a transition blends in (transition.frames > 0) comes along, as does a depthCarry neighbour", () => {
  const got = collectCloudExtraAssets(tmp, VOX, new Set(["beat-001"]));
  assert.ok(got.includes("public/scenes/demo/prev-only.png"), "list[idx - 1] included because beat-001 has transition.frames 12");
  assert.ok(got.includes("public/scenes/demo/b1-b.png") && got.includes("public/scenes/demo/b1-obj-cut.png"), "cinema plates of the sampled beat itself (deep walk)");
  const none = collectCloudExtraAssets(tmp, VOX, new Set(["beat-002"]));
  assert.ok(!none.includes("public/scenes/demo/prev-only.png"), "no transition, no neighbour");
  const zero = collectCloudExtraAssets(tmp, { beats: [VOX.beats[0], { ...VOX.beats[2], transition: { type: "cut", frames: 0 } }] }, new Set(["beat-002"]));
  assert.ok(!zero.includes("public/scenes/demo/prev-only.png"), "transition.frames 0 is a cut: no neighbour");
  const dc = collectCloudExtraAssets(tmp, { scenes: [{ id: "a", x: "scenes/demo/prev-only.png" }, { id: "b", depthCarry: true, x: "scenes/demo/b2.png" }] }, new Set(["b"]));
  assert.ok(dc.includes("public/scenes/demo/prev-only.png"), "depthCarry (the old rule) still works");
});

test("collectCloudExtraAssets: the shared Vox background is Vox-only (an Antidote config has `scenes`, not `beats`)", () => {
  const ant = collectCloudExtraAssets(tmp, { meta: {}, scenes: [{ id: "s1", bg: { image: "scenes/demo/b1.png" } }] }, new Set(["s1"]));
  assert.ok(!ant.includes("public/broll-ocean-tanker/mo-photoshop-background.png"));
  assert.ok(ant.includes("public/scenes/demo/b1.png"));
  assert.ok(fs.readFileSync(path.join(ROOT, "scripts/mute-test.js"), "utf8").includes('require("./lib/cloud-extra-assets")'), "mute-test.js uses the module");
});

// ── voxImageCoverage ─────────────────────────────────────────────────────────────────────────────────────────────────
const { voxImageCoverage } = require("./lib/preview-ready-checks");
const PUB = path.join(tmp, "public");
const cover = (config, designs) => voxImageCoverage({ designs, config, publicDir: PUB });

test("voxImageCoverage: meta.placeImages / meta.places files must exist on disk", () => {
  const cfg = { meta: { placeImages: [{ id: "kitchen", path: "scenes/demo/place-kitchen.png" }, { id: "attic", path: "scenes/demo/place-attic.png" }], places: { kitchen: "scenes/demo/place-kitchen.png", attic: "scenes/demo/place-attic.png" } }, beats: [{ id: "beat-000", images: [] }] };
  const r = cover(cfg, [{}]);
  assert.strictEqual(r.ok, false);
  assert.ok(r.findings.filter((f) => f.beat === "place:attic").length === 2, JSON.stringify(r.findings));
  assert.ok(!r.findings.some((f) => f.beat === "place:kitchen"), "the existing place is fine");
  assert.strictEqual(r.asked, 2, "both planned places are counted as asked");
  assert.strictEqual(cover({ meta: { placeImages: [{ id: "kitchen", path: "scenes/demo/place-kitchen.png" }] }, beats: [{ id: "beat-000", images: [] }] }, [{}]).ok, true);
});

test("voxImageCoverage: an authored d.cinema.right / .cut must reach props.cinema; every props.cinema.{right,cut,cuts} file must exist", () => {
  const beat = (cinema) => ({ id: "beat-000", images: [], props: { cinema } });
  const designs = [{ cinema: { right: { subject: "the road" }, cut: { subject: "a lamp" } } }];
  const dropped = cover({ beats: [{ id: "beat-000", images: [], props: { cinema: {} } }] }, designs);
  assert.strictEqual(dropped.ok, false);
  assert.ok(dropped.findings.some((f) => /cinema right plate not in config/.test(f.problem)) && dropped.findings.some((f) => /cinema cut-out not in config/.test(f.problem)), JSON.stringify(dropped.findings));
  assert.strictEqual(dropped.asked, 2);
  const ok = cover({ beats: [beat({ right: { path: "scenes/demo/b1-b.png" }, cut: { path: "scenes/demo/b1-obj-cut.png" }, cuts: [{ path: "scenes/demo/b1.png" }] })] }, designs);
  assert.strictEqual(ok.ok, true, JSON.stringify(ok.findings));
  const missing = cover({ beats: [beat({ right: { path: "scenes/demo/gone-b.png" }, cut: { path: "scenes/demo/b1-obj-cut.png" }, cuts: [{ path: "scenes/demo/gone-c.png" }] })] }, designs);
  assert.ok(missing.findings.some((f) => /cinema right file missing on disk: public\/scenes\/demo\/gone-b\.png/.test(f.problem)), JSON.stringify(missing.findings));
  assert.ok(missing.findings.some((f) => /cinema cuts file missing/.test(f.problem)));
  assert.strictEqual(cover({ beats: [{ id: "beat-000", images: [] }] }, [{}]).ok, true, "a beat with no cinema is unchanged");
});

// ── verify-assets.js ─────────────────────────────────────────────────────────────────────────────────────────────────
const VA = require("./verify-assets");
test("verify-assets: the deep scan finds props.cinema.*, meta.places and meta.artDirection.bgImage that images[] never listed", () => {
  const refs = [...VA.assetsFromConfig(VOX)];
  for (const p of ["scenes/demo/b1-b.png", "scenes/demo/b1-obj-cut.png", "scenes/demo/place-kitchen.png", "scenes/demo/never-generated.png", "scenes/demo/ad-bg.png"]) assert.ok(refs.includes(p), `${p} scanned`);
  const r = VA.verify(VOX, PUB);
  assert.deepStrictEqual(r.missing, ["scenes/demo/never-generated.png"], `only the dangling place reference is missing: ${r.missing}`);
  const noBg = fs.mkdtempSync(path.join(os.tmpdir(), "melies1c-nobg-"));
  assert.ok(VA.verify({ beats: [] }, noBg).missing.includes("broll-ocean-tanker/mo-photoshop-background.png"), "the shared background is required for a Vox config");
  assert.ok(!VA.verify({ scenes: [] }, noBg).missing.length, "…and not for an Antidote one");
  assert.ok(!VA.assetsFromConfig({ a: "https://example.com/x.png", b: "data:image/png;base64,AAA.png", c: "public/scenes/demo/b1.png" }).has("https://example.com/x.png"), "URLs are not local assets");
  assert.ok(VA.assetsFromConfig({ c: "public/scenes/demo/b1.png" }).has("scenes/demo/b1.png"), "a public/ prefix is normalised");
  fs.rmSync(noBg, { recursive: true, force: true });
});

// ── explains-lint ────────────────────────────────────────────────────────────────────────────────────────────────────
test("explains-lint: scene.upClose with an image counts as a picture (hasPicture)", () => {
  const L = require("./lib/explains-lint");
  assert.strictEqual(L.hasPicture({ upClose: { image: "scenes/demo/b1.png" } }), true);
  assert.strictEqual(L.hasPicture({ upClose: { image: { path: "scenes/demo/b1.png" } } }), true);
  assert.strictEqual(L.hasPicture({ upClose: {} }), false);
  assert.strictEqual(L.hasPicture({}), false);
});

// ── pipeline ordering ───────────────────────────────────────────────────────────────────────────────────────────────
test("storyboard.js prep: plans the DNA against the worktree-aware registry and no longer writes the tracked registry (unless --register)", () => {
  const s = fs.readFileSync(path.join(ROOT, "scripts/storyboard.js"), "utf8");
  assert.ok(/DNA\.readRegistryWithWorktrees\(ROOT\);\s*\n\s*book\.visualDna = DNA\.planDna/.test(s), "plans against readRegistryWithWorktrees");
  assert.ok(/if \(args\.register\) try \{/.test(s), "the registry write is behind --register");
  assert.ok(/const tracked = DNA\.readRegistry\(ROOT\)/.test(s), "--register writes the tracked file only, never the merged worktree films");
});

test("preview-state: an illustrated cinema book skips the flat-rig entities stage; every other Antidote book still needs entities.json", () => {
  const s = fs.readFileSync(path.join(ROOT, "scripts/preview-state.js"), "utf8");
  assert.ok(/illustratedCinema/.test(s) && /Number\(book\.cinema\) >= 4/.test(s) && /castMode === "illustrated"/.test(s) && /minorHarm/.test(s.slice(s.indexOf("illustratedCinema"))), "the three conditions");
  assert.ok(/if \(engine === "antidote" && illustratedCinema\) \{\s*\n\s*stage\("entities", "n\/a"/.test(s), "entities is n/a for them");
  assert.ok(/else if \(engine === "antidote"\) \{\s*\n\s*const ents = readJSON/.test(s), "the other books keep the entities stage (test-preview-state.js pins it)");
  const SP = require("./lib/style-packs").STYLE_PACKS;
  assert.ok(Object.values(SP).some((p) => p.castMode === "illustrated"), "at least one illustrated style pack exists for the rule to apply to");
});

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${passed}/${passed + failed} passed`);
process.exit(failed ? 1 : 0);
