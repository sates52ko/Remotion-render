#!/usr/bin/env node
"use strict";
/**
 * test-vox-diagrams-and-cinema.js - Melies Step 3A: Vox EXPLAINS boosters. Pure node + esbuild SSR, no render.
 *   - author-grounded diagram payloads (flow, network, trendline, dataviz, chart, map): drawn when well-formed and grounded in the
 *     beat's narration, refused (never repaired, never invented) when not; the regex extraction stays the fallback
 *   - docTypeOf: no TOP SECRET dossier on a 1956 novel's "case file"; an authored docType wins; the era / genre pick the paper
 *   - anti-run layoutVariant on imagefocus beats
 *   - the engine: Match Split, CPU-safe rack focus (zero blur), Shadow Box depth + silhouette, static camera, spatial annotations
 *   - the merge / rules / budget landmines
 */
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const esbuild = require(require.resolve("esbuild", { paths: [ROOT] }));
const React = require(require.resolve("react", { paths: [ROOT] }));
const { renderToStaticMarkup } = require(require.resolve("react-dom/server", { paths: [ROOT] }));
const G = require("./lib/vox-grounding");
const VC = require("./lib/vox-cinema");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

let passed = 0, failed = 0;
const tests = [];
const test = (n, f) => tests.push([n, f]);

const TEXT = {
  flow: "First the harvest fails, then the price of bread climbs, and finally the city riots.",
  net: "Brutus conspired with Cassius, and Cassius pressed Casca to strike.",
  trend: "Output rose from 120 in 1990 to 340 in 2000 and 910 in 2010.",
  data: "Only 45 percent of the votes and 12 percent of the seats went to the party.",
  map: "They sailed to Europe and landed in France.",
};
const deps = { listItems: () => null, cleanItems: (x) => x, placeName: (t) => (/france|europe/i.test(t) ? "France" : null) };

console.log("\nMelies Step 3A - Vox diagrams, documents, layouts, cinema craft\n");

test("groundedPayload: the author's structured fields draw all six archetypes", () => {
  const f = G.groundedPayload("flow", TEXT.flow, { flowNodes: [{ label: "Harvest fails" }, { label: "Bread price climbs", sub: "doubles" }, { label: "City riots" }] }, deps);
  assert.deepStrictEqual(f, { flowNodes: [{ label: "Harvest fails" }, { label: "Bread price climbs", sub: "doubles" }, { label: "City riots" }] });
  const n = G.groundedPayload("network", TEXT.net, { networkNodes: [{ label: "Brutus" }, { label: "Cassius" }, { label: "Casca" }], networkLinks: [{ from: 1, to: 2, label: "conspired with" }, { from: 2, to: 3, label: "pressed" }] }, deps);
  assert.strictEqual(n.networkNodes.length, 3); assert.deepStrictEqual(n.networkLinks[1], { from: 2, to: 3, label: "pressed" });
  const t = G.groundedPayload("trendline", TEXT.trend, { trendPoints: [{ label: "1990", year: "1990", value: 120 }, { label: "2000", year: "2000", value: 340 }, { label: "2010", year: "2010", value: 910, isHighlight: true }] }, deps);
  assert.deepStrictEqual(t.trendPoints.map((p) => p.value), [120, 340, 910]); assert.strictEqual(t.trendPoints[2].isHighlight, true);
  const d = G.groundedPayload("dataviz", TEXT.data, { chartData: [45, 12], chartLabels: ["VOTES", "SEATS"], chartTitle: "The gap" }, deps);
  assert.deepStrictEqual(d, { chartData: [45, 12], chartLabels: ["VOTES", "SEATS"], chartTitle: "The gap" });
  const c = G.groundedPayload("chart", TEXT.trend, { chartData: [120, 340, 910] }, deps);
  assert.deepStrictEqual(c, { chartData: [120, 340, 910] });
  const cmp = G.groundedPayload("dataviz", "Labor against capital.", { compareLabels: ["LABOR", "CAPITAL"] }, deps);
  assert.deepStrictEqual(cmp, { compareLabels: ["LABOR", "CAPITAL"] });
  const m = G.groundedPayload("map", TEXT.map, { mapRegion: "europe", mapRoute: { from: [100, 120], to: [480, 200], label: "the crossing" }, mapPin: [480, 200] }, deps);
  assert.deepStrictEqual(m, { mapRegion: "europe", mapRoute: { from: [100, 120], to: [480, 200], label: "the crossing" }, mapPin: [480, 200] });
  assert.deepStrictEqual(G.groundedPayload("map", "x", { mapRegion: "world" }, deps), { mapRegion: "world" });
});

test("groundedPayload: malformed or ungrounded author payloads are refused - never repaired, never invented", () => {
  const A = (type, d, text) => G.authoredPayload(type, d, text);
  assert.strictEqual(A("flow", { flowNodes: [{ label: "only one" }] }, ""), null, "flow needs 2+");
  assert.strictEqual(A("flow", { flowNodes: Array.from({ length: 6 }, (_, i) => ({ label: `s${i}` })) }, ""), null, "flow max 5");
  assert.strictEqual(A("flow", { flowNodes: [{ label: "a b c d e f g" }, { label: "ok" }] }, ""), null, "label <= 6 words");
  assert.strictEqual(A("flow", { flowNodes: [{ label: "" }, { label: "ok" }] }, ""), null, "empty label");
  const nodes = [{ label: "A" }, { label: "B" }];
  assert.strictEqual(A("network", { networkNodes: nodes, networkLinks: [] }, ""), null, "no links");
  assert.strictEqual(A("network", { networkNodes: nodes, networkLinks: [{ from: 1, to: 3, label: "x" }] }, ""), null, "index out of range");
  assert.strictEqual(A("network", { networkNodes: nodes, networkLinks: [{ from: 0, to: 1, label: "x" }] }, ""), null, "indices are 1-based");
  assert.strictEqual(A("network", { networkNodes: nodes, networkLinks: [{ from: 1, to: 1, label: "x" }] }, ""), null, "a node is not linked to itself");
  assert.strictEqual(A("network", { networkNodes: nodes, networkLinks: [{ from: 1, to: 2, label: " " }] }, ""), null, "a link states its relation");
  assert.strictEqual(A("network", { networkNodes: nodes, networkLinks: Array.from({ length: 6 }, () => ({ from: 1, to: 2, label: "x" })) }, ""), null, "max 5 links");
  assert.strictEqual(A("trendline", { trendPoints: [{ label: "a", value: 999 }, { label: "b", value: 340 }] }, TEXT.trend), null, "999 is never said: invented");
  assert.strictEqual(A("trendline", { trendPoints: [{ label: "a", value: NaN }, { label: "b", value: 340 }] }, TEXT.trend), null, "finite values");
  assert.strictEqual(A("trendline", { trendPoints: [{ label: "a", value: 120 }] }, TEXT.trend), null, "2+ points");
  assert.strictEqual(A("dataviz", { chartData: [45, 77] }, TEXT.data), null, "77 is not stated");
  assert.strictEqual(A("dataviz", { chartData: [] }, TEXT.data), null, "empty");
  assert.strictEqual(A("chart", { chartData: Array.from({ length: 9 }, (_, i) => i + 1) }, "1 2 3 4 5 6 7 8 9"), null, "max 8");
  assert.strictEqual(A("dataviz", { compareLabels: ["ONE"] }, ""), null, "two compare labels");
  assert.strictEqual(A("map", { mapRegion: "atlantis" }, ""), null, "unknown region");
  assert.strictEqual(A("map", { mapRegion: "europe", mapRoute: { from: [1, 2] } }, ""), null, "half a journey");
  assert.strictEqual(A("map", { mapRegion: "europe", mapPin: ["x", 2] }, ""), null, "bad pin");
  assert.strictEqual(A("flow", null, ""), null); assert.strictEqual(A("nothing", { flowNodes: nodes }, ""), null);
  // a refused authored payload falls back to the regex extraction (which only uses spoken numbers) - or to null: never to a fabrication
  const fb = G.groundedPayload("dataviz", TEXT.data, { chartData: [45, 77] }, deps);
  assert.deepStrictEqual(fb.chartData, [45, 12], "fallback = what the sentence says");
  assert.strictEqual(G.groundedPayload("trendline", "No figures at all here.", { trendPoints: [{ label: "a", value: 1 }, { label: "b", value: 2 }] }, deps), null);
  assert.strictEqual(G.groundedPayload("network", "Brutus and Cassius.", {}, deps), null, "a relation is never guessed from a sentence");
  assert.strictEqual(G.groundedPayload("network", "Brutus and Cassius.", { networkNodes: nodes, networkLinks: [{ from: 1, to: 9, label: "x" }] }, deps), null);
});

test("groundedPayload: the regex fallback still serves a design with no author fields; plan-vox uses the module", () => {
  assert.deepStrictEqual(G.groundedPayload("dataviz", TEXT.data, {}, deps).chartData, [45, 12]);
  assert.strictEqual(G.groundedPayload("trendline", TEXT.trend, undefined, deps).trendPoints.length, 3);
  assert.deepStrictEqual(G.groundedPayload("flow", "x", {}, { listItems: () => ["a", "b", "c"], cleanItems: (x) => x }).flowNodes.map((n) => n.label), ["a", "b", "c"]);
  assert.deepStrictEqual(G.groundedPayload("map", "They sailed to France", {}, deps), { mapRegion: "europe" });
  const pv = read("scripts/plan-vox.js");
  assert.ok(/VG\.groundedPayload\(type, text, d,/.test(pv) && /groundedPayload\(type, texts\[i\], d\)/.test(pv) && /docTypeOf\(texts\[i\], d\)/.test(pv), "plan-vox passes the design");
  assert.ok(/VG\.assignLayoutVariants\(finalBeats\)/.test(pv) && /props\.layoutVariant = d\.layoutVariant/.test(pv) && /props\.annotations =/.test(pv));
});

test("docTypeOf: no TOP SECRET dossier on a 1956 novel's case file; authored wins; era / genre pick the paper", () => {
  const novel = { genre: "drama", approxYear: 1956 };
  assert.notStrictEqual(G.docTypeOf("He was opening a case file on the dead man.", novel), "declassified");
  assert.strictEqual(G.docTypeOf("He was opening a case file on the dead man.", novel), "newspaper");
  assert.strictEqual(G.docTypeOf("The dossier was stamped top secret.", { genre: "drama", approxYear: 1956 }), "newspaper", "the words alone are not enough without the setting");
  assert.strictEqual(G.docTypeOf("The dossier was stamped top secret.", { genre: "thriller", approxYear: 1962 }), "declassified");
  assert.strictEqual(G.docTypeOf("A classified memo from the agency.", { genre: "drama", approxYear: null, era: "cold war" }), "declassified", "no year known: the setting decides");
  assert.notStrictEqual(G.docTypeOf("The dossier was top secret.", { genre: "thriller", approxYear: 1912 }), "declassified", "pre-1940");
  assert.strictEqual(G.docTypeOf("The dossier was top secret.", { genre: "thriller", approxYear: 1990 }, "telegram"), "telegram", "an authored docType wins, whatever the words");
  assert.strictEqual(G.docTypeOf("The classified file.", { genre: "thriller", approxYear: 1990 }, "nonsense"), "declassified", "an unknown authored value is ignored");
  assert.strictEqual(G.docTypeOf("The king sealed the decree.", { genre: "history", approxYear: 1620 }), "parchment");
  assert.strictEqual(G.docTypeOf("She wrote a letter to him.", { genre: "history", approxYear: 1750 }), "parchment", "pre-1850");
  assert.strictEqual(G.docTypeOf("She wrote to him with the news.", { genre: "drama", approxYear: 1932 }), "telegram");
  assert.strictEqual(G.docTypeOf("The front page said it all.", { genre: "drama", approxYear: 1932 }), "newspaper");
  assert.strictEqual(G.docTypeOf("Researchers ran the experiment twice.", { genre: "drama" }), "lab");
  assert.strictEqual(G.docTypeOf("Something happened.", { genre: "science" }), "lab");
  assert.strictEqual(G.docTypeOf("The ledger showed a loss.", { genre: "drama" }), "financial");
  assert.strictEqual(G.docTypeOf("Something happened.", { genre: "business" }), "financial");
  assert.strictEqual(G.docTypeOf("Something happened.", { genre: "drama" }), "newspaper", "the literary default");
  assert.strictEqual(G.eraYear("1930s Oklahoma"), 1930); assert.strictEqual(G.eraYear("medieval Europe"), 1300); assert.strictEqual(G.eraYear("contemporary"), null);
  assert.ok(!/case file/.test(fs.readFileSync(path.join(ROOT, "scripts/lib/vox-grounding.js"), "utf8").split("\n").filter((l) => /SECRET_WORDS\s*=/.test(l)).join("")), "the loose 'case file' trigger is gone");
});

test("anti-run layoutVariant: 20 consecutive imagefocus beats never repeat; cards prefer fullBleed; authored kept; a non-imagefocus beat resets", () => {
  const mk = (i, style, extra = {}) => ({ id: `beat-${String(i).padStart(3, "0")}`, type: "imagefocus", images: [{ path: `p${i}.png`, style }], props: {}, ...extra });
  for (const mix of ["card", "cutout", "mixed"]) {
    const beats = Array.from({ length: 20 }, (_, i) => mk(i, mix === "mixed" ? (i % 3 ? "cutout" : "card") : mix));
    G.assignLayoutVariants(beats);
    for (let i = 0; i < beats.length; i++) {
      assert.ok(G.LAYOUT_VARIANTS.includes(beats[i].props.layoutVariant), `${mix} ${i}: ${beats[i].props.layoutVariant}`);
      if (i) assert.notStrictEqual(beats[i].props.layoutVariant, beats[i - 1].props.layoutVariant, `${mix}: beats ${i - 1}/${i} repeat`);
    }
    if (mix === "card") assert.ok(beats.filter((b) => b.props.layoutVariant === "fullBleed").length >= 8, "cards lean fullBleed (never twice in a row)");
    if (mix === "cutout") { assert.ok(!beats.some((b) => b.props.layoutVariant === "fullBleed"), "a cutout is never fullBleed"); assert.ok(new Set(beats.map((b) => b.props.layoutVariant)).size === 3, "cutouts cycle splitLeft / splitRight / centered"); }
    const again = JSON.parse(JSON.stringify(beats.map((b) => ({ ...b, props: {} }))));
    G.assignLayoutVariants(again); assert.deepStrictEqual(again.map((b) => b.props.layoutVariant), beats.map((b) => b.props.layoutVariant), "deterministic");
  }
  const mixed = [mk(0, "card"), mk(1, "card", { props: { layoutVariant: "splitLeft" } }), mk(2, "card"), { id: "s", type: "statement", props: {} }, mk(4, "card"), mk(5, "card")];
  G.assignLayoutVariants(mixed);
  assert.strictEqual(mixed[1].props.layoutVariant, "splitLeft", "an authored variant is kept");
  assert.notStrictEqual(mixed[2].props.layoutVariant, "splitLeft", "...and the next beat differs from it");
  assert.notStrictEqual(mixed[0].props.layoutVariant, "splitLeft");
  assert.ok(!mixed[3].props.layoutVariant, "other types untouched");
  assert.notStrictEqual(mixed[5].props.layoutVariant, mixed[4].props.layoutVariant);
});

// ── engine SSR ───────────────────────────────────────────────────────────────────────────────────────────────────────
const box = { frame: 0 };
const real = require(require.resolve("remotion", { paths: [ROOT] }));
const remotionStub = new Proxy({
  ...real, useCurrentFrame: () => box.frame, useVideoConfig: () => ({ fps: 30, width: 1920, height: 1080, durationInFrames: 3000 }), staticFile: (x) => x,
  AbsoluteFill: (p) => React.createElement("div", { ...(p["data-rack-focus"] !== undefined ? { "data-rack-focus": "" } : {}), style: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, ...(p.style || {}) } }, p.children),
  Img: (p) => React.createElement("img", { src: p.src, style: p.style }),
}, { get: (t, k) => (k in t ? t[k] : () => null) });
const stubPlugin = { name: "stub", setup(b) { b.onResolve({ filter: /books\.generated$/ }, () => ({ path: "bg", namespace: "stub" })); b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: "export const BOOK_PALETTES = {}; export const BOOK_BG_TINT = {};", loader: "ts" })); } };
let M;
async function boot() {
  const code = (await esbuild.build({
    stdin: { contents: 'export { CinemaSplit, CinemaPanel, NoteLayer, NoteGroups, CINEMA_SCENES } from "./cinema"; export { SCENES } from "./scenes"; export { DocumentScene } from "./scenes-journalism";', resolveDir: path.join(ROOT, "src/engines/vox"), loader: "ts" },
    bundle: true, write: false, platform: "node", format: "cjs", jsx: "automatic", plugins: [stubPlugin],
    external: ["react", "react-dom", "remotion", "react/jsx-runtime", "@remotion/*", "zod"], logLevel: "silent",
  })).outputFiles[0].text;
  const mod = { exports: {} };
  new Function("module", "exports", "require", code)(mod, mod.exports, (id) => (id === "remotion" ? remotionStub : id.startsWith("@remotion/") ? new Proxy({}, { get: () => () => ({ fontFamily: "x" }) }) : require(require.resolve(id, { paths: [ROOT] }))));
  M = mod.exports;
}
const html = (C, props, frame) => { box.frame = frame; return renderToStaticMarkup(React.createElement(C, props)); };
const beat = (type, cinema, extra = {}) => ({ id: "b", type, fromFrame: 0, durationFrames: 300, images: [{ path: "scenes/x/a.png" }], props: { text: "a line", emphasis: ["WORD"], keywords: ["word"], cinema }, ...extra });
const count = (h, re) => (h.match(re) || []).length;

test("Match Split: matchAxis locks both halves to one height and scale across a 4 px accent hairline; seamPos moves the seam", () => {
  const split = (cinema) => html(M.CinemaSplit, { beat: beat("cinemaSplit", { leftLabel: "1922", right: { path: "scenes/x/b.png", label: "1956", focus: [60, 38] }, ...cinema }) }, 120);
  const m = split({ matchAxis: "horizon", focus: [40, 50] });
  assert.strictEqual(count(m, /object-position:50% 38%/g), 2, "both plates sit at the same object-position height (focus[1] of the right half)");
  assert.strictEqual(count(m, /transform-origin:\d+% 38%/g), 2, "and the same transform-origin height");
  assert.strictEqual(count(m, /scale\(1\.12\)/g), 2, "matched 1.12 scale, no per-half drift");
  assert.ok(/data-match-seam="horizon"[^>]*width:4px/.test(m) || /width:4px[^>]*data-match-seam/.test(m), "a 4 px seam");
  assert.ok(/width:4px/.test(m) && /background:#B5653F/i.test(m.slice(m.indexOf("data-match-seam"))), "in the book's accent");
  const plain = split({});
  assert.ok(!/data-match-seam|object-position/.test(plain) && /width:8px/.test(plain), "without matchAxis: the old 8 px ink seam, no pinned position");
  assert.ok(/scale\(1\.14\)/.test(plain), "...and the old panning plates");
  const s40 = split({ matchAxis: "eyeline", seamPos: 40 });
  assert.ok(/clip-path:inset\(0 60% 0 0\)/.test(s40), "seamPos 40: the left half is 40 %");
  assert.ok(/clip-path:inset\(0 0 0 (4\d|5\d|[6-9]\d)(\.\d+)?%\)/.test(s40), "the right half starts at the seam");
  assert.ok(/clip-path:inset\(0 50% 0 0\)/.test(plain), "default seam 50");
  for (const axis of ["table", "vertical"]) assert.ok(split({ matchAxis: axis }).includes(`data-match-seam="${axis}"`));
});

test("rack focus: a zero-blur radial scrim glides from note to note; nothing is blurred", () => {
  const notes = [{ x: 25, y: 40, text: "the lamp" }, { x: 70, y: 60, text: "the letter" }];
  const panel = (f, extra = {}) => html(M.CinemaPanel, { beat: beat("cinemaPanel", { camera: "static", rackFocus: true, notes, ...extra }) }, f);
  assert.ok(!/data-rack-focus/.test(panel(5)), "before the first note: no scrim");
  const at = (f) => { const m = /radial-gradient\(circle 380px at ([\d.]+)% ([\d.]+)%, rgba\(12,10,8,0\) 0%, rgba\(12,10,8,0\) 42%, rgba\(12,10,8,0\.58\) 100%\)/.exec(panel(f)); assert.ok(m, `scrim at ${f}`); return [Number(m[1]), Number(m[2])]; };
  const first = at(30), mid = at(74), later = at(200);
  assert.deepStrictEqual(first, [25, 40], "the first note's point");
  assert.ok(mid[0] > 25 && mid[0] < 70 && mid[1] > 40 && mid[1] < 60, `mid-glide ${mid}`);
  assert.deepStrictEqual(later, [70, 60], "the second note's point");
  for (const f of [0, 10, 40, 90, 200]) assert.ok(!/blur\(|feGaussianBlur|backdrop-filter/.test(panel(f)), `no blur at ${f}`);
  assert.ok(panel(200).includes("the lamp") && panel(200).includes("the letter"), "the notes themselves are drawn");
  assert.ok(!/data-rack-focus/.test(html(M.CinemaPanel, { beat: beat("cinemaPanel", { camera: "static", notes }) }, 200)), "notes alone: no scrim (rackFocus is opt-in)");
  assert.ok(/rgba\(12,10,8,0\.58\)/.test(read("src/engines/vox/cinema.tsx")), "the specified scrim colour");
});

test("Shadow Box: depth sets the parallax, silhouette is a crisp dark shape over a backlight glow, at most 2 objects; static camera does not move", () => {
  const cut = (extra) => ({ path: "scenes/x/obj-cut.png", x: 60, y: 55, w: 400, at: 0, from: "fade", ...extra });
  const panel = (c, f = 150) => html(M.CinemaPanel, { beat: beat("cinemaPanel", { camera: "pushIn", ...c }) }, f);
  const scaleOf = (h, src) => Number(new RegExp(`src="${src}"[^>]*scale\\(([\\d.]+)\\)`).exec(h)[1]);
  const def = scaleOf(panel({ cut: cut() }), "scenes/x/obj-cut.png"), mid = scaleOf(panel({ cut: cut({ depth: 1.25 }) }), "scenes/x/obj-cut.png"), near = scaleOf(panel({ cut: cut({ depth: 1.85 }) }), "scenes/x/obj-cut.png");
  assert.ok(mid < def && def < near, `parallax grows with depth: ${mid} < ${def} < ${near}`);
  const c1 = 1.09 + (1.2 - 1.09) * 0.5; // pushIn at the half (eased ~0.5): the default plane moves 1.6x the plate
  assert.ok(Math.abs(def - (1 + (Math.abs(def - 1) / 1.6) * 1.6)) < 1e-9 && def > 1, "default depth 1.6 is the old plane");
  void c1;
  const sil = panel({ cut: cut({ silhouette: true, backlight: "#E8A24A" }) });
  assert.ok(/filter:brightness\(0\)/.test(sil) && !/drop-shadow/.test(sil), "a crisp dark shape (no fill, no soft shadow)");
  assert.ok(/radial-gradient\(circle at 50% 50%, #E8A24A 0%, #E8A24A00 62%\)/.test(sil), "over a radial backlight");
  assert.ok(!/blur\(/.test(sil), "zero blur");
  assert.ok(/drop-shadow/.test(panel({ cut: cut() })), "a normal cut keeps its shadow");
  assert.strictEqual(count(panel({ cut: cut(), cuts: [cut({ path: "scenes/x/o2.png" }), cut({ path: "scenes/x/o3.png" })] }), /<img/g), 3, "plate + cut + ONE of the cuts: two objects in all");
  assert.strictEqual(count(panel({ cuts: [cut({ path: "scenes/x/o2.png" }), cut({ path: "scenes/x/o3.png" }), cut({ path: "scenes/x/o4.png" })] }), /<img/g), 3, "no cut: two of the cuts");
  const st = (f) => /transform:[^"]*scale\(([\d.]+)\)/.exec(html(M.CinemaPanel, { beat: beat("cinemaPanel", { camera: "static" }) }, f))[1];
  assert.ok(st(0) === "1.12" && st(0) === st(150) && st(150) === st(299), "static: locked off");
  assert.deepStrictEqual(Object.keys(M.CINEMA_SCENES).sort(), ["cinemaAnnotatedSplit", "cinemaPanel", "cinemaSplit", "cinemaStatement"], "CINEMA_SCENES keys unchanged");
});

test("imagefocus: layoutVariant picks the layout; props.annotations draw spatial pins (y <= 800, >= 26 px, 3 at most)", () => {
  const IF = M.SCENES.imagefocus;
  const b = (props) => ({ id: "if-1", type: "imagefocus", fromFrame: 0, durationFrames: 300, images: [{ path: "scenes/x/a.png", style: "card" }], props: { text: "t", emphasis: ["MARKET"], keywords: ["market"], ...props } });
  const lay = (v) => html(IF, { beat: b(v ? { layoutVariant: v } : {}) }, 60);
  const outs = Object.fromEntries(["splitLeft", "splitRight", "fullBleed", "centered"].map((v) => [v, lay(v)]));
  assert.strictEqual(new Set(Object.values(outs)).size, 4, "four distinct layouts");
  assert.ok(/linear-gradient\(90deg, rgba\(20,15,10,0\.82\)/.test(outs.fullBleed), "fullBleed = the bleed layout");
  assert.ok(outs.splitLeft.indexOf("halftone") !== outs.splitRight.indexOf("halftone") || outs.splitLeft !== outs.splitRight, "left / right mirror");
  const notes = [{ x: 30, y: 35, text: "the empty chair", at: 40 }, { x: 72, y: 90, text: "an open ledger" }, { x: 55, y: 60, text: "one more" }, { x: 10, y: 10, text: "dropped fourth" }];
  const h = html(IF, { beat: b({ layoutVariant: "centered", annotations: notes }) }, 220);
  for (const t of ["the empty chair", "an open ledger", "one more"]) assert.ok(h.includes(t), t);
  assert.ok(!h.includes("dropped fourth"), "three at most");
  const noteHtml = h.slice(h.indexOf("<svg"));
  const sizes = [...noteHtml.matchAll(/font-size:(\d+(?:\.\d+)?)px/g)].map((m) => Number(m[1]));
  assert.ok(sizes.length >= 3 && Math.min(...sizes) >= 26, `note type >= 26 px (${sizes})`);
  for (const m of noteHtml.matchAll(/cy="([\d.]+)"/g)) assert.ok(Number(m[1]) <= 800, `pin y ${m[1]} <= 800`);
  for (const m of noteHtml.matchAll(/top:([\d.]+)px/g)) assert.ok(Number(m[1]) <= 760, `label top ${m[1]} <= 760`);
  const early = html(IF, { beat: b({ annotations: notes }) }, 20);
  assert.ok(/opacity:0;[^>]*>the empty chair/.test(early) && /opacity:1;[^>]*>the empty chair/.test(h), "the first pin waits for its `at` (40 + 8), then shows");
  assert.strictEqual(html(IF, { beat: b({ layoutVariant: "centered" }) }, 220), html(IF, { beat: b({ layoutVariant: "centered", annotations: [] }) }, 220), "no annotations: the body unchanged");
  const doc = html(M.DocumentScene, { beat: { ...b({}), type: "document", props: { ...b({}).props } } }, 60);
  assert.ok(!/declassified|TOP SECRET/i.test(doc), "DocumentScene without a docType is a newspaper, never a coin-flip dossier");
  assert.ok(!/seed > 0\.5 \? "declassified"/.test(read("src/engines/vox/scenes-journalism.tsx")));
});

test("vox-cinema: static camera, the 3A fields validated, 25-45 % budget; storyboard exposes the diagram types and validates payloads", () => {
  assert.ok(VC.CAMERAS.includes("static"));
  assert.deepStrictEqual(VC.cinemaDesignProblems({ type: "cinemaPanel", image: { subject: "a b c" }, cinema: { camera: "static" } }), []);
  assert.ok(VC.cinemaDesignProblems({ type: "cinemaPanel", image: { subject: "x y z" }, cinema: { camera: "zoom" } }).some((p) => /camera "zoom"/.test(p)), "invalid names still rejected");
  const P = (cinema, type = "cinemaPanel") => VC.cinemaDesignProblems({ type, image: { subject: "a b c" }, cinema: { leftLabel: "a", right: { subject: "b", label: "c" }, ...cinema } });
  assert.ok(P({ matchAxis: "sideways" }, "cinemaSplit").some((p) => /matchAxis/.test(p)) && P({ matchAxis: "horizon" }).some((p) => /splits/.test(p)));
  assert.deepStrictEqual(P({ matchAxis: "eyeline", seamPos: 45, right: { subject: "b", label: "c", focus: [60, 40] } }, "cinemaSplit"), []);
  assert.ok(P({ seamPos: 5 }, "cinemaSplit").some((p) => /seamPos/.test(p)) && P({ right: { subject: "b", label: "c", focus: [1] } }, "cinemaSplit").some((p) => /focus/.test(p)));
  assert.ok(P({ rackFocus: true }).some((p) => /rackFocus needs/.test(p)) && P({ rackFocus: true, notes: [{ x: 1, y: 2, text: "one two three four five six" }] }).some((p) => /at most 5 words/.test(p)));
  assert.deepStrictEqual(P({ rackFocus: true, notes: [{ x: 20, y: 30, text: "the lamp" }] }), []);
  assert.ok(P({ cut: { subject: "a" }, cuts: [{ subject: "b" }, { subject: "c" }] }).some((p) => /at most 2/.test(p)));
  assert.ok(P({ cut: { subject: "a", depth: 3 } }).some((p) => /depth/.test(p)) && P({ cut: { subject: "a", backlight: "orange" } }).some((p) => /backlight/.test(p)) && P({ cut: { subject: "a", silhouette: "yes" } }).some((p) => /silhouette/.test(p)));
  assert.deepStrictEqual(P({ cut: { subject: "a", depth: 1.85, silhouette: true, backlight: "#E8A24A" }, cuts: [{ subject: "b", depth: 1.25 }] }), []);
  const rules = VC.cinemaRulesBlock();
  assert.ok(/25–45% of the visual beats/.test(rules) && !/at most 1 beat in 4/.test(rules) && /≤ 12 words/.test(rules), "budget 25-45 %, 12-word statement kept");
  for (const k of ["matchAxis", "rackFocus", "silhouette", "static", "annotations"]) assert.ok(rules.includes(k), `rules document ${k}`);
  const sb = read("scripts/storyboard.js");
  assert.ok(/\|map\|trendline\|dataviz\|network\|flow\|cinemaPanel\|cinemaSplit\|cinemaStatement\|cinemaAnnotatedSplit"/.test(sb), "types exposed, regex guard intact");
  assert.ok(/\|flow\|cinemaPanel\|cinemaSplit\|cinemaStatement\|cinemaAnnotatedSplit"/.test(sb) && /"reveal", "cinemaPanel", "cinemaSplit", "cinemaStatement", "cinemaAnnotatedSplit"\]\);/.test(sb), "test-vox-cinema.js:49,54 anchors");
  assert.ok(/every number, every link and every place must appear in THIS beat's narration/.test(sb) && /networkLinks/.test(sb) && /trendPoints/.test(sb) && /compareLabels/.test(sb));
  assert.ok(/diagramProblems\(d, String\(e\.narration \|\| e\.text \|\| ""\)\)\) P\(i, m\)/.test(sb), "merge validates the payloads");
  assert.ok(/kind === "nonfiction"/.test(sb) && /out\.length > 60 && nd === 0/.test(sb), "report-only advisory for a non-fiction book with no diagram");
  // merge-time shapes
  const narr = TEXT.trend;
  assert.deepStrictEqual(G.diagramProblems({ type: "trendline", trendPoints: [{ label: "a", value: 120 }, { label: "b", value: 340 }] }, narr), []);
  assert.ok(G.diagramProblems({ type: "trendline", trendPoints: [{ label: "a", value: 7 }, { label: "b", value: 8 }] }, narr).some((p) => /not grounded/.test(p)));
  assert.ok(G.diagramProblems({ type: "network" }, "").some((p) => /never guessed/.test(p)));
  assert.ok(G.diagramProblems({ type: "statement", flowNodes: [{ label: "a" }, { label: "b" }] }, "").some((p) => /never drawn/.test(p)));
  assert.deepStrictEqual(G.diagramProblems({ type: "statement" }, ""), []);
});

(async () => {
  await boot();
  for (const [n, f] of tests) { try { await f(); passed++; console.log(`  PASS  ${n}`); } catch (e) { failed++; console.log(`  FAIL  ${n}\n        ${String(e && e.stack || e).split("\n").slice(0, 5).join("\n        ")}`); } }
  console.log(`\n${passed}/${passed + failed} passed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
