/**
 * pin-drift.js — a PINNED book is told, at its own steps, which newer origin commits touch ITS engine and which exact
 * command would move it (2026-12-07, north-woods). Report only: it never moves a pin, fetches or edits anything.
 *
 * Why: north-woods ran prep → merge → make-book ×4 → mute-test prep pinned 10 commits behind origin. production-guard
 * printed the same "N commit(s) behind" line at every step (pipeline-record: behindOrigin 10 at every step) and nobody
 * acted on it — until the cloud mute-test stills crashed on a bug origin had already fixed (Vox staticFile(null),
 * 0523a645). A day was lost to a decision that could have been made at prep. The generic line is noise; this one names
 * the commits that matter for this book, the command, and which kind of upgrade is still open to it.
 *
 * Kinds (the same rules maintenance-upgrade.js enforces; MAINTENANCE_FILES is a copy of its list, kept equal by
 * test-pin-drift.js — that tool stays standalone, its fixture copies it alone):
 *   maintenance    every touched file is a tool / record / test / doc file → open at any time (operator's reason)
 *   before-preview engine or planner files changed, the book has no judged picture yet → open (--before-preview)
 *   feature        engine or planner files changed after a passed preview / film / render → the pin stays
 */
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

// files whose change cannot alter what renders or what was authored (maintenance-upgrade.js)
const MAINTENANCE_FILES = [
  /^scripts\/(preview-ready|preview-state|render|render-[a-z0-9-]+|mute-test|readcheck|lint-titles|package-youtube|post-render|verify-render-[a-z-]+|maintenance-upgrade|book-start|ci-run-tests)\.js$/,
  /^scripts\/lib\/(render-[a-z-]+|preview-[a-z-]+|mute-[a-z-]+|next-step|run-lock|book-root|production-guard|pin-drift|code-fingerprint|merge-recovery|cloud-assemble|frozen|title-lint)\.js$/,
  /^scripts\/test-[a-z0-9-]+\.js$/,
  /^\.claude\//, /^\.agents\//, /^\.cursor\//, /^docs\//, /^[^/]+\.md$/, /^data\/ci-[a-z-]+\.json$/, /^\.github\/workflows\/regression\.yml$/,
];
const isMaintenance = (f) => MAINTENANCE_FILES.some((re) => re.test(f));
const CODE_PATHS = ["scripts", "src", "data/quality-policy.json", "data/icon-readings.json"];
// files only the OTHER engine runs (a Vox book does not care about src/engines/antidote, plan-antidote, told…)
const OTHER = { vox: /(^src\/engines\/antidote\/|antidote|(^|\/)told)/i, antidote: /(^src\/engines\/vox\/|vox)/i };
// files only THIS engine runs: named one by one in the report; shared code (storyboard, make-book, libs) is counted
const OWN = { vox: OTHER.antidote, antidote: OTHER.vox };
const NOISE = /^scripts\/test-|\.md$|^docs\/|^\.github\//;

function git(argv, cwd) {
  try { return execFileSync("git", argv, { cwd, stdio: ["ignore", "pipe", "ignore"], maxBuffer: 64 * 1024 * 1024 }).toString(); } catch { return null; }
}
const readJson = (p) => { try { return JSON.parse(fs.readFileSync(p, "utf8").replace(/^﻿/, "")); } catch { return null; } };

/** `git log --format=%x01%h %s --name-only` → [{ sha, subject, files }] */
function parseLog(text) {
  const out = [];
  for (const block of String(text || "").split("\u0001").map((b) => b.trim()).filter(Boolean)) {
    const [head, ...files] = block.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const [sha, ...subj] = head.split(" ");
    out.push({ sha, subject: subj.join(" "), files });
  }
  return out;
}

/**
 * classify({ commits, engine, judged }) → { relevant:[{sha, subject, files, feature}], kind, featureFiles }
 * A commit is relevant when it touches code this book's engine runs — not only the other engine's files, not only
 * tests / docs. judged = the book already has a passed preview / mute test, a film or a render state.
 */
function classify({ commits = [], engine = null, judged = false }) {
  const other = OTHER[engine] || null;
  const relevant = [];
  for (const c of commits) {
    const files = c.files.filter((f) => !NOISE.test(f) && !(other && other.test(f)));
    if (!files.length) continue;
    relevant.push({ ...c, files, feature: files.filter((f) => !isMaintenance(f)), own: !!(OWN[engine] && files.some((f) => OWN[engine].test(f))) });
  }
  const featureFiles = [...new Set(relevant.flatMap((c) => c.feature))];
  const kind = !relevant.length ? null : !featureFiles.length ? "maintenance" : judged ? "feature" : "before-preview";
  return { relevant, kind, featureFiles };
}

// the same "judged" maintenance-upgrade.js --before-preview refuses on
function judgedOf(B, root, slug) {
  const pr = readJson(path.join(B, "preview-ready.json"));
  const mt = readJson(path.join(B, "mute-test.json"));
  const last = mt && Array.isArray(mt.runs) ? mt.runs[mt.runs.length - 1] : mt;
  return !!((pr && pr.ready !== false) || (last && last.pass !== false)
    || fs.existsSync(path.join(root, "out", `${slug}.mp4`)) || fs.existsSync(path.join(root, `.render-github-split.${slug}.json`)));
}

/** pinDrift({ slug, root }) → null (not a pinned book / nothing relevant) | { pin, origin, engine, kind, relevant, featureFiles, command, lines } */
function pinDrift({ slug, root }) {
  if (!slug) return null;
  const B = path.join(root, "books", slug);
  const pin = readJson(path.join(B, "production-base.json"));
  if (!pin || !pin.productionBase) return null;
  const head = (git(["rev-parse", "HEAD"], root) || "").trim();
  const origin = (git(["rev-parse", "--verify", "refs/remotes/origin/god-mode"], root) || "").trim();
  if (!head || !origin || head === origin) return null;
  const book = readJson(path.join(B, "book.json")) || {};
  const engine = String(book.engine || (fs.existsSync(path.join(B, "config.antidote.json")) ? "antidote" : fs.existsSync(path.join(B, "config.vox.json")) ? "vox" : "")).toLowerCase() || null;
  const commits = parseLog(git(["log", "--format=%x01%h %s", "--name-only", `${head}..${origin}`, "--", ...CODE_PATHS], root));
  const r = classify({ commits, engine, judged: judgedOf(B, root, slug) });
  if (!r.kind) return null;
  const base = `node scripts/maintenance-upgrade.js --slug=${slug} --from=${head} --to=${origin}`;
  const command = r.kind === "maintenance" ? `${base} --operator-approved="<the operator's reason>" --check`
    : r.kind === "before-preview" ? `${base} --before-preview --operator-approved="<the operator's reason>" --check` : null;
  const ff = `${r.featureFiles.slice(0, 4).join(", ")}${r.featureFiles.length > 4 ? ", …" : ""}`;
  const own = r.relevant.filter((c) => c.own), shared = r.relevant.filter((c) => !c.own);
  const lines = [
    `⚠ pin-drift: ${slug} (${engine || "?"}) is pinned ${head.slice(0, 8)}; origin/god-mode ${origin.slice(0, 8)} (as last fetched) has ${r.relevant.length} commit(s) touching code this book runs — ${own.length} in its own ${engine || ""} engine:`,
    ...own.slice(0, 8).map((c) => `     ${c.sha} ${c.subject.slice(0, 110)}${c.feature.length ? "" : "  [tools only]"}`),
    ...(own.length > 8 ? [`     … ${own.length - 8} more`] : []),
    ...(shared.length ? [`     + ${shared.length} in shared code (${shared.slice(0, 4).map((c) => c.sha).join(" ")}${shared.length > 4 ? " …" : ""}) — git log ${head.slice(0, 8)}..${origin.slice(0, 8)}`] : []),
    r.kind === "maintenance" ? "   Tools-only changes: a maintenance upgrade is open at any time (with the operator's reason)."
      : r.kind === "before-preview" ? `   Engine / planner files changed (${ff}). No picture judged yet, so a before-preview upgrade is still open — after a passed preview it is not. Ask the operator NOW, not when a later step fails.`
      : `   Engine / planner files changed (${ff}) and this book's picture is already judged: the pin stays (render with current tools via render.js --book-root, or the operator decides a re-pin).`,
    ...(command ? [`   Check (changes nothing): ${command}`] : []),
  ];
  return { pin: head, origin, engine, kind: r.kind, relevant: r.relevant.map(({ sha, subject, feature, own: o }) => ({ sha, subject, own: o, feature: feature.length > 0 })), featureFiles: r.featureFiles, command, lines };
}

module.exports = { MAINTENANCE_FILES, isMaintenance, parseLog, classify, pinDrift };
