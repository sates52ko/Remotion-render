#!/usr/bin/env node
/**
 * test-place-continuity.js — a beat that names no place stays where the film was (V5S books), the measures that say
 * where a film stands, and the narration's place words (2026-11-23, Then She Was Gone: 82 % of the film in the kitchen);
 * the place audit: the narrated place vs the staged (carried) place, WARN only (2026-11-30, American Psycho 169/179).
 *   node scripts/test-place-continuity.js
 */
const A = require("./lib/told-apply");
const FM = require("./lib/film-metrics");
const SS = require("./lib/story-share");

let fails = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "✓" : "✗"} ${name}${ok ? "" : ` — ${detail}`}`); if (!ok) fails++; };

const strip = { d: "M0 600 H1920 V760 H0 Z", fill: "#7D6E62" };
const wall = { d: "M200 300 H900 V600 H200 Z", fill: "#BFB4A6" };
const place = (label, extra = {}, scene = true) => ({ kind: "place", label, backdrop: { viewBox: "0 0 1920 760", paths: [wall, strip], ...(scene ? { sky: "#E8E1D6", ground: "#7D6E62" } : {}) }, ...extra });
const ENT = { kitchen: place("THE KITCHEN", { home: true, reads: ["kitchen"] }), library: place("THE LIBRARY", { reads: ["library", "reading room"] }), woodland: place("THE WOODS", { reads: ["forest", "woods"] }) };
const OLD = { kitchen: place("THE KITCHEN", { home: true }, false), library: place("THE LIBRARY", {}, false) }; // no sky: a wash book
const sc = (id, set, extra = {}) => ({ id, fromFrame: Number(id.slice(1)) * 100, durationFrames: 100, bg: { set }, characters: [{ role: "a" }], props: [], ...extra });
const cfg = () => ({ meta: {}, scenes: [sc("s0", "none"), sc("s1", "none"), sc("s2", "kitchen"), sc("s3", "office"), sc("s4", "forest"), sc("s5", "none")] });
const own = (r, id) => { const s = r.config.scenes.find((x) => x.id === id); return s.bg.own ? s.bg.own.id : null; };

// 1. V5S book, authored places on s1 only; s2's "kitchen" set was the PLANNER's (no authored set)
let r = A.applyPlaces(cfg(), { s1: "library" }, ENT, { authoredSets: {} });
check("the film starts at home", own(r, "s0") === "kitchen", own(r, "s0"));
check("an authored place is drawn", own(r, "s1") === "library");
check("a beat that names no place stays where the film was (not the home)", own(r, "s3") === "library" && own(r, "s5") === "library", `${own(r, "s3")} ${own(r, "s5")}`);
check("a planner-picked shared set is no decision: the beat stays where the film was", own(r, "s2") === "library", own(r, "s2"));
check("the report counts the continued scenes", r.report.continued >= 3, JSON.stringify(r.report));

// 2. an AUTHORED shared set that names one of the book's own places is drawn as that place
r = A.applyPlaces(cfg(), { s1: "library" }, ENT, { authoredSets: { s4: "forest" } });
check("an authored set 'forest' is the book's own woods, and the film then stays there", own(r, "s4") === "woodland" && own(r, "s5") === "woodland", `${own(r, "s4")} ${own(r, "s5")}`);

// 3. a told stage moves the film: the figure scene after it stands where the stage ended
const c3 = cfg(); c3.scenes[2] = { ...c3.scenes[2], told: { v: 5, items: [], backdrops: [{ id: "kitchen", exit: { at: 20, dur: 12 } }, { id: "woodland" }] } };
r = A.applyPlaces(c3, { s1: "library" }, ENT, { authoredSets: {} });
check("after a told stage that ends in the woods, the next figure scene is in the woods", own(r, "s3") === "woodland", own(r, "s3"));

// 4. a book without scene backdrops (washes) is applied exactly as before: no place → home, planner sets count
r = A.applyPlaces(cfg(), { s1: "library" }, OLD, {});
check("a wash book: a beat with no place falls to the home as before", own(r, "s3") === "kitchen" && own(r, "s5") === "kitchen" && r.report.continued === undefined, `${own(r, "s3")} ${own(r, "s5")} ${JSON.stringify(r.report)}`);

// 5. film metrics: top place, distinct, empty share, part openings
const m0 = { meta: { form: { parts: [{ n: 1, from: 0 }, { n: 2, from: 200 }, { n: 3, from: 400 }] } }, scenes: [
  sc("s0", "none", { bg: { set: "none", own: { id: "kitchen" } } }),
  sc("s1", "none", { bg: { set: "none", own: { id: "kitchen" } } }),
  sc("s2", "kitchen"),
  sc("s3", "none", { characters: [], bg: { set: "none", own: { id: "kitchen" } } }),
  sc("s4", "none", { bg: { set: "none", own: { id: "library" } } }),
  sc("s5", "none", { told: { v: 5, items: [], backdrops: [{ id: "library" }] } }),
] };
const m = FM.filmMetrics(m0);
check("the shared kitchen set and the own kitchen are the same room", m.topPlace === "kitchen" && Math.abs(m.topShare - 4 / 6) < 1e-9, JSON.stringify(m.places));
check("distinct places and the told share", m.distinct === 2 && Math.abs(m.toldShare - 1 / 6) < 1e-9);
check("an empty figure scene (nobody, nothing) is counted", m.emptyScenes === 1 && Math.abs(m.emptyShare - 1 / 6) < 1e-9, JSON.stringify(m));
check("part openings and a repeat (parts 1 and 2 both open in the kitchen)", m.partOpenings.map((p) => p.place).join() === "kitchen,kitchen,library" && m.partRepeats === 1, JSON.stringify(m.partOpenings));
check("metric lines print three lines with parts", FM.metricLines(m).length === 3);

// 6. the narration's place words
const pw = SS.placeWordsOf(ENT);
check("place words: id, label and readings; generic words dropped", pw.find((p) => p.id === "library").phrases.includes("reading room") && !pw.some((p) => p.phrases.includes("room")), JSON.stringify(pw));
check("a narration naming the library is matched; one naming no place is not", SS.placesNamedIn("Ellie walks to the library and never arrives.", pw).map((h) => h.id).join() === "library" && SS.placesNamedIn("She waits by the phone all night.", pw).length === 0);
check("plural and multi-word readings match", SS.placesNamedIn("They search the woods for days.", pw)[0].id === "woodland");

// 7. the told compiler: a new stage that names no place stays where the film is (V5S), across a figure beat too
{
  const { compileTold } = require("./lib/told-compile");
  const words = [{ w: "the", f: 2 }, { w: "library", f: 10 }];
  const beats = [
    { id: "b0", frames: 90, words, told: { stage: { layout: "solo", who: ["library"], at: "library" } } },
    { id: "b1", frames: 90, words },
    { id: "b2", frames: 90, words, told: { stage: { layout: "solo", who: ["library"] } } },
  ];
  const at = (st) => ((st && st.backdrops) || []).filter((b) => !b.exit).map((b) => b.id).pop();
  const v5 = compileTold(beats, ENT, {});
  check("V5S: a stage without 'at' after a figure beat stays at the library (not the home)", at(v5.stages[2]) === "library", JSON.stringify(v5.stages[2] && v5.stages[2].backdrops && v5.stages[2].backdrops.map((b) => b.id)));
  const v5moved = compileTold(beats, ENT, { placeByScene: { b1: "woodland" } });
  check("V5S: …and in the woods when the figure beat between them stood there", at(v5moved.stages[2]) === "woodland", JSON.stringify(v5moved.stages[2] && v5moved.stages[2].backdrops));
  const old = compileTold(beats, OLD, {});
  check("a wash book: the stage without 'at' goes home as before", at(old.stages[2]) === "kitchen", JSON.stringify(old.stages[2] && old.stages[2].backdrops));
}

// 8. PLACE AUDIT (2026-11-30, lib/place-audit.js; American Psycho run5 169/179): the place the narration is in vs the
// place the beat STANDS in — following stage.at, `at` events and continue chains. WARN only.
{
  const PA = require("./lib/place-audit");
  const told = (i, narration, t) => ({ i, narration, told: t });
  const W = (beats, ent = ENT) => PA.placeAudit({ beats, entities: ent }).warnings;
  // (1) a continue beat that narrates a different DRAWN place while carried → P1 (strong: it establishes it)
  let b = [told(0, "Ellie sits at home.", { stage: { layout: "solo", who: ["library"], at: "library" } }), told(1, "Later we are deep in the woods, alone.", { events: [{ on: "woods", do: "title", text: "Alone" }] })];
  let w = W(b);
  check("P1: a carried beat that is in a different drawn place is warned", w.length === 1 && w[0].rule === "P1" && w[0].named === "woodland" && !w[0].weak && w[0].from === "intro", JSON.stringify(w));
  const rows = PA.stagedFromBeats(b, ENT);
  check("the staged place and how it was set: stage.at, then CARRIED from the scene that set it", rows[0].how === "stage.at" && rows[1].how === "carried" && rows[1].place === "library" && rows[1].from === "intro", JSON.stringify(rows));
  // (2) the same beat with an `at` event to the woods stands there: no warning (places.json beat-80 false positive)
  b = [b[0], told(1, "Later we are deep in the woods, alone.", { events: [{ on: "woods", do: "at", who: "woodland" }] })];
  check("an at event moves the beat: no warning", W(b).length === 0 && PA.stagedFromBeats(b, ENT)[1].how === "at-event", JSON.stringify(W(b)));
  // (3) an undrawn place established ("We are in a deafening nightclub") while carried → P2 naming it, with the chain
  b = [told(0, "Back at the library.", { stage: { layout: "solo", who: ["library"], at: "library" } }), told(1, "We are in a deafeningly noisy upscale nightclub.", { events: [] }), told(2, "The bass thumps.", { events: [] }), { i: 3, narration: "He is left standing in the club, shaking.", cast: [] }];
  w = W(b);
  check("P2: an undrawn nightclub established in a carried beat is warned, with the carried scenes after it", w.some((x) => x.rule === "P2" && x.i === 1 && x.noun === "nightclub" && x.chain === 2 && x.from === "intro"), JSON.stringify(w));
  check("P2: a figure beat carried in the library that stands 'in the club' is warned too", w.some((x) => x.rule === "P2" && x.i === 3 && x.noun === "club"), JSON.stringify(w));
  // (4) a wash book (no sky): nothing is carried, so neither rule applies
  check("a wash book: no place warnings (no place continuity)", W(b, OLD).length === 0 && PA.stagedFromBeats(b, OLD).every((r) => r.how !== "carried"), JSON.stringify(W(b, OLD)));
  // (5) an AUTHORED stage.at is the author's decision even when the narration is elsewhere (invariant 1)
  b = [told(0, "We are in a nightclub.", { stage: { layout: "solo", who: ["library"], at: "library" } })];
  check("an authored stage.at is never warned", W(b).length === 0);
  // (6) somebody else's room is not the drawn one; non-place words never count
  const ENT2 = { ...ENT, flat: place("BATEMAN'S APARTMENT", { reads: ["apartment"] }) };
  b = [told(0, "Home.", { stage: { layout: "solo", who: ["library"], at: "flat" } }), told(1, "We are standing at the threshold of Paul Owen's apartment on the Upper East Side.", { events: [] }), told(2, "He is in love. She is on the phone. They are at a loss.", { events: [] })];
  w = W(b, ENT2);
  check("P2: Paul Owen's apartment is not the drawn BATEMAN'S APARTMENT", w.length === 1 && w[0].rule === "P2" && w[0].i === 1 && w[0].phrase === "paul owen's apartment", JSON.stringify(w));
  check("establishing patterns ignore 'in love' / 'on the phone' / 'at a loss'", PA.establishedPlaces("He is in love. She is on the phone. They are at a loss.", PA.placeIndex(ENT2)).length === 0);
  // (7) a mention only (talking ABOUT a place) is a weak P1
  b = [told(0, "x", { stage: { layout: "solo", who: ["library"], at: "kitchen" } }), told(1, "She dreams of the library she lost.", { events: [] })];
  w = W(b);
  check("a mention of another drawn place is a weak P1", w.length === 1 && w[0].rule === "P1" && w[0].weak === true, JSON.stringify(w));
  // (8) the compiled config: the backdrop live at mid-beat, the scene that set it, full-stage devices skipped
  const cfgP = { scenes: [
    { id: "intro", durationFrames: 100, told: { v: 5, items: [], backdrops: [{ id: "kitchen", exit: { at: 20, dur: 12 } }, { id: "library", enter: { at: 20, dur: 12 } }] } },
    { id: "scene-01", durationFrames: 100, told: { v: 5, items: [], backdrops: [{ id: "library" }] } },
    { id: "scene-02", durationFrames: 100, annotatedScene: { title: "x" }, bg: { set: "none", own: { id: "library" } } },
    { id: "scene-03", durationFrames: 100, bg: { set: "none", own: { id: "library" } } },
  ] };
  const bP = [told(0, "Off to the library.", { stage: { layout: "solo", who: ["library"], at: "library" } }), told(1, "We are in the woods now.", { events: [] }), { i: 2, narration: "We are in a nightclub.", annotatedScene: { title: "x" } }, { i: 3, narration: "He waits in the deli.", cast: [] }];
  const rP = PA.placeAudit({ beats: bP, entities: ENT, config: cfgP });
  check("config: the place live at mid-beat, carried scenes name where it was set", rP.source === "config" && rP.rows[0].place === "library" && rP.rows[0].how === "stage.at" && rP.rows[1].how === "carried" && rP.rows[1].from === "intro" && rP.rows[3].from === "intro", JSON.stringify(rP.rows));
  check("config: a full-stage 10x device is skipped; P1 on 1, P2 (deli) on 3", rP.rows[2].kind === "10x" && rP.warnings.map((x) => `${x.rule}@${x.i}`).join() === "P1@1,P2@3", JSON.stringify(rP.warnings));
  check("a config that is not these beats is not used", PA.placeAudit({ beats: bP.slice(0, 3), entities: ENT, config: cfgP }).source === "beats");
  // (9) a wash book's COMPILED config: repeated home stages / figure scenes are not "carried" (no place continuity there)
  const cfgW = { scenes: [
    { id: "intro", durationFrames: 100, told: { v: 4, items: [], backdrops: [{ id: "kitchen" }] } },
    { id: "scene-01", durationFrames: 100, told: { v: 4, items: [], backdrops: [{ id: "kitchen" }] } },
    { id: "scene-02", durationFrames: 100, bg: { set: "none", own: { id: "kitchen" } } },
  ] };
  const bW = [told(0, "Home.", { stage: { layout: "solo", who: ["library"] } }), told(1, "We are in the woods now.", { stage: { layout: "solo", who: ["library"] } }), { i: 2, narration: "He waits in the deli.", cast: [] }];
  const rW = PA.placeAudit({ beats: bW, entities: OLD, config: cfgW });
  check("a wash book's config: nothing carried, no warnings, no readcheck place line", rW.source === "config" && rW.rows.every((r) => r.how !== "carried") && rW.warnings.length === 0 && rW.rows.every((r) => PA.placeLine(r, OLD) === null), JSON.stringify(rW));
  // (10) missing optional inputs never crash (raw JSON, no defaults)
  let okNull = true; try { PA.placeAudit({ beats: bP, entities: null }); PA.placeAudit({ beats: [], entities: {}, config: { scenes: [{ id: "intro" }] } }); PA.placeAudit({ beats: [{ i: 0 }], entities: ENT, config: { scenes: [{ id: "intro", told: {} }] } }); } catch (e) { okNull = e.message; }
  check("null entities / scenes without backdrops / beats without narration do not crash", okNull === true, String(okNull));
  check("the readcheck line of a carried scene says what is drawn and where it was set", PA.placeLine(rP.rows[1], ENT) === "library — drawn as a library (carried from intro)" && PA.placeLine(rP.rows[0], ENT) === null, PA.placeLine(rP.rows[1], ENT));
}

// 9. readcheck shows the carried place to the blind reader (the real prep, --root=<temp>)
{
  const os = require("os"), fs = require("fs"), path = require("path");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "place-rc-")), B = path.join(tmp, "books", "zz-place");
  const Wf = (p, v) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, JSON.stringify(v)); };
  try {
    Wf(path.join(B, "storyboard", "entities.json"), ENT);
    Wf(path.join(B, "story-bible.json"), { cast: {} });
    Wf(path.join(B, "art.json"), { beats: [
      { i: 0, narration: "Off to the library.", told: { stage: { layout: "solo", who: ["library"], at: "library" } } },
      { i: 1, narration: "We are in a deafeningly noisy upscale nightclub.", continue: true, told: { events: [{ on: "noisy", do: "title", text: "Noise" }] } },
      { i: 2, narration: "He stands there.", cast: [], concept: null, diagram: null, callout: null },
    ] });
    const r = require("child_process").spawnSync(process.execPath, [path.join(__dirname, "readcheck.js"), "prep", "--slug=zz-place", `--root=${tmp}`], { encoding: "utf8" });
    const vis = JSON.parse(fs.readFileSync(path.join(B, "storyboard", "readcheck", "visible-1.json"), "utf8"));
    check("readcheck: a continued told beat shows its carried place", vis[1].place === "library — drawn as a library (carried from intro)", JSON.stringify(vis[1]) + r.stderr);
    check("readcheck: a carried figure beat shows it too; the stage beat that set it shows its stage", /carried from intro/.test(vis[2].place || "") && !vis[0].place && /at library/.test(vis[0].stage), JSON.stringify(vis));
    check("readcheck prep lists the place-audit warnings (P2 nightclub)", /place-audit \(1, WARN only/.test(r.stdout) && /P2 the narration is in "deafeningly noisy upscale nightclub"/.test(r.stdout), r.stdout);
    check("the blind reader is never given the narration", !JSON.stringify(vis).includes("nightclub"));
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

// the band folds by default for new books (operator "tamam" on the stills, 2026-11-24)
{
  const pa = require("fs").readFileSync(require("path").join(__dirname, "plan-antidote.js"), "utf8");
  const hud = pa.slice(pa.indexOf("hud: {", pa.indexOf("multiplane: true")), pa.indexOf("thumbnail,", pa.indexOf("multiplane: true")));
  check("plan-antidote writes meta.hud.fold: true", hud.includes("fold: true,"), hud);
}

console.log(fails ? `\n✗ ${fails} failing` : "\n✓ place continuity regression passes");
process.exit(fails ? 1 : 0);
