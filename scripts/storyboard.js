#!/usr/bin/env node
/**
 * storyboard.js — the authored-storyboard workflow as commands, so any agent can
 * run it the same way (Faz 1/2; proven on We Were Liars: mute test 0/30 wrong,
 * image adds 70%). Full procedure: STORYBOARD_RUNBOOK.md.
 *
 *   node scripts/storyboard.js prep  --slug=<slug> [--chunk=40]
 *       -> books/<slug>/storyboard/{beats.json, rules.md, chunk-K.json, PROMPTS.md}
 *   (parallel author agents write books/<slug>/storyboard/authored-K.json)
 *   node scripts/storyboard.js merge --slug=<slug> [--write]
 *       -> validates; with --write: Antidote -> books/<slug>/art.json,
 *                                   Vox      -> books/<slug>/designs.json
 *
 * Both planners pick those files up automatically (plan-antidote: art.json,
 * plan-vox: designs.json), so the next make-book run is authored.
 */
const fs = require("fs");
const crypto = require("crypto");
const path = require("path");
const { execFileSync } = require("child_process");

// --root=<dir> (explicit only) points at another tree with books/ and public/; default = this repo.
const ROOT = process.argv.slice(3).some((a) => a.startsWith("--root="))
  ? path.resolve(process.argv.slice(3).find((a) => a.startsWith("--root=")).slice("--root=".length))
  : path.join(__dirname, "..");
const args = Object.fromEntries(process.argv.slice(3).map((a) => {
  const m = a.match(/^--([^=]+)=(.*)$/);
  return m ? [m[1], m[2]] : [a.replace(/^--/, ""), true];
}));
const CMD = process.argv[2];
const SLUG = args.slug;
// Which code authors this book? Stops on code that is not a commit (scripts/lib/production-guard.js).
if (SLUG && (CMD === "prep" || CMD === "merge")) require("./lib/production-guard").productionGuard({ slug: SLUG, step: `storyboard ${CMD}` });
// --beats-from-art (experimental, explicit only): beats come from the authoritative art.json
// narration instead of plan-antidote on the VTT. Original beat ids are kept.
const ART_BEATS = !!args["beats-from-art"];
if (!["prep", "merge"].includes(CMD) || !SLUG) {
  console.error("Usage: node scripts/storyboard.js prep|merge --slug=<slug> [--chunk=40] [--write]");
  process.exit(1);
}
const BOOK = path.join(ROOT, "books", SLUG);
const SB = path.join(BOOK, "storyboard");
const readJSON = (p, d = null) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return d; } };
const book = readJSON(path.join(BOOK, "book.json"));
if (!book) { console.error(`❌ books/${SLUG}/book.json missing`); process.exit(1); }
// The engine is Step 0's decision (make-prompt → book.json). No default: an
// undecided book must not be authored for a guessed engine.
if (book.engine !== "vox" && book.engine !== "antidote") {
  console.error(`❌ books/${SLUG}/book.json has no engine ("${book.engine || ""}"). Decide it at Step 0 (make-prompt --engine=vox|antidote).`);
  process.exit(1);
}
const ENGINE = book.engine;
// FILM FLOW 2: the things the narration names (storyboard/entities.json), written before the authors start
const { toldSection, checkToldBeat, toldWatch, isPlaceDrawn } = require("./lib/told-rules");
const TOLD_ENTITIES = (() => { try { return JSON.parse(fs.readFileSync(path.join(SB, "entities.json"), "utf8")); } catch { return {}; } })();
// FILM FLOW 3 (told v2): the book's own drawings of those things — linted at prep, named blind before merge
const OD = require("./lib/own-drawings");
const OWN_DRAWINGS = OD.readBook(BOOK);
const bible = readJSON(path.join(BOOK, "story-bible.json"), {});
const vp = bible.visualProvenance || {};
const FICTION = !/non-?fiction|self.?help|business|finance|psycholog|productiv|science|history|philosoph|memoir|biograph/i.test(String(book.genre || ""));

// books/<slug>/motifs.json — per-book icons drawn as data (customSvg), read by lib/antidote-director.js
// + the things the book drew in storyboard/entities.json (Film Flow 6: one vocabulary — lib/own-drawings.js ownIcons)
function ownMotifs() {
  return require("./lib/own-drawings").ownIcons(BOOK);
}
// signature objects: the book's own things no shared icon depicts (the Mechanical Hound)
const signatureObjects = () => (Array.isArray(bible.signatureObjects) ? bible.signatureObjects : []);

// Every person the storyboard can stage is drawn from story-bible cast[k].variant.
// Without one, plan-antidote falls back to a role template tinted with the book
// palette: in F451 Montag, Clarisse and Beatty all wore the same rust colour and
// Mildred's "bleached blonde" became white hair — the blind viewer saw "an elderly
// person" and "identical men". The look text never reaches the rig; the variant does.
function checkCastVariants() {
  const stop = [], warn = [];
  const cast = Object.entries(bible.cast || {}).filter(([k]) => k !== "narrator");
  const need = ["gender", "age", "outfit", "suit", "hair", "hairStyle"];
  for (const [k, c] of cast) {
    const v = c.variant || {};
    const miss = need.filter((f) => v[f] == null || v[f] === "");
    if (miss.length) stop.push(`cast "${k}" has no variant ${miss.join("/")} — its look ("${String(c.look || "").slice(0, 60)}") never reaches the drawing`);
    const hex = String(v.hair || "").match(/^#?([0-9a-f]{6})$/i);
    if (hex && v.age !== "old") {
      const n = parseInt(hex[1], 16), light = (((n >> 16) & 255) + ((n >> 8) & 255) + (n & 255)) / 765;
      if (light > 0.82) warn.push(`cast "${k}": hair ${v.hair} is near-white on a non-old character — reads as elderly (use a saturated blonde like #E3B34A)`);
    }
  }
  const sig = (v) => [v.gender, v.outfit, String(v.suit || "").toLowerCase(), v.age].join("|");
  for (let a = 0; a < cast.length; a++) for (let b = a + 1; b < cast.length; b++) {
    const va = cast[a][1].variant, vb = cast[b][1].variant;
    if (va && vb && va.suit && sig(va) === sig(vb)) stop.push(`cast "${cast[a][0]}" and "${cast[b][0]}" are drawn alike (same gender, age, outfit and colour) — viewers read "identical people"`);
  }
  return { stop, warn };
}

// ── vocabulary this book may use ────────────────────────────────────────────
const { chunkRanges } = require("./lib/storyboard-chunks");
const { capacityProblem } = require("./lib/diagram-capacity");
// SCORECARD (10x pilot A, 2026-10-26): a weighted decision that builds over continued beats. Validated against the
// renderer's own schema; returns the words it puts on screen (for the same label checks), or null when invalid.
function scorecardProblems(diagram, P) {
  if (!diagram.scorecard) { P("scorecard diagram without `scorecard` {criteria, options, show}"); return null; }
  const { scorecardSchema } = require("../src/engines/antidote/schema.ts");
  const r = scorecardSchema.safeParse(diagram.scorecard);
  if (!r.success) { P(`scorecard: ${r.error.issues.map((x) => `${x.path.join(".")} ${x.message}`).slice(0, 3).join("; ")}`); return null; }
  const sc = r.data;
  sc.options.forEach((o, j) => { if (o.scores.length && o.scores.length !== sc.criteria.length) P(`scorecard option ${j} "${o.label}": ${o.scores.length} scores for ${sc.criteria.length} criteria`); });
  if (sc.show !== "weights" && !sc.options.length) P(`scorecard show "${sc.show}" needs options`);
  if ((sc.show === "scores" || sc.show === "totals") && sc.options.every((o) => o.scores.every((v) => v == null))) P(`scorecard show "${sc.show}" but no option has a score`);
  if (sc.winner != null && (sc.winner < 0 || sc.winner >= sc.options.length)) P(`scorecard winner ${sc.winner} is not an option index`);
  return require("../src/engines/antidote/scorecard.ts").scorecardLabels(sc);
}

// REFUTE (10x P2, src/engines/antidote/refute.ts): a rejected claim as ONE diagram over continued beats. Every cue must be
// SPOKEN in its own beat (the stance changes on the narration's word — the planner anchors it strictly), the verdict must
// say why it is wrong rather than repeat the claim, and its words go through the same label checks as any label.
function refuteProblems(diagram, narration, P) {
  if (!diagram.refute) { P("refute diagram without `refute` {owner, claim, inputs, hub, verdict, reason, truth, cues}"); return null; }
  const { refuteSchema } = require("../src/engines/antidote/schema.ts");
  const r = refuteSchema.safeParse(diagram.refute);
  if (!r.success) { P(`refute: ${r.error.issues.map((x) => `${x.path.join(".")} ${x.message}`).slice(0, 3).join("; ")}`); return null; }
  const rf = r.data;
  if (rf.at || rf.done) P("refute: `at` / `done` are written by the planner from the word timings — remove them");
  const nw = (t) => String(t || "").toLowerCase().replace(/[^a-z0-9' ]/g, " ").replace(/\s+/g, " ").trim();
  const said = nw(narration);
  const count = (p) => { const w = nw(p); if (!w) return 0; let n = 0, k = 0; while ((k = (" " + said + " ").indexOf(" " + w + " ", k)) >= 0) { n++; k += w.length; } return n; };
  for (const [el, c] of Object.entries(rf.cues || {})) for (const cc of Array.isArray(c) ? c : [c]) {
    const phrase = typeof cc === "string" ? cc : cc.phrase, occ = typeof cc === "string" ? 1 : cc.occurrence || 1;
    const n = count(phrase);
    if (!n) P(`refute cue ${el} "${phrase}" is not spoken in this beat — the picture changes ON the narration's word`);
    else if (occ > n) P(`refute cue ${el} "${phrase}" occurrence ${occ} but it is spoken ${n} time(s) here`);
  }
  if (nw(rf.verdict) === nw(rf.claim)) P("refute verdict repeats the claim — say WHY it is wrong (\"NEUROLOGY SAYS NO\"), never restate it under a mark");
  // the short NAMES are labels; the claim / verdict / reason / model lines are sentences on screen — checked like callout
  // text (a label check calls a whole claim "telegraphic")
  const texts = [rf.claim, rf.verdict, rf.reason, rf.truth, rf.illusion].filter(Boolean);
  return { labels: require("../src/engines/antidote/refute.ts").refuteLabels(rf).filter((l) => !texts.includes(l)), texts };
}

// MECHANISM (10x P1, src/engines/antidote/mechanism.ts): cause -> mechanism -> effect as ONE diagram over continued
// beats. Every element appears ON the word that says it (the planner anchors it strictly and stops if it is not spoken);
// no number is printed (levels are qualitative). Returns { labels, texts } like refuteProblems.
function mechanismProblems(diagram, narration, P) {
  if (!diagram.mechanism) { P("mechanism diagram without `mechanism` {outcome, factors, trials, cues}"); return null; }
  const { mechanismSchema } = require("../src/engines/antidote/schema.ts");
  const r = mechanismSchema.safeParse(diagram.mechanism);
  if (!r.success) { P(`mechanism: ${r.error.issues.map((x) => `${x.path.join(".")} ${x.message}`).slice(0, 3).join("; ")}`); return null; }
  const m = r.data;
  if (m.at || m.done) P("mechanism: `at` / `done` are written by the planner from the word timings — remove them");
  const nw = (t) => String(t || "").toLowerCase().replace(/[^a-z0-9' ]/g, " ").replace(/\s+/g, " ").trim();
  const said = nw(narration);
  const count = (p) => { const w = nw(p); if (!w) return 0; let n = 0, k = 0; while ((k = (" " + said + " ").indexOf(" " + w + " ", k)) >= 0) { n++; k += w.length; } return n; };
  for (const [el, c] of Object.entries(m.cues || {})) {
    const phrase = typeof c === "string" ? c : c.phrase, occ = typeof c === "string" ? 1 : c.occurrence || 1;
    const n = count(phrase);
    if (!n) P(`mechanism cue ${el} "${phrase}" is not spoken in this beat — a cause or an effect appears ON the narration's word`);
    else if (occ > n) P(`mechanism cue ${el} "${phrase}" occurrence ${occ} but it is spoken ${n} time(s) here`);
    if (/^f[0-3]$/.test(el) && Number(el.slice(1)) >= m.factors.length) P(`mechanism cue ${el}: there is no factor ${el.slice(1)}`);
    if (["trial2", "carry", "redraw", "settle"].includes(el) && m.trials.length < 2) P(`mechanism cue ${el} needs a second trial`);
    if (el === "group" && !m.group) P("mechanism cue group without a `group` name");
    if (el === "average" && !m.average) P("mechanism cue average without an `average` name");
  }
  // bad luck drawn as TAKING AWAY read as "the skill was damaged" (TFS 211, 2 of 4 blind reads): author it as a LOW level
  if (m.trials.some((t) => t.levels.includes("minus"))) P('mechanism level "minus" misleads (blind: read as the persisting factor damaged) — bad luck is a "low" level of the drawn-again factor');
  // no invented precision: a number on screen only if the narration says it
  for (const l of require("../src/engines/antidote/mechanism.ts").mechanismLabels(m)) for (const d of String(l).match(/\d+/g) || []) if (!said.includes(d)) P(`mechanism label "${l}" prints ${d}, which the narration does not say`);
  const texts = [m.result].filter(Boolean);
  return { labels: require("../src/engines/antidote/mechanism.ts").mechanismLabels(m).filter((l) => !texts.includes(l)), texts };
}

// MECHANISM 2.0 (src/engines/antidote/causal.ts): a causal chain as ONE diagram over continued beats. Every station, the
// token, its relabel, the contrast and the loop appear ON the word that says them (the planner anchors strictly and stops
// otherwise); nothing printed that the narration does not say. Returns { labels, texts } like refuteProblems.
function causalProblems(diagram, narration, P) {
  if (!diagram.causal) { P("causal diagram without `causal` {stations, token?, contrast?, loop?, cues}"); return null; }
  const { causalSchema } = require("../src/engines/antidote/schema.ts");
  const r = causalSchema.safeParse(diagram.causal);
  if (!r.success) { P(`causal: ${r.error.issues.map((x) => `${x.path.join(".")} ${x.message}`).slice(0, 3).join("; ")}`); return null; }
  const c = r.data;
  if (c.at || c.done) P("causal: `at` / `done` are written by the planner from the word timings — remove them");
  const nw = (t) => String(t || "").toLowerCase().replace(/[^a-z0-9' ]/g, " ").replace(/\s+/g, " ").trim();
  const said = nw(narration);
  const count = (q) => { const w = nw(q); if (!w) return 0; let n = 0, k = 0; while ((k = (" " + said + " ").indexOf(" " + w + " ", k)) >= 0) { n++; k += w.length; } return n; };
  for (const [el, cv] of Object.entries(c.cues || {})) for (const cc of Array.isArray(cv) ? cv : [cv]) {
    const phrase = typeof cc === "string" ? cc : cc.phrase, occ = typeof cc === "string" ? 1 : cc.occurrence || 1;
    const n = count(phrase);
    if (!n) P(`causal cue ${el} "${phrase}" is not spoken in this beat — a link of the chain appears ON the narration's word`);
    else if (occ > n) P(`causal cue ${el} "${phrase}" occurrence ${occ} but it is spoken ${n} time(s) here`);
    if (/^n[0-4]$/.test(el) && Number(el.slice(1)) >= c.stations.length) P(`causal cue ${el}: there is no station ${el.slice(1)}`);
    if ((el === "token" || el === "relabel") && !c.token) P(`causal cue ${el} without a \`token\``);
    if (el === "relabel" && c.token && !c.token.tagTo) P("causal cue relabel without token.tagTo (the new name)");
    if (el === "contrast" && !c.contrast) P("causal cue contrast without a `contrast`");
    if (el === "loop" && !c.loop) P("causal cue loop without a `loop`");
    // MECHANISM 3.0 (causalLedger.ts): the loop ledger - each element needs the data it draws
    if (el === "meter" && !(c.ledger && c.ledger.meter)) P("causal cue meter without ledger.meter (what the bars measure, as said)");
    if (el === "clap" && !(c.contrast && Array.isArray(c.contrast.bursts) && c.contrast.bursts.length)) P("causal cue clap without contrast.bursts (the contrast lane laps)");
    if (el === "csolved" && !c.contrast) P("causal cue csolved without a contrast");
    if (el === "lane" && !(c.ledger && c.ledger.label)) P("causal cue lane without ledger.label (the loop's name, as said)");
    if (el === "lrelabel" && !(c.ledger && c.ledger.labelTo)) P("causal cue lrelabel without ledger.labelTo (the lane's new name)");
    if ((el === "loop" || el === "clap") && Array.isArray(cv) && cv.length > 8) P("causal: more than 8 " + el + " cues in one beat");
  }
  // a chain is causal ORDER: two stations with the same label (or glyph + label) say nothing new
  const seen = new Set();
  for (const st of c.stations) { const k = nw(st.label); if (seen.has(k)) P(`causal: station "${st.label}" twice`); seen.add(k); }
  // no invented precision: a number on screen only if the narration says it
  for (const l of require("../src/engines/antidote/causal.ts").causalLabels(c)) for (const d of String(l).match(/\d+/g) || []) if (!said.includes(d)) P(`causal label "${l}" prints ${d}, which the narration does not say`);
  const texts = [c.token && c.token.tagTo, c.contrast && c.contrast.result].filter(Boolean);
  return { labels: require("../src/engines/antidote/causal.ts").causalLabels(c).filter((l) => !texts.includes(l)), texts };
}

// sha256 of the book files a prep is built from (missing file = null)
function bookInputs() {
  const sha = (p) => (fs.existsSync(p) ? crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex") : null);
  return { "story-bible.json": sha(path.join(BOOK, "story-bible.json")), "motifs.json": sha(path.join(BOOK, "motifs.json")) };
}

function vocabulary() {
  if (ENGINE === "vox") return {};
  const { SCENE_ICONS } = require("./lib/antidote-director.js");
  const { shotName, setName, expression, charAction, handProp } = require("../src/engines/antidote/schema.ts");
  const shared = (readJSON(path.join(ROOT, "data/shared-generic-motifs.json"), {}).motifs) || [];
  const origins = (readJSON(path.join(ROOT, "data/motif-world.json"), {}).origins) || {};
  const allowed = new Set([...(vp.allowedMotifs || []), ...(vp.allowedProps || []), ...shared]);
  // An author must never be OFFERED an icon the firewall will reject. A book's
  // allowedMotifs is hand-written, so it drifted out of the code-owned provenance
  // registries: stolen-focus listed `road` + `key` + `medical`, the shared pool held
  // none of them, and the firewall failed the book on three scenes the authoring
  // sheet had recommended. Only motifs with a registered origin (own world) or a
  // shared-generic entry are offered; the 2026-09-26 pool fix added the three.
  const firewallOk = new Set([...Object.keys(origins), ...shared]);
  // the book's OWN icons (books/<slug>/motifs.json — its signature objects) are vocabulary too
  const ownIcons = Object.keys(ownMotifs());
  const icons = [...SCENE_ICONS.filter((c) => allowed.has(c) && firewallOk.has(c)), ...ownIcons];
  const sets = vp.allowedLocations && vp.allowedLocations.length
    ? setName.options.filter((s) => vp.allowedLocations.includes(s)) : setName.options.filter((s) => s !== "none");
  const MODERN = new Set(["laptop", "creditCard", "smartphone", "zap", "sword"]);
  const holds = handProp.options.filter((h) => !MODERN.has(h) || /tech|business|startup/i.test(String(book.genre)));
  return {
    icons, ownIcons, sets,
    shots: shotName.options.filter((s) => s !== "chapterCard"),
    // A minorHarm book never stages harm: the bodily-harm situations are not offered at
    // all, so merge rejects them like any other word outside the vocabulary.
    expressions: expression.options, actions: charAction.options.filter((a) => !(MINOR_HARM && HARM_ACTIONS.has(a))), holds,
    cast: Object.entries(bible.cast || {}).map(([k, c]) => ({ key: k, name: c.name, role: c.role, look: c.look })),
  };
}

// Physical situations (2026-09-28): what each one is for, written into rules.md only
// for the actions this book's vocabulary actually offers.
const SITUATIONS = {
  lying: "lying in bed / resting / ill / lying awake (the rig brings its own bed)",
  collapsed: "fainted / knocked out / dead / lies on the floor (eyes shut, bare floor)",
  falling: "falls / trips / is pushed / plunges",
  fighting: "a fight or an attack — the lead punches toward the second cast member, who fights back",
  struggling: "straining to break free / resisting / being held — the second cast member holds them (grabbing)",
  grabbing: "grabs / seizes / snatches someone or something — the second cast member struggles",
};
const HARM_ACTIONS = new Set(Object.keys(SITUATIONS));
const PAIR_ACTIONS = { fighting: "fuming", grabbing: "walking", struggling: "recoiling" };
const MINOR_HARM = !!(book.engineProfile && book.engineProfile.minorHarm);
function situationLines(v) {
  const on = v.actions.filter((a) => SITUATIONS[a]);
  return on.length ? `\nPhysical situations are real poses — use them instead of standing people when the sentence is about the body. fighting / grabbing / struggling need TWO cast members (alone they read as fuming / walking / recoiling):\n${on.map((a) => `- \`${a}\`: ${SITUATIONS[a]}`).join("\n")}\n` : "";
}

// A book whose profile marks harm to a minor as central (Lolita) gets a hard rule at
// the top of every author sheet: the child is never depicted in that context.
const MINOR_RULE = MINOR_HARM ? `## ⛔ Safety rule — this book centres on harm to a minor
- NEVER depict the child in the abuse context: no child figure next to the abuser, no bed/motel/
  intimacy staging, no romance icons (heart, gift, flower), nothing that sexualises or romanticises.
- No bodily harm is staged in this book: lying / collapsed / falling / fighting / struggling /
  grabbing are not in its vocabulary. Carry violence with consequences, a set, or a callout.
- Show the NARRATOR's manipulation instead: the unreliable voice (strike his euphemisms), the
  adult world (roads, motels as empty places), consequences, and the critical analysis itself.
- When in doubt: concept null + a callout that names the harm plainly ("a child, not a romance").
` : "";
// ── rules sheet (the one authoring round) ───────────────────────────────────
function iconReadingLines(v) {
  const R = (readJSON(path.join(ROOT, "data/icon-readings.json"), {}) || {}).icons || {};
  return v.icons.filter((k) => R[k]).map((k) => `- ${k}: reads as ${R[k].reads}${R[k].neverFor ? `. NEVER for: ${R[k].neverFor}` : ""}`).join("\n");
}
function stagingReadingLines() {
  const S = (readJSON(path.join(ROOT, "data/icon-readings.json"), {}) || {}).staging || {};
  return Object.entries(S).map(([k, r]) => `- ${k}: ${r}`).join("\n");
}
/** the shared icons most of the channel's films already show (data/channel-staples.json), among those this book offers */
function stapleSection(v) {
  const st = [...require("./lib/own-drawings").channelStaples()].filter((k) => (v.icons || []).includes(k));
  if (!st.length) return "";
  return `
## The channel's worn icons — ask for THIS book's version
${st.join(", ")}
More than half of the channel's films show these same drawings. When a beat needs one, first ask what it IS in this
book — not "a door" but this book's door, not "a book" but the ledger the story turns on — and use the book's own
icon for it (the list above). If the book has none and the thing returns (3 beats or more), say so in your notes:
the lead agent draws it (entities.json "paths") and the beats name it. A worn icon is fine once or twice for a
passing figure of speech; it must not be what this film looks like.
`;
}
function ownIconSection(v) {
  const own = ownMotifs();
  return `${Object.keys(own).length ? `
## This book's own icons (drawn for it — use them whenever the beat is ABOUT that thing)
${Object.entries(own).map(([k, m]) => `- ${k}: ${m.title || m.name || k}${m.reads ? ` — ${m.reads}` : ""}`).join("\n")}
` : ""}${stapleSection(v)}`;
}

// ── authoring policy (explicit, reproducible A/B) ───────────────────────────
// baseline    = the authoring contract before claim-first (commit 55e1891). Default.
// claim-first = adds "The claim first" (commit 8aa7598). Opt-in only, never the default
//               until a paired blind A/B validates it. Select with --policy=claim-first
//               or STORYBOARD_AUTHORING_POLICY=claim-first.
const AUTHORING_POLICIES = ["baseline", "claim-first"];
const POLICY = args.policy || process.env.STORYBOARD_AUTHORING_POLICY || "baseline";
if (!AUTHORING_POLICIES.includes(POLICY)) { console.error(`❌ unknown authoring policy "${POLICY}" (use: ${AUTHORING_POLICIES.join(", ")})`); process.exit(1); }
const CLAIM_FIRST_BLOCK = POLICY === "claim-first" ? `
## The claim first (what the picture must carry)
The picture must carry the beat's CLAIM, not every noun the narration mentions. Before choosing
concept, cast, action or holds, write the claim in \`storyboard.claim\` and ask: which single
visual (icon, object in hand, action, relationship between two people, or diagram) would make a
muted viewer grasp THAT claim? Use it only if it does. Then:
- Negation or rejection ("it is NOT a debt", "I refuse the offer"): stage the rejection (turned
  back, pushed-away object, strike callout), never the rejected noun.
- Metaphor or analogy: stage the comparison (diagram or two-state split), not the literal figure.
- Hypothetical or counterfactual ("if she had left"): stage the imagined alternative as a
  separate, visibly different state, or stage the present person with a thought-like action.
- Historical reference (past event the narrator recounts): stage the present narrator, or a
  callout naming the event; do not invent a period scene the narration does not describe.
- Abstract argument (a principle, a statistic, a definition): \`concept: null\` is correct when no
  icon or action reads it literally. Prefer a diagram when there is a real structure (cause →
  effect, buckets, spectrum), or two people in a visible relation (one refusing, one
  persuading, one turned away). A face and body alone is mood, and a mood-only frame is a dead frame.
  If neither carries the claim, keep the frame plain and let the callout state it.
A decorative icon that does not carry the claim is worse than \`concept: null\`. Never use an icon
only because its word appears in the narration.
` : "";

// Every prep writes storyboard/policy.json: which authoring policy, the exact prompt hash,
// the code commit, the authoring model (--model, else 'unrecorded') and generation parameters.
// A/B runs are only comparable through this record.
function authoringRunRecord(rulesText) {
  let codeSha = null;
  try { codeSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: path.join(__dirname, ".."), stdio: ["ignore", "pipe", "ignore"] }).toString().trim(); } catch {}
  return {
    policy: POLICY,
    promptSha256: crypto.createHash("sha256").update(rulesText).digest("hex"),
    codeSha,
    // codeSha is HEAD only; the uncommitted state that actually ran (scripts/lib/code-fingerprint.js)
    code: require("./lib/code-fingerprint").codeFingerprint(path.join(__dirname, "..")),
    engine: ENGINE,
    beatSource: ART_BEATS ? "art.json (--beats-from-art)" : "plan-antidote (VTT)",
    model: args.model || "unrecorded",
    generation: { chunk: parseInt(args.chunk || "40", 10), mode: "claude-authored" },
    recordedAt: new Date().toISOString(),
  };
}

// Authored icon behaviours (schema.ts CONCEPT_MOTIONS) — offered only for icons this book has.
function conceptMotionLine(v) {
  const { CONCEPT_MOTIONS } = require("../src/engines/antidote/schema.ts");
  const on = Object.keys(CONCEPT_MOTIONS).filter((k) => (v.icons || []).includes(k));
  if (!on.length) return "";
  // what each authored behaviour draws, and when the narration licenses it (no other use)
  const WHAT = {
    "compass:spin": "spins fast and never settles — only when the narration says it spins / turns uselessly / keeps changing direction",
    "chains:break": "STATE CHANGE: intact chains snap apart at the cue and stay broken — only when the narration says the bond / curse / chain is broken",
    "phone:light": "STATE CHANGE: a dark phone screen lights up with a message at the cue and stays lit — only when the narration says the screen lights up / a message or notification arrives",
  };
  const lines = on.flatMap((k) => CONCEPT_MOTIONS[k].map((m) => `  - \`"concept": "${k}", "conceptMotion": "${m}"\`: ${WHAT[`${k}:${m}`] || m}`));
  return `Icon behaviour (optional, author-chosen; the engine never adds one):
${lines.join("\n")}
  It starts on the callout's word, or on \`"conceptMotionCue": "<phrase spoken in this beat>"\` — put the cue on the word where the change HAPPENS. A STATE CHANGE shows the start state before the cue and the end state after it, on every frame. The start state is this beat (or the beat before it, with \`continue\`); the end state is kept: a continued beat with the same icon after a state change repeats the same \`conceptMotion\` (merge refuses otherwise — the icon would jump back to its start state). Without the field the icon keeps its default drawing. The label names the change; the icon must SHOW it.
`;
}

// 10x adoption (2026-10-29): the tools were explained in their own sections, but the decision section above them named
// only flow / sorter / spectrum — a real book adopted onto current code (essentialism, 88db7e09) and the last book on
// a pin before them (thinking-fast-and-slow: "a dark, perverse feedback loop", judge: "not the loop") used none. One
// routing table, read at the moment of choice: what the NARRATION does -> the tool -> why (blind, measured) -> not when.
// Action rows only for actions in this book's vocabulary (a minorHarm book is not offered the harm poses).
function toolRoute(v) {
  const has = (a) => v.actions.includes(a);
  const rows = [
    ["states a claim, then says it is WRONG / a myth / not how it works, and gives the right model", "`refute` diagram (\"Negation, irony, fakery\")", "polarity UNCLEAR 3/3 -> CORRECT 3/3, ADDS 10/21 -> 19/21 (unlimited-memory 56-62)", "it only doubts, asks, or lets both views stand"],
    ["explains WHY an outcome comes out as it does: factors that persist and factors drawn again, often two trials", "`mechanism` diagram (\"Why a result happens\")", "EXPLAINS 0/15 -> 11/15 (thinking-fast-and-slow 207-211)", "one cause and one effect (use `causal` or a flow)"],
    ["tells a CHAIN: a start, a trigger, something that changes in between, a result (the thing carried may be renamed)", "`causal` diagram (\"A chain of causes\")", "ADDS 14/15, EXPLAINS 11/15, invented 0/3 (unhinged 127-131)", "only two steps (a flow is enough)"],
    ["describes something that REPEATS and whose result changes round by round (a habit, a reward schedule, a vicious or virtuous cycle, a pathology in phases that feeds itself)", "`causal` with `loop` + `ledger` (\"A loop that repeats\")", "ADDS 3/24 -> 20/24, EXPLAINS 0/24 -> 15/24, invented 3/3 -> 0/3 (unhinged 57-64)", "the narration tells one pass and no return; never add rounds, outcomes or levels it does not state"],
    ["walks through a weighted decision: criteria with weights, options graded on them, added up", "`scorecard` diagram (\"Diagrams\")", "the \"add them up\" beat WRONG 3/3 -> 0/3 (farsighted 306-311)", "no criteria or grades are said (never invent weights or scores)"],
  ];
  if (has("take")) rows.push(["someone picks something up and keeps it on the next beats", "`take` + `holds`, then `continue` with the same `holds` (carried state)", "persistence 0/6 -> 6/6, WRONG 3/9 -> 0/9 (inside-out 195-197)", "the object is only mentioned"]);
  if (has("drink")) rows.push(["someone drinks / sips / swallows", "`drink` + `holds` + `actionCue`", "read as DRINKS 3/3, was \"holding a mug\" 3/3 as take+hold (under-the-dome 52)", "a figurative drink (\"drinks in the view\")"]);
  if (has("place")) rows.push(["someone sets / puts an object down and it stays there", "`place` + `holds` + `actionCue`", "doer, action and object YYY, was NNN as a seated pose (dont-believe 77-81)", "a figurative \"put it aside\""]);
  if (has("leave")) rows.push(["someone walks out / leaves / goes upstairs", "`leave` + `actionCue`, the next beat `continue`", "action YYY, result kept YYY, was NNN as a walk in place (the-second-mountain 184-186)", "a figure of speech (\"you walk out thinking\"); `flee` reads only as walking out (LIMIT)"]);
  if (has("falling") || has("collapsed")) rows.push(["a BODY falls, trips, faints, is pushed / thrown / knocked down, or lies on the floor — LITERALLY: a camera filming the scene would show it (\"thrown to the earth by the blast\", \"fainted, out cold on the floor\")","`falling` for the fall itself; `collapsed` for down on the floor, kept with `continue`; a push = the pusher beside the one who falls (`partnerAction`: `falling`)", "falling read \"falling backwards through the air\" CORRECT/ADDS/EXPLAINS (lightning-thief); collapsed \"lies flat on the floor\" CORRECT; the same events staged standing / `slump` read WRONG (god-sees-the-truth, knave, burn)", "a fall a camera could NOT film: one caused by failure, grief, money or time (\"knocked off the mountain by failure\", \"falls into depression\", \"trips over his words\", a career or market collapse) — stage that person's feeling, not a fall; `slump` is a POSTURE (defeat), never a fall"]);
  if (has("lift")) rows.push(["one person picks up / carries another somewhere", "`lift` + `concept` = the destination, the next beat `continue`", "doer, target, result YES 2/2, was WRONG 2/2 with roles reversed as a point (inside-out 196)", "a hug, help standing up, a figurative lift"]);
  const L = ["## Which tool for which passage (match what the NARRATION does — never use a tool for its own sake)",
    "Read the passage the beat belongs to, then find its shape below. A row that matches is the measured way to show it;",
    "a face + callout on such a passage is text-carried. When no row matches, stage the plain answer from the question",
    "above. A tool fed with what the narration does not say is invention: merge refuses unsaid cues, numbers and verdicts.",
    "",
    "| the narration ... | tool | why (blind, measured) | not when |",
    "|---|---|---|---|",
    ...rows.map((r) => `| ${r.join(" | ")} |`),
    ""];
  return L.join("\n") + "\n";
}

// Authored actions with a moment (2026-10-20): the action HAPPENS on screen, on the author's word.
// EXPERIMENT (cycle 8, CSD 1.1): only in the rules when prep runs with STORYBOARD_SPEECH=1 (the A/B arm) until it SHIPs
const SPEECH_LINE = `SPEECH (optional, new in cycle 8 — measured in its A/B, not yet in a production book): when the narration QUOTES or
reports what a person on screen SAYS, asks or answers ("she says: I have a problem", "he answers: right for you", a phone
call, someone repeating the other's words), put those words in THAT person's mouth: \`"says": "<their words, verbatim
from this beat's narration, at most 12 words>"\` (the first cast member) and, for the other side of an exchange,
\`"partnerSays": "<the second person's words, verbatim>"\` (two cast members). A balloon appears above the speaker's head
on the words, its tail pointing at them, and stays for the beat — who says what TO WHOM is then visible without sound.
Never invent a line, never put the hosts' own commentary in a character's mouth, never use a balloon for a thought or
a narrator's summary; merge refuses words the beat does not say. A callout can still label the idea; do not print the
same words twice (balloon and callout).
`;
const ACTION_LINE =`Actions that HAPPEN (optional): when the narration says someone DOES it (picks up, grabs, hugs), stage the deed, not a face + caption — check every such sentence before you reach for a face.
  - \`"action": "take", "holds": "<object>"\` — the object rests in front of the first cast member, who reaches for it; on the cue the hand closes on it and brings it in; it stays in hand ("grabs their phone", "picks up the letter").
  - \`"action": "offer", "holds": "<object>"\` — the hand holds the object OUT to someone's face, a little below the shoulder ("holds the cigarette to her lips", "gives him a sip of water", "feeds her"): cast the receiver second. \`hold\` keeps the object at one's own chest; \`reach\` touches an icon in front — neither reads as giving it to a person.
  - \`"action": "drink", "holds": "<cup|glass|bottle|mug>", "actionCue": "<the word: drink / sip / swallows>"\` — the person brings the object TO THEIR OWN MOUTH on that word, tips it, head back, eyes half closed, then lowers it to the chest. Keeps a carried seat (\`continue\` + a \`sit\` before). \`take\`/\`hold\` never show the drinking ("takes a drink" read only as "holding a mug").
  - \`"action": "embrace", "cast": ["<who moves>", "<who is embraced>"]\` — exactly two people: the first closes the gap, they hold each other from the cue, the partner embraces back ("launches herself into his arms", "they hug"). \`"partnerExpression": "<face>"\` gives the SECOND person's face (else neutral — the engine never invents a feeling). The FIRST cast member is the one who DOES it (reaches first, wraps high, drawn in front); the second receives — put the doer first.
  - \`"action": "lift", "cast": ["<who lifts>", "<who is lifted>"], "concept": "<where she is set down>"\` — only when the narration says one person PICKS UP / CARRIES another somewhere ("lifts her mother into the bathtub", "carries him to the bed"). On the cue the first steps in, lifts the second, carries her to the concept icon (a bathtub, bed, chair, car — an own icon if needed) and sets her down IN it; she stays there. Wide shot, set by the engine. Not for a hug, help standing up, or a figurative "lift" (spirits, a ban) — use embrace / a face / a diagram there. KEEP THE RESULT: the beat after a lift is \`"continue": true\` with the same two — she stays IN the destination and the lifter beside it, on the lift's shot or closer (\`shotOverride\`: twoShot / medium / lowAngle — reframed like a camera move); her new action is upper body or face only (idle, talk, think, hold, reach, take…; walk / lift would teleport her out — merge refuses). Drop \`continue\` only when time has passed. Measured (inside-out 196, blind 2 readers): doer, target, lift, bathtub, result YES 2/2; as authored (a point) WRONG 2/2 with roles reversed; embrace NEUTRAL 2/2 (no destination).
  - \`"action": "leave", "actionCue": "<the word: walks out / leaves / goes upstairs / steps out>"\` — the person WALKS OUT: on the word they turn and walk past the second cast member (if any) to the beat's \`concept\` icon (a door, the stairs, the elevator — drawn where the path ends) or off the frame, and are GONE. \`"flee"\` — the person RUNS AWAY from the second cast member (fast stride, forward lean, motion streaks) and is gone. Alone with the beat's icon, the icon is the THREAT: they run away from it, off the frame. LIMIT (measured, f451 235, blind 3 readers): who / path / gone read YES; on a medium shot the run read as \"slides off the frame\" 0/10 vs 10/10 on wide (cycle 6) — merge refuses a non-full-body shot. The run read as "walks out" and the threat as a passive watcher (fleeing FROM it: NO) — a still threat does not read as a chase. Use flee where the narration only needs "he ran off"; when the chase itself matters, stage the threat acting (another beat, a callout) — the engine does not yet make the threat pursue. KEEP THE RESULT: the next beat is \`"continue": true\` with whoever stayed behind (the one who left stays gone even if still listed; give them a new action only if they come back). Measured: a \`walk\` in place next to the partner read as "standing beside him" (the-second-mountain 185 NEUTRAL/NONE, long-way-down 190 WRONG, unhinged 95 WRONG). Not for a figurative "leaves the faith" — a face or a diagram there.
  - \`"action": "place", "holds": "<object>", "actionCue": "<the word: sets it down / puts it down / drops / leaves it>"\` — the reverse of take: the object is in the person's hand at the chest; on the word they lower it onto a small table the engine draws beside them, on the side AWAY from the other person, and the empty hand comes back; the object STAYS on the table. Measured (cycle 6, blind 20 readers): \"sets it down on a table\" 9/10, handed to the partner 0/10 (v1, at arm height toward the partner: 4/10 placed, 2/10 handed). KEEP THE RESULT: a continued beat repeats \`"action": "place"\` with the same \`holds\` (it is not replayed: the object stays down, the hand stays empty). Measured: "sets it down to mark his territory" staged as reach/hold read WRONG/TEXT_ONLY (lightning-thief 71); "put the tool down" as a seated person NEUTRAL/NONE.
  - GIVING / HANDING something over ("she hands him the shield", "gives her the key"): the giver holds it first
    (\`"cast": ["<giver>", "<receiver>"], "action": "hold", "holds": "<object>"\`); the beat that says the hand-over is
    a \`continue\` beat with the RECEIVER first: \`"cast": ["<receiver>", "<giver>"], "action": "take", "holds": "<the same object>",
    "actionCue": "<the giving word>", "partnerAction": "reach"\` (the giver's arm still held out). Measured (skin-in-the-game
    228-231, blind sequence strip at the hand-over): who gave, to whom and which object all read YES; one person holding
    the object while the other just stands there did not. The engine stages the pair facing each other and the object
    in the GIVER's outstretched hand until the cue, then in the receiver's. Give the two beats NO \`concept\` icon of the
    same object: it floats between their hands and reads as a second one (inside-out 29-30, blind: "two keys swapping
    hands" — whose hand PARTLY; without it YES). Keep the receiver's later beats \`continue\` + \`"action": "hold"\`.
  A held object is lifted clear of the captions automatically; a \`closeUp\` shows no hands — never frame an object beat as closeUp.
  Put \`"actionCue": "<phrase spoken in this beat>"\` on the word where the deed happens (else 40% into the beat). Who does it, to whom/what and when are yours; the engine adds nothing. In a \`continue\` beat after a take the same person keeps holding it (\`"action": "hold", "holds": "<the same object>"\`; merge refuses otherwise); a continued embrace repeats \`"action": "embrace"\` with the same two and is not replayed.
`;

// Authored scene continuation (art.json `continue`, src/engines/antidote/continuity.ts).
const CONTINUE_LINE = `Continuing a stage (optional): \`"continue": true\` means "this beat continues the previous beat's stage": no transition, and whoever/whatever was already on screen stays — the same cast member does not walk in again, the same icon does not pop in again, the same diagram is not rebuilt (only its NEW labels/values draw in). Use it inside a sequence when the next beat keeps the same set and the same person/object/diagram and only something changes (a face, an action, a held object, one more label). Never as a default, never on the first beat, and only with the same \`set\` as the previous beat; a new person in a continued beat still enters normally. A continued beat also KEEPS WHAT A DEED LEFT (the end state): a person set down in a destination stays in it, a person who sat down stays seated, a person who fell stays down — give them an upper-body action (talk, think, hold, reach, take…; a person who is down: only the face) and they do it in that state; an action that needs the legs (walk, fighting…) ends it — only when the narration says so: a person who is down gets up only on "gets up / stands up / rises…" (merge refuses a standing action otherwise), one who left stays gone until the narration brings them back, an object set down stays down until a \`take\`.
`;

function rulesAntidote(v) {
  const castLines = v.cast.map((c) => `- \`${c.key}\` — ${c.name}${c.role ? ` (${c.role})` : ""}: ${c.look || ""}`).join("\n");
  return `# Storyboard authoring — ${book.title} (${book.author}) · Antidote engine

You art-direct an animated summary. The audio is a two-host analysis. For EVERY beat decide what a
viewer with the SOUND OFF must see to understand what is being said. A wrong picture is worse than
none. Everything you write is ENGLISH. Book context: \`books/${SLUG}/story-bible.json\`.
Reference (approved, We Were Liars): \`books/we-were-liars/art.json\` — read 10 beats of it first.

## Output — one object per beat in your chunk, same order, same \`i\`
\`\`\`json
{ "i": 12,
  "concept": "<icon>" | null,
  "diagram": null | { "type": "flow|sorter|spectrum|matchWave", "labels": ["..",".."], "values": [..]? } | { "type": "scorecard", "title": "..", "scorecard": {..} } | { "type": "refute", "labels": [], "refute": {..} } | { "type": "mechanism", "labels": [], "mechanism": {..} } | { "type": "causal", "labels": [], "causal": {..} },
  "callout": { "text": "2-5 words", "style": "reveal|highlight|strike|box|stack" } | null,
  "set": "<set>",                    // optional
  "shotOverride": "<shot>",          // optional, rarely
  "cast": ["<castKey>", "<castKey>"],// who is on screen, most important first
  "expression": "<expression>",      // first cast member's face
  "action": "<action>",              // first cast member's body
  "holds": "<object>",               // optional object in their hand
  "partnerExpression": "<expression>", // optional, two-person cast: the SECOND person's face (else neutral)
  "partnerAction": "<action>",       // optional, two-person cast: the SECOND person's body (else idle)
  "continue": true,                  // optional: only where this beat keeps the previous beat's stage (Sequences) — never false: leave it out
  "explainedBy": "one sentence: the event, comparison or relationship this picture shows",
  "noVisual": null | "why nothing in the vocabulary can show it",
  "storyboard": { "claim": "...", "concreteVisual": "the picture as DRAWN: who, what, where", "onScreenText": "the words on screen, or \"none\"",
                  "relationToPrevious": "...", "addedInformation": "... (write 'weak: ...' if honest)" } }
// all five storyboard fields are REQUIRED on every beat, written from the narration — never a copy of another field
// (a \`told\` beat needs only i, told, explainedBy and noVisual)
\`\`\`

${toldSection(TOLD_ENTITIES)}
## The question for every beat (answer it BEFORE choosing anything)
"Which EVENT, COMPARISON or RELATIONSHIP makes this sentence's meaning visible?" — who does what to
whom; before vs after; this vs that; cause → effect; one side pressuring or controlling another.
Write the answer in \`explainedBy\`, then stage THAT answer:
- the cast DOING a readable action, with an object (\`holds\`) or with each other;
- a two-person relation (the asker and the one saying no; the one reaching out and the one turned away);
- a diagram when the claim is a structure (flow = cause → effect, sorter = parts, spectrum = degrees);
- relationship staging only where the narration states control through a message (section below).
The callout is a LABEL for the picture, not the carrier of the meaning. A face or a mood alone is not
an answer. There is no icon quota and no minimum number of objects: a wrong icon is worse than none.
Stage the answer ON THE BEAT THAT SAYS IT — read your \`explainedBy\` back and show what it names:
- an EVENT (someone does something): stage the deed — an action from the vocabulary, \`take\` / \`embrace\` with an
  \`actionCue\` on the word where it happens, the object in hand ("Actions that HAPPEN", below);
- a MECHANISM (how X works, how X leads to Y): the diagram, or the person working the object, on THIS beat — the
  one where the narration explains it, not the beat before or after;
- a CAUSE and its EFFECT: cause -> change -> result; when that takes more than one beat, keep the stage with
  \`continue\` and change only what the narration changes ("Sequences", below);
- a RELATIONSHIP: the two people do something TO each other (one asks and one refuses, one reaches out and one
  turns away, one holds on and one pulls back) with different faces; two people standing side by side only
  shows that two people exist.
Measured (sealed blind mute tests, 150 frames, 2026-10-22): a lone figure with a callout explained 0 of 43 beats,
a person with an icon 3 of 44, a diagram 4 of 8. The usual miss: the diagram sits on the neighbouring beat and
the beat that explains the mechanism shows a talking head. A face, a callout or a single figure stays right when
the sentence IS about a feeling, a reaction or plain commentary — show the mechanism when the narration has one;
never add a diagram, an action or a second person the narration does not have.
\`cast: []\` means no person on screen — use it deliberately (an object, a diagram, the callout). It is
final: no engine step adds a figure (expression/action/holds are then unused). Leaving \`cast\` OUT lets
the engine choose who stands there.
If nothing in the vocabulary can show the meaning, write the reason in \`noVisual\`, then use the
clearest text-led staging. Measured 2026-10-17 (audit/authoring-ab-2026-10-17): with this question,
blind judges preferred the new storyboard 24 to 3 on 17 weak beats; image ADDS 9 -> 20 of 34.

${toolRoute(v)}
## Vocabulary (nothing else renders)
- icons: ${v.icons.join(", ")}
- sets: ${v.sets.join(", ")}
- shots: ${v.shots.join(", ")}
- expressions: ${v.expressions.join(", ")}
- actions: ${v.actions.join(", ")}
- holds: ${v.holds.join(", ")}
- cast (story-bible keys):
${castLines || "- (no cast in the story bible — add one before authoring)"}

${MINOR_RULE}## The icon test (most important)
Pick a \`concept\` only if a muted viewer seeing that icon WITHOUT the callout would guess the right
meaning. The icon's LITERAL reading must be the beat's claim — a metaphor the viewer has to decode
is read literally (Fahrenheit 451: chains for "numbness" read as "links", a medical cross for an
execution read as "healthcare", a coin for "the price we pay" read as "debt"). NEVER because a word
matches ("treating this TEXT as" is not a phone; "romance is the wrong reading" is not a heart).
What viewers actually read (measured in mute tests — data/icon-readings.json):
${iconReadingLines(v)}
If nothing reads literally: \`concept: null\` and stage your \`explainedBy\` answer on this beat (an action with
an object, two people in a visible relation, or a diagram); when the sentence narrates an event or a mechanism,
a face with a callout is the last resort.
A wrong icon is worse than none.
${conceptMotionLine(v)}${CONTINUE_LINE}${ACTION_LINE}${process.env.STORYBOARD_SPEECH === "1" ? SPEECH_LINE : ""}${CLAIM_FIRST_BLOCK}No single shared icon on more than 5% of the beats: an icon used for everything means nothing.
${ownIconSection(v)}
## Antidote 10x Single-World Devices (opt-in when book.json sets stylePack / artDirection)
- Never mix flat-vector \`characters\` with \`annotatedScene\`, \`cohortGrid\`, \`timelineScrub\`, \`statSlam\`, \`cutoutStage\`, \`editorialSpread\`, \`kineticManifesto\`, \`decisionTree\`, \`balanceScale\`, \`stackReveal\`, \`liveInterface\`, \`comicStrip\`, \`beforeAfterWipe\`, \`spatialJourney\`, \`chapterInterstitial\`, \`vennMerge\`, \`explodedView\`, \`gravityPile\`, \`crumpleToss\`, \`analyticsFunnel\`, \`barRace\`, \`upClose\`, \`bookBlueprint\`, \`mechanismChain\`, \`evidenceBoard\`, \`quoteDialogue\`, \`hookPoster\`, \`comparisonGrid\`, or a \`bgImage\` lacking \`emptyStage: true\`. Full-stage 10x beats must use \`cast: []\` (or omit \`cast\`) and \`concept: null\` (no legacy \`diagram\` or \`told\`).
- **ADDS anti-text-slide rule (CRITICAL):** NEVER replace a dead solo \`CAST\` beat with a text-only slide (\`kineticManifesto\`, \`quoteDialogue\`, \`stackReveal\`, \`decisionTree\`, imageless \`beforeAfterWipe\`/\`comparisonGrid\`). On story/character beats, upgrade dead solo \`CAST\` to an active \`twoShot\` (both faces + partner action), a drawn \`told\` stage, or a visual/drawn device (\`customSvg\`/\`icon\` slot or image-backed \`hookPoster\`/\`annotatedScene\`/\`editorialSpread\`/\`evidenceBoard\`/\`beforeAfterWipe\`/\`comicStrip\`). Keep \`textHeavy10x <= 25%\` (non-fiction) or \`<= 20%\` (fiction / \`minorHarm\`).
- 31 Devices by narrative job: \`cutoutStage\` (transparent Flux character/prop theatre over \`emptyStage\`, supports \`kenBurns: "dollyZoom"\` — forbidden on \`minorHarm\`), \`editorialSpread\` (asymmetric magazine spread), \`kineticManifesto\` (typographic pattern interrupt with strike-throughs), \`decisionTree\` (branching choice & pruning tree), \`balanceScale\` (tilting trade-off seesaw), \`stackReveal\` (\`burners\` 2x2 dials or \`strata\`), \`liveInterface\` (\`calendarTetris\`/\`notificationFlood\`/\`chatThread\`/\`metricBoard\`), \`comicStrip\` (\`triptych\`/\`quad2x2\`/\`asymmetric3\`, supports \`image\`/\`customSvg\`/\`icon\`), \`beforeAfterWipe\` (\`horizontal\`/\`diagonal\`, supports \`image\`/\`customSvg\`/\`icon\`), \`spatialJourney\` (\`constellation\`/\`routeMap\`/\`topoExpedition\`/\`worldArc\`), \`chapterInterstitial\` (an in-world bridge: give it \`image\` = the next place — the part's name rides over the picture for <= 1.8 s and leaves; never a blank title card), \`annotatedScene\` (\`bracket\`/\`underline\`/\`spotlightMask\`/\`pin\`/\`circle\`), \`cohortGrid\` (50/50 split), \`timelineScrub\` (chronological rail + loop, supports \`customSvg\`/\`icon\`), \`statSlam\` (monumental law/ratio bars), \`comparisonGrid\` (\`fullBleedSplit\`/\`borderless\`, supports \`image\`/\`customSvg\`/\`icon\`), \`visualEquation\` (\`borderless\`, supports \`image\`/\`customSvg\`/\`icon\`), \`dataMatrix\` (\`borderless: true\`), \`realAnchor\`, \`vennMerge\` (2-3 overlapping circles + intersection), \`explodedView\` (2-6 isometric layers expanding on \`expandCue\`), \`gravityPile\` (3-14 rigid-drop items), \`crumpleToss\` (myth crumpled & tossed on \`tossCue\` -> truth), \`analyticsFunnel\` (2-6 stage funnel + bottleneck), \`barRace\` (2-6 epochs overtaking bars), \`upClose\` (optical macro-zoom over image), \`bookBlueprint\` (\`pillarColumns\`/\`radialMindMap\`/\`chapterPath\`), \`mechanismChain\` (\`linearChain\`/\`feedbackLoop\`/\`dominoBreak\`), \`evidenceBoard\` (case evidence -> principle, supports \`image\`/\`customSvg\`/\`icon\`), \`quoteDialogue\` (two-speaker exchange + subtext), \`hookPoster\` (0:00-0:05 cold-open before/after anomaly, supports \`beforeImage\`/\`afterImage\`/\`customSvg\`/\`icon\`).
- Optional stage, visual-slot & transition fields: \`stageMood\` (25 moods across dark / light / chromaticMid polarities), \`bgImage\`, \`depthCarry\`, \`thumbnailHero: true\` (pin best visual hero scene for the cover), \`transitionOverride\` (\`pageTurn\`, \`paperTear\`, \`pushThrough\`, \`focusPull\`, \`halftoneCut\`, \`whipPan\`), word-anchored cues (\`tossCue\`, \`splitCue\`, \`wipeCue\`, \`zoomCue\`, \`expandCue\`, \`calloutCue\`, \`loopCue\`, \`breakCue\`, \`revealLessonCue\`, \`synthesisCue\`, \`payoffCue\`, \`changeCue\`, plus item \`cue\`, \`strikeCue\`, \`pruneCue\`, \`changeCue\`), and \`assetRequests: [{ id, prompt, mode: "scene"|"cutout"|"poses2x2" }]\` (non-fiction/standard: NO Flux cap — operator 2026-12-01, as many original images as the film needs; \`minorHarm: true\`: max 25 strictly human-free, child-free symbolic place/object editorial illustrations ONLY on \`hookPoster\`/\`annotatedScene\`/\`editorialSpread\`/\`evidenceBoard\`/\`upClose\` — NEVER over Everyman characters).
- Variety & YPP rules: \`boxed-card <= 20%\`, \`maxConsecutive <= 2\`, no single non-story mode \`> 35%\`, \`live-story <= 65%\` (non-fiction) or \`<= 80%\` (fiction / \`minorHarm\`), \`textHeavy10x <= 25%\` (non-fiction) or \`<= 20%\` (fiction / \`minorHarm\`), and every 10x beat declares \`shotIntent: { job, subject, action, payoff }\`.
- EXPLAIN beats (Phase 6C — the blind test's EXPLAINS = the picture shows HOW / WHY): a \`mechanism-flow\` / \`framework-map\` / \`decision-tree\` beat adds \`shotIntent.mechanismSpec: { cause, mechanism: [moving parts], effect }\`, and its device DRAWS each part — a \`mechanismChain\` step with its own \`image\` (and \`progressiveStep: true\` so the eye follows the cause), a \`diagram.image\`, or an \`annotatedScene\` with \`connectors: [{ from, to, verb }]\` between two spotlights. A two-state contrast is a \`beforeAfterWipe\` with BOTH pictures; a sequence of 3+ deeds is a \`comicStrip\` of 3–4 picture panels. Words in boxes explain nothing to a muted viewer. Check: \`node scripts/explains-lint.js --slug=<slug>\` (report).

## How staging reads (measured in mute tests)
${stagingReadingLines()}

## Why a result happens (cause -> mechanism -> effect)
When the narration explains WHY an outcome happens through what STAYS and what CHANGES between two tries (skill stays,
luck is drawn again; the anchor differs, the adjustment is too small …), do not show a face with the key word (TFS
199: "only DROPS carries meaning", TEXT_ONLY) or two loose buckets: build ONE \`mechanism\` diagram over the beats that
explain it, the later beats \`"continue": true\` with the same diagram:
\`{"type": "mechanism", "labels": [], "scale": 1.3, "mechanism": {"outcome": "<what is measured: JUMP>", "factors":
[{"label": "SKILL", "persists": true}, {"label": "WIND", "persists": false}, {"label": "TIMING", "persists": false}],
"group": "<the drawn-again factors' name, if said: LUCK>", "trials": [{"label": "<first try, as said>", "levels":
["peak", "peak", "peak"]}, {"label": "<the next try>", "levels": ["peak", "normal", "normal"]}], "average": "<only if
the narration says average / normal>", "result": "<the effect in the narration's words>", "cues": {...}}}\`.
Levels are words, never numbers: none, low, normal, high, peak — exactly what the narration states ("perfect
wind" = peak, "the wind will just be normal" = normal). BAD luck is a LOW level of the drawn-again factor ("unlucky
with a crosswind" = low; group "UNLUCKY"), never \`minus\`: drawn as taking away, it read as "the skill was damaged"
in 2 of 4 blind reads (TFS 211). Each beat names in \`cues\` ONLY
what its own words say: trial1, f0..f3 (each factor on the word naming it), group, trial2, carry (the persisting
factor slides across UNCHANGED, "SAME" — on "remains the same"), redraw (the others land at their new level, a die
rolls), average (the dashed line = the total at normal levels), settle (the arrow from the first total to the second
and the result — on the effect's own word, never before). The engine anchors every element to the spoken word and
stops if it is not spoken in that beat.

## A chain of causes (start → trigger → mechanism → change → result)
When the narration explains HOW one thing leads to another through steps — a psychological reaction (fear → adrenaline
→ the brain misreads it → attraction), a reflex or habit loop (a text arrives → a social bid → the instant yes), a body
or physical process, a decision and its consequence — do NOT show a face with the key word on it (unhinged 129:
"MISATTRIBUTION OF AROUSAL" on a startled face read WRONG/NONE; the-art-of-saying-no 23, a worried woman with a phone,
WRONG/NONE). Build ONE \`causal\` diagram over the beats that tell the chain, later beats \`"continue": true\` with the
same diagram:
\`{"type": "causal", "labels": [], "scale": 1.25, "causal": {"stations": [{"label": "<as said>", "glyph": "<glyph>"}, …2-5
in CAUSAL order], "token": {"glyph": "<what is carried>", "tag": "<its first name, as said>", "tagTo": "<its new name,
only if the narration renames it>", "from": <station where it starts>}, "contrast": {"label": "<the condition without
the trigger, only if said>", "glyph": ".."}, "loop": {"to": <earlier station>, "label": ".."}, "cues": {"n0": "..", …}}}\`.
Glyphs: bridge heart brain eye phone bolt drop danger person people coin clock speech check cross spark lock door fire
ice water plant gift. Stations go in CAUSE order even when the narration says the result first: name each station in
\`cues\` ONLY in the beat whose words say it — a station said early is drawn early and the stations between are dashed
"?" until their word (the viewer sees a WHY is missing). The TOKEN is the one thing carried through the chain (the
racing heart, the dose, the message): it is born on its word at \`from\` and travels only into stations already drawn.
\`relabel\` (on the word of the new name) strikes the token's tag through and writes \`tagTo\` — the same object, read
differently. \`contrast\` = what happens without the trigger (a flat line, nothing travels); \`loop\` (habit, vicious
circle) = the result feeds back, the token rides the arc on each loop word. Labels are the narration's words; no number
unless said. The engine anchors every element to the spoken word and stops if it is not spoken in that beat.

## A loop that repeats, with what each round leaves (feedback loops, habits, rewards)
When the narration explains a LOOP - something done again and again whose result changes from round to round (a
rat pressing a lever for food that comes only sometimes; a habit that pays less each time; a spike that flattens or
stays huge) - a loop arrow alone says nothing (unhinged 57-64 as a Skinner-box icon + callouts: ADDS 3/24,
EXPLAINS 0/24, 3 readers invented a damage story). Build the causal chain WITH A LEDGER over the beats (later beats
\`continue\`): every round writes one permanent column, so a still frame shows the history:
\`"causal": {"stations": [lever, food ("mark": "?" when the outcome is not known in advance), brain ...], "loop": {"to": 0},
"token": {"glyph": "bolt", "tag": "<first name, as said>", "tagTo": ["<later names, as said: compulsively, mashing>"], "from": 0},
"ledger": {"label": "<the schedule's name, as said>", "labelTo": "<its later name, if said>", "meter": "<what the bars
measure, as said: DOPAMINE>", "bursts": [{"laps": [{"o": "reward|empty", "bar": "flat|stub|low|medium|high|max"}]} ...]},
"contrast": {"label": "<the other schedule, as said>", "glyph": "..", "bursts": [...]}, "cues": {...}}\`.
Each \`loop\` cue word fires the NEXT burst (in order over the whole passage); laps run one after another and faster
after each \`relabel\` (the next name in tagTo). A lap: the token goes to the door - it opens on a pellet or on a
neutral empty (never a cross: "taking away" read as damage) - on to the brain with a reward, back along the arc.
\`meter\` (on its word) starts the bars; only laps from then on carry their authored \`bar\`, rising while the token
approaches the door (anticipation). \`lane\` (on the schedule's word) names the row before the first lap. \`contrast\`
+ \`clap\` cues run the other schedule's lane on the SAME scale (\`csolved\`: a check when the narration says it is
solved); \`lrelabel\` renames the row. Outcomes and levels are what the narration states (sometimes / unpredictably
= irregular runs, never a regular ABAB rhythm; "flattens" = a staircase down; "massive" = max after empties) - no
numbers. Measured (unhinged 57-64, blind, 3 readers): ADDS 3/24 -> 20/24, EXPLAINS 0/24 -> 15/24, WRONG 1 -> 0,
unpredictable NNN -> YYY, flattening PNN -> YYY, invented 3/3 -> 0/3.

## Negation, irony, fakery
When the narration says NOT / never / fake / scripted / pretend / hollow X, never stage X plainly
(F451: a warm embrace for "fake scripted validation" read as genuine warmth; a thoughtful face for
"he is NOT thinking about the ideas" read as valuing them). Stage the contrast instead: the empty
face beside the smiling screen, the forced smile (say so), the turned back.
A CLAIM THE NARRATION PUTS FORWARD, THEN REJECTS AND REPLACES (a "defense", a myth, "people say X — but
actually Y"): one \`refute\` diagram over the beats that do it, the later beats \`"continue": true\` with the same
diagram — never a struck callout (41 of 243 Antidote WRONG reads had a struck phrase on screen, read both ways).
\`{"type": "refute", "labels": [], "scale": 1.3, "refute": {"owner": "THE DEFENSE SAYS", "claim": "<the claim, with a
function word>", "inputs": ["<2-4 parts>"], "hub": "<what they feed>", "output": "<what it claims to raise>",
"verdict": "<the narration's own rejecting words>", "reason": "<WHY, from the narration>", "truth": "<the correct
model's name>", "illusion": "<optional>", "cues": {...}}}\` — each beat names in \`cues\` ONLY what happens in it, as a
phrase spoken in that beat: links / result (the claim builds), doubt ("But"), rejected ({"phrase": "entirely",
"occurrence": 1}: the claim greys and is stamped ON that word, never before), illusion, reason, bounce (the WHY: a
one-slot gate), truth (the correct model in the same parts), run (["phrase", …]: one spotlight hopping input to
input), lock / ring / off. The engine anchors every stance change to the spoken word itself and stops if it is not
spoken. Measured (unlimited-memory 56-62, blind 3+3 sequence / 2 per frame): claim, rejected, why and model YES 3/3
(baseline PARTLY / PARTLY / NO / PARTLY), WRONG 3/21 -> 0/21, ADDS 10/21 -> 19/21, EXPLAINS 0/21 -> 8/21.
Two people side by side must look clearly different (build, age, costume); two men in the same
uniform read as "identical men" — stage one of them.

## Staging the people (the picture must carry meaning, not only the text)
${FICTION
    ? "Put on screen the characters the sentence is ABOUT (not the host). Give them the face and body of the moment: grief -> sad + slump, fear -> afraid (worried reads as worry, not fear), revelation -> surprised, a forced polite smile over pain -> happy (say so), accusing -> point, grasping -> reach, arriving/leaving -> walk. Give them the object they handle (letter, photo, key, cup)."
    : "This is non-fiction: the 'cast' is usually `everyman` (the reader living the idea) or the author/host. Stage the idea as a person DOING it with the thing the narration names — a pose alone is a mood, not the idea: drowning in email -> holds phone + slump (not slump alone), spending -> holds wallet/coin, a deadline -> the clock beside a worried face, saying no to someone -> two people, one refusing. Prefer a sequence (one person, one object, changing) over a new pose per beat. Use `narrator` only for pure show commentary. Named people (researchers, the author, case-study subjects) go on screen when the story bible has them."}
Two people: stage the SECOND person's reaction on purpose — \`partnerExpression\` (their face) and \`partnerAction\`
(their body, from the actions) on a two-person cast. What you leave out stays neutral / idle: the engine never gives
the partner a feeling of its own. Only a verb that reads as a pair moves the partner with it (fighting <-> fighting,
grabbing <-> struggling, embrace <-> embrace); merge refuses a partnerAction that contradicts the pair. There is no
gesture quota: when the narration has the other side react (refuses, listens, is accused, gives in), show it.
${situationLines(v)}Never happy over death or tragedy unless it is a fake smile.

## Callouts
2-5 words, the narrator's own concrete words from THIS beat; correct ASR spellings of names.
Every callout of 4+ words needs a function word (the/of/to/her/...), no keyword soup, max 7 words /
48 chars. \`strike\` = the narrator REJECTS the phrase; never for emphasis. No invented labels.
Every beat needs a callout OR a diagram OR an icon; pure banter ("Right.") may carry only staging.

## Relationship staging (optional; only where the relationship IS the claim)
Use it when the narration states that one side controls, steers or pressures another THROUGH A
MESSAGE (a story, a promise, demands, threats, warnings), and at least one of: the narration calls
the message a lie, rejects a method ("not with guns"), negates a reading ("this isn't about X"), or
the controlled side takes control back. Not for a mood, a hinted analogy, or anything not stated.
Set \`"stageRelationship": true\`, \`"cast": []\`, \`"callout": null\`, \`"concept": null\`, no diagram, no holds, and write
\`"relationship"\`. Every value needs an exact quote from THIS beat or its two neighbours as
\`{ "beat": N, "quote": "..." }\`; leave out any field no quote supports:
- \`source\` / \`target\`: \`{ value, group, evidence }\`; \`group\` is a key of story-bible \`groups\` (below).
- \`relation\`: \`{ value, evidence }\` ("keep them down" also lowers the controlled side; other relations draw no effect).
- \`means\`: \`{ value, label: {beat, quote}, evidence }\`; \`label.quote\` is the panel text and must be spoken in this beat.
  Add \`falseMarker: {beat, quote}\` ONLY if the narration says the message is a lie.
- \`rejectedMethod\`: \`{ value, icon: "gun", scope: "<spoken phrase>", evidence }\`.
- \`negation\`: \`{ value: "<negated word>", icon: "text", scope: "<spoken phrase>", evidence }\`.
- \`counterAction\`: \`{ value, icon: "wheel", label: [{beat, quote}], cue: {beat, quote, keyword} }\`.
- \`modality\`: \`{ value: "asserted" | "advice" | "analogy" | "hypothetical", evidence }\`; \`speaker\`: null unless quoted.
Each group must exist in \`books/<slug>/story-bible.json\` → \`groups\`: \`{ role: "ruling"|"controlling"|"ruled"|"controlled",
label, body: "#RRGGBB", accent: "#RRGGBB", count?, evidence: { source, quote } }\`. A group can be one person (count 1).
Then run \`node scripts/gate-b-relationship.js --slug=<slug>\` (a different model family checks every field).
merge refuses a staged beat without a current STAGE verdict; on FALLBACK, author the beat normally.
Use it on a handful of beats per book, not as a template.

## Diagrams (only where the narration states a structure — no quota either way)
Put the diagram on the beat that explains the structure (a mechanism, a cause -> effect, parts, degrees). A
diagram on a beat without a structure is noise; a structure left to a talking head is a missed explanation.
flow = cause -> effect (2-3 labels, 1-2 words each, from the narration); sorter = 2-4 buckets;
spectrum = [left, right] + values[0..1]; matchWave = two rhythms syncing, ONE label (what syncs).
What the screen draws: flow at most 3 labels, sorter at most 4, spectrum exactly 2 poles, matchWave exactly 1 —
merge refuses anything else (an extra label is not drawn; a spectrum without both poles shows LESS / MORE).
Spread more labels over the next beats (a new diagram picks up where this one ends). A diagram beat has
concept null, callout null and \`cast: []\`: the diagram fills the frame and shows nobody (merge refuses a
diagram beat with a cast). Avoid bare template words as labels (DENIAL, CHANGE, GROWTH) — use
the narrator's phrase ("Family denial").
A diagram can be BUILT across a passage — only when the narration itself builds a cause -> effect chain or a change
of state step by step (not for a list of separate points, a feeling or a story moment): put the first label(s) on
the beat where the structure starts, then keep
it with \`"continue": true\` and the same type on the next beats, adding ONE label per beat (flow up to 3, sorter
up to 4 — merge refuses more) or moving the marker (spectrum \`values\`) as the narration moves — earlier labels stay
where they are and only the new part draws in. Prefer this to a diagram on one beat followed by talking heads that
explain the same structure (burn 100-104: a sorter on 100, three faces, a flow on 104 — one growing diagram carries
the argument).
SCORECARD — a weighted decision or comparison the narration walks through (values / criteria with weights, options
graded on them, "multiply and add up"): \`{"type": "scorecard", "title": "..", "labels": [], "scorecard": {"criteria":
[{"label", "weight": 0..1, "owner"?, "weightText"?}], "options": [{"label", "scores": [0..10 | null per criterion],
"scoreText"?: [..]}], "show": "weights"|"options"|"scores"|"totals", "winner"?: <option index>}}\`. Build it with
\`"continue": true\` over the beats as the narration does: criteria first (\`show: "weights"\`, one more per beat), then
the options (\`"options"\`), then the grades (\`"scores"\`), then \`"totals"\` (each bar visibly shrinks to weight × score
and sums into a total bar). Bars carry the sizes; a NUMBER is printed only when the narration states it
(\`weightText\` "×0.4", \`scoreText\` "0"). Grade an option ONLY on the beat whose narration grades it — leave it
\`null\` until then (drawn "?"; while any option is ungraded NO option shows a total, so no result is implied early). Never
carry a grade or a result from a LATER beat into an earlier one, never invent one, and set \`winner\` only when the
narration says which option wins (farsighted 306-310: blind ADDS 4/10 → 7/10, "who weighs what" NO → YES).

## Sequences — explain ONE idea across several beats (plan them before the single beats)
Many passages develop one idea over 4-12 beats: a story the hosts tell (someone wakes up, gives in, pays the
price) or an argument with steps (it feels good -> but look at the cost -> so it backfires). A muted viewer
follows such a passage only if the picture DEVELOPS with it. Before authoring those beats one by one:
0. Make an idea map of your chunk first (for yourself, not a field): each passage as "beats a-b: <the one idea> —
   kept stage: <the growing diagram / the object that changes>", or "single beats" when every sentence there is its
   own point. Most chunks are mostly single beats; a chunk with no sequence is normal. Do not force a sequence: a
   passage of separate points stays single beats, and a
   feeling or a reaction stays a face. If the context entries before your chunk show a stage the idea is still
   using, your first beat may \`continue\` it (continue works across chunks); an idea that runs past your last beat
   ends on a beat the next author can continue.
   Measured (P1, 2026-10-23, blind strips): a diagram that grows with the argument explained it (burn 100-104: a
   flow gaining one label per beat — the cause chain read with nothing invented); the same two people kept across a
   story did NOT explain it when the thing the story turns on was never drawn (philosophy 172-177: the fox, never
   on screen — the mechanism was text only); a spectrum carried for two beats and then dropped for faces read only
   PARTLY (confidence-gap 161-164: the bird in the room was never drawn). So the kept stage must hold the thing that
   changes — the diagram, or the signature object (\`motifs.json\` icon) — not only the people reacting to it.
   When the narration CHANGES that object (it is buried, breaks, collapses, sprouts) and this book has an icon for
   each state (e.g. \`figTree\` → \`figTreeBuried\` → \`figTreeSprouting\`): the start state on the beat before, the
   after-state on the beat that SAYS the change, \`"continue": true\` — the new state draws in at the cut. Measured
   (P2-A, island 23-26 + 223-224): one static icon read the change NO/PARTLY, two state icons PARTLY/YES.
1. Name the passage's single idea in one sentence; each beat's \`explainedBy\` = that idea + what this beat adds.
2. Choose ONE stage that carries it and KEEP it while the idea lasts: the same person(s) (same cast keys), the
   same object (same \`concept\`/\`holds\`) or the same diagram (same type, one more label per beat), in the same
   \`set\`. Do not swap in a new icon, set or person each beat. Mark kept beats \`"continue": true\`.
3. Show start -> meaningful change -> result: from beat to beat change ONLY what the narration changes (the
   action, the face, what is held, one diagram label, the callout); \`storyboard.relationToPrevious\` states
   exactly that change.
4. The callout LABELS the change ("52 UNREAD", "NOT A SINGLE VECTOR LINE"); if only text can carry it, say so in
   \`noVisual\` (a vocabulary gap, reported, not hidden). Never invent events, numbers or objects.
5. The kept object must READ as the thing itself (the icon test): never keep an abstract stand-in across a
   sequence (a target icon for "the important task" was read as "the inbox-zero goal" in every beat it stayed —
   keeping a misread symbol spreads the misread). If no icon reads as the thing, keep the PERSON and change what
   they hold, do and feel; the change must be visible in the face, the action or the object, not only the text.
Measured 2026-10-19 (audit/sequence-lab-2026-10-19), blind pairwise, 2 judges each: fiction (burn 96-104, the old
version swapped people every beat) — new preferred 2/2, idea YES vs PARTLY, wrong beats 3 -> 1; non-fiction
(15-secrets 73-81, the old version already kept one person with rich faces) — OLD preferred 2/2 because the new one
kept an abstract target icon (rule 5). Use sequences to stop re-casting and rebuilding, not to replace faces.
An abstract idea mapped to a POSE alone (slump = failure, think = strategy) is mood, not explanation: give the
pose the object or the second person the narration names.

## Output
Return ONLY a JSON array for your chunk. Validate it parses and matches every \`i\`.
`;
}

function rulesVox() {
  const cast = Object.entries(bible.cast || {}).map(([k, c]) => `- ${c.name}: ${c.look || ""}`).join("\n");
  const era = (bible.world && (bible.world.era || bible.world.approxYear)) || "see story bible";
  return `# Storyboard authoring — ${book.title} (${book.author}) · Vox engine

Vox = photoreal Flux stills + kinetic type. For EVERY beat decide what a viewer with the SOUND OFF
must see. Each image costs money and a wrong one is worse than none. ENGLISH only.
Book context: \`books/${SLUG}/story-bible.json\` — world/era: ${era}.

## Output — one object per beat in your chunk, same order, same \`i\`
\`\`\`json
{ "i": 12,
  "design": {
    "type": "statement|imagefocus|list|quote|stat|compare|checklist|polaroid|chart|timeline|question|punchline|place|document|map|trendline|dataviz|network|flow|cinemaPanel|cinemaSplit|cinemaStatement|cinemaAnnotatedSplit",
    "cinema": null,                                   // cinema types only — see "Cinema beats" below
    "kicker": "2-4 word ALL-CAPS tag or ''",
    "emphasis": ["1-3 SHORT ALL-CAPS specific words from THIS beat: names, places, numbers"],
    "items": [],                                     // list/checklist only: 2-4 SHORT ALL-CAPS items
    "image": null | { "subject": "a described photograph", "style": "cutout|card" },
    "compare": null | { "left": {"label","subject"}, "right": {"label","subject"} },
    "place": null | "<a story-bible place id: ${Object.keys(bible.places || {}).join(" | ") || "none"}>",   // where the beat stands
    "storyboard": { "claim": "...", "concreteVisual": "the picture as DRAWN (or what the text card shows)", "onScreenText": "the words on screen, or \"none\"",
                    "relationToPrevious": "...", "addedInformation": "..." } } }
// all five storyboard fields are REQUIRED on every beat, written from the narration — never a copy of another field
\`\`\`

${MINOR_RULE}## The image test (most important)
\`image.subject\` is a DESCRIBED PHOTOGRAPH — who, doing what, where, when — never a keyword list
("heart, manuscript, 1985" is forbidden). A muted viewer must guess the sentence from it. The PERSON is in
the picture: "a hand in a pink cuff pressed to a chest, no face" or "gloved hands counting coins" tells a muted viewer
neither whose hand nor what the moment is (North Woods: 9 such close-ups, both the blind test sampled read NONE).
Frame the person in their look doing the deed — a face turned away or in shadow keeps them; keep a close-up only
when an OBJECT is the beat (the silver dollar, the letter). The merge names subjects that lead with a body part. Reuse a
character's look VERBATIM so the same person recurs:
${cast || "- (no cast in the story bible)"}
Keep the era right (no anachronisms). Flux drops gore, children in danger and war violence
(CONTENT_FILTERED) — soften to aftermath, symbol or place. No text inside images.
## Coverage — a muted viewer needs a picture most of the time
Give 70-85% of beats an image. The mute-test bar (image ADDS on >= 60% of ALL frames) cannot
be met otherwise: All the Light had images on 44% of its screen time and failed on text-only frames
while its images scored 14/15. An idea with no photograph still has a place, a person or an object
that carries it (the reader at a desk, the ruined street, the radio). \`statement\` with image null
only for pure banter or when every picture would mislead.
ONLY \`imagefocus\`, \`polaroid\`, \`compare\`, \`duo\` and the cinema types put a picture on screen. An image on any other
type (list, question, place, quote, stat, punchline, timeline…) is never shown — the planner turns such
a beat into imagefocus. Keep 15-30% of beats as text treatments: 40 minutes of one layout loses viewers.
Plain text (no image) only where the shape is the point — a real question, a real list, a real quotation — or the
line is an idea with nobody in it. When the line is ABOUT someone of the book (a person, what they did, what they
hide), set it over that person's photograph: \`cinemaStatement\` (the plate shows who and where, the card says the
line). Measured on North Woods: 50 text beats without a picture, 43 of them about a person; 5 of the 8 weak frames
of its blind mute test were such beats (a forest + "NATIVE", a cabin + "BROTH" — the word carried it, the picture
nothing). The merge names these beats.

## Where it happens — the book's own places (2026-11-23)
Every Vox film used to stand on the same paper. Now the book's places (story bible: ${Object.entries(bible.places || {}).map(([k, p]) => `\`${k}\` — ${String((p && p.look) || "").slice(0, 60)}`).join("; ") || "none"})
are drawn behind the beats. Write \`"place": "<id>"\` on a beat whenever the narration goes there; a beat without one
stays where the film last was. Open every PART of the film somewhere else than the part before, so a viewer jumping
through the film lands in different places. A text card then stands IN the book's place, not on blank paper.

## Diagrams — only what THIS beat's narration says (Melies 3A)
A \`flow\`, \`network\`, \`trendline\`, \`dataviz\`, \`chart\` or \`map\` beat draws a graphic, so its data is yours: write it into the design,
and **every number, every link and every place must appear in THIS beat's narration** (a number the beat never says is invented
evidence; a relation nobody stated is a false claim). A beat with no data stays a statement / imagefocus. Exact shapes:
- \`"type": "flow"\` — \`"flowNodes": [{ "label": "≤ 6 words", "sub": "optional" }, …]\` (2–5 steps, in the order the narration gives them).
- \`"type": "network"\` — \`"networkNodes": [{ "label", "sub"? }, …]\` (2–5) and \`"networkLinks": [{ "from": 1, "to": 2, "label": "the relation as said" }, …]\`
  (1–5; \`from\` / \`to\` are 1-based indices into networkNodes, two different nodes; the label is the narration's own verb).
- \`"type": "trendline"\` — \`"trendPoints": [{ "label": "1929", "year": "1929", "value": 380, "isHighlight": true }, …]\` (2–6; each \`value\` is a number the narration says).
- \`"type": "dataviz"\` / \`"chart"\` — \`"chartData": [45, 12]\` (1–8 numbers the narration says) + \`"chartLabels": ["45%", "12%"]\` (same length) + optional
  \`"chartTitle"\` / \`"chartSubtitle"\`; or, for a two-sided weighing, \`"compareLabels": ["LABOR", "CAPITAL"]\`.
- \`"type": "map"\` — \`"mapRegion": "northAmerica|europe|asia|middleEast|world"\`, optionally \`"mapRoute": { "from": [x, y], "to": [x, y], "label"? }\` (only for a journey the
  narration describes; both ends or none) and \`"mapPin": [x, y]\`.
- \`"type": "document"\` — \`"docType": "newspaper|declassified|parchment|telegram|lab|financial"\`. \`declassified\` (a TOP SECRET dossier) only for a spy / government-record
  beat from 1940 on; a novel's "case file" is a \`newspaper\` or \`telegram\`.
- An \`imagefocus\` beat may set \`"layoutVariant": "splitLeft|splitRight|fullBleed|centered"\` (the planner alternates them when you do not) and
  \`"annotations": [{ "x": 40, "y": 30, "text": "≤ 5 words", "at": 90 }]\` (1–3 spatial callouts; x / y in % of the frame).
A non-fiction book should carry several diagram beats where the narration really gives data or a mechanism (the merge reports a book with none).

${require("./lib/vox-cinema").cinemaRulesBlock()}
## Output
Return ONLY a JSON array for your chunk. Validate it parses and matches every \`i\`.
`;
}

// Authoritative narration per beat from books/<slug>/art.json. Fails loudly on a missing or empty
// narration: a screen callout is never used as narration. --beat-ids=1,24,32 selects beats.
function artBeats() {
  const art = readJSON(path.join(BOOK, "art.json"));
  if (!art || !Array.isArray(art.beats)) throw new Error(`books/${SLUG}/art.json has no beats`);
  const wanted = args["beat-ids"] ? String(args["beat-ids"]).split(",").map((x) => parseInt(x, 10)) : null;
  const out = [];
  for (const b of art.beats) {
    if (!b || typeof b.i !== "number") continue;
    if (wanted && !wanted.includes(b.i)) continue;
    if (typeof b.narration !== "string" || !b.narration.trim()) throw new Error(`beat ${b.i}: no authoritative narration in art.json`);
    out.push({ i: b.i, narration: b.narration.trim() });
  }
  if (wanted && out.length !== wanted.length) throw new Error(`--beat-ids asked for ${wanted.length} beats, art.json has ${out.length}`);
  return out;
}

function prep() {
  // THE BOOK'S OWN PEOPLE AND PLACES come before the authors (2026-11-19). A book whose Step 0 ran on the current code
  // (book.json has a skin) is authored only when every person has a head of their own and one drawn place is home (a place
  // still without a drawing is named, not refused) — the first real book drew its 13 things and skipped both, and its film had the channel's faces in the
  // channel's rooms. Not a quality bar: it is the entities step, finished. A real reason is recorded, never implied.
  const { STYLE_PACKS } = require("./lib/style-packs");
  const BOOK_PACK = book.stylePack && STYLE_PACKS[book.stylePack] ? STYLE_PACKS[book.stylePack] : null;
  const IS_10X_ILLUSTRATED = ENGINE === "antidote" && !!BOOK_PACK && BOOK_PACK.castMode === "illustrated" && !(book.engineProfile && book.engineProfile.minorHarm);
  // PHASE 4 SINGLE-WORLD CINEMA (2026-11-30): a book whose storyboard STARTS on this code is a cinema book (book.json
  // "cinema": 4 — lib/cinema-metrics.js, lib/cinema-rules.js, lib/lookdev.js bind it). A book already authored keeps
  // the rules it was made under (no art.json / authored chunk yet = a new book).
  if (ENGINE === "antidote" && book.cinema == null && !fs.existsSync(path.join(BOOK, "art.json")) && !(fs.existsSync(SB) && fs.readdirSync(SB).some((f) => /^authored-\d+\.json$/.test(f)))) {
    book.cinema = 4;
    fs.writeFileSync(path.join(BOOK, "book.json"), JSON.stringify(book, null, 2) + "\n");
    console.log("✓ book.json cinema: 4 — Single-World Cinema rules + the day-1 look-dev gate apply to this book");
  }
  const CINEMA4 = ENGINE === "antidote" && Number(book.cinema) >= 4;
  // PHASE 5a BookVisualDNA: a cinema book gets its own medium / palette / frame / caption (lib/visual-dna.js), allocated
  // away from every film in data/visual-dna-registry.json; the look-dev shows it to the operator, who can change it
  // (node scripts/plan-visual-dna.js plan --slug=<s> --medium=<id> --write) before the authors start
  if (CINEMA4 && !book.visualDna) {
    const DNA = require("./lib/visual-dna");
    // worktree-aware: this checkout's books/*/book.json AND every sibling wt-book-* (a book in its own worktree is not in
    // the tracked registry file), so two books started the same day still get different palettes
    const reg = DNA.readRegistryWithWorktrees(ROOT);
    book.visualDna = DNA.planDna({ slug: SLUG, book, registry: reg });
    fs.writeFileSync(path.join(BOOK, "book.json"), JSON.stringify(book, null, 2) + "\n");
    // Melies 1C: prep no longer WRITES the tracked data/visual-dna-registry.json — the book's own book.json carries its DNA
    // and readRegistryWithWorktrees() scans it, while a prep run left that tracked file dirty in every book worktree
    // (and in the shared checkout). `storyboard.js prep --register` (or plan-visual-dna.js plan --write) records it on purpose.
    // the registry is a record, never a reason to stop prep (a checkout without data/ gets the folder)
    if (args.register) try {
      fs.mkdirSync(path.dirname(DNA.REGISTRY_FILE(ROOT)), { recursive: true });
      const tracked = DNA.readRegistry(ROOT); // the tracked file only, never the worktree films merged in for planning
      fs.writeFileSync(DNA.REGISTRY_FILE(ROOT), JSON.stringify({ ...tracked, films: DNA.registerFilm(tracked, SLUG, { source: "planned", medium: book.visualDna.medium, caption: book.visualDna.caption, frame: book.visualDna.frame, hist: book.visualDna.fingerprint, at: new Date().toISOString().slice(0, 10) }).films }, null, 1) + "\n");
    } catch (e) { console.warn(`⚠ visual DNA registry not written: ${e.message}`); }
    console.log(`✓ visual DNA: ${book.visualDna.medium} (${book.visualDna.label}) · ${book.visualDna.polarity} palette ${book.visualDna.palette.bg}/${book.visualDna.palette.accent} · ${book.visualDna.frame} · caption ${book.visualDna.caption} — nearest film ${book.visualDna.nearest.slug || "-"} ${book.visualDna.nearest.deltaE != null ? `ΔE2000 ${book.visualDna.nearest.deltaE}` : `${Math.round((book.visualDna.nearest.cosine || 0) * 100)} %`}`);
  }
  const NO_RIG = IS_10X_ILLUSTRATED && CINEMA4; // a painted book draws no flat rig: no entities heads / cast sheet to impose
  if (ENGINE === "antidote" && book.skin && typeof book.skin === "object" && !IS_10X_ILLUSTRATED) {
    const gaps = require("./lib/own-drawings").ownGaps(TOLD_ENTITIES), why = typeof args["own-incomplete"] === "string" ? args["own-incomplete"].trim() : "";
    if (gaps.any && why.length < 30) {
      console.error(`❌ books/${SLUG}/storyboard/entities.json is not finished — the film would wear the channel's faces and stand in the channel's rooms:`);
      if (gaps.none) console.error("   · no entities at all: run  node scripts/told.js entities --slug=" + SLUG + "  and write the file (preview-hazirla, entities step)");
      if (gaps.heads.length) console.error(`   · ${gaps.heads.length} of ${gaps.people} people have no head of their own (look.drawn): ${gaps.heads.join(", ")} — told.md "The cast"; then cast-sheet.js --judge`);
      if (gaps.bare.length) console.error(`   · ${gaps.bare.length} of ${gaps.places} places have no drawing (backdrop): ${gaps.bare.join(", ")} — interiors too`);
      if (!gaps.none && !gaps.home) console.error('   · no place is the book\'s home ("home": true on ONE drawn place: where a beat stands when the narration names no place)');
      if (gaps.washes && gaps.washes.length) console.error(`   · ${gaps.washes.length} of ${gaps.places} places are drawn as a one-tone WASH, not a scene (no "sky" / "ground" / "spots" on the backdrop): ${gaps.washes.join(", ")} — told.md "The place is a SCENE"`);
      console.error('   Draw them, then prep again. A real reason not to (≥ 30 characters) is recorded: --own-incomplete="<reason>"');
      process.exit(1);
    }
    if (!gaps.any && gaps.bare.length) console.warn(`⚠ places without a drawing (a beat there stands at home or in a shared set): ${gaps.bare.join(", ")} — draw the ones the story stands in`);
    if (gaps.any) { fs.mkdirSync(SB, { recursive: true }); fs.writeFileSync(path.join(SB, "own-incomplete.json"), JSON.stringify({ at: new Date().toISOString(), reason: why, heads: gaps.heads, places: gaps.bare, washes: gaps.washes || [], home: gaps.home }, null, 1) + "\n"); console.warn(`⚠ own drawings incomplete, recorded reason: ${why}`); }
  }
  // The Step 0 decision the whole storyboard is authored FROM: make-prompt refuses
  // without a book profile, and prep must too — `minorHarm` gates the physical-harm
  // vocabulary (a minorHarm book is never offered lying/collapsed/fighting…) and
  // `mustSee` is what the signature objects get drawn for. A book.json without one
  // was never decided; authoring it anyway silently picks the wrong safety rules.
  if (!book.engineProfile || typeof book.engineProfile !== "object" || !Object.keys(book.engineProfile).length) {
    console.error(`❌ books/${SLUG}/book.json has no engineProfile — the storyboard is authored FROM the Step 0 decision.`);
    console.error(`   Fields: {"kind":"fiction|nonfiction","world":"real-historical|period|contemporary|speculative|ideas","era":2026,`);
    console.error(`            "realPeople":false,"format":"story|argument|mixed","violence":"none|some|central","minorHarm":false,"mustSee":["…","…","…"]}`);
    console.error(`   make-prompt writes it from --profile='{…}'; if the audio already exists, add the same object to books/${SLUG}/book.json.`);
    console.error(`   Rubric + reference books: data/engine-profile-examples.json · skill: .claude/skills/notebooklm-prompt`);
    process.exit(1);
  }
  fs.mkdirSync(SB, { recursive: true });
  const vtt = path.join(ROOT, "public/captions", `${SLUG}.vtt`);
  if (!ART_BEATS && !fs.existsSync(vtt)) { console.error(`❌ public/captions/${SLUG}.vtt missing — the storyboard is authored against the real narration`); process.exit(1); }
  // Engine cross-check BEFORE any authoring: make-book warns when the narration
  // contradicts book.json's engine, but only after the storyboard is written for
  // it. A strong contradiction stops here until the operator confirms.
  if (!ART_BEATS) {
  const { analyzeEngineFromVtt } = require("./lib/vtt");
  const era = bible.world && Number.isFinite(bible.world.approxYear) ? bible.world.approxYear : undefined;
  const sig = analyzeEngineFromVtt(fs.readFileSync(vtt, "utf8"), { era, periodLook: (book.engineProfile || {}).periodLook, world: (book.engineProfile || {}).world, realPeople: (book.engineProfile || {}).realPeople });
  console.log(`engine: ${ENGINE.toUpperCase()} (book.json)${book.engineRationale ? ` — ${book.engineRationale}` : ""}`);
  console.log(`  narration fit: ${sig.pick.toUpperCase()} (${sig.confidence}; vox ${sig.voxScore} vs antidote ${sig.antidoteScore})`);
  sig.reasons.forEach((r) => console.log(`   · ${r}`));
  sig.risks.forEach((r) => console.log(`   ⚠ ${r}`));
  // the operator's recorded "keep" for THIS attempt (books/<slug>/operator-approvals.json, engineKeep; same engine, pin,
  // audio, VTT) confirms like --confirm-engine. 2026-11-03 Hamnet: every prep run without the flag reset confirmed to
  // false and printed "Ask the operator" — the operator had already said keep Vox, in chat, twice.
  const keep = fs.existsSync(path.join(BOOK, "operator-approvals.json")) ? require("./lib/operator-approvals").latest(ROOT, SLUG, "engineKeep") : null;
  const confirmed = !!args["confirm-engine"] || !!keep;
  const askLine = `node scripts/preview-state.js approve --slug=${SLUG} --scope=engineKeep --limits='{"conditions":"<what they said>"}' --words="<their words, verbatim>"`;
  // the check travels with the book, so a reviewer (and the outcomes ledger) can see why
  book.engineCheck = { at: new Date().toISOString().slice(0, 10), fit: sig.pick, confidence: sig.confidence, voxScore: sig.voxScore, antidoteScore: sig.antidoteScore, signals: sig.signals, reasons: sig.reasons, risks: sig.risks, confirmed, ...(keep && !args["confirm-engine"] ? { confirmedBy: keep.id } : {}) };
  if (keep) console.log(`  engine kept by operator approval ${keep.id} ("${keep.words.slice(0, 80)}") — not asked again`);
  fs.writeFileSync(path.join(BOOK, "book.json"), JSON.stringify(book, null, 2) + "\n");
  // This is a CONFIRMATION of the Step 0 decision, not a second decision: the
  // NotebookLM prompt was written for ${ENGINE}, so the audio already follows it.
  // Switching now = a new prompt, a new recording and a new VTT. Default: keep.
  if (sig.confidence === "strong" && sig.pick !== ENGINE && !confirmed) {
    console.error(`❌ The narration points strongly to ${sig.pick.toUpperCase()}; the book was set up (and recorded) for ${ENGINE.toUpperCase()} (${book.engineDecidedBy || "step 0"}).`);
    console.error(`   Ask the operator ONCE. Usually KEEP it (the audio was written for ${ENGINE}): record their words, then re-run prep:`);
    console.error(`   ${askLine}`);
    console.error(`   Switching to ${sig.pick} means: make-prompt --engine=${sig.pick} → new NotebookLM audio → new VTT → start again.`);
    process.exit(1);
  }
  if (ENGINE === "vox" && sig.risks.length && !confirmed) {
    console.error(`❌ Vox + violence/death risk: Flux will refuse many of the key images. Ask the operator ONCE: keep Vox or switch to Antidote.`);
    console.error(`   Keep → record their words, then re-run prep: ${askLine}`);
    process.exit(1);
  }
  }
  // Phase 4: the book's 5–8 hero moments are named in the bible before the authors start (lib/cinema-rules.js)
  const CR = require("./lib/cinema-rules");
  const HERO = CR.heroMomentsOf(bible);
  if (!bible.cast || !Object.keys(bible.cast).length) {
    console.warn(`⚠ story bible has no cast — author it first (plan-bible --emit -> Claude -> --bible). WWL shipped a cast without its three mothers.`);
  }
  // 2026-12-07 (north-woods shipped "Arasmus", "Anna" for Ana, "Norah" for Nora in its captions — plan-bible had
  // suggested two of them and nobody acted): the ASR name garbles still in the narration, said again before authoring.
  // Report only — the names are fixed with books/<slug>/names.json + fix-vtt-names.js, which re-times nothing.
  if (fs.existsSync(vtt)) {
    try {
      const VN = require("./lib/vtt-names");
      const names = Object.values(bible.cast || {}).flatMap((c) => [c && c.name, ...((c && c.aliases) || [])]).filter(Boolean);
      try { names.push(...require("./lib/portrait-grounding").briefPeople(fs.readFileSync(path.join(BOOK, "source-brief.md"), "utf8")).map((p) => p.name)); } catch {}
      const text = " " + fs.readFileSync(vtt, "utf8").split(/\r?\n/).filter((l) => !/-->|^\d+$|^WEBVTT/.test(l)).map((l) => l.replace(/<[^>]+>/g, "")).join(" ").replace(/[^A-Za-z' ]/g, " ") + " ";
      const garbles = VN.suggestNameMismatches(text, names, { maxDistance: 2, minMentions: 2, singleMaxDistance: 1 }).slice(0, 8);
      if (garbles.length) console.warn(`⚠ ASR names still in the narration: ${garbles.map((m) => `"${m.asrToken}" → "${m.castName}" ×${m.count}`).join(", ")} — they reach the captions and the screen. Add the real ones to books/${SLUG}/names.json and run node scripts/fix-vtt-names.js --slug=${SLUG} before authoring (report only)`);
    } catch { /* a report: never stops prep */ }
  }
  if (ENGINE === "antidote") {
    const own = ownMotifs();
    const missing = signatureObjects().filter((o) => !own[o.key]);
    if (!signatureObjects().length) {
      console.warn(`⚠ story bible has no signatureObjects — list the book's own things no shared icon depicts (runbook §1b). F451 never drew its Mechanical Hound.`);
    }
    if (missing.length && !args["skip-own-icons"]) {
      console.error(`❌ ${missing.length} signature object(s) have no icon in books/${SLUG}/motifs.json: ${missing.map((o) => o.key).join(", ")}`);
      console.error(`   Draw each as data (STORYBOARD_RUNBOOK.md §1b), or pass --skip-own-icons="<why>" to author without them.`);
      process.exit(1);
    }
    // told v2: a drawing in entities.json must BE a drawing (dracula's first objects were three polygons each) and
    // must have been seen — the authors cannot fix a drawing, so it is settled here, before they start
    const drawProblems = [...OWN_DRAWINGS.errors, ...OD.drawingProblems(OWN_DRAWINGS.drawings)];
    if (!NO_RIG && drawProblems.length && !args["skip-own-drawings"]) {
      drawProblems.forEach((m) => console.error(`  ✗ ${m}`));
      console.error(`❌ ${drawProblems.length} problem(s) in the drawings of books/${SLUG}/storyboard/entities.json.`);
      console.error(`   Fix them (how to draw one: storyboard/entities.candidates.json "drawing"; STORYBOARD_RUNBOOK.md §1b), remove a drawing's paths to fall back to its emblem, or pass --skip-own-drawings="<why>".`);
      process.exit(1);
    }
    // told v3: the people — two drawn alike, or (once the book has taken up the blind "who is this?" test) one nobody has seen
    const peopleProblems = OD.peopleProblems(OWN_DRAWINGS.people, OWN_DRAWINGS.entities);
    if (!NO_RIG) for (const w of peopleProblems.warnings || []) console.warn(`  ⚠ ${w}`); // 2026-11-30: a reading that fits 2+ people names nobody (cast-sheet prints it too)
    if (!NO_RIG && peopleProblems.length && !args["skip-own-people"]) {
      peopleProblems.forEach((m) => console.error(`  ✗ ${m}`));
      console.error(`❌ ${peopleProblems.length} problem(s) with the people of books/${SLUG}/storyboard/entities.json (told.md "People"; --skip-own-people="<why>" only with a reason).`);
      process.exit(1);
    }
    const unseen = NO_RIG ? [] : OD.gatePeople(OWN_DRAWINGS.people, OWN_DRAWINGS.peopleVerdict);
    if (unseen.length) console.warn(`⚠ ${unseen.length} of ${OWN_DRAWINGS.people.length} people not seen blind as intended yet — node scripts/cast-sheet.js --slug=${SLUG} --cloud (merge refuses a told beat that uses one):\n${unseen.map((m) => `    ${m}`).join("\n")}`);
    for (const f of OD.fallbacksOf(TOLD_ENTITIES)) console.warn(`↩ fallback ${f.key}: read as "${f.read}" in ${f.rounds} blind rounds — ${f.standsIn} stands in (entities.json keeps the drawing under pathsFallback / drawnFallback)`);
    const unnamed = OD.gate(OWN_DRAWINGS.drawings, OWN_DRAWINGS.verdict);
    if (unnamed.length) console.warn(`⚠ ${unnamed.length} of ${OWN_DRAWINGS.drawings.length} own drawing(s) not named blind as intended yet — node scripts/own-icons-sheet.js --slug=${SLUG} (merge refuses a told beat that uses one):\n${unnamed.map((m) => `    ${m}`).join("\n")}`);
  }
  if (ENGINE === "antidote" && !IS_10X_ILLUSTRATED) {
    const castIssues = checkCastVariants();
    castIssues.warn.forEach((w) => console.warn(`⚠ ${w}`));
    if (castIssues.stop.length && !args["skip-cast-check"]) {
      castIssues.stop.forEach((e) => console.error(`❌ ${e}`));
      console.error(`   Give each cast member a \`variant\` in story-bible.json from its look (STORYBOARD_RUNBOOK.md §1c).`);
      process.exit(1);
    }
  }
  // Phase 4: the hero moments are checked AFTER the engine check (a refusal before it left engineCheck stale)
  if (CINEMA4) {
    const hp = CR.heroMomentProblems(bible), why = typeof args["skip-hero-moments"] === "string" ? args["skip-hero-moments"].trim() : "";
    if (hp.length && why.length < 20) {
      hp.forEach((m) => console.error(`  ✗ ${m}`));
      console.error(`❌ story-bible.json has no usable heroMoments — list the book's 5–8 iconic moments (plan-bible: heroMoments [{title, beatsHint, whyIconic, visualTreatment}]). A real reason not to (≥ 20 characters): --skip-hero-moments="<reason>"`);
      process.exit(1);
    }
  }
  const beatsFile = path.join(SB, "beats.json");
  const common = [`--vtt=public/captions/${SLUG}.vtt`, `--slug=${SLUG}`, `--title=${book.title}`, `--author=${book.author}`, `--genre=${book.genre || "nonfiction"}`, `--emit-beats=${beatsFile}`];
  const script = ENGINE === "vox" ? "scripts/plan-vox.js" : "scripts/plan-antidote.js";
  // .m4a or .mp3 under THIS root (book.json audioSource first, else m4a → mp3 → wav)
  const rawRel = require("./lib/audio-source").rawAudioFor(ROOT, `audio/${SLUG}.mastered.m4a`, SLUG);
  const narration = fs.existsSync(path.join(ROOT, "public", rawRel)) ? `public/${rawRel}` : null;
  const extra = ENGINE === "vox" ? ["--no-llm", ...(narration ? [`--audio=${narration}`] : [])] : [];
  let beats;
  if (ART_BEATS) {
    beats = artBeats();
    // merge() reads storyboard/beats.json; the art path must leave the same file the VTT path leaves
    fs.writeFileSync(path.join(SB, "beats.json"), JSON.stringify({ source: "art.json", beats }, null, 2) + "\n");
  } else {
    execFileSync(process.execPath, [script, ...common, ...extra], { cwd: ROOT, stdio: "pipe" });
    const emitted = readJSON(beatsFile);
    beats = emitted.beats.map((b) => ({ i: b.i, narration: b.narration || b.text }));
  }
  const v = vocabulary();
  // the book inputs this prep was made from: merge refuses when the bible or own icons changed afterwards
  v.inputs = bookInputs();
  fs.writeFileSync(path.join(SB, "vocab.json"), JSON.stringify(v, null, 2));
  let rulesText = ENGINE === "vox" ? rulesVox() : rulesAntidote(v);
  if (ENGINE === "antidote" && (BOOK_PACK || book.artDirection) && book.opening) {
    const { coldOpenRulesBlock } = require("./lib/cold-open");
    rulesText += coldOpenRulesBlock(book.opening);
  }
  if (ENGINE === "antidote") {
    const { eventRelayRulesBlock } = require("./lib/cold-open");
    rulesText += eventRelayRulesBlock();
  }
  if (CINEMA4) rulesText += CR.cinemaRulesBlock({ book, illustrated: IS_10X_ILLUSTRATED, heroMoments: HERO });
  fs.writeFileSync(path.join(SB, "rules.md"), rulesText);
  fs.writeFileSync(path.join(SB, "policy.json"), JSON.stringify(authoringRunRecord(rulesText), null, 2) + "\n");
  const size = parseInt(args.chunk || "40", 10);
  const { chunks, moves } = chunkRanges(beats, size);
  if (moves.length) console.log(`  chunk boundaries moved off mid-idea cuts: ${moves.map((m) => `${m.fixed}->${m.at} (${m.why})`).join(", ")}`);
  chunks.forEach(([a, z], k) => {
    fs.writeFileSync(path.join(SB, `chunk-${k + 1}.json`), JSON.stringify({
      chunk: k + 1, range: [a, z],
      contextBefore: beats.slice(Math.max(0, a - 3), a),
      beats: beats.slice(a, z + 1),
      contextAfter: beats.slice(z + 1, z + 3),
    }, null, 1));
  });
  const abs = (f) => path.join(SB, f);
  const prompts = chunks.map(([a, z], k) => `### Author ${k + 1} (beats ${a}-${z})
Follow ${abs("rules.md")} exactly (read it, the story bible and the reference it names first).
Your beats: ${abs(`chunk-${k + 1}.json`)} (author every entry in \`beats\`; context entries are for continuity only).
${ENGINE === "antidote" ? `First read your chunk end to end and make the idea map (rules.md "Sequences", step 0): mark the passages that develop
ONE idea over several beats and author those as a sequence (one kept stage that holds the thing that changes — a
growing diagram where the narration builds a cause -> effect, the signature object that changes; the people react to
it — start -> change -> result, \`continue\` on kept beats); passages of separate points stay single beats. No chunk
needs a sequence. Then
consider every beat individually (rules.md "The question for every beat").` : `Author every beat by rules.md ("The image test" first, then "Coverage").`}${CINEMA4 && CR.heroMomentsIn(HERO, a, z).length ? `\nHERO MOMENTS in your chunk (rules.md "HERO MOMENTS": 2–3 consecutive beats from different angles, each with its own image or a rich sequence): ${CR.heroMomentsIn(HERO, a, z).map((h) => `"${h.title}" (beats ${h.beats[0]}–${h.beats[1]}): ${h.visualTreatment}`).join("; ")}.` : ""} Write the JSON array to ${abs(`authored-${k + 1}.json`)}.
Validate it parses and has one entry per beat with matching \`i\`. Do not modify any other file.
Reply with one line: count written.`).join("\n\n");
  const LOOKDEV_HEAD = CINEMA4 ? `## FIRST: the day-1 look-dev (cinema book — lib/lookdev.js)\n\nBefore any author runs: write ${abs("lookdev.json")} — 8 representative frames of THIS book (hookPoster, cutoutStage, two annotatedScene, editorialSpread, a diagram, one hero moment, the thumbnail), each {id, role, scene: <a config scene: the device fields + shotScale + lighting>, assetRequests?: [{id, prompt}]}; then\n\n    node scripts/lookdev-preview.js --slug=${SLUG} --cloud\n\nand STOP for the operator's look approval (preview-state: OPERATOR · LOOKDEV_APPROVAL). merge refuses authored chunks until the look is approved.\n\n` : "";
  fs.writeFileSync(path.join(SB, "PROMPTS.md"), `# Author prompts — ${SLUG} (${ENGINE}, ${beats.length} beats, ${chunks.length} authors)\n\n${LOOKDEV_HEAD}Run all authors in parallel, then:\n\n    node scripts/storyboard.js merge --slug=${SLUG}\n    node scripts/storyboard.js merge --slug=${SLUG} --write\n\n${prompts}\n`);
  console.log(`✓ books/${SLUG}/storyboard/ — ${beats.length} beats, ${chunks.length} chunks, ${ENGINE}${ENGINE === "antidote" ? `, ${v.icons.length} icons` : ""}`);
  console.log(`  Next: run the ${chunks.length} author prompts in books/${SLUG}/storyboard/PROMPTS.md in parallel (fresh agents, background; wait for all, then merge).`);
  console.log(`  Running the authors is a ${require("./lib/next-step").ROUTINE}`);
}

// ── EXPERIMENT: validation of an authored relationship-staging selection ────────
// Returns one message per problem, each naming the field to change. Never edits.
function relationshipProblems(i, a, narration) {
  const out = [];
  const norm = (t) => String(t || "").replace(/\s+/g, " ").trim().toLowerCase();
  const rel = a.relationship;
  if (!rel || typeof rel !== "object") return ["relationship staging selected but `relationship` is missing"];
  // conflicts with the staging: the author removes them
  if (!Array.isArray(a.cast) || a.cast.length) out.push("relationship staging selected: set `cast` to [] (the relationship draws both sides; no cast member stands in for them)");
  if (a.callout) out.push("relationship staging selected: set `callout` to null (the message panel carries the narration's words)");
  if (a.concept) out.push(`relationship staging selected: set \`concept\` to null (icon "${a.concept}" competes with the relationship)`);
  if (a.diagram) out.push("relationship staging selected: set `diagram` to null");
  if (a.holds) out.push("relationship staging selected: remove `holds`");
  // groups must exist in the story bible, with evidence
  const groups = (bible && bible.groups) || {};
  for (const side of ["source", "target"]) {
    const g = rel[side] && rel[side].group;
    if (!g) out.push(`relationship.${side}.group missing`);
    else if (!groups[g]) out.push(`relationship.${side}.group "${g}" is not in story-bible groups`);
    else if (!groups[g].evidence || !groups[g].evidence.quote) out.push(`story-bible groups.${g} has no evidence quote`);
  }
  // Check A: every quote verbatim in the narration of its beat
  // neighbour narration from storyboard/beats.json (every beat; art.json does not exist before the first merge --write)
  const all = (readJSON(path.join(SB, "beats.json"), { beats: [] }).beats) || [];
  const narrOf = (b) => (b === i ? narration : ((all.find((x) => x.i === b) || {}).narration || (all.find((x) => x.i === b) || {}).text));
  const walk = (o, f) => {
    if (!o || typeof o !== "object") return;
    if (o.quote !== undefined && o.beat !== undefined) {
      const n = narrOf(o.beat);
      if (!n || !norm(n).includes(norm(o.quote))) out.push(`relationship.${f}: quote "${o.quote}" not found verbatim in beat ${o.beat}`);
    }
    for (const [k, v] of Object.entries(o)) { if (Array.isArray(v)) v.forEach((x) => walk(x, f)); else if (v && typeof v === "object") walk(v, f); }
  };
  for (const [k, v] of Object.entries(rel)) walk(v, k);
  // cue phrases must be spoken inside THIS beat (cue timing comes from its word timings)
  const cueQuotes = [
    ["means.label", rel.means && rel.means.label && rel.means.label.quote],
    ["means.falseMarker", rel.means && rel.means.falseMarker && rel.means.falseMarker.quote],
    ["rejectedMethod.scope", rel.rejectedMethod && rel.rejectedMethod.scope],
    ["negation.scope", rel.negation && rel.negation.scope],
    ["counterAction.cue", rel.counterAction && rel.counterAction.cue && rel.counterAction.cue.quote],
  ];
  if (!cueQuotes[0][1]) out.push("relationship.means.label missing (the message panel text, a narration quote)");
  for (const [f, q] of cueQuotes) if (q && !norm(narration).includes(norm(q))) out.push(`relationship.${f}: "${q}" is not spoken in beat ${i}, so it has no cue time`);
  if (rel.speaker && !(rel.speaker.evidence && rel.speaker.evidence.quote)) out.push("relationship.speaker has no supporting quote: set it to null");
  if (!rel.modality || !rel.modality.value) out.push("relationship.modality missing");
  // Gate B: a different model family must have judged EVERY used field SUPPORTED for this exact
  // record and narration. Missing, FALLBACK or stale verdict = not staged (the author reverts the
  // beat to the normal flow, or re-runs Gate B after fixing the record).
  const gb = readJSON(path.join(SB, "gate-b", `${i}.json`));
  const { gateBInputSha } = require("./gate-b-relationship");
  if (!gb) out.push(`Gate B missing: run node scripts/gate-b-relationship.js --slug=${SLUG} (a different model family judges every field)`);
  else if (gb.decision !== "STAGE") out.push(`Gate B decision ${gb.decision}: not every field is SUPPORTED; remove stageRelationship and author this beat normally, or fix the record and re-run Gate B`);
  else if (gb.inputSha256 !== gateBInputSha(rel, narration)) out.push("Gate B is stale: the relationship or narration changed after the verdict; re-run scripts/gate-b-relationship.js");
  return out;
}

// ── merge + validate ────────────────────────────────────────────────────────
function merge() {
  const emitted = readJSON(path.join(SB, "beats.json"));
  if (!emitted) { console.error("❌ run prep first"); process.exit(1); }
  const authored = new Map(), owner = new Map();
  const files = fs.readdirSync(SB).filter((f) => /^authored-\d+\.json$/.test(f));
  for (const f of files) {
    const arr = readJSON(path.join(SB, f));
    if (!Array.isArray(arr)) { console.error(`❌ ${f} is not a JSON array — re-run that chunk's author (a fresh agent, storyboard/PROMPTS.md); no approval needed`); process.exit(1); }
    arr.forEach((b) => { authored.set(b.i, b); owner.set(b.i, f); });
  }
  const problems = [], warnings = [];
  // PHASE 4 DAY-1 LOOK-DEV GATE (lib/lookdev.js): a cinema book's chunks are merged only after the operator approved
  // the look (8 frames, lookdev-preview.js). Older books: never required.
  { const LD = require("./lib/lookdev"); const ld = LD.status(ROOT, SLUG);
    if (ld.required && !ld.approved && files.length) problems.push(`LOOKDEV: ${files.length} authored chunk(s) but the operator has not approved this book's look — ${ld.next}${ld.stale ? ` (${ld.stale})` : ""}`); }
  const CINEMA4 = ENGINE === "antidote" && Number(book.cinema) >= 4;
  let placeAuditWarnings = []; // lib/place-audit.js (2026-11-30): printed after the warnings, WARN only, never a problem
  const shared = { own: 0, library: 0, by: {} }, OWN_ICON_KEYS = new Set(Object.keys(ownMotifs()).map((k) => k.toLowerCase())); // Film Flow 6: whose icons the figure beats use
  const nowhere = { all: 0, none: 0 }; // Film Flow 6: figure beats, and those that stand at no place of the book
  // 2026-11-23 (Then She Was Gone: 81 % of the film in the kitchen, 17 % empty rooms): which beat the narration puts
  // somewhere the author did not set, which beat shows nobody and nothing, and where each beat stands — said per beat,
  // never refused (storyboard/places.json carries the lists for the author)
  const SSH = require("./lib/story-share"), PLACE_WORDS = SSH.placeWordsOf(Object.fromEntries(Object.entries(TOLD_ENTITIES).filter(([, e]) => isPlaceDrawn(e))));
  const placeTodo = {}, emptyBeats = [], placeOfBeat = new Map();
  const toldUses = new Map(); // entity id → the first told beat that uses it (told v2: the own-drawing gate)
  const watchTold = toldWatch(TOLD_ENTITIES); // told v3: a person on stage and nobody doing anything → a warning
  const P = (i, m) => problems.push(`${i}: ${m}`);
  const sbFields = ["claim", "concreteVisual", "onScreenText", "relationToPrevious", "addedInformation"];
  const out = [];
  // Unsupported top-level fields are an error, never silently dropped (burn scene-218: "shot" instead of
  // "shotOverride" — the authored framing never reached the screen). No auto-conversion: the author fixes it.
  {
    const { ALL_10X_KEYS, CINEMA_SCENE_KEYS, CINEMA_OBJECT_KEYS, cinemaFieldProblems, cinemaObjectProblems } = require("./lib/antidote-10x-keys");
    const KNOWN = new Set(ENGINE === "antidote"
      ? ["i", "concept", "diagram", "callout", "set", "cast", "expression", "action", "holds", "shotOverride", "conceptMotion",
        "conceptMotionCue", "actionCue", "partnerExpression", "partnerAction", "says", "partnerSays", "continue", "stageRelationship", "relationship", "storyboard", "explainedBy", "noVisual",
        ...CINEMA_OBJECT_KEYS, ...ALL_10X_KEYS, ...CINEMA_SCENE_KEYS, "told", "place"]
      : ["i", "design", "storyboard"]);
    const HINT = ENGINE === "antidote" ? { shot: "shotOverride", face: "expression" } : {};
    for (const [i, a] of authored) {
      if (ENGINE === "antidote") for (const m of cinemaFieldProblems(a)) P(i, m);
      if (ENGINE === "antidote") for (const m of cinemaObjectProblems(a)) P(i, m); // Melies 3B: epiphany / ratioSwitch shapes
      for (const k of Object.keys(a || {})) {
        if (KNOWN.has(k)) continue;
        P(i, HINT[k] ? `unsupported field "${k}" — use "${HINT[k]}" (merge does not convert it)` : `unsupported field "${k}" — merge ignores it; use a field from rules.md or remove it`);
      }
    }
  }
  if (ENGINE === "antidote") {
    const st = require("./lib/screen-text.js");
    const v = readJSON(path.join(SB, "vocab.json")) || vocabulary();
    // A session that prepped before the engine grew (new faces, own icons, actions)
    // keeps authoring with the old vocabulary and blames the engine for what it no
    // longer lacks — Unhinged and Lolita reported "no angry/smirk/afraid" two days
    // after those faces shipped. The live vocabulary is the truth; a stale snapshot
    // is a problem until prep is re-run (prep rewrites rules/vocab, never authored-K).
    {
      const live = vocabulary();
      const fresh = [];
      for (const k of ["icons", "expressions", "actions", "holds", "shots", "sets"]) {
        const had = new Set(v[k] || []);
        (live[k] || []).filter((x) => !had.has(x)).forEach((x) => fresh.push(`${k.slice(0, -1)} ${x}`));
      }
      if (fresh.length) problems.push(`VOCABULARY: the engine gained ${fresh.join(", ")} since this storyboard was prepped — run storyboard.js prep --slug=${SLUG} (rewrites rules.md/vocab.json, keeps authored-K.json), read the new rules, and re-author the beats they fit`);
      // A prep made before the story bible / own icons were final (e.g. the first prep only checked the
      // engine) leaves PROMPTS, rules.md and the cast list stale: authors must work from the last bible.
      if (!v.inputs) warnings.push("vocab.json predates the bible/motifs record — run storyboard.js prep so merge can check the authors used the final story bible");
      else {
        const now = bookInputs();
        const changed = Object.keys(now).filter((k) => now[k] !== v.inputs[k]);
        if (changed.length) problems.push(`STALE PREP: ${changed.join(" + ")} changed after storyboard.js prep — run prep --slug=${SLUG} again (keeps authored-K.json) and have the authors check their beats against the new rules.md/cast`);
      }
    }
    const ICONS = new Set(v.icons), SETS = new Set(v.sets), SHOTS = new Set(v.shots), EXP = new Set(v.expressions),
      ACT = new Set(v.actions), HOLD = new Set(v.holds), CAST = new Set(v.cast.map((c) => c.key));
    const DIAG = new Set(["flow", "sorter", "spectrum", "matchWave", "scorecard", "refute", "mechanism", "causal"]), STY = new Set(["reveal", "highlight", "strike", "box", "stack", "outline", "marker"]);
    const { STYLE_PACKS, toArtDirection } = require("./lib/style-packs");
    const BOOK_PACK = book.stylePack && STYLE_PACKS[book.stylePack] ? STYLE_PACKS[book.stylePack] : null;
    const IS_10X_ILLUSTRATED = !!BOOK_PACK && BOOK_PACK.castMode === "illustrated" && !(book.engineProfile && book.engineProfile.minorHarm);
    const { DEVICE_10X_KEYS, ALL_10X_KEYS, hasAny10xDevice, isFullStage10x } = require("./lib/antidote-10x-keys");
    const { sceneSchema: AN_SCENE_SCHEMA, bgSchema: AN_BG_SCHEMA, transitionType: AN_TRANSITION_TYPE } = require("../src/engines/antidote/schema.ts");
    for (let k = 0; k < emitted.beats.length; k++) {
      const e = emitted.beats[k];
      const i = e.i, a = authored.get(i), narration = e.narration;
      if (!a) { P(i, "NOT AUTHORED"); continue; }
      const has10x = hasAny10xDevice(a);
      const full10x = isFullStage10x(a);
      for (const dk of [...DEVICE_10X_KEYS, "shotIntent", "depthCarry"]) {
        if (a[dk] == null) continue;
        const parsed = AN_SCENE_SCHEMA.shape[dk].safeParse(a[dk]);
        if (!parsed.success) {
          for (const issue of parsed.error.issues.slice(0, 3)) {
            P(i, `${dk}: ${issue.path.length ? issue.path.join(".") + " — " : ""}${issue.message}`);
          }
        }
      }
      if (a.stageMood != null) {
        const parsedMood = AN_BG_SCHEMA.shape.stageMood.safeParse(a.stageMood);
        if (!parsedMood.success) P(i, `stageMood: ${parsedMood.error.issues[0]?.message || "invalid stageMood"}`);
      }
      if (a.bgImage != null && (typeof a.bgImage !== "string" || !a.bgImage.trim())) {
        P(i, "bgImage must be a non-empty path string");
      }
      if (a.transitionOverride != null) {
        const pt = AN_TRANSITION_TYPE.safeParse(a.transitionOverride);
        if (!pt.success) P(i, `transitionOverride: invalid transition "${a.transitionOverride}"`);
      }
      if (a.assetRequests != null) {
        if (!Array.isArray(a.assetRequests)) P(i, "assetRequests must be an array");
        else if (book.engineProfile && book.engineProfile.minorHarm && a.assetRequests.length) P(i, "minorHarm: true forbids Flux assetRequests");
        else {
          for (const req of a.assetRequests) {
            if (!req || !req.id || !req.prompt) P(i, "assetRequests item requires non-empty id and prompt");
            else if (/\b(TODO|TBD|FIXME)\b/.test(req.prompt)) P(i, `assetRequests "${req.id}" contains placeholder`);
          }
        }
      }
      // Phase 4 Single-World Cinema: a painted (illustrated) cinema book has no flat-rig told stage either
      if (IS_10X_ILLUSTRATED && CINEMA4 && a.told) P(i, `castMode "illustrated" (${BOOK_PACK.id}) is a painted world: no told stage — stage it as cutoutStage (shotScale) / annotatedScene / editorialSpread / upClose / comicStrip (rules.md "Single-World Cinema")`);
      if (IS_10X_ILLUSTRATED && !a.told && Array.isArray(a.cast) && a.cast.length > 0) {
        P(i, `castMode "illustrated" (${BOOK_PACK.id}) cannot use flat-vector cast — use cutoutStage or another 10x device with cast: []`);
      }
      if (full10x) {
        if (Array.isArray(a.cast) && a.cast.length > 0) P(i, "10x full-stage device cannot be combined with flat-vector cast — set cast: [] or omit cast");
        if (a.diagram) P(i, "10x full-stage device cannot be combined with legacy diagram");
        if (a.told) P(i, "10x full-stage device cannot be combined with told");
        if (a.concept) P(i, '10x full-stage device replaces concept icon — set "concept": null');
      }
      if (a.concept != null && !ICONS.has(a.concept)) P(i, `icon "${a.concept}" not in this book's vocabulary`);
      // authored continuation: only after a beat that exists, and on the same set
      if (a.continue != null) {
        const before = k > 0 ? authored.get(emitted.beats[k - 1].i) : null;
        if (a.continue !== true) P(i, `continue must be true or left out (got ${JSON.stringify(a.continue)})`);
        else if (k === 0) P(i, `"continue": true on the first beat — there is no previous beat to continue`);
        else if ((a.set || null) !== ((before && before.set) || null)) warnings.push(`${i}: "continue" but set "${a.set || "(engine's)"}" differs from the previous beat's "${(before && before.set) || "(engine's)"}" — a continued stage keeps its set; match the set or drop "continue"`);
      }
      if (a.set && !SETS.has(a.set)) P(i, `set "${a.set}"`);
      if (a.shotOverride && !SHOTS.has(a.shotOverride)) P(i, `shotOverride "${a.shotOverride}"`);
      // burn scene-218 (2026-10-20): an authored beforeAfter rendered ONE icon and no arrow — its second
      // icon is an engine-chosen "opposite" that is never added to an authored concept. Refuse it, name
      // what can show a before -> after.
      if (a.shotOverride === "beforeAfter") {
        const { CONCEPT_MOTIONS: CM, STATE_MOTIONS: SM } = require("../src/engines/antidote/schema.ts");
        const states = Object.entries(CM).flatMap(([k, m]) => m.filter((x) => SM.includes(x)).map((x) => `${k}: ${x}`));
        P(i, `shotOverride "beforeAfter" draws only ONE icon on an authored beat (no after-state, no arrow) — for one object changing state author its conceptMotion (${states.join(", ")}) on an illustration/insert beat; for two different states use a diagram or two beats`);
      }
      if (a.expression && !EXP.has(a.expression)) P(i, `expression "${a.expression}"`);
      if (a.action && !ACT.has(a.action)) P(i, `action "${a.action}"`);
      // measured (2026-09-28 blind check): alone, fighting read as "fuming", grabbing as
      // "walking", struggling as "recoiling" — these verbs only read with the other person
      if (PAIR_ACTIONS[a.action] && !(Array.isArray(a.cast) && a.cast.length >= 2)) P(i, `action "${a.action}" needs two cast members — alone it reads as "${PAIR_ACTIONS[a.action]}"`);
      // measured (2026-09-28 blind check): `reach` alone with nothing to reach for read as
      // "waving" — the action needs its subject on screen (an icon or a held object).
      if (a.action === "reach" && !a.concept && !a.holds) warnings.push(`${i}: action "reach" with no concept and no holds reads as "waving" — give it its subject (a concept icon or a held object), or stage a different action`);
      if (a.holds && !HOLD.has(a.holds)) P(i, `holds "${a.holds}"`);
      // authored icon behaviour: only on an icon that draws it, cue spoken in this beat
      if (a.conceptMotion != null) {
        const { CONCEPT_MOTIONS } = require("../src/engines/antidote/schema.ts");
        if (!(CONCEPT_MOTIONS[a.concept] || []).includes(a.conceptMotion)) P(i, `conceptMotion "${a.conceptMotion}" is not drawn by icon "${a.concept}" (supported: ${Object.entries(CONCEPT_MOTIONS).map(([k, m]) => `${k}: ${m.join("/")}`).join(", ")})`);
      }
      // AUTHORED ACTIONS WITH A MOMENT (take / embrace): who does it, to whom/what and when come from the author
      if (a.action === "take" && !a.holds) P(i, `action "take" needs "holds": the object the hand reaches for and keeps (one of the holds)`);
      // the SECOND person's face (2026-10-20): the engine never invents a feeling, so a two-person deed lets the author give it
      if (a.partnerExpression != null) {
        if (!(Array.isArray(a.cast) && a.cast.length === 2)) P(i, `partnerExpression is the second cast member's face: it needs exactly two cast members (got ${JSON.stringify(a.cast)})`);
        else if (!EXP.has(a.partnerExpression)) P(i, `partnerExpression "${a.partnerExpression}" is not a face (${[...EXP].join(", ")})`);
      }
      // the SECOND person's body (2026-10-22, lib/partner-contract.js — the same rule the planner and the lock use):
      // two cast members, a known action, and never against the lead verb's pair (an embrace is embraced back)
      require("./lib/partner-contract").partnerActionProblems(a, ACT).forEach((m) => P(i, m));
      // An authored split now draws its two-tone field (2026-10-22); with one person and nothing else the second half is
      // an empty colour panel (the-courage-to-be-disliked 73, blind: "an empty pink panel"). The author's choice stands —
      // a warning, never a change.
      if (a.shotOverride === "split" && Array.isArray(a.cast) && a.cast.length < 2 && !a.concept && !a.diagram && !a.holds) warnings.push(`${i}: shotOverride "split" with ${a.cast.length ? "one person" : "nobody"} and no concept/diagram/holds — the second half is an empty colour panel; stage the other side (a second cast member or the object) or choose another shot`);
      if (a.action === "embrace" && !(Array.isArray(a.cast) && a.cast.length === 2)) P(i, `action "embrace" needs exactly two cast members ["<who moves>", "<who is embraced>"] (got ${JSON.stringify(a.cast)})`);
      if (a.action === "lift" && !(Array.isArray(a.cast) && a.cast.length === 2)) P(i, `action "lift" needs exactly two cast members [who lifts, who is lifted] (got ${JSON.stringify(a.cast)})`);
      if (a.action === "place" && !a.holds) P(i, `action "place" needs "holds": the object that is set down`);
      // SPEECH (CSD 1.1, cycle 8): a balloon carries the narration's OWN words, said by a person on screen — never
      // invented dialogue, never the hosts' commentary put in a character's mouth
      for (const field of ["says", "partnerSays"]) {
        if (a[field] == null) continue;
        const txt = typeof a[field] === "string" ? a[field].trim() : "";
        const nwS = (t) => String(t || "").toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[^a-z0-9' ]/g, " ").replace(/\s+/g, " ").trim();
        const words = nwS(txt).split(" ").filter(Boolean).length;
        if (!txt) P(i, `${field} must be the words the person says (a string)`);
        else if (words > 12) P(i, `${field} "${txt}" is ${words} words — a balloon holds at most 12 (quote the key words)`);
        else if (!(" " + nwS(narration) + " ").includes(" " + nwS(txt) + " ")) P(i, `${field} "${txt}" is not said in this beat — a balloon quotes the narration word for word (never invented dialogue)`);
        if (field === "says" && !(Array.isArray(a.cast) && a.cast.length >= 1)) P(i, `says needs the speaker on screen: cast ["<who says it>"]`);
        if (field === "partnerSays" && !(Array.isArray(a.cast) && a.cast.length === 2)) P(i, `partnerSays is the second person's line: it needs exactly two cast members`);
        if (a.stageRelationship) P(i, `${field} cannot be combined with stageRelationship`);
      }
      if ((a.action === "leave" || a.action === "flee") && a.diagram) P(i, `action "${a.action}" with a diagram: the person steps aside for the diagram and cannot walk out — stage the leaving without a diagram`);
      // cycle 6 (2026-10-31, blind 20 readers, preregistration-c6-flee-shot.json): the same flee on a full-body shot read
      // "runs away" 10/10, on a medium 0/10 ("slides off the edge") — the walk / run IS the legs. Only shots that draw
      // the full rig (shots.ts charsFull) may stage leave / flee.
      const FULL_BODY_SHOTS = ["wide", "silhouette", "lowAngle", "crowd", "illustration", "diorama"];
      if ((a.action === "leave" || a.action === "flee") && a.shotOverride && !FULL_BODY_SHOTS.includes(a.shotOverride)) P(i, `action "${a.action}" in a ${a.shotOverride} shows no legs: blind readers saw the body slide off the frame (medium: runs away 0/10, wide: 10/10) — leave shotOverride out (the engine stages it wide) or use ${FULL_BODY_SHOTS.join(" / ")}`);
      if (a.action === "lift" && !a.concept) P(i, `action "lift" needs a destination: the concept icon she is set down in (a bathtub, a bed, a chair) — a lift carries her somewhere`);
      if (a.actionCue != null) {
        const nwA = (t) => String(t || "").toLowerCase().replace(/[^a-z0-9' ]/g, " ").replace(/\s+/g, " ").trim();
        // drink (10x P2) and leave / flee (Action 2.0) read it too — the planner already did for drink; merge refused it
        if (!["take", "embrace", "lift", "drink", "leave", "flee", "place"].includes(a.action)) P(i, `actionCue is only read by action "take", "embrace", "lift", "drink", "leave", "flee" or "place" (got action ${JSON.stringify(a.action)})`);
        else if (!nwA(narration).includes(nwA(a.actionCue))) P(i, `actionCue "${a.actionCue}" is not spoken in this beat (the moment comes from its word timings)`);
      }
      // a continued stage keeps the RESULT of a take: the same person still holds the same object
      if (a.continue === true && k > 0) {
        const pa = authored.get(emitted.beats[k - 1].i);
        const who0 = (x) => (x && Array.isArray(x.cast) && x.cast[0]) || null;
        if (pa && (pa.action === "take" || pa.action === "hold" || pa.action === "drink") && pa.holds && who0(pa) && who0(pa) === who0(a) && a.holds !== pa.holds)
          P(i, `continues ${who0(a)} after ${pa.action === "take" ? "taking" : pa.action === "drink" ? "drinking from" : "holding"} "${pa.holds}" in beat ${pa.i} — set "holds": "${pa.holds}" (action "hold") to keep it in hand (without it the object vanishes at the cut)`);
      }
      // CARRIED BODY STATE, per person (2026-10-29): a continued beat starts where each person's last deed left them —
      // DOWN after collapsed / falling (a face action keeps them down; a standing action stood them up again: the
      // fahrenheit-451 sandbox continued a collapsed Montag with "slump" and he stood up while "pressed into the dirt"),
      // SEATED after sit, GONE after leave / flee, and an object SET DOWN by place stays down. Getting up / coming back
      // needs the narration to say it. The renderer already composes the rest (endState.ts); merge now refuses the
      // contradiction instead of drawing it.
      if (a.continue === true && k > 0) {
        const ES = require("../src/engines/antidote/endState.ts");
        const PC = require("./lib/partner-contract");
        const RISE = /\b(gets? up|got up|getting up|stands? up|stood up|standing up|rises|rose to|climbs? to (his|her|their) feet|pulls? (himself|herself|themselves) up|struggles? to (his|her|their) feet|back on (his|her|their) feet|picks? (himself|herself|themselves) up)\b/i;
        const BACK = /\b(comes? back|came back|returns|returned|walks? back|re-?enters?|is back)\b/i;
        const castNow = Array.isArray(a.cast) ? a.cast : [];
        castNow.forEach((who, ci) => {
          const act = ci === 0 ? a.action : PC.partnerActionFor(a.action, a.partnerAction);
          let state = null, from = null;
          for (let j = k - 1; j >= 0; j--) {
            const b = authored.get(emitted.beats[j].i), narJ = emitted.beats[j].narration || "";
            if (!b) break;
            const bc = Array.isArray(b.cast) ? b.cast : [];
            const bi = bc.indexOf(who);
            if (bi >= 0) {
              const bAct = bi === 0 ? b.action : PC.partnerActionFor(b.action, b.partnerAction);
              const e = ES.endStateOf(bAct, false);
              if (e) { state = e.posture; from = b.i; break; }
              if (RISE.test(narJ) || BACK.test(narJ)) break; // they got up / came back on that beat
            }
            if (b.continue !== true) break;
          }
          if (!state || state === "standing" || RISE.test(narration)) return;
          if ((state === "down" || state === "lying") && !ES.keepsRest(state, act))
            P(i, `continues ${who} ${state === "down" ? "DOWN" : "LYING"} (beat ${from}) with "${act || "idle"}" — that stands them up again. Keep the body down with a face action (${[...ES.FACE_ONLY].join(", ")}), drop "continue" if time has passed, or let the narration say they get up`);
          else if (state === "seated" && !ES.keepsRest("seated", act))
            warnings.push(`${i}: REVIEW_REQUIRED continues ${who} SEATED (beat ${from}) with "${act}", which needs the legs — the narration does not say they stand up; keep an upper-body action or drop "continue"`);
          else if (state === "gone" && act && act !== "idle" && !BACK.test(narration) && act !== "leave" && act !== "flee")
            warnings.push(`${i}: REVIEW_REQUIRED ${who} left in beat ${from} and is GONE; "${act}" brings them back — the narration does not say they return`);
        });
        // an object SET DOWN by place stays down until someone takes it again
        const lead = castNow[0];
        if (lead && a.holds && a.action !== "take") {
          for (let j = k - 1; j >= 0; j--) {
            const b = authored.get(emitted.beats[j].i);
            if (!b) break;
            if (Array.isArray(b.cast) && b.cast[0] === lead && b.holds === a.holds) {
              if (b.action === "place") P(i, `${lead} set the ${a.holds} down in beat ${b.i}; "holds": "${a.holds}" puts it back in hand without a take — use action "take" (they pick it up again) or another object`);
              break;
            }
            if (b.continue !== true) break;
          }
        }
      }
      // CARRIED STATE (10x P1, src/engines/antidote/endState.ts): a continued beat starts where the deed left them —
      // after a lift she is still IN the destination and the lifter beside it. Her new action may use her upper body /
      // face only; an action that needs her legs would teleport her out of it, and a shot that cannot show her in it
      // with the destination (closeUp, insert, split…) would lose the state. The beat may stay on the lift's shot or
      // come closer on a STATE shot (the renderer reframes the group like a camera move).
      if (a.continue === true && k > 0) {
        const ES = require("../src/engines/antidote/endState.ts");
        let lift = null;
        for (let j = k - 1; j >= 0; j--) {
          const b = authored.get(emitted.beats[j].i);
          if (!b) break;
          if (b.action === "lift") { lift = b; break; }
          if (b.continue !== true) break;
        }
        if (lift && Array.isArray(lift.cast) && lift.cast.length === 2) {
          const [lifter, occupant] = lift.cast;
          const cast = Array.isArray(a.cast) ? a.cast : [];
          const at = cast.indexOf(occupant);
          const occAction = at === 0 ? a.action : at === 1 ? require("./lib/partner-contract").partnerActionFor(a.action, a.partnerAction) : null;
          if (at < 0) warnings.push(`${i}: continues the lift of beat ${lift.i} without ${occupant} — she is still in the ${lift.concept} but off screen; keep her in the cast to show the kept state`);
          else if (!ES.keepsRest("seatedIn", occAction)) P(i, `${occupant} is seated IN the ${lift.concept} since beat ${lift.i}; "${occAction}" needs her legs and would teleport her out of it — keep an upper-body action (${[...ES.UPPER_BODY].join(", ")}) or start a new stage (drop "continue")`);
          if (a.action === "lift" && cast[0] === lifter) P(i, `${lifter} lifts again while ${occupant} is still in the ${lift.concept} (beat ${lift.i}) — start a new stage for a second lift`);
          if (typeof a.shotOverride === "string" && a.shotOverride && !ES.STATE_SHOTS.has(a.shotOverride)) P(i, `shotOverride "${a.shotOverride}" cannot show ${occupant} IN the ${lift.concept} kept from beat ${lift.i} — use one of ${[...ES.STATE_SHOTS].join(", ")} (or start a new stage)`);
        }
      }
      // a lift's result read as a reset: the next beat stages the same two people as a NEW stage (no continue)
      if (k > 0 && a.continue !== true && Array.isArray(a.cast)) {
        const pb = authored.get(emitted.beats[k - 1].i);
        if (pb && pb.action === "lift" && Array.isArray(pb.cast) && pb.cast.every((c) => a.cast.includes(c)))
          warnings.push(`${i}: right after the lift of beat ${pb.i} the same two are a NEW stage — ${pb.cast[1]} pops out of the ${pb.concept}; add "continue": true to keep her in it (unless time has passed)`);
      }
      // a continued stage keeps the END state of a state change: the same icon must repeat the motion
      if (a.continue === true && k > 0) {
        const { STATE_MOTIONS: SM } = require("../src/engines/antidote/schema.ts");
        const prevA = authored.get(emitted.beats[k - 1].i);
        if (prevA && prevA.concept && prevA.concept === a.concept && SM.includes(prevA.conceptMotion) && a.conceptMotion !== prevA.conceptMotion)
          P(i, `continues "${a.concept}" after its state change "${prevA.conceptMotion}" in beat ${prevA.i} — set "conceptMotion": "${prevA.conceptMotion}" to keep the end state (without it the ${a.concept} jumps back to its start state)`);
      }
      if (a.conceptMotionCue != null) {
        const nw =(t) => String(t || "").toLowerCase().replace(/[^a-z0-9' ]/g, " ").replace(/\s+/g, " ").trim();
        if (!a.conceptMotion) P(i, "conceptMotionCue without conceptMotion");
        else if (!nw(narration).includes(nw(a.conceptMotionCue))) P(i, `conceptMotionCue "${a.conceptMotionCue}" is not spoken in this beat (the cue time comes from its word timings)`);
      }
      if (Array.isArray(a.cast)) a.cast.forEach((c) => { if (!CAST.has(c)) P(i, `cast "${c}" not in story bible`); });
      // an action with nobody to do it is dropped by the planner (2026-10-30, The Art of Strategy 293: cast [] + action
      // "place" + holds "letter" — merged, then planned as an empty insert): refused here, never lost silently
      if (Array.isArray(a.cast) && !a.cast.length && a.action && a.action !== "idle") P(i, `action "${a.action}" with cast [] — nobody on screen does it (the planner would drop it); name who does it in cast, or drop the action and stage the object as the concept icon`);
      else if (Array.isArray(a.cast) && !a.cast.length && a.holds) warnings.push(`${i}: cast [] (nobody on screen) but holds "${a.holds}" — nobody holds it; stage the object as the concept icon or name who holds it`);
      if (a.diagram) {
        if (!DIAG.has(a.diagram.type)) P(i, `diagram type "${a.diagram.type}"`);
        // a SCORECARD carries its words in `scorecard` (criteria, owners, options, stated numbers), not in labels
        const rfw = a.diagram.type === "refute" ? refuteProblems(a.diagram, narration, (m) => P(i, m)) : a.diagram.type === "mechanism" ? mechanismProblems(a.diagram, narration, (m) => P(i, m)) : a.diagram.type === "causal" ? causalProblems(a.diagram, narration, (m) => P(i, m)) : null;
        if (rfw) rfw.texts.forEach((x) => { const vv = st.checkString(x, { kind: "text", narration, authored: true }); if (vv.length) P(i, `${a.diagram.type} line "${x}": ${vv.map((y) => y.code).join(",")}`); });
        const scoreWords = a.diagram.type === "scorecard" ? scorecardProblems(a.diagram, (m) => P(i, m)) : rfw ? rfw.labels : null;
        if (a.diagram.type === "scorecard" || a.diagram.type === "refute" || a.diagram.type === "mechanism" || a.diagram.type === "causal") { /* validated by scorecardProblems / refuteProblems / mechanismProblems / causalProblems */ }
        else if (!Array.isArray(a.diagram.labels) || !a.diagram.labels.length) P(i, "diagram without labels");
        // more labels than the renderer draws (or a spectrum without both poles) would be dropped silently
        else if (DIAG.has(a.diagram.type)) { const cap = capacityProblem(a.diagram.type, a.diagram.labels); if (cap) P(i, cap); }
        if (a.concept || a.callout) P(i, "diagram beat also has icon/callout");
        // the diagram fills the frame (insert framing): an authored person would be dropped silently
        if (Array.isArray(a.cast) && a.cast.length) P(i, `diagram beat also has cast ${JSON.stringify(a.cast)} — a diagram fills the frame and shows nobody; choose the diagram (cast: []) or the person (no diagram)`);
        (scoreWords || a.diagram.labels || []).forEach((l) => { const vv = st.checkString(l, { kind: "label", narration, authored: true }); if (vv.length) P(i, `diagram label "${l}": ${vv.map((x) => x.code).join(",")}`); });
      }
      if (a.callout) {
        if (!STY.has(a.callout.style)) P(i, `callout style "${a.callout.style}"`);
        const vv = st.checkString(a.callout.text, { kind: "text", narration, authored: true });
        if (vv.length) P(i, `callout "${a.callout.text}": ${vv.map((x) => x.code).join(",")}`);
      }
      const sb = a.storyboard || {};
      // FILM FLOW 2: a told beat is its own complete picture (lib/told-rules.js) — the storyboard prose is not asked of it
      if (a.told) checkToldBeat(a.told, narration, TOLD_ENTITIES).forEach((m) => P(i, m));
      // FILM FLOW 6: the book's own place behind a figure beat
      if (!a.told && !has10x) { nowhere.all++; if (a.place == null) nowhere.none++; }
      { // the place the author set for this beat (a figure beat's place, a told stage's "at"); unset = where the film was
        const setAt = a.told ? (a.told.stage && a.told.stage.at) || null : a.place != null ? a.place : null;
        placeOfBeat.set(i, setAt);
        if (setAt == null && PLACE_WORDS.length) for (const h of SSH.placesNamedIn(narration, PLACE_WORDS)) {
          (placeTodo[h.id] = placeTodo[h.id] || []).push(i);
          warnings.push(`${i}: the narration names "${h.phrase}" (${h.id}) but the beat stands at no place — ${a.told ? `"stage": { …, "at": "${h.id}" }` : `"place": "${h.id}"`}`);
          break;
        }
        // nobody and nothing of the book on screen: blind raters read it as "an empty room with text under it"
        if (!a.told && !has10x && Array.isArray(a.cast) && !a.cast.length && !a.concept && !a.diagram && !a.stageRelationship) { emptyBeats.push(i); warnings.push(`${i}: nobody and nothing of the book on screen — put the person or the thing the narration names there, or make it a told beat`); }
      }
      if (!a.told && typeof a.concept === "string" && a.concept.trim() && !/^none$/i.test(a.concept.trim())) { if (OWN_ICON_KEYS.has(a.concept.trim().toLowerCase())) shared.own++; else { shared.library++; shared.by[a.concept.trim()] = (shared.by[a.concept.trim()] || 0) + 1; } }
      if (a.place != null && a.told) P(i, `place: a told beat's place is its stage's "at" ("stage": { …, "at": "${a.place}" })`);
      else if (a.place != null && !isPlaceDrawn(TOLD_ENTITIES[a.place])) P(i, `place "${a.place}" — a place of entities.json that has a drawing (see rules.md, "Where it happens")`);
      if (a.told) OD.usedBy(a.told).forEach((id) => { if (!toldUses.has(id)) toldUses.set(id, i); });
      watchTold(a.told || null, a.told ? narration : undefined).forEach((m) => warnings.push(`${i}: ${m}`)); // told v5: narration feeds the late-anchor / sameness / carries hints
      if (!a.told) sbFields.forEach((k) => { if (!sb[k]) P(i, `storyboard.${k} missing`); });
      if (!a.told && !has10x && !a.callout && !a.diagram && !a.concept && !a.cast && !a.stageRelationship) warnings.push(`${i}: no callout/diagram/icon/staging`);
      // EXPERIMENT: relationship staging is an AUTHORED decision. The author selects it
      // (stageRelationship: true), writes the source-grounded relationship record, and removes
      // everything that would compete with it. Nothing is fixed silently: each conflict is
      // reported with the field to change, and the engine draws what is written.
      if (a.stageRelationship) relationshipProblems(i, a, narration).forEach((m) => P(i, m));
      out.push({
        i, narration,
        concept: a.concept ?? null, diagram: a.diagram ?? null, callout: a.callout ?? null,
        ...(a.set ? { set: a.set } : {}), ...(a.shotOverride ? { shotOverride: a.shotOverride } : {}),
        // cast: ABSENT = the author did not choose (the engine may cast); [] = the author
        // wants NOBODY on screen (final: no step may add a figure); filled = exactly these.
        // The [] used to be dropped here unless stageRelationship was set, so the empty
        // decision never reached art.json and the planner cast the beat (burn 111: luther).
        ...(Array.isArray(a.cast) ? { cast: a.cast.slice(0, 2) } : {}),
        ...(a.expression ? { expression: a.expression } : {}), ...(a.action ? { action: a.action } : {}),
        ...(a.holds ? { holds: a.holds } : {}),
        ...(a.continue === true ? { continue: true } : {}),
        ...(a.conceptMotion ? { conceptMotion: a.conceptMotion } : {}),
        ...(a.conceptMotion && a.conceptMotionCue ? { conceptMotionCue: a.conceptMotionCue } : {}),
        ...(a.actionCue ? { actionCue: a.actionCue } : {}),
        ...(a.partnerExpression ? { partnerExpression: a.partnerExpression } : {}),
        ...(a.partnerAction ? { partnerAction: a.partnerAction } : {}),
        ...(typeof a.says === "string" && a.says.trim() ? { says: a.says.trim() } : {}),
        ...(typeof a.partnerSays === "string" && a.partnerSays.trim() ? { partnerSays: a.partnerSays.trim() } : {}),
        ...(a.stageRelationship ? { stageRelationship: true, relationship: a.relationship } : {}),
        ...(a.place != null && !a.told ? { place: a.place } : {}),
        ...(a.told ? { told: a.told, ...(a.explainedBy ? { explainedBy: a.explainedBy } : {}) } : {}),
        ...Object.fromEntries(ALL_10X_KEYS.filter((dk) => a[dk] != null).map((dk) => [dk, a[dk]])),
        // P2-8: the scene-level cinema fields (lighting / atmosphere / shotScale / heroMoment) reach art.json → the scene
        ...Object.fromEntries(require("./lib/antidote-10x-keys").CINEMA_SCENE_KEYS.filter((ck) => a[ck] != null).map((ck) => [ck, a[ck]])),
        // Melies 3B: the scene-level cinema OBJECTS (ratioSwitch, epiphany) - shape-checked above, copied here
        ...Object.fromEntries(require("./lib/antidote-10x-keys").CINEMA_OBJECT_KEYS.filter((ck) => a[ck] != null).map((ck) => [ck, a[ck]])),
        storyboard: sb,
      });
    }
    // 2026-11-23 — the lists the author works from: per place the beats whose narration is there, the empty beats, and
    // where each PART of the narrative form opens (a reviewer jumping to minute 5, 18, 35 must land in different places)
    {
      const lines = Object.entries(placeTodo).sort((x, y) => y[1].length - x[1].length).map(([id, is]) => `${id}: beats ${is.join(", ")}`);
      if (lines.length) warnings.push(`places the narration names but the beats do not stand in — ${lines.join(" · ")}`);
      if (emptyBeats.length) warnings.push(`empty beats (nobody and nothing on screen): ${emptyBeats.join(", ")}`);
      // where each beat stands with continuity (an unset beat stays where the film was; the home before any place)
      const home = Object.keys(TOLD_ENTITIES).find((k) => TOLD_ENTITIES[k] && TOLD_ENTITIES[k].home === true) || null;
      const standsAt = []; let cur = null;
      for (const b of out) { const p = placeOfBeat.get(b.i); if (p) cur = p; standsAt[b.i] = cur || home || "none"; }
      let partOpens = [];
      try {
        const cfg = JSON.parse(fs.readFileSync(path.join(path.dirname(SB), "config.antidote.json"), "utf8"));
        const parts = (cfg.meta && cfg.meta.form && cfg.meta.form.parts) || [];
        const sceneAtFrame = (f) => (cfg.scenes || []).findIndex((s) => f >= s.fromFrame && f < s.fromFrame + (s.durationFrames || 0));
        partOpens = parts.map((p) => { const k = sceneAtFrame(Number.isFinite(p.from) ? p.from : p.fromFrame); return { n: p.n, beat: k, place: k >= 0 ? standsAt[k] || "none" : "none" }; }).filter((p) => p.beat >= 0);
      } catch { /* not planned yet: no parts known */ }
      const repeats = partOpens.filter((p, k) => k && p.place !== "none" && p.place === partOpens[k - 1].place);
      for (const p of repeats) warnings.push(`${p.beat}: part ${p.n} opens in ${p.place} like part ${partOpens[partOpens.indexOf(p) - 1].n} — open it somewhere else the narration is (a reviewer jumping through the film lands on the same room)`);
      const tally = {}; for (const b of out) { const p = standsAt[b.i] || "none"; tally[p] = (tally[p] || 0) + 1; }
      const top = Object.entries(tally).sort((x, y) => y[1] - x[1]);
      const topNamedPlace = top.find(([p]) => p !== "none");
      if (topNamedPlace && out.length >= 10 && topNamedPlace[1] / out.length > 0.40) {
        warnings.push(`places: "${topNamedPlace[0]}" holds ${Math.round((100 * topNamedPlace[1]) / out.length)}% of beats (>40% topPlaceShare) — vary book locations across chapters so the film does not cluster in one room`);
      }
      if (PLACE_WORDS.length) {
        console.log(`places (beats, with continuity): ${top.slice(0, 6).map(([p, c]) => `${p} ${Math.round((100 * c) / (out.length || 1))} %`).join(" · ")}${partOpens.length ? ` · parts open in: ${partOpens.map((p) => `${p.n}:${p.place}`).join(" ")}` : ""}`);
        fs.writeFileSync(path.join(SB, "places.json"), JSON.stringify({ note: "Where each beat stands after merge (an unset beat stays where the film was). setPlace: beats whose narration names a place they do not stand in. empty: beats with nobody and nothing of the book. partOpens: where each part of the form opens. Reports only (storyboard.js merge, 2026-11-23).", at: new Date().toISOString(), beats: out.length, byPlace: Object.fromEntries(top), setPlace: placeTodo, empty: emptyBeats, partOpens, partRepeats: repeats.map((p) => p.n) }, null, 2));
      }
    }
    // PLACE AUDIT (2026-11-30, American Psycho run5 169/179: "We are in a deafeningly noisy upscale nightclub" stood in
    // Harry's bar, carried from 168): the place the narration establishes vs the place the beat STANDS in, following
    // at events and continue chains — a place the book never drew (P2), a different drawn place (P1). Never refused.
    try { placeAuditWarnings = require("./lib/place-audit").placeAudit({ beats: out, entities: TOLD_ENTITIES }).warnings; }
    catch (e) { placeAuditWarnings = [{ msg: `place-audit could not run: ${e.message}` }]; }
    // FILM FLOW 6 — said once, never refused: how much of the book stands in a generic set although it drew its places
    if (Object.values(TOLD_ENTITIES).some(isPlaceDrawn) && nowhere.all && nowhere.none / nowhere.all > 0.5) warnings.push(`places: ${nowhere.none} of ${nowhere.all} beats that are not told stand at no place of the book (the generic set is drawn) — write "place": "<place id>" where the narration is there (rules.md, "Where it happens")`);
    { const ST = require("./lib/own-drawings").channelStaples(), worn = Object.entries(shared.by).filter(([k, c]) => ST.has(k) && c >= 3).sort((x, y) => y[1] - x[1]);
      if (worn.length) warnings.push(`worn icons: ${worn.map(([k, c]) => `${k} ×${c}`).join(", ")} — each is in more than half of the channel's films and returns here 3 times or more: the lead agent draws THIS book's version (entities.json "paths") and those beats name it as their concept (rules.md, "The channel's worn icons")`); }
    if (shared.library >= 8 && shared.library > 2 * shared.own) warnings.push(`icons: ${shared.library} of ${shared.library + shared.own} concept icons of the beats that are not told come from the SHARED library (${Object.entries(shared.by).sort((x, y) => y[1] - x[1]).slice(0, 6).map(([k, c]) => `${k} ×${c}`).join(", ")}) — the lead agent draws this book's own thing for an idea that returns (entities.json "paths"; candidates "drawing") and the beats name it as their concept`);
    // told v2 — A DRAWING NOBODY COULD NAME IS NOT PUT ON STAGE: every own drawing a told beat uses has a passing
    // blind-naming verdict for the drawing as it is now (own-icons-sheet.js --judge); said once per drawing
    // told v3 — A PERSON NOBODY COULD TELL is not put on stage either (cast-sheet.js --judge)
    for (const m of OD.gatePeople(OWN_DRAWINGS.people, OWN_DRAWINGS.peopleVerdict, new Set(toldUses.keys()))) {
      const ent = (m.match(/^person "([^"]+)/) || [])[1];
      problems.push(`OWN PEOPLE (first on stage in beat ${toldUses.get(ent)}): ${m}`);
    }
    for (const m of OD.gate(OWN_DRAWINGS.drawings, OWN_DRAWINGS.verdict, new Set(toldUses.keys()))) {
      const ent = (m.match(/^drawing "([^"#@]+)/) || [])[1];
      problems.push(`OWN DRAWING (first used by beat ${toldUses.get(ent)}): ${m}`);
    }
    // told v2/v3 — a drawing that stood aside after its blind rounds (own-icons-sheet / cast-sheet --judge): said once, never a problem
    { const fb = OD.fallbacksOf(TOLD_ENTITIES).filter((f) => toldUses.has(f.entity)); if (fb.length) warnings.push(`fallbacks on stage: ${fb.map((f) => `${f.key} (read as "${f.read}", ${f.standsIn})`).join("; ")} — the step is finished; a later redraw that is named as intended takes the drawing back`); }
    const hist = {}; out.forEach((b) => b.concept && (hist[b.concept] = (hist[b.concept] || 0) + 1));
    const top = Object.entries(hist).sort((x, y) => y[1] - x[1]);
    const ownSet = new Set(v.ownIcons || []);
    top.filter(([k, n]) => !ownSet.has(k) && n > out.length * 0.05).forEach(([k, n]) => warnings.push(`icon "${k}" on ${n}/${out.length} beats (>5%) — an icon used for everything means nothing; re-check each against data/icon-readings.json`));
    signatureObjects().filter((o) => ownSet.has(o.key) && !hist[o.key]).forEach((o) => warnings.push(`signature object "${o.key}" is drawn but never used`));
    console.log(`beats ${out.length} | icon ${out.filter((b) => b.concept).length} | diagram ${out.filter((b) => b.diagram).length} | callout ${out.filter((b) => b.callout).length} | staged ${out.filter((b) => Array.isArray(b.cast) && b.cast.length).length} | empty cast ${out.filter((b) => Array.isArray(b.cast) && !b.cast.length).length} | 10x ${out.filter((b) => hasAny10xDevice(b)).length}`);
    console.log("icons:", JSON.stringify(top));
  } else {
    const TYPES = new Set(["title", "statement", "imagefocus", "list", "quote", "stat", "compare", "checklist", "polaroid", "chart", "timeline", "question", "punchline", "place", "document", "map", "flow", "trendline", "dataviz", "network", "duo", "reveal", "cinemaPanel", "cinemaSplit", "cinemaStatement", "cinemaAnnotatedSplit"]);
    let withImage = 0, voxPlaced = 0;
    const VOX_IMAGE_TYPES = new Set(["imagefocus", "polaroid", "compare", "duo", "cinemaPanel", "cinemaSplit", "cinemaStatement", "cinemaAnnotatedSplit"]);
    const VOX_PLACES = new Set(Object.keys((bible && bible.places) || {}));
    for (const e of emitted.beats) {
      const i = e.i, a = authored.get(i);
      if (!a || !a.design) { P(i, "NOT AUTHORED"); continue; }
      if ((a.design.image && a.design.image.subject) || a.design.compare) withImage++;
      if (a.design.image && a.design.image.subject && !VOX_IMAGE_TYPES.has(a.design.type) && a.design.type !== "statement")
        warnings.push(`${i}: image on "${a.design.type}" is never drawn — the planner makes it imagefocus; drop the image to keep the ${a.design.type}`);
      const d = a.design;
      if (!TYPES.has(d.type)) P(i, `type "${d.type}"`);
      // 2026-12-05: the cinema modes (a full-frame plate) — what each one needs to draw at all
      for (const m of require("./lib/vox-cinema").cinemaDesignProblems(d)) P(i, m);
      // Melies 3A: an authored diagram payload (flowNodes / networkNodes + networkLinks / trendPoints / chartData / compareLabels / map*)
      // must be well-formed and grounded in THIS beat's narration, or it is refused here (the planner would silently drop it)
      for (const m of require("./lib/vox-grounding").diagramProblems(d, String(e.narration || e.text || ""))) P(i, m);
      const sb = d.storyboard || a.storyboard || {};
      sbFields.forEach((k) => { if (!sb[k]) P(i, `storyboard.${k} missing`); });
      if (d.image) {
        const s = String(d.image.subject || "");
        const words = s.split(/\s+/).filter(Boolean).length;
        if (words < 6 || /^([\w'-]+,\s*){2,}[\w'-]+$/.test(s.trim())) P(i, `image.subject is a keyword bag, not a described photograph: "${s}"`);
      }
      // 2026-11-23: the book's own place this beat stands in (a story-bible place id); none = where the film was
      if (d.place != null && !VOX_PLACES.has(String(d.place))) P(i, `place "${d.place}" — one of the story bible's places (${[...VOX_PLACES].join(", ") || "none in the bible"})`);
      if (d.place != null) voxPlaced++;
      if (d.place == null && VOX_PLACES.size) { const hit = [...VOX_PLACES].find((p) => new RegExp(`\\b${p.replace(/[-_]+/g, "[ -]?")}s?\\b`, "i").test(String(e.narration || e.text || ""))); if (hit) warnings.push(`${i}: the narration names "${hit}" but the beat stands at no place — "place": "${hit}"`); }
      out.push({ ...d, storyboard: sb });
    }
    console.log(`beats ${out.length} | with image ${out.filter((d) => d.image).length}${VOX_PLACES.size ? ` | at a place of the book ${voxPlaced} (the rest stay where the film was)` : ""}`);
    // Melies 3A: a non-fiction book with no diagram beat at all over 60 beats - report only (a diagram is the strongest EXPLAINS device Vox has)
    { const DIAG = new Set(["flow", "network", "trendline", "dataviz", "chart", "map"]); const nd = out.filter((d) => DIAG.has(d.type)).length;
      if (out.length > 60 && nd === 0 && book.engineProfile && book.engineProfile.kind === "nonfiction") warnings.push(`no diagram beat in ${out.length} beats of a non-fiction book - where the narration gives numbers, a sequence or a relation, author flow / trendline / dataviz / network (rules.md "Diagrams"); the mute test scores EXPLAINS`); }
    // 2026-12-07: a text beat that narrates a person of the book, with no picture (vox-cinema.textOnlyPeople) — report only
    { const VC = require("./lib/vox-cinema"); const line = VC.textOnlyPeopleLine(VC.textOnlyPeople({ beats: emitted.beats.map((e) => ({ i: e.i, narration: e.narration || e.text, design: (authored.get(e.i) || {}).design })), cast: (bible && bible.cast) || {} }), out.length); if (line) warnings.push(line); }
    // 2026-12-07: an image subject that frames a hand / eyes instead of the person (vox-subject-lint) — report only
    { const SL = require("./lib/vox-subject-lint"); const line = SL.bodyPartLine(SL.bodyPartSubjects(emitted.beats.map((e) => ({ i: e.i, design: (authored.get(e.i) || {}).design })))); if (line) warnings.push(line); }
    // a cinemaStatement is a TEXT treatment over a plate: it does not make the film "all imagefocus"
    const withImageNotCard = withImage - out.filter((d) => d.type === "cinemaStatement").length;
    if (out.length && withImageNotCard > out.length * 0.9) warnings.push(`${withImage}/${out.length} beats have an image — almost every beat will be imagefocus; keep 15-30% as real questions/lists/quotes (rules.md → Coverage)`);
    if (out.length && withImage < out.length * 0.7) warnings.push(`only ${withImage}/${out.length} beats have an image (${Math.round((withImage / out.length) * 100)}%) — aim for 70%+: the mute test scores ADDS over ALL frames (rules.md → Coverage)`);
  }
  // REVIEW_REQUIRED (2026-10-29): fields that pass by FORM but may not be authored (lib/authoring-integrity.js) — the
  // strongest is provenance: a field this merge refused as missing, then filled with a copy of another field. The
  // refusal history persists in merge-report.json across runs (a passing dry run must not erase it). Never a problem.
  // 2026-12-05 (foundation scene-73: actionAt 252 in a 242-frame beat — the move never played): an authored event timed
  // past its beat's end never reaches the screen. Durations come from the planned config (they follow the narration
  // timing, not the storyboard); before the first plan there is nothing to check against. Never moved for the author.
  if (ENGINE === "antidote") {
    let planned = null;
    try { planned = JSON.parse(fs.readFileSync(path.join(path.dirname(SB), "config.antidote.json"), "utf8")); } catch { /* not planned yet */ }
    if (planned && Array.isArray(planned.scenes) && planned.scenes.length === emitted.beats.length) {
      const SET = require("./lib/scene-event-timing");
      emitted.beats.forEach((e, k) => {
        const a = authored.get(e.i), d = planned.scenes[k] && planned.scenes[k].durationFrames;
        for (const ev of SET.eventsPastEnd(a, d)) P(e.i, SET.fixLine(ev, d));
      });
    }
  }
  const MR = require("./lib/merge-recovery.js");
  const prevReport = readJSON(path.join(SB, "merge-report.json"));
  const refusedHist = { ...((prevReport && prevReport.refused) || {}) };
  for (const p of problems) { const c = MR.classify(p); const m = /^storyboard\.(\w+) missing/.exec(c.msg); if (m && c.i != null) refusedHist[c.i] = [...new Set([...(refusedHist[c.i] || []), m[1]])]; }
  const review = require("./lib/authoring-integrity.js").integrityReview({ beats: emitted.beats, authored, engine: ENGINE,
    prev: { items: Object.entries(refusedHist).flatMap(([i, fs2]) => fs2.map((f) => ({ i: Number(i), msg: `storyboard.${f} missing` }))) } });
  console.log(`problems (${problems.length})`); problems.slice(0, 60).forEach((x) => console.log("  ✗ " + x));
  if (problems.length > 60) console.log(`  … ${problems.length - 60} more (all of them: storyboard/merge-report.json)`);
  if (warnings.length) { console.log(`warnings (${warnings.length})`); warnings.slice(0, 20).forEach((x) => console.log("  ⚠ " + x)); }
  if (placeAuditWarnings.length) { console.log(`place-audit warnings (${placeAuditWarnings.length}) — the narration is somewhere the beat does not stand (WARN only, never blocks)`); placeAuditWarnings.forEach((w) => console.log("  ⚠ " + w.msg)); }
  if (review.length) {
    console.log(`REVIEW_REQUIRED (${review.length}) — not a failure: check each against its narration (readcheck reads them blind; a confirmed WRONG goes to the fix round)`);
    review.slice(0, 15).forEach((x) => console.log(`  ? ${x.i}: ${x.code} — ${x.why}`));
    if (review.length > 15) console.log(`  … ${review.length - 15} more (storyboard/merge-report.json)`);
  }
  const rep = MR.buildReport({ slug: SLUG, engine: ENGINE, problems, warnings, owner, review, write: !!args.write, written: !!args.write && !problems.length });
  rep.refused = refusedHist;
  fs.writeFileSync(path.join(SB, "merge-report.json"), JSON.stringify(rep, null, 2) + "\n");
  MR.printReport(rep);
  if (!args.write) return;
  if (problems.length) {
    console.error(`\n❌ not written — ${problems.length} problem(s). ${rep.operatorNeeded ? "Some need the operator (OPERATOR above): report those; fix the rest." : "Every one is yours to fix, without asking: each line above names the code, the beats and the fix; storyboard/merge-report.json lists the authored-K.json that owns each beat. Fix the beat FROM its narration (never fill a field with a copy of another), re-merge, and continue the preview pipeline."}`);
    process.exit(1);
  }
  if (ENGINE === "antidote") {
    fs.writeFileSync(path.join(BOOK, "art.json"), JSON.stringify({
      book: { slug: SLUG, title: book.title, author: book.author, genre: book.genre },
      storyboard: { method: "authored storyboard (STORYBOARD_RUNBOOK.md)", authoredBy: "claude", date: new Date().toISOString().slice(0, 10) },
      beats: out,
    }, null, 2) + "\n");
    // Phase 6C: the explain beats that draw no HOW come back to the author as a worklist (drafted mechanismSpec +
    // the pictures to add with drafted prompts). Report only — nothing in art.json is changed.
    {
      const EA = require("./lib/explain-assets");
      const isMH = Boolean(book.minorHarm === true || (book.engineProfile && book.engineProfile.minorHarm === true));
      const wl = EA.explainWorklist(out, { slug: SLUG, bible, minorHarm: isMH });
      if (wl.explainBeats || (wl.opportunities || []).length) {
        fs.writeFileSync(path.join(BOOK, "storyboard", "explains-worklist.md"), EA.worklistMd(wl, SLUG) + "\n");
        fs.writeFileSync(path.join(BOOK, "storyboard", "explains-worklist.json"), JSON.stringify(wl, null, 2) + "\n");
        console.log(`${wl.items.length ? "⚠" : "✓"} explain beats ready ${wl.ready}/${wl.explainBeats}${wl.items.length ? ` — worklist: books/${SLUG}/storyboard/explains-worklist.md (report only)` : ""}`);
        if (wl.opportunities.length) console.log(`⚠ ${wl.opportunities.length} beat(s) narrate a cause / change but are staged as a place (beats ${wl.opportunities.slice(0, 8).map((o) => o.beat).join(", ")}${wl.opportunities.length > 8 ? " …" : ""}) — explains-worklist.md suggests the device (report only)`);
      }
    }
    // 2026-12-05 phone legibility: authored picture sizes a phone cannot read (the engine floors the TEXT; a picture's size
    // is the author's — invariant 1). Report only.
    {
      const PL = require("./lib/phone-legibility");
      const small = PL.phoneReport(out);
      if (small.length) console.log(`⚠ ${small.length} picture(s) too small for a phone (report only): ${small.slice(0, 6).map((f) => `beat ${f.beat} ${f.where} — ${f.msg}`).join("; ")}${small.length > 6 ? " …" : ""}`);
    }
    const { hasAny10xDevice } = require("./lib/antidote-10x-keys");
    if (out.some(hasAny10xDevice)) {
      const { STYLE_PACKS, toArtDirection } = require("./lib/style-packs");
      const { analyzeVariety } = require("./lib/v2-variety-lint");
      const pack = book.stylePack && STYLE_PACKS[book.stylePack] ? STYLE_PACKS[book.stylePack] : null;
      const vStats = analyzeVariety({ meta: { artDirection: pack ? toArtDirection(pack) : {} }, scenes: out }, { book });
      if ((vStats.shares["boxed-card"] || 0) > 0.20) console.warn(`⚠ 10x variety: boxed-card ${(vStats.shares["boxed-card"] * 100).toFixed(1)}% > 20%`);
      const textLimit = vStats.genreContext && vStats.genreContext.storyMode ? 0.20 : 0.25;
      if ((vStats.textHeavy10xShare || 0) > textLimit) console.warn(`⚠ 10x variety: textHeavy10x ${(vStats.textHeavy10xShare * 100).toFixed(1)}% > ${(textLimit * 100).toFixed(0)}%`);
      if (vStats.maxConsecutive > 2) console.warn(`⚠ 10x variety: maxConsecutive=${vStats.maxConsecutive} > 2`);
      const promptsPath = path.join(BOOK, "prompts.10x.json");
      const { buildPrompts10x, computeFluxBudget } = require("./lib/build-10x-prompts");
      const isMinorHarm = Boolean(book.minorHarm === true || (book.engineProfile && book.engineProfile.minorHarm === true) || (book.profile && book.profile.minorHarm === true));
      const durationMin = Math.max(10, Math.round((out.length * 7.5) / 60));
      const maxCalls = computeFluxBudget({ durationMin, minorHarm: isMinorHarm });
      const built = buildPrompts10x({
        slug: SLUG,
        beats: out,
        // Phase 5a: the book's medium is ONE source — its Flux lock replaces the pack's
        pack: require("./lib/visual-dna").packWithDna(pack, book),
        minorHarm: isMinorHarm,
        maxCalls,
        publicRoot: path.join(ROOT, "public"),
        // Phase 4: a violent cinema book gets the implied-violence guard + tail (lib/build-10x-prompts.js)
        violence: book.engineProfile && book.engineProfile.violence,
        cinema: Number(book.cinema) || 0,
        // Phase 6C (#6): the Character / Place Bible lock (prompt-level continuity)
        bible,
      });
      if (built.warnings.length) built.warnings.forEach((w) => console.warn(`⚠ ${w}`));
      if (!built.skipped && built.scenes.length > 0) {
        const prev = readJSON(promptsPath);
        if (!prev || prev.generatedBy === "storyboard-merge" || args["overwrite-prompts"]) {
          fs.writeFileSync(promptsPath, JSON.stringify({ generatedBy: built.generatedBy, slug: built.slug, stylePack: built.stylePack, artLock: built.artLock, minorHarm: built.minorHarm, maxCalls: built.maxCalls, scenes: built.scenes }, null, 2) + "\n");
          console.log(`✓ books/${SLUG}/prompts.10x.json written (${built.scenes.length}/${built.maxCalls} Flux assets)`);
        }
        if (built.missingRefs.length) console.warn(`⚠ 10x missing assetRefs (${built.missingRefs.length}): ${built.missingRefs.slice(0, 5).join(", ")}`);
      }
    }
    // the next step is the STATE MACHINE's (2026-10-30: this line said make-book; for Antidote status says readcheck —
    // Trust Fall stopped here and asked)
    console.log(`\n✓ books/${SLUG}/art.json written`);
    console.log(require("./lib/next-step").nextStepLine(SLUG, "Merge"));
  } else {
    fs.writeFileSync(path.join(BOOK, "designs.json"), JSON.stringify(out, null, 2) + "\n");
    // Melies 3C: a Vox beat whose narration says why / compares / moves a number but is staged as a photograph or a sentence
    // comes back to the author as the same explains worklist the Antidote merge writes. Report only; never throws.
    try {
      const EA = require("./lib/explain-assets");
      const narOf = new Map((emitted.beats || []).map((b) => [b.i, b.narration || b.text || ""]));
      const voxBeats = out.map((d, idx) => ({ ...d, i: d.i != null ? d.i : idx, narration: d.narration || narOf.get(d.i != null ? d.i : idx) || "" }));
      const wl = EA.explainWorklist(voxBeats, { slug: SLUG });
      if ((wl.opportunities || []).length) {
        fs.mkdirSync(path.join(BOOK, "storyboard"), { recursive: true });
        fs.writeFileSync(path.join(BOOK, "storyboard", "explains-worklist.md"), EA.worklistMd(wl, SLUG) + "\n");
        fs.writeFileSync(path.join(BOOK, "storyboard", "explains-worklist.json"), JSON.stringify(wl, null, 2) + "\n");
        console.log(`⚠ ${wl.opportunities.length} Vox beat(s) narrate a cause / comparison / number but are staged as a photograph or a sentence (beats ${wl.opportunities.slice(0, 8).map((o) => o.beat).join(", ")}${wl.opportunities.length > 8 ? " …" : ""}) — books/${SLUG}/storyboard/explains-worklist.md (report only)`);
      }
    } catch (e) { console.warn(`⚠ explains worklist skipped: ${e.message}`); }
    console.log(`\n✓ books/${SLUG}/designs.json written`);
    console.log(require("./lib/next-step").nextStepLine(SLUG, "Merge"));
  }
}

if (CMD === "prep") prep(); else merge();
