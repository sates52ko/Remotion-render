/**
 * lookdev.js — Phase 4 "Day-1 look-dev gate" (2026-11-30). A cinema book (book.json `cinema: 4`) shows the operator
 * its LOOK before 200 beats are authored: 8 representative frames (storyboard/lookdev.json), rendered on Actions by
 * scripts/lookdev-preview.js into books/<slug>/lookdev/{lookdev-contact-sheet.png, lookdev-report.json, cinema-audit.json}.
 * The operator approves the look in their own words:
 *     node scripts/preview-state.js approve --slug=<slug> --scope=lookdev --words="<the operator's words>"
 * The approval is bound to the sha256 of lookdev.json + the report it was shown (a changed look is a new question).
 * Until then storyboard.js merge refuses chunks beyond the look-dev chunk and preview-state stops at
 * OPERATOR · LOOKDEV_APPROVAL. Books that started before Phase 4 (no `cinema`) never see this gate.
 *
 * The operator's call is TASTE (atmosphere, style, characters, text density, cover) — not a quality bar.
 */
"use strict";
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const readJSON = (p, d = null) => { try { return JSON.parse(fs.readFileSync(p, "utf8").replace(/^﻿/, "")); } catch { return d; } };
const shaFile = (p) => { try { return crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex"); } catch { return null; } };

/** the 8 look-dev roles (a lookdev.json frame names one; at least 6 distinct roles, 8 frames) */
const ROLES = ["hookPoster", "cutoutStage", "annotatedScene", "annotatedScene2", "editorialSpread", "diagram", "heroMoment", "thumbnail"];
const MIN_FRAMES = 6, MAX_FRAMES = 10;

const paths = (root, slug) => {
  const B = path.join(root, "books", slug);
  return {
    book: path.join(B, "book.json"),
    spec: path.join(B, "storyboard", "lookdev.json"),
    dir: path.join(B, "lookdev"),
    report: path.join(B, "lookdev", "lookdev-report.json"),
    sheet: path.join(B, "lookdev", "lookdev-contact-sheet.png"),
    audit: path.join(B, "lookdev", "cinema-audit.json"),
  };
};

/** is the gate on for this book */
function required(root, slug) {
  const b = readJSON(paths(root, slug).book, {}) || {};
  return b.engine !== "vox" && Number(b.cinema) >= 4;
}

/** the identity an approval binds: the look-dev spec and the report the operator was shown */
function identity(root, slug) {
  const p = paths(root, slug);
  return { specSha256: shaFile(p.spec), reportSha256: shaFile(p.report) };
}

/** problems with a lookdev.json (array of frames, or {frames:[…]}) */
function specProblems(spec) {
  const frames = Array.isArray(spec) ? spec : spec && Array.isArray(spec.frames) ? spec.frames : null;
  if (!frames) return ["storyboard/lookdev.json must be an array of frames (or {frames: [...]})"];
  const out = [];
  if (frames.length < MIN_FRAMES || frames.length > MAX_FRAMES) out.push(`lookdev.json has ${frames.length} frames — 8 representative frames (${MIN_FRAMES}..${MAX_FRAMES})`);
  const roles = new Set(frames.map((f) => f && f.role).filter(Boolean));
  if (roles.size < 6) out.push(`lookdev.json covers ${roles.size} role(s) — show at least 6 of: ${ROLES.join(", ")}`);
  frames.forEach((f, k) => {
    if (!f || typeof f !== "object") { out.push(`frame ${k}: not an object`); return; }
    if (!f.id) out.push(`frame ${k}: id missing`);
    if (!f.scene || typeof f.scene !== "object") out.push(`frame ${f.id || k}: "scene" (a config scene: the device fields, shotScale, lighting) missing`);
  });
  return out;
}

/**
 * The gate's state for a book:
 * -> { required, spec (bool), report (obj|null), sheet (bool), approved (record|null), stale (reason|null), next }
 */
function status(root, slug) {
  const p = paths(root, slug);
  if (!required(root, slug)) return { required: false, approved: null, next: null };
  const spec = fs.existsSync(p.spec);
  const report = readJSON(p.report, null);
  const sheet = fs.existsSync(p.sheet);
  let approved = null, stale = null;
  try {
    const OA = require("./operator-approvals");
    const id = identity(root, slug);
    const recs = (OA.load(root, slug).approvals || []).filter((a) => a.scope === "lookdev");
    const last = recs[recs.length - 1] || null;
    if (last) {
      if (last.limits && last.limits.specSha256 === id.specSha256 && last.limits.reportSha256 === id.reportSha256) approved = last;
      else stale = `look-dev approval ${last.id} was for another look (lookdev.json or its report changed since)`;
    }
  } catch { /* no approvals file */ }
  const next = approved ? null
    : !spec ? `author books/${slug}/storyboard/lookdev.json (8 representative frames, rules.md "Single-World Cinema"), then node scripts/lookdev-preview.js --slug=${slug} --cloud`
    : !report || !sheet || (report.specSha256 && report.specSha256 !== identity(root, slug).specSha256) ? `node scripts/lookdev-preview.js --slug=${slug} --cloud   (renders the 8 frames + cold-open clip on Actions)`
    : `OPERATOR · LOOKDEV_APPROVAL — show books/${slug}/lookdev/lookdev-contact-sheet.png; on the operator's "ok": node scripts/preview-state.js approve --slug=${slug} --scope=lookdev --words="<their words>"`;
  return { required: true, spec, report, sheet, approved, stale, next };
}

module.exports = { ROLES, MIN_FRAMES, MAX_FRAMES, paths, required, identity, specProblems, status };
