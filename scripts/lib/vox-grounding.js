"use strict";
/**
 * vox-grounding.js - what a Vox data archetype may draw, and which paper a `document` beat is (Melies Step 3A).
 *
 * plan-vox.js runs on load, so the logic lives here where a test can reach it. The rule is the one the engine already had
 * (VISUAL_RELEVANCE_PLAN.md): a graphic whose numbers, links or places are not in THIS beat's narration is fabricated evidence
 * in a factual video, and no payload means no archetype. What changes in 3A: the AUTHOR can now supply the structure
 * (a beat's design carries flowNodes / networkNodes + networkLinks / trendPoints / chartData / compareLabels / mapRegion ...),
 * and a payload that passes the checks below is drawn; `network` was never selectable before (nothing could extract a
 * relation from a sentence), now it is - when an author states the relations.
 *
 *   groundedPayload(type, text, d, deps) -> the props to merge into the beat, or null (pick another archetype)
 *   authoredPayload(type, d, text)       -> the validated author fields only, or null
 *   docTypeOf(text, ctx, authored)       -> newspaper | declassified | parchment | telegram | lab | financial
 *   assignLayoutVariants(beats)          -> a deterministic, anti-run layoutVariant on consecutive imagefocus beats
 *   diagramProblems(d, narration)        -> report lines for an authored design's diagram payload (storyboard merge)
 */

const REGIONS = ["northAmerica", "europe", "asia", "middleEast", "world"];
const DOC_TYPES = ["newspaper", "declassified", "parchment", "telegram", "lab", "financial"];
const LAYOUT_VARIANTS = ["splitLeft", "splitRight", "fullBleed", "centered"];

const nonEmpty = (s) => typeof s === "string" && s.trim().length > 0;
const wordsOf = (s) => String(s || "").trim().split(/\s+/).filter(Boolean).length;
const labelOk = (n) => n && nonEmpty(n.label) && wordsOf(n.label) <= 6 && (n.sub == null || typeof n.sub === "string");
const num = (v) => typeof v === "number" && Number.isFinite(v);

/** the real numbers a beat actually says, in order */
function spokenNumbers(text) {
  return (String(text).match(/\b\d[\d,]*(?:\.\d+)?\b/g) || []).map((n) => parseFloat(n.replace(/,/g, ""))).filter((n) => Number.isFinite(n));
}
/** spoken numbers incl. spelled-out percentages ("45 percent") - a stated figure is a figure */
const spoken = (text) => new Set(spokenNumbers(text));
/** an authored value is grounded when the narration says it (a number the beat never states is invented) */
const grounded = (v, set) => set.has(v);

/** place -> the region GeoMap can legitimately highlight. Small and literal on purpose. */
const MAP_REGIONS = [
  [/\b(america|american|u\.?s\.?a?\b|united states|washington|new york|california|texas|chicago|canada|mexico)\b/i, "northAmerica"],
  [/\b(europe|european|england|english|britain|british|london|france|french|paris|germany|german|berlin|italy|rome|spain|russia|moscow|poland|greece|athens)\b/i, "europe"],
  [/\b(asia|asian|china|chinese|beijing|japan|japanese|tokyo|india|indian|korea|vietnam|thailand)\b/i, "asia"],
  [/\b(middle east|iran|iraq|persia|israel|jerusalem|egypt|cairo|syria|arabia|baghdad|turkey|istanbul)\b/i, "middleEast"],
];

const pt = (p) => Array.isArray(p) && p.length === 2 && p.every((v) => num(v) && v >= 0 && v <= 960 + 100);

/** the author's own structured fields for an archetype, validated; null when absent OR malformed (never repaired, never invented) */
function authoredPayload(type, d, text = "") {
  if (!d || typeof d !== "object") return null;
  const nums = spoken(text);
  if (type === "flow") {
    const n = d.flowNodes;
    if (!Array.isArray(n) || n.length < 2 || n.length > 5 || !n.every(labelOk)) return null;
    return { flowNodes: n.map((x) => ({ label: x.label.trim(), ...(nonEmpty(x.sub) ? { sub: x.sub.trim() } : {}) })) };
  }
  if (type === "network") {
    const n = d.networkNodes, l = d.networkLinks;
    if (!Array.isArray(n) || n.length < 2 || n.length > 5 || !n.every(labelOk)) return null;
    if (!Array.isArray(l) || l.length < 1 || l.length > 5) return null;
    // 1-based node indices that exist, two different nodes, a stated relation
    if (!l.every((k) => k && Number.isInteger(k.from) && Number.isInteger(k.to) && k.from >= 1 && k.to >= 1 && k.from <= n.length && k.to <= n.length && k.from !== k.to && nonEmpty(k.label))) return null;
    return {
      networkNodes: n.map((x) => ({ label: x.label.trim(), ...(nonEmpty(x.sub) ? { sub: x.sub.trim() } : {}) })),
      networkLinks: l.map((k) => ({ from: k.from, to: k.to, label: k.label.trim() })),
    };
  }
  if (type === "trendline") {
    const p = d.trendPoints;
    if (!Array.isArray(p) || p.length < 2 || p.length > 6) return null;
    if (!p.every((x) => x && num(x.value) && nonEmpty(x.label) && (x.year == null || nonEmpty(String(x.year))) && grounded(x.value, nums))) return null;
    return { trendPoints: p.map((x) => ({ label: String(x.label).trim(), ...(x.year != null ? { year: String(x.year) } : {}), value: x.value, ...(x.isHighlight === true ? { isHighlight: true } : {}) })) };
  }
  if (type === "dataviz" || type === "chart") {
    const cd = d.chartData;
    if (Array.isArray(cd) && cd.length >= 1 && cd.length <= 8 && cd.every((v) => num(v) && grounded(v, nums))) {
      const out = { chartData: cd.slice() };
      if (Array.isArray(d.chartLabels) && d.chartLabels.length === cd.length && d.chartLabels.every(nonEmpty)) out.chartLabels = d.chartLabels.map((s) => s.trim());
      if (nonEmpty(d.chartTitle)) out.chartTitle = d.chartTitle.trim();
      if (nonEmpty(d.chartSubtitle)) out.chartSubtitle = d.chartSubtitle.trim();
      return out;
    }
    // a two-sided comparison for the balance scale: two labels, no numbers needed
    if (type === "dataviz" && Array.isArray(d.compareLabels) && d.compareLabels.length === 2 && d.compareLabels.every(nonEmpty)) return { compareLabels: d.compareLabels.map((s) => s.trim()) };
    return null;
  }
  if (type === "map") {
    if (!REGIONS.includes(d.mapRegion)) return null;
    const out = { mapRegion: d.mapRegion };
    if (d.mapRoute != null) {
      const r = d.mapRoute;
      if (!r || !pt(r.from) || !pt(r.to)) return null; // a half-stated journey is not drawn
      out.mapRoute = { from: r.from.slice(), to: r.to.slice(), ...(nonEmpty(r.label) ? { label: r.label.trim() } : {}) };
    }
    if (d.mapPin != null) { if (!pt(d.mapPin)) return null; out.mapPin = d.mapPin.slice(); }
    return out;
  }
  return null;
}

/**
 * deps = { listItems, cleanItems, placeName } (plan-vox's text helpers). The AUTHOR's fields win; the regex extraction below is
 * the fallback for a design that supplies none (every beat of an older plan).
 */
function groundedPayload(type, text, d, deps = {}) {
  const author = authoredPayload(type, d, text);
  if (author) return author;
  const nums = spokenNumbers(text);
  if (type === "dataviz") {
    const pcts = [...String(text).matchAll(/\b(\d{1,3}(?:\.\d+)?)\s?(?:%|percent)\b/gi)];
    if (!pcts.length) return null;
    return { chartData: pcts.slice(0, 3).map((m) => parseFloat(m[1])), chartLabels: pcts.slice(0, 3).map((m) => `${m[1]}%`) };
  }
  if (type === "trendline") {
    const years = String(text).match(/\b(19\d\d|20\d\d)\b/g) || [];
    const vals = nums.filter((n) => !(n >= 1900 && n <= 2099));
    if (vals.length < 2) return null;
    return { trendPoints: vals.slice(0, 5).map((v, i) => ({ label: years[i] || String(v), year: years[i], value: v, ...(i === Math.min(vals.length, 5) - 1 ? { isHighlight: true } : {}) })) };
  }
  if (type === "chart") {
    const vals = nums.filter((n) => !(n >= 1900 && n <= 2099));
    return vals.length >= 2 ? { chartData: vals.slice(0, 8) } : null;
  }
  if (type === "flow") {
    const stops = deps.cleanItems && deps.listItems ? deps.cleanItems(deps.listItems(text) || []) : [];
    return stops.length >= 2 ? { flowNodes: stops.slice(0, 4).map((s) => ({ label: s })) } : null;
  }
  if (type === "network") return null; // a relation is never guessed from a sentence: only an author's networkNodes / networkLinks draw
  if (type === "map") {
    const p = deps.placeName ? deps.placeName(text) : null;
    if (!p) return null;
    const hit = MAP_REGIONS.find(([re]) => re.test(text));
    return hit ? { mapRegion: hit[1] } : {};
  }
  return null;
}

// ── which paper ───────────────────────────────────────────────────────────────────────────────────────────────────────
const SPY_CONTEXT = /\b(espionage|spy|spies|intelligence|cia|kgb|mi5|mi6|fbi|secret service|agency|government|ministry|state department|surveillance|cold war|undercover|agent)\b/i;
const SECRET_WORDS = /\b(classified|declassified|top secret|dossier)\b/i;

/**
 * ctx = { genre, approxYear, era, context }  (approxYear: the year the beat / book is about; era: the bible's world.era text;
 * context: extra text to test for an intelligence setting, e.g. the book's genre + logline)
 * `authored` = the author's d.docType (wins when it is one of the six)
 */
function docTypeOf(text, ctx = {}, authored = null) {
  if (DOC_TYPES.includes(authored)) return authored;
  const t = String(text || "");
  const year = Number.isFinite(ctx.approxYear) ? ctx.approxYear : eraYear(ctx.era);
  const genre = String(ctx.genre || "").toLowerCase();
  const spyish = SPY_CONTEXT.test(`${t} ${ctx.context || ""}`) || ["thriller", "mystery", "spy", "espionage", "crime"].includes(genre);
  // "declassified" (a TOP SECRET dossier): only when the narration says the word, the book is from the era of such
  // paper (1940+), and the setting is intelligence / government - never from "a case file" in a 1956 novel
  if (SECRET_WORDS.test(t) && (year == null || year >= 1940) && spyish) return "declassified";
  if (year != null && year < 1850 && /\b(letter|wrote|wrote to|manuscript|scroll|inscription|gospel|decree|charter|text|record)\b/i.test(t)) return "parchment";
  if (/\b(manuscript|scroll|ancient text|the gospel|parchment|inscription)\b/i.test(t)) return "parchment";
  if (/\b(newspaper|headline|the press|front page)\b/i.test(t)) return "newspaper";
  if (/\b(telegram|wrote to|a letter|his letter|her letter|diary|journal entry)\b/i.test(t)) return "telegram";
  if (/\b(study|experiment|laboratory|researchers?|clinical|trial)\b/i.test(t) || ["science", "psychology", "health", "medicine", "technology"].includes(genre)) return "lab";
  if (/\b(ledger|balance sheet|the accounts|invoice|financial record)\b/i.test(t) || ["business", "economics", "finance", "money"].includes(genre)) return "financial";
  if (year != null && year < 1850) return "parchment";
  return "newspaper"; // literary / historical default - never a TOP SECRET dossier
}
/** the year an era phrase names ("1930s Oklahoma" -> 1930, "nineteenth century" -> 1850, "medieval" -> 1300) */
function eraYear(era) {
  const s = String(era || "").toLowerCase();
  const m = s.match(/\b(1[0-9]\d\d|20\d\d)s?\b/);
  if (m) return parseInt(m[1], 10);
  if (/medieval|middle ages|ancient|antiquity|renaissance|classical/.test(s)) return 1300;
  if (/eighteenth|18th/.test(s)) return 1750;
  if (/nineteenth|19th|victorian/.test(s)) return 1850;
  if (/twentieth|20th/.test(s)) return 1950;
  return null;
}

// ── anti-run layout variants ──────────────────────────────────────────────────────────────────────────────────────────
function hash01(str) {
  let h = 2166136261;
  for (let i = 0; i < String(str).length; i++) { h ^= String(str).charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0) / 4294967295;
}
/**
 * Consecutive imagefocus beats never repeat the layout of the previous imagefocus beat. A card plate prefers fullBleed (the
 * photograph IS the frame); a cutout alternates splitLeft / splitRight / centered. An authored props.layoutVariant is kept
 * and becomes the "previous" the next beat must differ from. Mutates beats[i].props.layoutVariant.
 */
function assignLayoutVariants(beats) {
  let prev = null, n = 0;
  for (const b of beats || []) {
    if (!b || b.type !== "imagefocus") { prev = null; continue; }
    const props = b.props || (b.props = {});
    if (LAYOUT_VARIANTS.includes(props.layoutVariant)) { prev = props.layoutVariant; n++; continue; }
    const img = (b.images || [])[0];
    const cutout = img && img.style === "cutout";
    const prefer = cutout ? ["splitRight", "splitLeft", "centered"] : ["fullBleed", "centered", "splitLeft", "splitRight"];
    // rotate the preference list by a hash of the beat so a long run of cutouts cycles through all three
    const k = Math.floor(hash01(b.id || String(n)) * prefer.length);
    const order = prefer.map((_, i) => prefer[(i + k) % prefer.length]);
    // card plates: fullBleed first unless it just ran
    const pick = (cutout ? order : [prefer[0], ...order.filter((v) => v !== prefer[0])]).find((v) => v !== prev) || order.find((v) => v !== prev);
    props.layoutVariant = pick;
    prev = pick; n++;
  }
  return beats;
}

// ── merge-time validation (report lines) ─────────────────────────────────────────────────────────────────────────────
/** problems of an authored design's diagram fields (storyboard merge): [] when the type draws nothing structured or all is well */
function diagramProblems(d, narration = "") {
  const out = [];
  if (!d || typeof d !== "object") return out;
  const t = d.type;
  const has = { flow: d.flowNodes, network: d.networkNodes || d.networkLinks, trendline: d.trendPoints, dataviz: d.chartData || d.compareLabels, chart: d.chartData, map: d.mapRegion || d.mapRoute || d.mapPin };
  if (!["flow", "network", "trendline", "dataviz", "chart", "map"].includes(t)) {
    for (const [k, v] of Object.entries(has)) if (v != null) out.push(`${k} fields on a "${t}" beat are never drawn — set type "${k}"`);
    return out;
  }
  if (has[t] == null) { if (t === "network") out.push("network: networkNodes (2-5 {label, sub?}) and networkLinks (1-5 {from, to, label}, 1-based) are required - a relation is never guessed"); return out; }
  if (!authoredPayload(t, d, narration)) {
    out.push(`${t}: the authored ${t} fields are malformed or not grounded in this beat's narration — ${{
      flow: "flowNodes: 2-5 {label (<= 6 words), sub?}",
      network: "networkNodes 2-5 {label, sub?} + networkLinks 1-5 {from, to, label} with 1-based indices of two different nodes",
      trendline: "trendPoints 2-6 {label, year?, value, isHighlight?} - every value must be a number the narration SAYS",
      dataviz: "chartData 1-8 numbers the narration says (+ chartLabels, same length) OR compareLabels [a, b]",
      chart: "chartData 1-8 numbers the narration says (+ chartLabels, same length)",
      map: 'mapRegion ("northAmerica|europe|asia|middleEast|world"), mapRoute {from:[x,y], to:[x,y], label?} both ends or none, mapPin [x,y]',
    }[t]}`);
  }
  return out;
}

module.exports = { REGIONS, DOC_TYPES, LAYOUT_VARIANTS, MAP_REGIONS, spokenNumbers, authoredPayload, groundedPayload, docTypeOf, eraYear, assignLayoutVariants, diagramProblems };
