#!/usr/bin/env node
/*
 * book-start.js - the ONE way a book starts (or resumes) on the CURRENT production engine, from ANY checkout.
 *
 * Why it exists (2026-10-28): agents opened the shared main checkout, which sat at 24d7186d, 71-80 commits behind
 * origin. Its old scripts had no book-start gate and no `preview-state.js worktree`, so new books (crazy-rich-asians,
 * the-lightning-thief) were planned, authored and rendered on old engine code and their rules.md never offered the
 * new Antidote abilities. Nothing in an old checkout can be fixed by changing code it does not have; so this file is
 * read straight from origin and needs nothing from the checkout it runs in (node built-ins + git only):
 *
 *   git fetch origin god-mode
 *   git show origin/god-mode:scripts/book-start.js | node - --slug=<slug> [--check]
 *
 * What it does (writes ONLY the book's new worktree; the checkout it runs in is never modified):
 *   1. verifies the current origin/god-mode (a failed fetch refuses unless PRODUCTION_ALLOW_BEHIND="<reason>");
 *   2. finds the book's owner/state: an existing production worktree (pinned) -> resume THERE; a book already
 *      STARTED somewhere else (planned / authored / rendered in the main checkout or another worktree) -> refuse:
 *      a started book is never migrated silently (its owner decides; --adopt="<reason>" starts a NEW pinned copy,
 *      the original stays untouched); an Active WIP row naming the book is reported;
 *   3. creates ../wt-book-<slug> detached at origin/god-mode and hands over to THAT worktree's own
 *      `scripts/preview-state.js worktree` (current code: node_modules junction, lock, input copy, pin);
 *   4. on a resume: copies the operator's inputs that arrived later (audio, VTT, Step 0 files) when missing in the
 *      worktree - never overwrites a different file (reported);
 *   5. prints where to continue. Everything after this (Step 0, preview, render) runs in the book's worktree.
 *
 *   --check      report only (no fetch side effects beyond refs/remotes/origin, nothing created)
 *   --launcher   refresh the shared launcher worktree ../wt-production-base to origin/god-mode (only when it is clean;
 *                it stays locked) - for tools that must run current code against a book started elsewhere, e.g.
 *                `node scripts/render-status.js --slug=<s> --book-root=<that checkout>`
 * Exit: 0 ready/resumed/created, 2 refused (with the reason), 1 error. Regression: scripts/test-book-start.js.
 */
"use strict";
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const args = {};
for (const a of process.argv.slice(2)) { const m = a.match(/^--([^=]+)(?:=(.*))?$/); if (m) args[m[1]] = m[2] === undefined ? true : m[2]; }
const SLUG = typeof args.slug === "string" ? args.slug.trim() : "";
const CHECK = !!args.check;
const out = (s) => process.stdout.write(s + "\n");
const err = (s) => process.stderr.write(s + "\n");
const git = (argv, cwd) => { try { return execFileSync("git", argv, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim(); } catch { return null; } };
const exists = (p) => { try { fs.statSync(p); return true; } catch { return false; } };
const readJSON = (p) => { try { return JSON.parse(fs.readFileSync(p, "utf8").replace(new RegExp("^" + String.fromCharCode(0xfeff)), "")); } catch { return null; } };

const here = git(["rev-parse", "--show-toplevel"], process.cwd());
if (!here) { err("ERROR book-start: run it inside a checkout of the repo (any checkout, any age)."); process.exit(1); }
const common = git(["rev-parse", "--path-format=absolute", "--git-common-dir"], here);
const MAIN = path.resolve(common, "..");
const PARENT = path.resolve(MAIN, "..");

function worktrees() {
  const list = [];
  let cur = null;
  for (const l of (git(["worktree", "list", "--porcelain"], MAIN) || "").split(/\r?\n/)) {
    if (l.startsWith("worktree ")) { cur = { path: path.resolve(l.slice(9).trim()), locked: false }; list.push(cur); }
    else if (cur && l.startsWith("HEAD ")) cur.head = l.slice(5).trim();
    else if (cur && l.startsWith("locked")) cur.locked = true;
  }
  return list;
}

// ---- 1. the current production code -----------------------------------------------------------------------------
const allowBehind = (process.env.PRODUCTION_ALLOW_BEHIND || "").trim();
const fetched = git(["fetch", "origin", "god-mode"], MAIN) !== null;
const ORIGIN = git(["rev-parse", "refs/remotes/origin/god-mode"], MAIN);
if (!ORIGIN) { err("REFUSED book-start: no origin/god-mode ref - the production code cannot be identified."); process.exit(2); }
if (!fetched && !allowBehind) { err(`REFUSED book-start: git fetch origin god-mode failed - the current production code cannot be verified (last known ${ORIGIN.slice(0, 8)}). Retry when the network is back, or the operator approves PRODUCTION_ALLOW_BEHIND="<reason>".`); process.exit(2); }
const hereHead = git(["rev-parse", "HEAD"], here);
const behind = parseInt(git(["rev-list", "--count", `HEAD..${ORIGIN}`], here) || "0", 10) || 0;
out(`book-start: production code = origin/god-mode ${ORIGIN.slice(0, 8)}${fetched ? "" : ` (NOT fetched - allowed: ${allowBehind})`}`);
if (path.resolve(here) !== MAIN || behind) out(`  this checkout: ${path.basename(here)} @ ${(hereHead || "?").slice(0, 8)}${behind ? `, ${behind} commit(s) BEHIND - do no book work here` : ""}${path.resolve(here) === MAIN ? " (the SHARED main checkout - never produce a book here)" : ""}`);


// ---- render hazards of a book worktree (cycle 7, 2026-11-02) ----------------------------------------------------------
// 2026-10-31 (the-most-important-thing): an agent ran the worktree's OWN pinned render.js - its method defaulted to LOCAL,
// a 186-chunk production render started on this PC - and later copied the render-worker token file into the worktree.
// A pin is never edited, so its old render.js stays; this names the hazard every time a session starts or resumes.
// Token files are checked by NAME only, never opened.
function renderHazards(wt) {
  const lines = [];
  let names = [];
  try { names = fs.readdirSync(wt).filter((n) => /^render-accounts.*\.json$/i.test(n)); } catch {}
  for (const n of names) lines.push(`STOP  token-file COPY ${path.join(wt, n)} - never used (current tools refuse it: CREDENTIALS_COPY); the operator removes it`);
  let rjs = "";
  try { rjs = fs.readFileSync(path.join(wt, "scripts", "render.js"), "utf8"); } catch {}
  if (rjs && !rjs.includes("render-entry-guard")) lines.push(`RENDER never run ${path.basename(wt)}'s own scripts/render.js (pinned before the 2026-11-02 guard: no --method = a LOCAL production render). Render with current tools: \`... | node - --launcher\`, then in ../wt-production-base: node scripts/render.js --method=github --slug=<slug> --book-root="${wt}"`);
  return lines;
}

// ---- operator-approved single-relation rollout (cycle 17, 2026-11-06; data/single-relation-rollout.json) -------------
// A pinned book reads its PINNED docs, which say "report only" for single-relation. The operator's selective rollout
// supersedes that for eligible books, so it is named here, from origin, every time a session starts or resumes.
function rolloutNotice(wt) {
  let pol = null;
  try { pol = JSON.parse(git(["show", `${ORIGIN}:data/single-relation-rollout.json`], MAIN) || "null"); } catch {}
  if (!pol) return [];
  const B = path.join(wt, "books", SLUG), book = readJSON(path.join(B, "book.json")) || {}, pin = readJSON(path.join(B, "production-base.json")) || {};
  if (book.engine !== pol.scope.engine || !pin.productionBase) return [];
  let pub = ""; try { pub = fs.readFileSync(path.join(MAIN, "PUBLISHED_BOOKS.md"), "utf8"); } catch {}
  if (pub.split(/[^a-z0-9-]+/).includes(SLUG)) return [];
  if ([`.render-github-split.${SLUG}.json`, `.render-github-cloud.${SLUG}.json`, `out/${SLUG}.mp4`].some((f) => exists(path.join(wt, f)))) return [];
  const missing = pol.scope.pinContains.filter((c) => git(["merge-base", "--is-ancestor", c, pin.productionBase], MAIN) === null);
  if (missing.length) return startedEvidence(wt).length ? [] : [`SINGLE-RELATION ROLLOUT: not available on this pin (${pin.productionBase.slice(0, 8)} lacks ${missing.join(", ")}: its make-book would drop the B scenes). The book has no production work yet, so a repin would give it the operator-approved rollout - the operator's word only: book-start --slug=${SLUG} --repin="<the operator's reason>"`];
  return [`SINGLE-RELATION ROLLOUT (operator-approved ${pol.approvedAt}, policy ${pol.id}): this book is ELIGIBLE - your pinned docs say "report only"; the operator's rollout supersedes that for this book. After the readcheck, before the final mute test: run book-start with --launcher, then in ../wt-production-base follow STORYBOARD_RUNBOOK.md section 2d (single-relation-rollout.js check / select / apply --book-root="${wt}"; at most ${pol.perBook.maxScenes} scenes, each VALID and winning its own A/B; never a render, repin or Flux call).`];
}

// ---- the shared Remotion CLI guard (cycle 8, 2026-11-03) -------------------------------------------------------------
// A pinned worktree's OWN render.js cannot be fixed (a pin is never edited), but every worktree links node_modules to the
// main checkout's. scripts/lib/remotion-cli-guard.js puts a shim in node_modules/@remotion/cli/remotion-cli.js that refuses
// a heavy local `remotion render` from old code. Installed (or refreshed) from ORIGIN's copy on every run - never the
// calling checkout's, which may not have it - so it reaches pins made before it existed. --check reports only.
// It never blocks book-start: a failure is printed and the run continues.
function renderGuard() {
  const src = git(["show", `${ORIGIN}:scripts/lib/remotion-cli-guard.js`], MAIN);
  if (!src) { out("  render guard: NOT available (origin has no scripts/lib/remotion-cli-guard.js)"); return; }
  const seen = new Set();
  for (const root of [MAIN, ...worktrees().map((w) => w.path)]) {
    let nm; try { nm = fs.realpathSync(path.join(root, "node_modules")); } catch { continue; }
    if (seen.has(nm.toLowerCase())) continue;
    seen.add(nm.toLowerCase());
    if (!exists(path.join(nm, "@remotion", "cli", "remotion-cli.js"))) continue;
    try {
      // compiled in memory (no temp file, nothing required from this checkout); install() copies it into node_modules
      const file = path.join(nm, ".render-guard", "decide.js");
      const m = new module.constructor(file, module);
      m.filename = file;
      m.paths = [];
      m._compile(src, file);
      const r = CHECK ? m.exports.status({ nodeModules: nm, source: src }) : m.exports.install({ nodeModules: nm, source: src });
      const label = { installed: "installed", updated: "updated", present: "present", missing: "NOT installed", stale: "OUT OF DATE" }[r.state] || r.state;
      out(`  render guard: ${label} (shared node_modules ${nm})${CHECK && r.state !== "present" ? " - book-start without --check installs it" : ""}`);
    } catch (e) { out(`  render guard: NOT installed (${nm}: ${String((e && e.message) || e).slice(0, 160)})`); }
  }
}
renderGuard();

// ---- the shared node_modules doctor (2026-11-06) ---------------------------------------------------------------------
// Every worktree links node_modules to the main checkout's, so one lost .bin stopped every book with NODE_MODULES_BROKEN,
// and a pinned worktree's OWN preview-state (older than the heal) cannot be fixed. Runs ORIGIN's scripts/lib/node-bin.js
// doctor, compiled in memory like the render guard, on each shared node_modules: missing .bin shims are recreated
// (additive, never npm); missing / wrong-version packages are reported for the operator. --check reports only.
// It never blocks book-start: a failure is printed and the run continues.
function depsDoctor() {
  const src = git(["show", `${ORIGIN}:scripts/lib/node-bin.js`], MAIN);
  if (!src || !src.includes("function doctor")) { out("  node_modules: doctor NOT available (origin's scripts/lib/node-bin.js has none)"); return; }
  const seen = new Set();
  for (const root of [MAIN, ...worktrees().map((w) => w.path)]) {
    // the main checkout's tree and every tree a worktree LINKS to; a lab worktree's own folder (often only a bundle
    // .cache) is not shared and not this doctor's business
    if (root !== MAIN) { try { if (!fs.lstatSync(path.join(root, "node_modules")).isSymbolicLink()) continue; } catch { continue; } }
    let nm; try { nm = fs.realpathSync(path.join(root, "node_modules")); } catch { continue; }
    if (seen.has(nm.toLowerCase())) continue;
    seen.add(nm.toLowerCase());
    try {
      const file = path.join(nm, ".deps-doctor.js");
      const m = new module.constructor(file, module);
      m.filename = file;
      m.paths = [];
      m._compile(src, file);
      const r = m.exports.doctor(nm, { heal: !CHECK });
      const shims = r.missingShims.length;
      const label = r.state === "ok" ? "ok" : r.state === "healed" ? `healed (${r.created.length} missing .bin shim file(s) recreated)`
        : r.state === "needs-heal" ? `${shims} .bin shim file(s) missing - book-start without --check recreates them`
        : `BROKEN - ${r.problems.slice(0, 3).join("; ")}${r.problems.length > 3 ? `; +${r.problems.length - 3} more` : ""} (the operator's: never npm install over it)`;
      out(`  node_modules: ${label} (shared ${nm}, ${r.checked} locked package(s) checked)`);
    } catch (e) { out(`  node_modules: doctor failed (${nm}: ${String((e && e.message) || e).slice(0, 160)})`); }
  }
}
depsDoctor();

// ---- --launcher: refresh the shared launcher worktree (clean only) --------------------------------------------------
if (args.launcher) {
  const L = path.join(PARENT, "wt-production-base");
  const reg = worktrees().find((w) => w.path === path.resolve(L));
  if (!reg) { err(`REFUSED --launcher: ${L} is not a worktree of this repo`); process.exit(2); }
  const dirty = (git(["status", "--porcelain", "--untracked-files=no"], L) || "").split(/\r?\n/).filter(Boolean);
  if (dirty.length) { err(`REFUSED --launcher: ${L} has ${dirty.length} modified tracked file(s) - not touching it (${dirty.slice(0, 3).join("; ")})`); process.exit(2); }
  const hazards = () => { for (const w of worktrees().filter((x) => /^wt-book-/.test(path.basename(x.path)))) for (const l of renderHazards(w.path)) out(`  ${l}`); };
  if (reg.head === ORIGIN) { out(`OK launcher ${L} is already at ${ORIGIN.slice(0, 8)}${reg.locked ? " (locked)" : ""}. Production delivery after the operator's GO (one command, no further approvals): cd "${L}" && node scripts/render-deliver.js --slug=<slug> --book-root="<the book's worktree>"`); hazards(); process.exit(0); }
  if (CHECK) { out(`CHECK launcher ${L} is at ${(reg.head || "?").slice(0, 8)}; would move it to ${ORIGIN.slice(0, 8)}`); hazards(); process.exit(0); }
  if (git(["checkout", "--detach", "--quiet", ORIGIN], L) === null) { err(`ERROR --launcher: git checkout in ${L} failed`); process.exit(1); }
  out(`OK launcher ${L} -> ${ORIGIN.slice(0, 8)}${reg.locked ? " (still locked)" : ""}. Run current tools there, e.g.:`);
  out(`   cd "${L}" && node scripts/render-status.js --slug=<slug> --book-root="<the checkout that holds the book>"`);
  out(`   cd "${L}" && node scripts/render-deliver.js --slug=<slug> --book-root="<the book's worktree>"   (after the operator's GO: dispatch -> verified MP4, one command)`);
  hazards();
  process.exit(0);
}

if (!SLUG || !/^[a-z0-9][a-z0-9-]*$/.test(SLUG)) { err("usage: git show origin/god-mode:scripts/book-start.js | node - --slug=<lowercase-slug> [--check] [--adopt=\"<reason>\"] [--restart=\"<reason>\"] | --launcher"); process.exit(1); }
const WT = path.join(PARENT, `wt-book-${SLUG}`);
const PIN = path.join(WT, "books", SLUG, "production-base.json");

// ---- 2. who has this book? ---------------------------------------------------------------------------------------
function startedEvidence(root) {
  const B = path.join(root, "books", SLUG);
  const ev = [];
  const rec = readJSON(path.join(B, "pipeline-record.json"));
  const runs = rec && Array.isArray(rec.runs) ? rec.runs : [];
  if (runs.length) { const last = runs[runs.length - 1]; ev.push(`${runs.length} pipeline step(s), last "${last.step}" at ${String(last.head || "").slice(0, 8)} ${String(last.at || "").slice(0, 16)}`); }
  let sb = []; try { sb = fs.readdirSync(path.join(B, "storyboard")).filter((f) => /^authored-\d+\.json$/.test(f)); } catch {}
  if (sb.length) ev.push(`${sb.length} authored storyboard chunk(s)`);
  for (const f of ["config.antidote.json", "config.vox.json", "art.json", "designs.json"]) if (exists(path.join(B, f))) ev.push(f);
  if (exists(path.join(root, "out", `${SLUG}.mp4`))) ev.push(`out/${SLUG}.mp4`);
  if (exists(path.join(root, `.render-github-split.${SLUG}.json`))) ev.push("a GitHub render state");
  return ev;
}
function wipRow() {
  try {
    const log = fs.readFileSync(path.join(MAIN, "AGENT_LOG.md"), "utf8").split(/\r?\n/);
    const a = log.findIndex((l) => /^## Active WIP/.test(l));
    if (a < 0) return null;
    for (let k = a + 1; k < log.length && !/^## /.test(log[k]); k++) if (log[k].startsWith("|") && log[k].includes(SLUG)) return log[k].slice(0, 220);
  } catch {}
  return null;
}
const all = worktrees();
const mine = all.find((w) => w.path === path.resolve(WT));
const pinnedElsewhere = all.filter((w) => w.path !== path.resolve(WT) && (() => { const p = readJSON(path.join(w.path, "books", SLUG, "production-base.json")); return !!(p && p.productionBase); })());
const startedIn = all.map((w) => ({ w: w.path, ev: w.path === path.resolve(WT) ? [] : startedEvidence(w.path) })).filter((x) => x.ev.length);
const wip = wipRow();
if (wip) out(`  Active WIP row naming ${SLUG}: ${wip}`);

// resume: the book's own pinned production worktree
// --restart="<the owner's reason>": a book that already HAS a pinned copy is started AGAIN on current code as a NEW
// pinned copy; the old copy is retired, never deleted (american-psycho, 2026-11-23: a told-less preview on an old pin
// with a pre-form recording; the owner wanted it redone on the told v5 code with a new recording). The old copy must
// first stand aside under another name - this script moves nothing that is locked and linked; it says how.
const restart = typeof args.restart === "string" ? args.restart.trim() : "";
if (restart && restart.length < 30) { err(`REFUSED --restart: the owner's reason is recorded - write it (>= 30 characters): --restart="<why this book starts again on current code>"`); process.exit(2); }
if (mine && exists(PIN) && restart) {
  const pin = readJSON(PIN) || {}, aside = `${WT}-old-${String(pin.productionBase || "pin").slice(0, 8)}`;
  err(`REFUSED --restart: the old copy still stands at ${WT}. Put it aside first (it is kept, not deleted), then run book-start again:`);
  err(`   cd "${MAIN}"`);
  err(`   node scripts/preview-state.js unlink --slug=${SLUG}        (drops the node_modules junction + the lock; nothing else)`);
  err(`   git worktree move "${WT}" "${aside}"`);
  process.exit(2);
}
if (mine && exists(PIN)) {
  const pin = readJSON(PIN) || {};
  out(`RESUME ${SLUG}: its production worktree exists - ${WT} (pinned ${String(pin.productionBase || "?").slice(0, 8)}${pin.productionBase && pin.productionBase !== ORIGIN ? `; origin moved to ${ORIGIN.slice(0, 8)} - the book KEEPS its pin` : ""})`);
  // A pin protects WORK. A book still at Step 0 (no pipeline step, storyboard, config, film or render) would be
  // authored on the pinned rules when its audio arrives - 2026-10-29: four Step-0 books pinned at 88db7e09 sat 11
  // commits behind the tool-routing rules.md and the body-state merge. Moving a pin stays the operator's decision
  // (contract s.3); this says so while it is cheap, and --repin="<operator's reason>" does it only then.
  if (pin.productionBase && pin.productionBase !== ORIGIN) {
    const ev = startedEvidence(WT);
    const dirty = (git(["status", "--porcelain", "--", "scripts", "src", "data", "package.json"], WT) || "").trim();
    const nBehind = parseInt(git(["rev-list", "--count", `${pin.productionBase}..${ORIGIN}`], WT) || "0", 10) || 0;
    const repin = typeof args.repin === "string" ? args.repin.trim() : "";
    if (!ev.length && !dirty && nBehind > 0) {
      if (repin && !CHECK) {
        if (git(["checkout", "--detach", "--quiet", ORIGIN], WT) === null) { err(`ERROR book-start: could not move ${WT} to ${ORIGIN.slice(0, 8)} - the pin is unchanged`); process.exit(1); }
        const at = new Date().toISOString();
        fs.writeFileSync(PIN, JSON.stringify({ ...pin, productionBase: ORIGIN, at, repinned: [...(pin.repinned || []), { from: pin.productionBase, to: ORIGIN, at, reason: repin, evidence: "no production work (no pipeline step, storyboard, config, film or render state)" }] }, null, 2) + "\n");
        out(`  REPINNED ${SLUG}: ${pin.productionBase.slice(0, 8)} -> ${ORIGIN.slice(0, 8)} (${nBehind} commit(s)); no production work existed; reason recorded: "${repin}"`);
      } else out(`  NO WORK YET and the pin is ${nBehind} commit(s) behind origin: its storyboard would be authored on the pinned rules. Moving the pin is the operator's decision - report it; on their word: book-start --slug=${SLUG} --repin="<the operator's reason>"`);
    } else if (repin) { err(`REFUSED --repin: ${ev.length ? `${SLUG} has production work (${ev.join("; ")}) - a book keeps its engine commit` : dirty ? `${WT} has uncommitted code changes` : "the pin is not behind origin"}`); process.exit(2); }
  }
  if (!CHECK) {
    // inputs that arrived later in the main checkout (the operator drops audio / VTT there): copy when missing
    const copied = [], differ = [];
    const same = (a, b) => { try { return fs.readFileSync(a).equals(fs.readFileSync(b)); } catch { return false; } };
    const cand = [];
    for (const x of ["mp3", "m4a", "wav"]) cand.push(`public/audio/${SLUG}.${x}`);
    cand.push(`public/captions/${SLUG}.vtt`);
    for (const f of ["prompt.notebooklm.md", "book.json"]) cand.push(`books/${SLUG}/${f}`);
    for (const rel of cand) {
      const s = path.join(MAIN, rel), d = path.join(WT, rel);
      if (!exists(s) || path.resolve(s) === path.resolve(d)) continue;
      if (!exists(d)) { fs.mkdirSync(path.dirname(d), { recursive: true }); fs.copyFileSync(s, d); copied.push(rel); }
      else if (!same(s, d)) differ.push(rel);
    }
    if (copied.length) out(`  copied the inputs that arrived since: ${copied.join(", ")}`);
    if (differ.length) out(`  NOT copied (the worktree has a different version - decide which is right): ${differ.join(", ")}`);
  }
  for (const l of renderHazards(WT)) out(`  ${l}`);
  for (const l of rolloutNotice(WT)) out(`  ${l}`);
  out(`  Continue THERE: cd "${WT}" && node scripts/preview-state.js status --slug=${SLUG}`);
  process.exit(0);
}
if (pinnedElsewhere.length && !restart) {
  err(`REFUSED book-start: ${SLUG} is already pinned in another worktree: ${pinnedElsewhere.map((w) => w.path).join(", ")} - continue there (its owner's session).`);
  err(`   To start it AGAIN on current code as a new pinned copy (the old one is retired, kept, never deleted): --restart="<the owner's reason>"`);
  process.exit(2);
}
if (restart) out(`  RESTART ${SLUG}: ${pinnedElsewhere.length ? `retiring the pinned copy at ${pinnedElsewhere.map((w) => w.path).join(", ")}` : "no pinned copy stands elsewhere"}; reason: "${restart}"`);
const adopt = typeof args.adopt === "string" ? args.adopt.trim() : "";
if (startedIn.length && !adopt && !restart) {
  err(`REFUSED book-start: ${SLUG} has already STARTED outside a production worktree - it is never migrated silently:`);
  for (const x of startedIn) err(`   ${x.w}: ${x.ev.join("; ")}`);
  err("   Its owner decides: keep it where it is (finish it there; render / assemble it with CURRENT tools via");
  err(`   \`... | node - --launcher\` then render-status.js --book-root), or start a NEW pinned copy on current code with`);
  err(`   --adopt="<the owner's reason>" (copies its inputs and files into ../wt-book-${SLUG}; the original is left untouched).`);
  process.exit(2);
}
if (mine && !exists(PIN)) out(`  ${WT} is registered but not finished (no pin) - completing it`);
else if (exists(WT)) { err(`REFUSED book-start: ${WT} exists but is not a worktree of this repo - not touching it.`); process.exit(2); }

if (CHECK) {
  out(`READY ${SLUG}: would create ${WT} at origin/god-mode ${ORIGIN.slice(0, 8)} (locked, node_modules -> main, inputs copied, pinned)${adopt ? `; adopting a started book: ${adopt}` : ""}${restart ? `; restarting (the retired copy keeps everything; only book.json, the prompt, the audio and the VTT are copied over)` : ""}`);
  process.exit(0);
}

// ---- 3. create the worktree on the current code and hand over to ITS preview-state.js -------------------------------
if (!mine && git(["worktree", "add", "--detach", WT, ORIGIN], MAIN) === null) { err(`ERROR book-start: git worktree add ${WT} failed`); process.exit(1); }
const ps = path.join(WT, "scripts", "preview-state.js");
if (!exists(ps)) { err(`ERROR book-start: ${ps} missing in the new worktree`); process.exit(1); }
try {
  execFileSync(process.execPath, [ps, "worktree", `--slug=${SLUG}`], { cwd: WT, stdio: "inherit", env: { ...process.env, ...(fetched ? {} : { PRODUCTION_ALLOW_BEHIND: allowBehind }) } });
} catch (e) { err(`ERROR book-start: preview-state.js worktree failed (exit ${e.status}) - the worktree ${WT} is left as is (registered, unpinned); rerun book-start to complete it.`); process.exit(1); }
// a NEW production (new start, --restart, --adopt) starts its fix-round budget here: productionStartAt is the pin's
// own `at`; maintenance-upgrade never moves it (2026-11-30, american-psycho: every repin reset the round count). A
// pin written by an older preview-state.js lacks the field - set it, nothing else in the pin changes.
{
  const p = readJSON(PIN);
  if (p && p.productionBase && !p.productionStartAt) {
    try { fs.writeFileSync(PIN, JSON.stringify({ ...p, productionStartAt: p.at || new Date().toISOString() }, null, 2) + "\n"); } catch (e) { err(`WARN book-start: could not record productionStartAt in ${PIN}: ${e.message}`); }
  }
}
if (adopt) {
  const B = path.join(WT, "books", SLUG);
  // the whole book as its owner left it (storyboard chunks, authored files, own icons ...) plus its inputs, from the
  // checkout where it started; preview-state copies only top-level files. Never over the new pin, never overwrite.
  const src = (startedIn.find((x) => x.w === MAIN) || startedIn[0]).w;
  const copied = [];
  const walk = (rel) => {
    const s = path.join(src, rel), d = path.join(WT, rel);
    let st; try { st = fs.lstatSync(s); } catch { return; }
    if (st.isSymbolicLink()) return;
    if (st.isDirectory()) { for (const f of fs.readdirSync(s)) walk(path.join(rel, f)); return; }
    if (path.resolve(d) === path.resolve(PIN) || exists(d)) return;
    fs.mkdirSync(path.dirname(d), { recursive: true }); fs.copyFileSync(s, d); copied.push(rel.split(path.sep).join("/"));
  };
  walk(path.join("books", SLUG));
  for (const x of ["mp3", "m4a", "wav"]) walk(path.join("public", "audio", `${SLUG}.${x}`));
  walk(path.join("public", "captions", `${SLUG}.vtt`));
  out(`  adopted from ${src}: ${copied.length} more file(s) copied (${copied.slice(0, 6).join(", ")}${copied.length > 6 ? " ..." : ""})`);
  fs.writeFileSync(path.join(B, "adopted-from.json"), JSON.stringify({ reason: adopt, at: new Date().toISOString(), from: startedIn.map((x) => ({ checkout: x.w, evidence: x.ev })) }, null, 2) + "\n");
  out(`  adopted (owner's reason recorded in books/${SLUG}/adopted-from.json); the original is untouched`);
}
if (restart) {
  // a RESTART takes only the book's INPUTS from the retired copy (book.json, the prompt, the audio, the VTT) - the
  // storyboard, drawings and config are made again on current code; nothing is overwritten, nothing is removed there
  const B = path.join(WT, "books", SLUG), from = pinnedElsewhere[0] ? pinnedElsewhere[0].path : startedIn[0] ? startedIn[0].w : null, copied = [];
  if (from) {
    for (const rel of [`books/${SLUG}/book.json`, `books/${SLUG}/prompt.notebooklm.md`, `public/audio/${SLUG}.mp3`, `public/audio/${SLUG}.m4a`, `public/audio/${SLUG}.wav`, `public/captions/${SLUG}.vtt`]) {
      const s = path.join(from, rel), d = path.join(WT, rel);
      if (!exists(s) || exists(d)) continue;
      fs.mkdirSync(path.dirname(d), { recursive: true }); fs.copyFileSync(s, d); copied.push(rel);
    }
  }
  fs.mkdirSync(B, { recursive: true });
  fs.writeFileSync(path.join(B, "restarted-from.json"), JSON.stringify({ reason: restart, at: new Date().toISOString(), retired: pinnedElsewhere.map((w) => w.path), started: startedIn.map((x) => ({ checkout: x.w, evidence: x.ev })), copied }, null, 2) + "\n");
  out(`  restarted${from ? ` from ${from}: ${copied.length} input file(s) copied (${copied.join(", ") || "none"})` : ""}; reason recorded in books/${SLUG}/restarted-from.json; the retired copy is untouched`);
}
out(`OK ${SLUG}: production worktree ${WT} on origin/god-mode ${ORIGIN.slice(0, 8)}.`);
out(`  Everything for this book now runs THERE (Step 0, preview, render): cd "${WT}"`);
out(`  Next: node scripts/preview-state.js status --slug=${SLUG}`);
process.exit(0);
