#!/usr/bin/env node
/**
 * test-antidote-phase6a-assets-thumbs.js — Phase 6a: visual-sameness cloud runs ship the Flux images their frames read
 * (lib/stills-assets.js → manifest extra / extraFiles → stills-cloud.js), and thumbnails carry the book's BookVisualDNA
 * (fonts, art direction in context, the medium's surface; thumbnail Flux prompts locked to visualDna.artLock).
 * Pure node (seconds): nothing renders, nothing is pushed.
 */
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const assert = require("assert");
const { spawnSync } = require("child_process");
const ROOT = path.resolve(__dirname, "..");
const esbuild = require(require.resolve("esbuild", { paths: [ROOT] }));

let passed = 0, failed = 0;
const tests = [];
const test = (n, f) => tests.push([n, f]);
const src = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const touch = (p) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, "png"); };

test("1. stills-assets: referencedImages + cutout poses + Vox images, only near sampled frames, only files on disk", () => {
  const { collectStillAssets } = require("./lib/stills-assets");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "p6a-assets-"));
  const pub = path.join(tmp, "public");
  for (const f of ["scenes/b/bg.png", "scenes/b/actor.png", "scenes/b/pose1.png", "scenes/b/pose2.png", "scenes/b/ann.png", "scenes/b/far.png", "scenes/v/beat-1.png", "scenes/v/beat-1-cut.png"]) touch(path.join(pub, f));
  const config = { scenes: [
    { id: "s1", fromFrame: 0, durationFrames: 300, bg: { image: { path: "scenes/b/bg.png" } }, annotatedScene: { image: "scenes/b/ann.png" },
      cutoutStage: { actors: [{ image: "scenes/b/actor.png", poses: [{ at: 10, image: "scenes/b/pose1.png" }, { at: 90, image: "scenes/b/pose2.png" }] }] },
      upClose: { image: "scenes/b/missing.png" } },
    { id: "s2", fromFrame: 5000, durationFrames: 300, annotatedScene: { image: "scenes/b/far.png" } },
  ] };
  const a = collectStillAssets({ engine: "antidote", config, frames: [150], publicRoot: pub, codeRoot: ROOT });
  assert.deepStrictEqual(a.images.sort(), ["scenes/b/actor.png", "scenes/b/ann.png", "scenes/b/bg.png", "scenes/b/pose1.png", "scenes/b/pose2.png"]);
  assert.deepStrictEqual(a.missing, ["scenes/b/missing.png"], "a referenced file that is not on disk is reported, never added");
  assert.strictEqual(a.extra.length, 0, "files outside this checkout never become repo-path extras");
  assert.strictEqual(a.extraFiles["public/scenes/b/pose2.png"], path.join(pub, "scenes/b/pose2.png"), "published path → absolute source");
  const all = collectStillAssets({ engine: "antidote", config, frames: null, publicRoot: pub, codeRoot: ROOT });
  assert.ok(all.images.includes("scenes/b/far.png"), "no frame list = every scene");
  const vox = collectStillAssets({ engine: "vox", config: { beats: [{ id: "beat-1", fromFrame: 0, durationFrames: 100, images: [{ path: "scenes/v/beat-1.png", cut: "scenes/v/beat-1-cut.png" }] }] }, frames: [50], publicRoot: pub, codeRoot: ROOT });
  assert.deepStrictEqual(vox.images.sort(), ["scenes/v/beat-1-cut.png", "scenes/v/beat-1.png"]);
  // a file inside this checkout travels as a repo path (manifest extra)
  const inside = collectStillAssets({ engine: "antidote", config: { scenes: [{ id: "x", fromFrame: 0, durationFrames: 10, annotatedScene: { image: "scenes/b/bg.png" } }] }, frames: [5], publicRoot: pub, codeRoot: tmp });
  assert.deepStrictEqual(inside.extra, ["public/scenes/b/bg.png"]);
  assert.deepStrictEqual(inside.extraFiles, {});
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("2. visual-sameness plan: the manifest carries extraFiles for a book in another worktree (incl. poses)", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "p6a-vs-"));
  const other = path.join(tmp, "wt-book-b");
  const mk = (root, slug, scenes) => { fs.mkdirSync(path.join(root, "books", slug), { recursive: true }); fs.writeFileSync(path.join(root, "books", slug, "config.antidote.json"), JSON.stringify({ meta: { audio: "x.mp3" }, totalFrames: 3000, scenes })); };
  mk(tmp, "a", [{ id: "a1", fromFrame: 0, durationFrames: 3000, annotatedScene: { image: "scenes/a/one.png" } }]);
  mk(other, "b", [{ id: "b1", fromFrame: 0, durationFrames: 3000, cutoutStage: { actors: [{ image: "scenes/b/actor.png", poses: [{ at: 0, image: "scenes/b/pose.png" }] }] } }]);
  touch(path.join(tmp, "public/scenes/a/one.png"));
  touch(path.join(other, "public/scenes/b/actor.png")); touch(path.join(other, "public/scenes/b/pose.png"));
  const r = spawnSync(process.execPath, [path.join(ROOT, "scripts/visual-sameness.js"), "plan", "--slugs=a,b@wt-book-b", "--frames=4", "--tag=p6a-test", `--book-root=${tmp}`], { encoding: "utf8" });
  assert.strictEqual(r.status, 0, r.stderr || r.stdout);
  const man = JSON.parse(fs.readFileSync(path.join(tmp, "audit/visual-sameness/p6a-test/antidote/manifest.json"), "utf8"));
  assert.deepStrictEqual(Object.keys(man.extraFiles).sort(), ["public/scenes/a/one.png", "public/scenes/b/actor.png", "public/scenes/b/pose.png"]);
  assert.strictEqual(man.extraFiles["public/scenes/b/pose.png"], path.join(other, "public/scenes/b/pose.png"));
  for (const v of Object.values(man.extraFiles)) assert.ok(path.isAbsolute(v) && fs.existsSync(v));
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("3. stills-cloud.js bundles manifest extraFiles at their published path (source wiring)", () => {
  const s = src("scripts/stills-cloud.js");
  assert.ok(/man\.extraFiles/.test(s), "reads man.extraFiles");
  assert.ok(/hashAll\(Object\.values\(extraFiles\), true\)/.test(s), "hashes the outside files byte-exact (--no-filters)");
  assert.ok(/Object\.keys\(extraFiles\)\.map\(\(dst, i\) => \[dst, extraIds\[i\]\]\)/.test(s), "adds them to the bundle tree");
  assert.ok(/includes\(""\.\."\)|includes\("\.\."\)/.test(s), "refuses a published path with ..");
});

test("4. SurfaceTexture: optional zIndex prop (omitted = the old element)", () => {
  const code = esbuild.buildSync({ entryPoints: [path.join(ROOT, "src/engines/antidote/components/FrameAndSurface.tsx")], bundle: true, write: false, platform: "node", format: "cjs", jsx: "automatic", external: ["react", "remotion"], logLevel: "silent" }).outputFiles[0].text;
  const React = require(require.resolve("react", { paths: [ROOT] }));
  const { renderToStaticMarkup } = require(require.resolve("react-dom/server", { paths: [ROOT] }));
  const mod = { exports: {} }; new Function("module", "exports", "require", code)(mod, mod.exports, (id) => (id === "remotion" ? {} : require(require.resolve(id, { paths: [ROOT] }))));
  const AD = mod.exports;
  assert.ok(AD.SurfaceTexture, "SurfaceTexture exported");
  // the provider lives in artDirection — bundle it together through a tiny entry
  const entry = path.join(os.tmpdir(), `p6a-entry-${process.pid}.tsx`);
  fs.writeFileSync(entry, `import React from "react";\nimport { ArtDirectionProvider } from ${JSON.stringify(path.join(ROOT, "src/engines/antidote/components/artDirection").split(path.sep).join("/"))};\nimport { SurfaceTexture } from ${JSON.stringify(path.join(ROOT, "src/engines/antidote/components/FrameAndSurface").split(path.sep).join("/"))};\nexport const withTex = (ad: any, z?: number) => <ArtDirectionProvider value={ad}><SurfaceTexture zIndex={z} /></ArtDirectionProvider>;\n`);
  const code2 = esbuild.buildSync({ entryPoints: [entry], bundle: true, write: false, platform: "node", format: "cjs", jsx: "automatic", external: ["react", "remotion"], logLevel: "silent" }).outputFiles[0].text;
  fs.rmSync(entry, { force: true });
  const m2 = { exports: {} }; new Function("module", "exports", "require", code2)(m2, m2.exports, (id) => (id === "remotion" ? {} : require(require.resolve(id, { paths: [ROOT] }))));
  const html88 = renderToStaticMarkup(m2.exports.withTex({ dnaTexture: "paperFiber" }, 88));
  const htmlNo = renderToStaticMarkup(m2.exports.withTex({ dnaTexture: "paperFiber" }));
  assert.ok(/z-index:88/.test(html88), html88.slice(0, 200));
  assert.ok(!/z-index/.test(htmlNo), "no zIndex prop = no z-index (old behaviour)");
  assert.strictEqual(renderToStaticMarkup(m2.exports.withTex(null, 88)), "", "no DNA = nothing rendered");
  void React;
});

test("5. AntidoteThumbnail: DNA fonts, ArtDirectionProvider and SurfaceTexture zIndex 88 over the 10x + scene-still outputs", () => {
  const s = src("src/engines/antidote/Thumbnail.tsx").replace(/\r\n/g, "\n");
  assert.ok(/import \{ ensureDnaFonts \} from "\.\/components\/dnaFonts";/.test(s));
  assert.ok(/import \{ SurfaceTexture \} from "\.\/components\/FrameAndSurface";/.test(s));
  const main = s.slice(s.indexOf("export const AntidoteThumbnail"), s.indexOf("export const AntidoteThumbLab"));
  assert.ok(/ensureDnaFonts\(ad\?\.fontDisplay, ad\?\.fontBody\)/.test(main), "fonts loaded from the art direction (undefined-safe)");
  assert.ok(/const ad = \(props\.artDirection \?\? null\)/.test(main), "ad from props.artDirection, null when absent");
  assert.ok(/<ArtDirectionProvider value=\{ad\}>/.test(main) && /<SurfaceTexture zIndex=\{88\} \/>/.test(main));
  for (const L of ["PosterDrama10x", "EditorialCover10x", "SplitPoster10x", "CutoutHero10x", "DiagramHook10x"]) assert.ok(new RegExp(`return withDna\\(<${L} `).test(main), `${L} wrapped`);
  assert.ok(/layout === "scene-still" \? withDna\(still\) : still/.test(main), "scene-still wrapped, the old layouts unchanged");
  // the TSX still bundles (no syntax / import error)
  const r = esbuild.buildSync({ entryPoints: [path.join(ROOT, "src/engines/antidote/Thumbnail.tsx")], bundle: true, write: false, platform: "node", format: "cjs", jsx: "automatic", external: ["react", "remotion", "zod", "@remotion/*"], logLevel: "silent" });
  assert.ok(r.outputFiles[0].text.length > 1000);
});

test("6. thumbnail-art-director: visualDna.artLock is the style lock ahead of the pack and the generic styles", () => {
  const s = src("scripts/thumbnail-art-director.js").replace(/\r\n/g, "\n");
  assert.ok(/bookJson\?\.visualDna\?\.artLock/.test(s), "reads book.json visualDna.artLock");
  assert.ok(/const bookArtLock = dnaArtLock \|\| \(bookPack10x && bookPack10x\.artLock\) \|\| null;/.test(s), "DNA first, then the pack");
  assert.ok(/const safeArtLock = bookArtLock && /.test(s) && /const stylePrompt = bookArtLock\n\s*\? safeArtLock/.test(s), "the lock feeds the Flux prompt");
  assert.ok(/validateMinorHarmSafePrompt\(bookArtLock/.test(s), "a minorHarm book still validates the lock");
});

(async () => {
  for (const [n, f] of tests) { try { await f(); passed++; console.log(`  PASS  ${n}`); } catch (e) { failed++; console.log(`  FAIL  ${n}\n        ${String(e && e.stack || e).split("\n").slice(0, 4).join("\n        ")}`); } }
  console.log(failed ? `\n${failed} of ${passed + failed} Phase 6a tests FAILED` : `\nAll ${passed} Antidote Phase 6a (cloud assets + DNA thumbnails) tests passed.`);
  process.exit(failed ? 1 : 0);
})();
