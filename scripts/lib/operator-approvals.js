/**
 * operator-approvals.js — the operator's approvals for ROUTINE production work, recorded once per book and attempt so a
 * new session does not ask again (books/<slug>/operator-approvals.json, append-only).
 *
 * Why (2026-11-03, Hamnet): the operator approved a third fix round, the Vox re-generation of 11 filtered images (with a
 * call cap) and keeping the Vox engine — in chat. The next session saw none of it: preview-state's fix-round limit is a
 * constant (MAX_FIX_ROUNDS = 2), the image cost gate has no record, and `storyboard.js prep` reset
 * book.engineCheck.confirmed to false on every run without --confirm-engine and printed "Ask the operator" again. The
 * operator was asked the same three questions three times. Render approvals bound to renderInputHash
 * (render-decisions.json, render.js --accept-quality-debt / --authorize-render) were never re-asked: they are records.
 *
 * One record = { id, at, words, scope, attempt, limits, used[] }:
 *   words    the operator's verbatim words (any non-empty text, MIN_WORDS) — never a paraphrase, never an agent's own
 *            summary (approve warns, never refuses, on third-person wording such as "Operator approved …")
 *   scope    fixRounds   limits {max}                TOTAL fix rounds of this production (preview-state uses max(2, max));
 *                                                    usedAtApproval = rounds already used when it was recorded
 *            images      limits {beats[], maxCalls}  Vox: re-generate exactly these beats' images, at most maxCalls calls
 *            engineKeep  limits {conditions}         keep book.json's engine despite the narration check
 *            technicalFix limits {files[] | beats[]} a named technical fix the operator allowed
 *            lookdev     limits {specSha256, reportSha256} the operator approved THIS look (Phase 4 day-1 gate, lib/lookdev.js)
 *   attempt  {engine, productionBase, audioSha256, vttSha256, productionStartAt} — the approval holds only for THIS
 *            attempt: a new engine, a moved pin, a new recording or a new VTT is a new question (status says which
 *            field changed). Exception (2026-11-30, american-psycho): a fixRounds total is about the PRODUCTION, so an
 *            operator-approved repin inside the same production (maintenance-upgrade: the old pin is in pinHistory,
 *            the move approved, the same productionStartAt) keeps it; a book-start restart / adopt makes it stale.
 *   used[]   {at, n, note} appended by `preview-state.js approval-use` (images: n = Flux calls spent)
 * NEVER here: quality debt, the production render, upload, publish, cleanup — each keeps its own explicit record or
 * order (render-decisions.json bound to renderInputHash; the operator's upload / cleanup command). The writer refuses
 * them, and render-decision.js / render-preflight.js never read this file.
 */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { execFileSync } = require("child_process");

const SCOPES = ["fixRounds", "images", "engineKeep", "technicalFix", "lookdev"];
// spelled every way an agent might try: these approvals live elsewhere, with their own binding
const REFUSED = /^(quality[-_ ]?debt|render|production[-_ ]?render|final[-_ ]?render|upload|publish|cleanup|clean[-_ ]?up|purge)$/i;
// routine scopes: any non-empty verbatim words ("Antidote kalsın" is a whole decision — cycle-16 friction audit)
const MIN_WORDS = 1;
// the brief's CLI spellings (fix-rounds / image-calls / engine-confirm) name the same scopes
const ALIASES = { "fix-rounds": "fixRounds", "image-calls": "images", "engine-confirm": "engineKeep", "technical-fix": "technicalFix", "look-dev": "lookdev", "lookDev": "lookdev" };
const canonScope = (s) => ALIASES[String(s || "").trim()] || String(s || "").trim();
const NOTE = "operator approvals for routine production work (preview-state.js approve). Append-only. A record matches only its attempt (engine, pin, audio, VTT). Quality debt, render, upload, publish and cleanup are NEVER recorded here.";

const fileOf = (root, slug) => path.join(root, "books", slug, "operator-approvals.json");
const readJSON = (p, d = null) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return d; } };
const shaFile = (p) => { try { return crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex"); } catch { return null; } };

/** the attempt an approval is bound to, as it is NOW on disk */
function attemptOf(root, slug) {
  const B = path.join(root, "books", slug);
  const book = readJSON(path.join(B, "book.json"), {}) || {};
  const pin = readJSON(path.join(B, "production-base.json"));
  let head = null;
  if (!(pin && pin.productionBase)) { try { head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, stdio: ["ignore", "pipe", "ignore"] }).toString().trim(); } catch {} }
  let audioRel = null;
  try { audioRel = require("./audio-source").rawAudioFor(root, `audio/${slug}.mastered.m4a`, slug); } catch {}
  let start = null;
  try { start = require("./mute-verdict").productionStartOf(root, slug, pin || null).at; } catch {}
  return {
    engine: book.engine || null,
    productionBase: (pin && pin.productionBase) || head || null,
    productionStartAt: start,
    audioSha256: audioRel ? shaFile(path.join(root, "public", audioRel)) : null,
    vttSha256: shaFile(path.join(root, "public", "captions", `${slug}.vtt`)),
  };
}

function load(root, slug) {
  const j = readJSON(fileOf(root, slug));
  return j && Array.isArray(j.approvals) ? j : { note: NOTE, approvals: [] };
}

const isIds = (a) => Array.isArray(a) && a.length > 0 && a.every((x) => (typeof x === "string" && x.trim()) || Number.isInteger(x));
/** null = valid, else the reason */
function limitsProblem(scope, limits) {
  if (!limits || typeof limits !== "object" || Array.isArray(limits)) return "--limits must be a JSON object";
  if (scope === "fixRounds") return Number.isInteger(limits.max) && limits.max >= 1 && limits.max <= 10 ? null : "fixRounds needs limits {\"max\": <total fix rounds, 1..10>}";
  if (scope === "images") return isIds(limits.beats) && Number.isInteger(limits.maxCalls) && limits.maxCalls >= 1 ? null : "images needs limits {\"beats\": [\"beat-012\", …], \"maxCalls\": <N>}";
  if (scope === "engineKeep") return typeof limits.conditions === "string" && limits.conditions.trim() ? null : "engineKeep needs limits {\"conditions\": \"<what the operator kept it under>\"}";
  if (scope === "technicalFix") return isIds(limits.files) || isIds(limits.beats) ? null : "technicalFix needs limits {\"files\": [\"…\"]} or {\"beats\": [\"…\"]}";
  // Phase 4 look-dev gate (lib/lookdev.js): bound to the look the operator was shown (preview-state fills it)
  if (scope === "lookdev") return typeof limits.specSha256 === "string" && typeof limits.reportSha256 === "string" ? null : "lookdev needs the look-dev identity — run lookdev-preview.js first (preview-state approve fills {specSha256, reportSha256})";
  return `unknown scope ${scope}`;
}

/** append one approval; throws with the reason on a refusal (nothing is written) */
function record(root, slug, { scope, limits, words, by = process.env.USERNAME || process.env.USER || "agent", at = new Date().toISOString() }) {
  scope = canonScope(scope);
  if (!scope || REFUSED.test(String(scope).trim())) throw new Error(`scope "${scope}" is never recorded here: quality debt and the production render are render.js --accept-quality-debt / --authorize-render (bound to the render input); upload, publish and cleanup are the operator's own order each time`);
  if (!SCOPES.includes(scope)) throw new Error(`unknown scope "${scope}" (allowed: ${SCOPES.join(", ")})`);
  const w = String(words || "").trim();
  if (w.split(/\s+/).filter(Boolean).length < MIN_WORDS) throw new Error(`--words must be the operator's own words, verbatim (not empty) — never an agent's summary`);
  const bad = limitsProblem(scope, limits);
  if (bad) throw new Error(bad);
  if (!fs.existsSync(path.join(root, "books", slug, "book.json"))) throw new Error(`books/${slug}/book.json missing`);
  const j = load(root, slug);
  const id = `appr-${j.approvals.length + 1}`;
  const rec = { id, at, by: String(by), book: slug, words: w, scope, attempt: attemptOf(root, slug), limits, used: [] };
  // a fixRounds max is the production TOTAL: record how many rounds were already used, so a reviewer reads "used 3,
  // max 3 -> 0 left" instead of guessing whether the operator meant "3 more"
  if (scope === "fixRounds") { try { rec.usedAtApproval = require("./mute-verdict").fixRoundCount(root, slug).used; } catch {} }
  j.approvals.push(rec);
  j.note = NOTE;
  fs.writeFileSync(fileOf(root, slug), JSON.stringify(j, null, 2) + "\n");
  return rec;
}

/**
 * A warning (never a refusal: MIN_WORDS stays 1 — cycle-16 friction audit) when the "words" read like an agent's
 * summary of the operator instead of the operator's own words (american-psycho appr-1: "Operator approved 3rd targeted
 * fix round after …"). null = no warning.
 */
function wordsWarning(words) {
  const w = String(words || "").trim();
  if (/^(the\s+)?operator\b/i.test(w) || /\b(the operator|operator (approved|said|agreed|asked|wants|confirmed|allowed|decided)|(he|she|they) (approved|said|agreed|allowed))\b/i.test(w))
    return `--words reads like a third-person summary ("${w.slice(0, 60)}") — record the operator's own words, verbatim (recorded anyway)`;
  return null;
}

/** append a use (images: n = calls spent) to an existing record — the record itself is never rewritten otherwise */
function use(root, slug, id, { n = 1, note = "", at = new Date().toISOString() } = {}) {
  const j = load(root, slug);
  const rec = j.approvals.find((a) => a.id === id);
  if (!rec) throw new Error(`no approval ${id} in books/${slug}/operator-approvals.json`);
  if (!Number.isInteger(n) || n < 0) throw new Error("--n must be a whole number >= 0");
  rec.used = [...(rec.used || []), { at, n, note: String(note).slice(0, 200) }];
  fs.writeFileSync(fileOf(root, slug), JSON.stringify(j, null, 2) + "\n");
  return rec;
}

const FIELDS = { engine: "engine", productionBase: "pin", audioSha256: "audio", vttSha256: "VTT" };
/** {matches, stale}: matches hold for the attempt on disk now; stale carry `why` (which field changed) */
function matching(root, slug, scope = null) {
  const all = load(root, slug).approvals;
  if (!all.length) return { matches: [], stale: [], attempt: null };   // no file: no hashing (candidates walks every book)
  const now = attemptOf(root, slug);
  const out = { matches: [], stale: [], attempt: now };
  for (const a of all) {
    if (scope && a.scope !== scope) continue;
    if (!SCOPES.includes(a.scope)) continue;   // a hand-written refused scope is never honoured
    if (a.book && a.book !== slug) continue;   // a record copied from another book never carries over
    const was = a.attempt || {};
    // an engine keep is about the engine and the recording, not the code pin: an operator-approved repin keeps it
    const keys = a.scope === "engineKeep" ? Object.keys(FIELDS).filter((k) => k !== "productionBase") : Object.keys(FIELDS);
    let changed = keys.filter((k) => (was[k] || null) !== (now[k] || null));
    // a fixRounds total is about the PRODUCTION: an operator-approved repin of the same production keeps it,
    // a new production (book-start restart / adopt: a new productionStartAt) never does
    if (a.scope === "fixRounds") {
      if (changed.includes("productionBase") && sameProductionRepin(root, slug, was, a)) changed = changed.filter((k) => k !== "productionBase");
      const newProd = newProductionSince(root, slug, was, a, now);
      if (newProd) changed = [...changed, newProd];
    }
    if (changed.length) out.stale.push({ ...a, why: changed.map((k) => (FIELDS[k] ? `${FIELDS[k]} changed (${String(was[k] || "-").slice(0, 8)} → ${String(now[k] || "-").slice(0, 8)})` : k)) });
    else out.matches.push(a);
  }
  return out;
}

/** the approval's pin was left by an operator-approved repin recorded in the CURRENT production-base.json */
function sameProductionRepin(root, slug, was, a) {
  const pin = readJSON(path.join(root, "books", slug, "production-base.json"));
  if (!pin || !was.productionBase || !Array.isArray(pin.pinHistory)) return false;
  const hist = pin.pinHistory;
  const i = hist.map((h) => h && h.productionBase).lastIndexOf(was.productionBase);
  if (i < 0) return false;
  // every move from that pin up to now was approved by the operator (the repin that left row k is row k+1's / the pin's)
  for (let k = i + 1; k <= hist.length; k++) { const rp = k < hist.length ? hist[k].repin : pin.repin; if (!rp || rp.approvedByOperator !== true) return false; }
  // and it is the same production: the recorded start (or, for a record from before the field, the approval itself) is
  // not before this production's start
  const startNow = Date.parse(((() => { try { return require("./mute-verdict").productionStartOf(root, slug, pin).at; } catch { return null; } })()) || "") || 0;
  if (was.productionStartAt) return (Date.parse(was.productionStartAt) || 0) === startNow;
  return (Date.parse(a.at) || 0) >= startNow;
}
/** a reason string when the approval belongs to an earlier production (a restart / adopt since), else null */
function newProductionSince(root, slug, was, a, now) {
  if (!now.productionStartAt) return null;
  const startNow = Date.parse(now.productionStartAt) || 0;
  if (was.productionStartAt) return (Date.parse(was.productionStartAt) || 0) !== startNow ? `production restarted (${String(was.productionStartAt).slice(0, 16)} → ${String(now.productionStartAt).slice(0, 16)})` : null;
  return (Date.parse(a.at) || 0) < startNow ? `recorded ${String(a.at).slice(0, 16)}, before this production started ${String(now.productionStartAt).slice(0, 16)}` : null;
}

const usedCount = (a) => (a.used || []).reduce((s, u) => s + (Number.isInteger(u.n) ? u.n : 0), 0);
/** the latest matching approval of a scope (later words supersede earlier ones) */
const latest = (root, slug, scope) => { const m = matching(root, slug, scope).matches; return m.length ? m[m.length - 1] : null; };

/** one line per approval for a status print: id, scope, limits used/left, the first 80 chars of the words */
function describe(a, { fixRoundsUsed = null } = {}) {
  const L = a.limits || {};
  const lim = a.scope === "fixRounds" ? `rounds ${fixRoundsUsed == null ? "?" : fixRoundsUsed}/${L.max}`
    : a.scope === "images" ? `beats ${(L.beats || []).join(",")}; calls used ${usedCount(a)}/${L.maxCalls}, left ${Math.max(0, L.maxCalls - usedCount(a))}`
    : a.scope === "engineKeep" ? `conditions: ${L.conditions}`
    : `${Array.isArray(L.files) ? `files ${L.files.join(",")}` : Array.isArray(L.beats) ? `beats ${L.beats.join(",")}` : Object.keys(L).length ? JSON.stringify(L).slice(0, 80) : "no limits"}${(a.used || []).length ? `; used ${(a.used || []).length}×` : ""}`;
  const w = a.words.length > 80 ? `${a.words.slice(0, 80)}…` : a.words;
  return `${a.id} ${a.scope} · ${lim} · "${w}"`;
}

module.exports = { SCOPES, ALIASES, canonScope, MIN_WORDS, fileOf, attemptOf, load, record, use, matching, latest, usedCount, describe, limitsProblem, wordsWarning };
