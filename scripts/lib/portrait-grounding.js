/**
 * portrait-grounding.js — does each announced part of a recording talk about the person the prompt named for it?
 * (2026-12-05, North Woods: part 7 was announced "Lillian S." but told the nurse Ana's story — Lillian's real
 * chapters, her son Robert and the convict Harlan Kane, were never told. NotebookLM mixed two women; nothing between
 * the prompt and the storyboard noticed, so the film would have drawn the wrong woman under Lillian's name.)
 *
 * Two pure checks, text only (seconds, no model, no network):
 *   groundParts({ cues, form, parts, brief })  after the recording: for every announced part (the hosts say "Portrait seven")
 *       its span is scored against every person of the source brief; a span that fits someone else is WEAK → REVIEW.
 *   orphanPeople(brief, partLines)       before the recording (Step 0): a person of the source brief who carries a
 *       numbered scene (§5) but appears in no part line is a warning — the hosts will fold them into someone else.
 * ASR spells names its own way (Teal/Teale, Ozgood/Osgood, Failen/Phalen): names match fuzzily.
 * REVIEW is the operator's call (--accept), never an engine refusal; the verdict is bound to the VTT hash.
 */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { partStarts } = require("./narrative-form");

const TITLES = new Set(["the", "major", "mister", "mrs", "miss", "doctor", "professor", "sergeant", "reverend", "captain", "lady", "lord", "sir", "dr", "mr", "ms", "old", "young", "her", "his", "a", "an"]);
const STOP = new Set(["whom", "history", "calls", "with", "from", "that", "this", "their", "them", "have", "been", "were", "what", "which", "about", "person", "people", "woman", "child", "first", "last", "later", "other"]);

/** ASR-tolerant spelling: lowercase letters only, ph→f, z→s, double letters and a trailing e dropped. */
function norm(w) {
  return String(w || "").toLowerCase().replace(/[^a-z]/g, "").replace(/ph/g, "f").replace(/z/g, "s").replace(/(.)\1+/g, "$1").replace(/e$/, "");
}
function lev(a, b) {
  const m = a.length, n = b.length; if (!m) return n; if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) { const cur = [i]; for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = cur; }
  return prev[n];
}
/** Does the heard word w spell the name token t? Exact, a shared 4-letter stem, or one edit (two for long names). */
function sameName(w, t) {
  const a = norm(w), b = norm(t);
  if (!a || !b) return false;
  if (a === b) return true;
  if (Math.min(a.length, b.length) >= 4 && (a.startsWith(b.slice(0, 4)) && b.startsWith(a.slice(0, 4)))) return true;
  if (Math.min(a.length, b.length) < 4) return false;
  return lev(a, b) <= (Math.max(a.length, b.length) >= 7 ? 2 : 1);
}

/** The ways the prompt names a part's person: capitalised names and role nouns of the title's first segment. */
function subjectTokens(title) {
  const seg = String(title || "").split(/[,;—–]|\s-\s|:\s/)[0].replace(/\./g, " ");
  const names = [], roles = [];
  for (const w of seg.split(/\s+/).filter(Boolean)) {
    const bare = w.replace(/['’]s$/i, "").replace(/[^A-Za-z'’]/g, "");
    if (bare.length < 3 || TITLES.has(bare.toLowerCase())) continue;
    if (/^[A-Z]/.test(bare)) names.push(bare);
    else if (bare.length >= 5 && !STOP.has(bare.toLowerCase())) roles.push(bare.toLowerCase());
  }
  // "The captive mother's mistress" has no proper name: its role words are all there is to hear
  return { names, roles };
}

/** How often a span says the person (any name token, or — when the title has no name — its role words). */
function mentions(spanWords, sub) {
  const keys = sub.names.length ? sub.names : sub.roles;
  let n = 0;
  for (const w of spanWords) if (keys.some((k) => sameName(w, k))) n++;
  return n;
}

const words = (s) => String(s || "").split(/\s+/).map((w) => w.replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, "")).filter(Boolean);

const FILLER = new Set("about after again against because before between during through while there their which would could other first later under where whom with from that this have been were what into over also than then them they when your himself herself".split(" "));
const contentWords = (s) => (String(s || "").toLowerCase().match(/[a-z]{5,}/g) || []).filter((w) => !FILLER.has(w)).map(norm);

/**
 * profiles(brief) → [{ name, tokens, words:Set }]: for each person of the brief's §4, the content words of every brief line
 * that names them (structure, people, scenes, objects, hardest moments) — what the book says THIS person does and has.
 */
function profiles(brief) {
  const lines = String(brief || "").split(String.fromCharCode(10));
  return briefPeople(brief).map((p) => {
    const words = new Set(), own = new Set(p.tokens.map(norm));
    for (const l of lines) { const low = l.toLowerCase(); if (p.tokens.some((t) => t.length >= 4 && low.includes(t.toLowerCase()))) contentWords(l).forEach((w) => { if (!own.has(w)) words.add(w); }); }
    return { name: p.name, tokens: p.tokens, words };
  });
}

/**
 * groundParts({ cues:[text], form, parts:[title], brief }) →
 *   { status:"OK"|"REVIEW"|"n/a", parts:[{ n, title, person, rank, ratio, mentions, weak }], weak:[n], reason }
 * The span of every announced part is scored against EVERY person of the source brief: a content word counts for the
 * people whose brief lines carry it, weighted 1 / (people carrying it), so words everyone shares ("orchard") count little.
 * A part is WEAK when its titled person ranks 6th or lower AND scores a quarter or less of the best person: the span
 * tells someone else's story (Lillian S.: rank 9 of 15, 0.21; the nurse Ana's scenes won). Names alone cannot decide
 * this — NotebookLM says "he" and "she" after the announcement (measured on North Woods: 8 of 11 parts name their person
 * at most once and 6 of those were right). Without a source brief there is nothing to compare: n/a.
 */
function groundParts({ cues = [], form, parts = [], brief = null, minPeople = 6 } = {}) {
  const texts = cues.map((c) => (typeof c === "string" ? c : c && c.text) || "");
  const starts = form ? partStarts(form, texts) : [];
  if (!parts.length) return { status: "n/a", parts: [], weak: [], reason: "book.json form.parts is empty (the prompt names no parts)" };
  if (starts.length < 3) return { status: "n/a", parts: [], weak: [], reason: `only ${starts.length} part(s) announced in rising order — nothing to compare` };
  const profs = profiles(brief);
  if (profs.length < minPeople) return { status: "n/a", parts: [], weak: [], reason: brief ? `the source brief names ${profs.length} people (< ${minPeople}) — too few to tell whose story a span is` : "no source brief (books/<slug>/source-brief.md): nothing to compare the parts with" };
  const df = {}; for (const p of profs) for (const w of p.words) df[w] = (df[w] || 0) + 1;
  const out = [];
  starts.forEach((s, i) => {
    const e = i + 1 < starts.length ? starts[i + 1] : texts.length, title = parts[i];
    if (!title) return;
    const span = words(texts.slice(s, e).join(" ")).slice(14);
    const sub = subjectTokens(title).names;
    const hit = (p) => sub.filter((x) => p.tokens.some((t) => sameName(x, t))).length;
    const who = sub.length ? profs.map((p) => [p, hit(p)]).filter((x) => x[1] > 0).sort((x, y) => y[1] - x[1] || x[0].tokens.length - y[0].tokens.length)[0]?.[0] || null : null;
    if (!who) { out.push({ n: i + 1, title, person: null, weak: false, note: "no proper name in the title (or not in the brief's people) — not compared" }); return; }
    const heard = new Set(contentWords(span.join(" ")));
    const scored = profs.map((p) => ({ name: p.name, v: [...heard].filter((w) => p.words.has(w)).reduce((a, w) => a + 1 / (df[w] * df[w]), 0) })).sort((x, y) => y.v - x.v);
    const rank = scored.findIndex((x) => x.name === who.name) + 1, mine = scored[rank - 1].v, best = scored[0];
    const ratio = best.v ? mine / best.v : 1;
    out.push({ n: i + 1, title, person: who.name, rank, of: profs.length, ratio: Math.round(ratio * 100) / 100, mentions: mentions(span, subjectTokens(title)), bestFit: best.name, weak: rank >= 6 && ratio <= 0.25 });
  });
  const weak = out.filter((p) => p.weak).map((p) => p.n);
  return { status: weak.length ? "REVIEW" : "OK", parts: out, weak, reason: weak.length ? `part(s) ${weak.join(", ")}: the span fits another person of the book far better than the one the prompt named` : "every compared part fits its person" };
}

/** The people of the brief's §4 as {name, tokens}. Reads the verbatim NotebookLM form "* **Name:**" and "- Name:". */
function briefPeople(brief) {
  const t = String(brief || "").replace(/\r/g, "");
  const m = /(?:^|\n)\**\s*4\.\s*PEOPLE[^\n]*\n([\s\S]*?)(?=\n\**\s*5\.\s*SCENES)/i.exec(t);
  if (!m) return [];
  const out = [];
  for (const line of m[1].split("\n")) {
    const lm = /^\s*[-*•]\s*\**\s*([^:*\n]+?)\s*\**\s*:/.exec(line);
    if (!lm) continue;
    const name = lm[1].replace(/\([^)]*\)/g, "").replace(/["“”]/g, "").trim();
    if (!name || /\b(not in the source|first lovers|writer|mistress)\b/i.test(name)) continue;
    const tokens = subjectTokens(name).names;
    if (tokens.length) out.push({ name, tokens });
  }
  return out;
}

/** The brief's §5 scene lines. */
function briefScenes(brief) {
  const t = String(brief || "").replace(/\r/g, "");
  const m = /(?:^|\n)\**\s*5\.\s*SCENES[^\n]*\n([\s\S]*?)(?=\n\**\s*6\.\s*NUMBERS)/i.exec(t);
  return m ? m[1].split("\n").filter((l) => /^\s*(?:\d+\.|[-*•])\s*\S/.test(l)) : [];
}

/**
 * orphanPeople(brief, partLines) → [{ name, scenes }]: people of §4 named in a §5 scene and in no part line.
 * partLines = the prompt's numbered part titles/lines. Several parts naming one person's household still count as named.
 */
function orphanPeople(brief, partLines = []) {
  const people = briefPeople(brief), scenes = briefScenes(brief), partWords = words((partLines || []).join(" "));
  const out = [];
  for (const p of people) {
    const named = (txt) => { const ws = words(txt); return p.tokens.some((t) => t.length >= 4 && ws.some((w) => sameName(w, t))); };
    const inScenes = scenes.filter(named).length;
    if (inScenes && !p.tokens.some((t) => t.length >= 4 && partWords.some((w) => sameName(w, t)))) out.push({ name: p.name, scenes: inScenes });
  }
  return out;
}

/** People of the brief the recording never names anywhere (report only — a 30-minute film cannot name everyone). */
function neverNamed(brief, cues = []) {
  const ws = words(cues.map((c) => (typeof c === "string" ? c : c && c.text) || "").join(" "));
  return briefPeople(brief).filter((p) => !p.tokens.some((t) => t.length >= 4 && ws.some((w) => sameName(w, t)))).map((p) => p.name);
}

// ---- the record (bound to the VTT, like transcript-sameness) ---------------------------------------------------------
const recordPath = (root, slug) => path.join(root, "books", slug, "portrait-grounding.json");
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
function inputHash(root, slug) {
  for (const f of [`${slug}.vtt`, `${slug}.clean.vtt`]) { const p = path.join(root, "public", "captions", f); if (fs.existsSync(p)) return { sha256: sha(fs.readFileSync(p)), source: `public/captions/${f}` }; }
  return null;
}
function readRecord(root, slug) { try { return JSON.parse(fs.readFileSync(recordPath(root, slug), "utf8")); } catch { return null; } }
function writeRecord(root, slug, rec) { fs.mkdirSync(path.dirname(recordPath(root, slug)), { recursive: true }); fs.writeFileSync(recordPath(root, slug), JSON.stringify(rec, null, 2) + "\n"); return rec; }

module.exports = { profiles, norm, sameName, subjectTokens, mentions, groundParts, briefPeople, briefScenes, orphanPeople, neverNamed, recordPath, inputHash, readRecord, writeRecord };
