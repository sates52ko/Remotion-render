/**
 * mute-verdict.js — which blind mute run is the verdict for THIS film, by identity, not by time or array order
 * (2026-10-30). Real case: the-magician-s-nephew. run3 was drawn from an old film (stills of config e92df87d, before
 * make-book and before the pin) and never judged; run4 PASSED unsealed before the pin; run5 was sealed on the new pin
 * and PASSED; preview-ready recorded READY for run5 — and preview-state still stopped on "run3: needs the blind
 * describer" because every untallied label counted as open, whatever film it showed.
 *
 * Identity of a run (what it judged):
 *   - new runs: renderInputHash / configSha256 stamped by mute-test prep (sample-meta.json) and copied by tally;
 *   - legacy runs: audit/mute/<slug>/<label>/stills/.config-sha (16 hex of the config sha256 the stills came from),
 *     trusted only when the label's totals.json is not older than it (a later re-prep rewrites it);
 *   - none of these → UNBOUND: never the verdict for the current film (an old PASS without evidence does not carry).
 * A sealed run must still verify its seal (seal.json ids hash = the run's sealSha256).
 * Labels can be retired WITHOUT touching their sealed files through audit/mute/<slug>/STATUS.json (written by
 * mute-test.js supersede): SUPERSEDED / STALE / VOID labels are never open and never the verdict.
 * Read-only.
 */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const RETIRED = new Set(["SUPERSEDED", "STALE", "VOID"]);
const readJSON = (p, d = null) => { try { return JSON.parse(fs.readFileSync(p, "utf8").replace(/^\uFEFF/, "")); } catch { return d; } }; // a leading BOM (files written from PowerShell / other harnesses) is not content
const mtime = (p) => { try { return fs.statSync(p).mtimeMs; } catch { return 0; } };
const sha = (buf) => crypto.createHash("sha256").update(buf).digest("hex");
// Same hash the sealer writes: lib/mute-ids.js (sorted ids, so the file's order never decides it).
const { idsSha } = require("./mute-ids");

function muteDir(root, slug) { return path.join(root, "audit", "mute", slug); }
function statusFile(root, slug) { return path.join(muteDir(root, slug), "STATUS.json"); }

/** label -> { status, reason, ... } from the sidecar (any extra fields are kept; only `status` decides) */
function labelStatus(root, slug) {
  const s = readJSON(statusFile(root, slug), {}) || {};
  const out = {};
  for (const [k, v] of Object.entries(s)) if (v && typeof v === "object" && typeof v.status === "string") out[k] = v;
  return out;
}
const isRetired = (st) => !!st && RETIRED.has(String(st.status).toUpperCase());

/** the identity of the CURRENT film */
function currentIdentity(configFile) {
  if (!configFile || !fs.existsSync(configFile)) return { configSha256: null, renderInputHash: null };
  const configSha256 = sha(fs.readFileSync(configFile));
  let renderInputHash = null;
  try { renderInputHash = require("./render-preflight").inputHashOf(configFile); } catch {}
  return { configSha256, renderInputHash };
}

/** what a label's stills / tally were made from */
function labelIdentity(root, slug, label) {
  const d = path.join(muteDir(root, slug), label);
  const meta = readJSON(path.join(d, "sample-meta.json"), {}) || {};
  const shaFile = path.join(d, "stills", ".config-sha");
  let stills16 = null; try { stills16 = fs.readFileSync(shaFile, "utf8").trim() || null; } catch {}
  const tallied = fs.existsSync(path.join(d, "totals.json"));
  return { dir: d, meta, stills16, stillsAt: mtime(shaFile), tallied, totalsAt: mtime(path.join(d, "totals.json")),
    drawnAt: Date.parse(meta.createdAt || "") || mtime(path.join(d, "sample.json")), sealed: fs.existsSync(path.join(d, "seal.json")), keyed: fs.existsSync(path.join(d, "key.json")) };
}

/** does this run (a mute-test.json entry) judge the current film? → { match, by, why } */
function runMatches(root, slug, run, cur) {
  if (run.renderInputHash && cur.renderInputHash) return run.renderInputHash === cur.renderInputHash ? { match: true, by: "renderInputHash" } : { match: false, why: `judged render input ${run.renderInputHash}, the film is ${cur.renderInputHash}` };
  if (run.configSha256 && cur.configSha256) return run.configSha256 === cur.configSha256 ? { match: true, by: "configSha256" } : { match: false, why: `judged config ${String(run.configSha256).slice(0, 16)}, the film is ${cur.configSha256.slice(0, 16)}` };
  const id = labelIdentity(root, slug, run.label);
  if (id.stills16 && cur.configSha256) {
    if (id.totalsAt && id.stillsAt > id.totalsAt + 1000) return { match: false, why: "its stills were re-rendered after the tally (legacy .config-sha cannot tell what was judged)" };
    return id.stills16 === cur.configSha256.slice(0, 16) ? { match: true, by: "stills .config-sha (legacy)" } : { match: false, why: `its stills came from config ${id.stills16}, the film is ${cur.configSha256.slice(0, 16)}` };
  }
  return { match: false, why: "UNBOUND: no record of which film it judged" };
}

function sealHolds(root, slug, run) {
  if (!run.sealed) return true;
  const seal = readJSON(path.join(muteDir(root, slug), run.label, "seal.json"), null);
  return !!seal && Array.isArray(seal.ids) && idsSha(seal.ids) === seal.idsSha256 && (!run.sealSha256 || run.sealSha256 === seal.idsSha256);
}

/**
 * The verdict for the current film: among mute-test.json runs that judged THIS film (identity), are not retired, not
 * a diagnostic (--vs / --frames-from) and whose seal holds — `last` is the latest such run and `verdict` the latest
 * fresh one (the rule preview-ready always used, now bound to the film). rejected lists every run left out and why.
 */
function currentVerdict({ root, slug, configFile, runs = null }) {
  const book = path.join(root, "books", slug);
  const list = runs || ((readJSON(path.join(book, "mute-test.json"), {}) || {}).runs || []);
  const cur = currentIdentity(configFile);
  const status = labelStatus(root, slug);
  const isFresh = (r) => (r.sample ? r.sample === "fresh" : !r.vs);
  const ok = [], rejected = [];
  for (const r of list) {
    if (!r || !r.label || !r.totals) continue;
    const meta = labelIdentity(root, slug, r.label).meta;
    if (isRetired(status[r.label])) { rejected.push({ label: r.label, why: `${String(status[r.label].status).toUpperCase()} (STATUS.json): ${status[r.label].reason || ""}`.trim() }); continue; }
    if (r.vs || meta.framesFrom) { rejected.push({ label: r.label, why: "diagnostic (--vs / --frames-from)" }); continue; }
    if (!sealHolds(root, slug, r)) { rejected.push({ label: r.label, why: "its seal does not verify" }); continue; }
    const m = runMatches(root, slug, r, cur);
    if (!m.match) { rejected.push({ label: r.label, why: m.why }); continue; }
    ok.push({ ...r, matchedBy: m.by });
  }
  const byDate = (a, b) => (Date.parse(a.date) || 0) - (Date.parse(b.date) || 0);
  ok.sort(byDate);
  const last = ok[ok.length - 1] || null;
  const verdict = [...ok].reverse().find(isFresh) || null;
  return { last, verdict, matching: ok, rejected, identity: cur };
}

/**
 * An untallied label that must NOT be carried through its sub-steps any more, or null when it is genuinely open.
 * A sealed open label always stays open (it is re-rendered from the current config by design — the holdout rule).
 */
function staleOpenReason({ root, slug, label, scopeFrom = 0, configSha256 = null }) {
  const st = labelStatus(root, slug)[label];
  if (isRetired(st)) return `${String(st.status).toUpperCase()} (STATUS.json${st.reason ? `: ${st.reason}` : ""})`;
  const id = labelIdentity(root, slug, label);
  if (id.sealed) return null;
  if (id.keyed && id.stills16 && configSha256 && id.stills16 !== configSha256.slice(0, 16)) return `STALE: its stills came from config ${id.stills16}, the film is ${configSha256.slice(0, 16)}`;
  if (scopeFrom && id.drawnAt && id.drawnAt < scopeFrom) return `STALE: drawn ${new Date(id.drawnAt).toISOString().slice(0, 16)}, before this production's pin`;
  return null;
}


/**
 * When THIS production started (2026-11-30, american-psycho): the fix-round budget is counted from here, not from the
 * current pin's `at`. maintenance-upgrade.js (incl. --before-preview) rewrites `at` on every repin, so counting from
 * it reset the budget to 0 after each upgrade: run4 printed "round 1 of 3" when it was the book's 3rd fix round, and
 * run5 (an unapproved 4th) was drawn. A repin inside one production is the SAME production; only book-start
 * (new start / --restart / --adopt) starts a new one.
 *   1. production-base.json productionStartAt (written by preview-state pin/worktree and book-start; kept by
 *      maintenance-upgrade)
 *   2. legacy pins (written before the field): the latest restarted-from.json / adopted-from.json `at` (never later
 *      than the pin's own `at`) — a book-start restart/adopt started this production;
 *   3. else a pin that was already moved (pinHistory) counts every run of the book (its start was never recorded);
 *   4. else the pin's `at` (a pin that never moved: its `at` IS the production start).
 * -> { ms, at, source }   (ms 0 = every run counts)
 */
function productionStartOf(root, slug, pin) {
  const B = path.join(root, "books", slug);
  if (pin === undefined) pin = readJSON(path.join(B, "production-base.json"), null);
  if (!pin || typeof pin !== "object") return { ms: 0, at: null, source: "no production pin: every run counts" };
  const own = Date.parse(pin.productionStartAt || "");
  if (own) return { ms: own, at: new Date(own).toISOString(), source: "productionStartAt" };
  const pinAt = Date.parse(pin.at || "") || 0;
  const starts = ["restarted-from.json", "adopted-from.json"].map((f) => readJSON(path.join(B, f), null)).map((j) => (j && Date.parse(j.at || "")) || 0).filter(Boolean);
  if (starts.length) { const ms = pinAt ? Math.min(Math.max(...starts), pinAt) : Math.max(...starts); return { ms, at: new Date(ms).toISOString(), source: "legacy: book-start restart/adopt record" }; }
  if (Array.isArray(pin.pinHistory) && pin.pinHistory.length) return { ms: 0, at: null, source: "legacy: pin moved before productionStartAt existed — every run of this book counts" };
  return pinAt ? { ms: pinAt, at: new Date(pinAt).toISOString(), source: "pin.at (the pin never moved)" } : { ms: 0, at: null, source: "pin without a date: every run counts" };
}

const MAX_FIX_ROUNDS = 2;     // STORYBOARD_RUNBOOK.md §4 (operator-approved 2026-10-17); preview-state's own constant

/**
 * The fix rounds THIS production has used: a holdout ATTEMPT is any tallied mute run of this production that is not a
 * diagnostic (--vs / --frames-from); a reused-sample attempt counts too. used = attempts - 1. Read-only.
 * -> { attempts: [run rows of mute-test.json, oldest first], used, from: productionStartOf(...) }
 */
function fixRoundCount(root, slug, { pin, runs } = {}) {
  const B = path.join(root, "books", slug);
  const from = productionStartOf(root, slug, pin);
  const list = runs || ((readJSON(path.join(B, "mute-test.json"), {}) || {}).runs || []);
  const framesFrom = (label) => !!(readJSON(path.join(muteDir(root, slug), String(label), "sample-meta.json"), {}) || {}).framesFrom;
  const attempts = list.filter((r) => r && r.totals && (Date.parse(r.date) || 0) >= from.ms && !r.vs && !framesFrom(r.label))
    .sort((a, b) => (Date.parse(a.date) || 0) - (Date.parse(b.date) || 0));
  return { attempts, used: Math.max(0, attempts.length - 1), from };
}

/**
 * The budget: used vs the runbook's 2 or the operator's recorded total (operator-approvals fixRounds, never fewer).
 * -> { used, max, left, approval (id|null), from }
 */
function fixRoundBudget(root, slug, opts = {}) {
  const c = fixRoundCount(root, slug, opts);
  let appr = null;
  if (fs.existsSync(path.join(root, "books", slug, "operator-approvals.json"))) { try { appr = require("./operator-approvals").latest(root, slug, "fixRounds"); } catch {} }
  const max = Math.max(MAX_FIX_ROUNDS, appr && appr.limits ? Number(appr.limits.max) || 0 : 0);
  return { used: c.used, attempts: c.attempts.length, max, left: Math.max(0, max - c.used), approval: appr && appr.limits && appr.limits.max > MAX_FIX_ROUNDS ? appr.id : null, from: c.from };
}

module.exports = { productionStartOf, fixRoundCount, fixRoundBudget, MAX_FIX_ROUNDS, currentVerdict, staleOpenReason, labelStatus, labelIdentity, currentIdentity, runMatches, statusFile, sealHolds, RETIRED };
