#!/usr/bin/env node
/**
 * antidote-10x-assets.js — Full-book Flux + 2x2 cutout asset generator within budget.
 *
 * Budgets:
 *  - Standard (`minorHarm: false`): default 80 (duration-scaled up to cap 90).
 *  - `minorHarm: true`: hard cap 25 strictly human-free, child-free symbolic place/object
 *    editorial illustrations (validated fail-closed before any Flux call).
 *
 * Usage:
 *   node scripts/antidote-10x-assets.js --slug=<slug> [--max-calls=N (default: no cap)] [--dry-run] [--retry-failed] [--allow-missing]
 *
 * 2026-11-30 (american-psycho audit): a pre-flight prints the Flux refusal triggers (vox-image-recovery.js TRIGGERS,
 * the same list Vox uses) and text-prone subjects of every prompt -- warnings, never a block. generate-assets.py exits
 * 2 when a declared asset is still missing; this script then NAMES each missing asset, why (filtered / failed) and the
 * scenes that reference it, and exits 2 (make-book step 1.45 stops on it). --allow-missing reports the same list and
 * exits 0 (preview-only runs, operator's choice).
 */
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const { computeFluxBudget, validateMinorHarmSafePrompt, MINOR_HARM_MAX_FLUX, promptPreflight } = require("./lib/build-10x-prompts");

const ROOT = path.resolve(__dirname, "..");
const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const m = a.match(/^--([^=]+)=(.*)$/);
    return m ? [m[1], m[2]] : [a.replace(/^--/, ""), true];
  })
);

const SLUG = args.slug;
if (!SLUG) {
  console.error("Usage: node scripts/antidote-10x-assets.js --slug=<slug> [--max-calls=N (default: no cap)] [--dry-run]");
  process.exit(1);
}

const bookPath = path.join(ROOT, "books", SLUG, "book.json");
const book = fs.existsSync(bookPath) ? JSON.parse(fs.readFileSync(bookPath, "utf8").replace(/^\uFEFF/, "")) : {};
const promptsFile = path.join(ROOT, "books", SLUG, "prompts.10x.json");
if (!fs.existsSync(promptsFile)) {
  console.error(`✗ Missing ${path.relative(ROOT, promptsFile)}`);
  process.exit(1);
}

const P = JSON.parse(fs.readFileSync(promptsFile, "utf8").replace(/^\uFEFF/, ""));
const isMinorHarm = Boolean(
  P.minorHarm === true ||
  book.minorHarm === true ||
  (book.engineProfile && book.engineProfile.minorHarm === true) ||
  (book.profile && book.profile.minorHarm === true)
);
const requestedCap = args["max-calls"] != null ? Number(args["max-calls"]) : (P.maxCalls != null ? Number(P.maxCalls) : null);
const maxCalls = computeFluxBudget({ minorHarm: isMinorHarm, maxCalls: requestedCap });
const scenes = Array.isArray(P.scenes) ? P.scenes : [];

console.log(`Book ${SLUG}: ${scenes.length} asset(s) declared (${Number.isFinite(maxCalls) ? `max-calls=${maxCalls}` : "no Flux cap (operator 2026-12-01)"}${isMinorHarm ? ", minorHarm symbolic-only cap=" + MINOR_HARM_MAX_FLUX : ""})`);
if (scenes.length > maxCalls) {
  console.error(`✗ Asset count ${scenes.length} exceeds --max-calls=${maxCalls}`);
  process.exit(1);
}

if (isMinorHarm) {
  const violations = [];
  if (P.artLock) {
    const lockCheck = validateMinorHarmSafePrompt(P.artLock, { mode: "scene" });
    if (!lockCheck.ok) violations.push(`artLock: ${lockCheck.reasons.join("; ")}`);
  }
  for (const s of scenes) {
    const check = validateMinorHarmSafePrompt(s.prompt, s);
    if (!check.ok) violations.push(`${s.id}: ${check.reasons.join("; ")}`);
  }
  if (violations.length) {
    console.error(`✗ minorHarm Flux safety guard BLOCKED ${violations.length} prompt(s):`);
    violations.forEach((v) => console.error(`  - ${v}`));
    process.exit(1);
  }
  console.log(`  ✓ minorHarm safety guard passed (${scenes.length} symbolic place/object prompt(s), 0 human/child/harm/photoreal tokens)`);
}

const preflight = [];
for (const s of scenes) for (const w of promptPreflight(s)) preflight.push(`${s.id}: ${w}`);
if (preflight.length) {
  console.warn(`  ⚠ Flux pre-flight (warnings only, nothing blocked): ${preflight.length}`);
  preflight.forEach((w) => console.warn(`    - ${w}`));
}

if (args["dry-run"]) {
  for (const s of scenes) console.log(`  - ${s.id} (${s.mode || "scene"}${s.cutout ? ", cutout" : ""})`);
  process.exit(0);
}

/** The scenes / beats that reference an asset path (config.antidote.json scenes, art.json beats). */
function referencesOf(relPath) {
  const out = [];
  const rd = (p) => { try { return JSON.parse(fs.readFileSync(p, "utf8").replace(/^\uFEFF/, "")); } catch { return null; } };
  const cfg = rd(path.join(ROOT, "books", SLUG, "config.antidote.json"));
  for (const sc of (cfg && cfg.scenes) || []) if (JSON.stringify(sc).includes(relPath)) out.push(sc.id);
  if (!out.length) {
    const art = rd(path.join(ROOT, "books", SLUG, "art.json"));
    for (const b of (art && art.beats) || []) if (JSON.stringify(b).includes(relPath)) out.push(`beat ${b.i}`);
  }
  return out;
}

function reportMissing(outDir) {
  const repPath = path.join(ROOT, "public", outDir, "assets.report.json");
  let rep = {};
  try { rep = JSON.parse(fs.readFileSync(repPath, "utf8")); } catch {}
  const missing = Array.isArray(rep.missing) ? rep.missing
    : scenes.map((s) => s.id).filter((id) => !fs.existsSync(path.join(ROOT, "public", outDir, `${id}.png`)));
  for (const id of missing) {
    const r = (rep.images || {})[id] || {};
    const why = r.outcome === "filtered" ? `CONTENT_FILTERED${r.softenedPrompt ? " (also softened)" : ""} - re-author the prompt (aftermath, object or place; name the act in the told layer)`
      : r.outcome === "failed" ? `failed (${r.lastError || "no result"}) - retry or check the API`
      : (rep.lastRun && (rep.lastRun.filteredUnchanged || []).includes(id)) ? "refused before with this exact prompt - re-author it, or --retry-failed"
      : "not generated";
    const refs = referencesOf(`${outDir}/${id}.png`);
    console.error(`  ✗ MISSING ${id}: ${why}; used by ${refs.length ? refs.join(", ") : "no scene found"}`);
  }
  return missing;
}

const sheetOut = path.join(ROOT, "books", SLUG, "assets-10x-sheet.png");
const pyArgs = [path.join(ROOT, "scripts", "antidote-v2-pilot", "generate-assets.py"), `--prompts=${promptsFile}`, `--sheet=${sheetOut}`];
if (args["retry-failed"]) pyArgs.push("--retry-failed");
const res = spawnSync("python", pyArgs, { cwd: ROOT, stdio: "inherit" });
if (res.error || res.status == null) {
  console.error(`✗ generate-assets.py did not run: ${res.error ? res.error.message : `signal ${res.signal}`}`);
  process.exit(1);
}
if (res.status === 2) {
  const outDir = P.outDir || `scenes/${P.slug || SLUG}`;
  console.error(`\n✗ 10x assets: a declared Flux image is still missing (generate-assets.py exit 2):`);
  const missing = reportMissing(outDir);
  if (args["allow-missing"]) {
    console.warn(`  ⚠ --allow-missing: ${missing.length} asset(s) missing, continuing (the scenes above render without them)`);
    process.exit(0);
  }
  process.exit(2);
}
process.exit(res.status);
