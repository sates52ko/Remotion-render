#!/usr/bin/env node
/**
 * lookdev-preview.js — Phase 4 DAY-1 LOOK-DEV (2026-11-30). A cinema book (book.json `cinema: 4`) shows the operator
 * its look BEFORE the 200 beats are authored (american-psycho: the operator first saw the film's look after upload).
 *
 *   node scripts/lookdev-preview.js --slug=<slug> --cloud            # Flux assets → 8 stills + 15 s clip on Actions
 *   node scripts/lookdev-preview.js --slug=<slug> --dry              # build the mini config + manifest only
 *        [--skip-flux] [--no-clip] [--tag=<name>] [--frame-at=0.7]
 *
 * Input: books/<slug>/storyboard/lookdev.json — 8 frames [{ id, role, scene: <config scene: the 10x device fields +
 * shotScale + lighting (+ durationFrames)>, assetRequests?: [{id, prompt, cutout?}], at?: <local frame> }].
 * Roles (lib/lookdev.js ROLES): hookPoster, cutoutStage, annotatedScene, annotatedScene2, editorialSpread, diagram,
 * heroMoment, thumbnail.
 * Output: books/<slug>/lookdev/{config.json, prompts.lookdev.json, cloud/manifest.json, cloud/out/…,
 * lookdev-contact-sheet.png, cinema-audit.json, lookdev-report.json}. Heavy work only on GitHub Actions
 * (stills-cloud.js); the contact sheet is a PIL paste of the fetched PNGs. Then preview-state stops at
 * OPERATOR · LOOKDEV_APPROVAL.
 */
"use strict";
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { spawnSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const args = Object.fromEntries(process.argv.slice(2).map((a) => { const m = a.match(/^--([^=]+)=(.*)$/); return m ? [m[1], m[2]] : [a.replace(/^--/, ""), true]; }));
const readJSON = (p, d = null) => { try { return JSON.parse(fs.readFileSync(p, "utf8").replace(/^﻿/, "")); } catch { return d; } };
const sha = (buf) => crypto.createHash("sha256").update(buf).digest("hex");
const rel = (p) => path.relative(ROOT, p).replace(/\\/g, "/");

const LD = require("./lib/lookdev");
const CM = require("./lib/cinema-metrics");

const FPS = 30, DEFAULT_DUR = 150;

/** the mini config the 8 frames are rendered from (one scene per frame, back to back) */
function buildLookdevConfig({ slug, book, frames }) {
  const { STYLE_PACKS, toArtDirection } = require("./lib/style-packs");
  const pack = book.stylePack && STYLE_PACKS[book.stylePack] ? STYLE_PACKS[book.stylePack] : null;
  const base = book.artDirection || (pack ? toArtDirection(pack) : undefined);
  // Phase 5a: the look-dev wears the book's DNA (medium, palette, fonts, frame, caption, surface)
  const dnaAd = require("./lib/visual-dna").artDirectionOf(book.visualDna);
  const artDirection = base || Object.keys(dnaAd).length ? { ...(base || {}), ...dnaAd } : undefined;
  let t = 0;
  const scenes = frames.map((f) => {
    const dur = Math.max(60, Math.round(Number(f.scene.durationFrames) || DEFAULT_DUR));
    const s = { ...f.scene, id: `lookdev-${f.id}`, fromFrame: t, durationFrames: dur };
    t += dur;
    return s;
  });
  return {
    meta: {
      slug, title: book.title || slug, author: book.author || "", genre: book.genre || "fiction", fps: FPS, width: 1920, height: 1080,
      durationInFrames: t, multiplane: true, cinema: 4, lookdev: true,
      // Phase 5c: the look-dev clips carry the book's room tone (the operator hears it before the film is made)
      ...(typeof book.musicBed === "string" && book.musicBed ? { musicBed: book.musicBed } : {}), // opt-in only (operator 2026-12-01)
      hud: { enabled: false }, ...(artDirection ? { artDirection } : {}),
    },
    scenes, captions: [], promises: [], audioEvents: [],
  };
}

/** the frames to still: each scene at `at` (local) or frame-at × duration */
function stillFrames(config, frames, frac) {
  return config.scenes.map((s, k) => {
    const at = Number.isFinite(Number(frames[k].at)) ? Number(frames[k].at) : Math.round(s.durationFrames * frac);
    return { id: frames[k].id, role: frames[k].role, frame: s.fromFrame + Math.min(s.durationFrames - 1, Math.max(0, at)) };
  });
}

/** every image a frame needs from public/ (for the bundle's `extra`) */
function imagesOf(config) {
  const NL = require("./lib/v2-narrative-lint");
  const set = new Set();
  for (const s of config.scenes) for (const r of NL.referencedImages(s)) set.add(r);
  for (const s of config.scenes) for (const a of (s.cutoutStage && s.cutoutStage.actors) || []) { if (a.image) set.add(a.image); for (const p of a.poses || []) if (p.image) set.add(p.image); }
  return [...set];
}

function contactSheet(rawDir, stills, out) {
  const py = [
    "import json,sys,os",
    "from PIL import Image, ImageDraw",
    "spec=json.loads(sys.argv[1]); raw=sys.argv[2]; out=sys.argv[3]",
    "W,H,cols=640,360,4; rows=(len(spec)+cols-1)//cols",
    "sheet=Image.new('RGB',(cols*W,rows*(H+30)),(12,12,14)); d=ImageDraw.Draw(sheet)",
    "for k,s in enumerate(spec):",
    "  x,y=(k%cols)*W,(k//cols)*(H+30)",
    "  p=os.path.join(raw,s['png'])",
    "  if os.path.exists(p): sheet.paste(Image.open(p).convert('RGB').resize((W,H)),(x,y))",
    "  else: d.rectangle([x+4,y+4,x+W-4,y+H-4],outline=(200,60,40),width=3)",
    "  d.text((x+8,y+H+8),f\"{k+1}. {s['role']} - {s['id']}\",fill=(235,225,200))",
    "sheet.save(out)",
  ].join("\n");
  const r = spawnSync("python", ["-I", "-c", py, JSON.stringify(stills), rawDir, out], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`contact sheet failed: ${(r.stderr || "").slice(0, 300)}`);
}

function main() {
  const slug = args.slug ? String(args.slug) : null;
  if (!slug) { console.error("usage: node scripts/lookdev-preview.js --slug=<slug> (--cloud | --dry) [--skip-flux] [--no-clip] [--tag=<name>]"); process.exit(2); }
  const P = LD.paths(ROOT, slug);
  const book = readJSON(P.book, null);
  if (!book) { console.error(`✗ books/${slug}/book.json missing`); process.exit(1); }
  if (!LD.required(ROOT, slug) && !args.force) console.warn(`⚠ ${slug} is not a cinema book (book.json cinema < 4) — the look-dev gate does not apply; rendering anyway`);
  const specRaw = fs.existsSync(P.spec) ? fs.readFileSync(P.spec) : null;
  if (!specRaw) { console.error(`✗ ${rel(P.spec)} missing — author the 8 look-dev frames first (PROMPTS.md "FIRST: the day-1 look-dev")`); process.exit(1); }
  const spec = JSON.parse(specRaw.toString("utf8").replace(/^﻿/, ""));
  const probs = LD.specProblems(spec);
  if (probs.length) { probs.forEach((m) => console.error(`  ✗ ${m}`)); process.exit(1); }
  const frames = Array.isArray(spec) ? spec : spec.frames;
  fs.mkdirSync(P.dir, { recursive: true });

  // 1. Flux assets the frames ask for (cached images are never regenerated; the implied-violence guard applies)
  const B10 = require("./lib/build-10x-prompts");
  const built = B10.buildPrompts10x({ slug, beats: frames.map((f, k) => ({ i: k, assetRequests: f.assetRequests || [], narration: f.narration || "" })), pack: require("./lib/visual-dna").packWithDna({ artLock: (book.artDirection && book.artDirection.style) || "" }, book),
    minorHarm: !!(book.engineProfile && book.engineProfile.minorHarm), violence: book.engineProfile && book.engineProfile.violence, cinema: Number(book.cinema) || 0 });
  built.warnings.forEach((w) => console.warn(`  ⚠ ${w}`));
  if (built.scenes.length) {
    const { STYLE_PACKS } = require("./lib/style-packs");
    const pack = book.stylePack && STYLE_PACKS[book.stylePack];
    const promptsFile = path.join(P.dir, "prompts.lookdev.json");
    // 2026-12-04 foundation: actors showed as boxed JPEG rectangles — the look-dev never ran cutout.py. An image a frame's
    // cutoutStage uses as an actor (or pose), or one asked for with mode "cutout", is cut out like make-book step 3 does.
    const actorImgs = new Set();
    for (const f of frames) for (const a of (f.scene && f.scene.cutoutStage && f.scene.cutoutStage.actors) || []) { if (a.image) actorImgs.add(String(a.image)); for (const p of a.poses || []) if (p.image) actorImgs.add(String(p.image)); }
    const isCut = (s) => !!s.cutout || s.mode === "cutout" || actorImgs.has(s.path) || [...actorImgs].some((x) => path.basename(x, path.extname(x)) === s.id);
    fs.writeFileSync(promptsFile, JSON.stringify({ slug, outDir: `scenes/${slug}`, artLock: (book.visualDna && book.visualDna.artLock) || (pack && pack.artLock) || "editorial illustration", scenes: built.scenes.map((s) => ({ id: s.id, prompt: s.prompt, ...(s.mode ? { mode: s.mode } : {}), ...(isCut(s) ? { cutout: true } : {}) })) }, null, 2) + "\n");
    if (!args["skip-flux"] && !args.dry) {
      console.log(`  Flux: ${built.scenes.length} look-dev image(s) (cached ones are skipped)`);
      const r = spawnSync("python", [path.join(ROOT, "scripts", "antidote-v2-pilot", "generate-assets.py"), `--prompts=${promptsFile}`], { cwd: ROOT, stdio: "inherit" });
      if (r.status === 3) { console.error("✗ NVIDIA outage suspected (generate-assets.py exit 3) — re-run later; cached images are kept"); process.exit(1); }
      if (r.status === 2) console.warn("  ⚠ a look-dev image is still missing (generate-assets.py exit 2) — the frame renders without it; re-author its prompt");
      else if (r.status) { console.error(`✗ generate-assets.py exit ${r.status}`); process.exit(1); }
    }
  }

  // 2. the mini config + its cinema audit
  const config = buildLookdevConfig({ slug, book, frames });
  const cfgFile = path.join(P.dir, "cloud", "configs", "config.json");
  fs.mkdirSync(path.dirname(cfgFile), { recursive: true });
  fs.writeFileSync(cfgFile, JSON.stringify(config, null, 2) + "\n");
  fs.writeFileSync(path.join(P.dir, "config.json"), JSON.stringify(config, null, 2) + "\n");
  const bible = readJSON(path.join(ROOT, "books", slug, "story-bible.json"), null);
  const audit = require("./cinema-audit").audit(config, { book, bible });
  fs.writeFileSync(P.audit, JSON.stringify({ at: new Date().toISOString(), lookdev: true, ...audit }, null, 2) + "\n");
  const missing = imagesOf(config).filter((r) => !fs.existsSync(path.join(ROOT, "public", r)));
  if (missing.length) console.warn(`  ⚠ ${missing.length} image(s) not on disk: ${missing.slice(0, 5).join(", ")}`);

  // 3. the manifest: 8 stills + the 15 s cold-open clip (from frame 0)
  const frac = Number(args["frame-at"]) || 0.7;
  const stills = stillFrames(config, frames, frac);
  const clip = !args["no-clip"];
  // Phase 5c: THREE 15 s clips with sound — the cold open (frame 0), the people (the cutoutStage frame) and the hero
  // moment — so the operator watches the moving film, not stills, before approving the look
  const clipAt = (role) => { const k = frames.findIndex((f) => f.role === role); return k >= 0 ? config.scenes[k].fromFrame : null; };
  const clipStarts = [["cold-open", 0], ["people", clipAt("cutoutStage")], ["hero", clipAt("heroMoment")]].filter(([, s]) => s != null);
  const bedFile = config.meta.musicBed ? `sfx/beds/${config.meta.musicBed}.wav` : null;
  const manifest = {
    schema: "stills/1", name: `lookdev ${slug}`, composition: "Antidote-lab", entry: "src/index.ts", silent: true, shards: 1,
    extra: [...imagesOf(config), ...(bedFile ? [bedFile] : [])].filter((r) => fs.existsSync(path.join(ROOT, "public", r))).map((r) => `public/${r}`),
    jobs: [
      { id: "lookdev", config: "configs/config.json", frames: stills.map((s) => s.frame) },
      ...(clip ? clipStarts.map(([id, s]) => ({ id, config: "configs/config.json", frames: [], clip: { from: s, to: Math.min(config.meta.durationInFrames - 1, s + 15 * FPS - 1), audio: !!bedFile } })) : []),
    ],
  };
  const mf = path.join(P.dir, "cloud", "manifest.json");
  fs.writeFileSync(mf, JSON.stringify(manifest, null, 1) + "\n");
  const specSha256 = sha(specRaw);
  console.log(`✓ ${rel(mf)} — ${stills.length} stills${clip ? ` + ${clipStarts.length} × 15 s clip(s)${bedFile ? " with the room tone" : ""}` : ""}, ${manifest.extra.length} file(s)`);
  if (args.dry || !args.cloud) { console.log("  (dry: nothing pushed — run with --cloud)"); return; }

  // 4. Actions: push, wait, fetch
  const tag = String(args.tag || `lookdev-${slug}-${specSha256.slice(0, 8)}`).replace(/[^a-zA-Z0-9._-]/g, "-").slice(0, 80);
  const outDir = path.join(P.dir, "cloud", "out");
  const push = spawnSync(process.execPath, [path.join(ROOT, "scripts", "stills-cloud.js"), "push", `--manifest=${mf}`, `--tag=${tag}`], { cwd: ROOT, stdio: "inherit" });
  if (push.status) { console.error("✗ stills-cloud push failed"); process.exit(1); }
  const fetch = spawnSync(process.execPath, [path.join(ROOT, "scripts", "stills-cloud.js"), "fetch", `--tag=${tag}`, `--out=${outDir}`], { cwd: ROOT, stdio: "inherit" });
  if (fetch.status) { console.error("✗ stills-cloud fetch failed"); process.exit(1); }
  const rawDir = path.join(outDir, "raw");
  const pngs = fs.existsSync(rawDir) ? fs.readdirSync(rawDir).filter((f) => f.endsWith(".png")) : [];
  const byFrame = (fr) => pngs.find((f) => new RegExp(`-f${fr}\\.png$`).test(f)) || pngs.find((f) => f.includes(String(fr)));
  const sheetSpec = stills.map((s) => ({ ...s, png: byFrame(s.frame) || `missing-${s.frame}.png` }));
  contactSheet(rawDir, sheetSpec, P.sheet);
  const run = readJSON(path.join(outDir, "cloud-run.json"), {}) || {};
  const report = {
    at: new Date().toISOString(), slug, specSha256, tag,
    cloud: { tag, runId: run.run || null, url: run.url || null, conclusion: run.conclusion || null },
    frames: sheetSpec.map((s) => ({ id: s.id, role: s.role, frame: s.frame, png: rel(path.join(rawDir, s.png)) })),
    clip: clip ? rel(path.join(outDir, "clips", "cold-open.mp4")) : null,
    clips: clip ? clipStarts.map(([id]) => rel(path.join(outDir, "clips", `${id}.mp4`))) : [],
    sheet: rel(P.sheet), audit: rel(P.audit), auditSummary: audit.summary,
  };
  fs.writeFileSync(P.report, JSON.stringify(report, null, 2) + "\n");
  console.log(`✓ ${rel(P.sheet)} · ${rel(P.report)} (run ${report.cloud.runId || "?"})`);
  console.log(`  Next: OPERATOR · LOOKDEV_APPROVAL — show the contact sheet (and the clip); on their "ok": node scripts/preview-state.js approve --slug=${slug} --scope=lookdev --words="<their words>"`);
}

if (require.main === module) main();
module.exports = { buildLookdevConfig, stillFrames, imagesOf };
