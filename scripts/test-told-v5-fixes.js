#!/usr/bin/env node
/**
 * test-told-v5-fixes.js — the told v5 fixes from american-psycho's mute tests (2026-11-30). All of them apply only to
 * a book that draws a place as a SCENE (V5S: a backdrop with a sky) or to a v5 scene stage; every other told book
 * compiles byte-identical (the wash fixture below is hashed against the compiler before the fixes, f9d42cfd).
 *   1. an engine hand prop (`change` + `holds: "shoe"`) takes the hand: the held drawing (`carries`) leaves;
 *      `"stage": { "hands": "empty" }` — nobody on that stage holds anything;
 *   2. a real change of place takes the old place's things away (people and what they hold stay; `keep` keeps one);
 *   3. a bare `at` (no who) changes nothing in a V5S book — the compiler and merge say so (a warning, not an error);
 *   4. a label tile under a thing / a person ends above CAM_SAFE_BOTTOM (795) on a scene stage, not at 820;
 *   5. merge warnings: a title / raw / own drawing that lands after 60 % of the beat; "interchangeable" people who
 *      differ in hands or look; a signature `carries` the narration does not name.
 * No render, no network:  node scripts/test-told-v5-fixes.js
 */
"use strict";
const assert = require("assert");
const crypto = require("crypto");
const C = require("./lib/told-compile");
const R = require("./lib/told-rules");
const T = require("../src/engines/antidote/told.ts");

const sha = (v) => crypto.createHash("sha256").update(JSON.stringify(v)).digest("hex");
const PAL = { ink: "#1A1412", accent: "#C2410C", paper: "#FAF7F2", sky: "#D9D2C5", earth: "#3A2E28" };
const words = (s, step = 10) => s.split(" ").map((w, i) => ({ w, f: i * step }));
const beat = (id, text, told, frames = 300) => ({ id, frames, words: words(text), told });
const rect = (x, y, w, h, fill) => ({ d: `M${x} ${y} H${x + w} V${y + h} H${x} Z`, fill });
const thing = (accent) => [rect(40, 300, 440, 120, "ink"), rect(80, 120, 60, 180, "ink"), rect(220, 60, 60, 240, "ink"), rect(150, 330, 220, 40, accent)];
const BACKDROP = {
  viewBox: "0 0 1920 760", reads: ["room"],
  paths: [
    { d: "M0 520 L300 300 L650 500 L950 260 L1350 480 L1650 320 L1920 500 V760 H0 Z", fill: "#6E6058" },
    { d: "M500 560 L650 420 L800 560 V760 H500 Z", fill: "#7A6E68" },
    { d: "M0 640 Q600 600 1200 650 T1920 630 V760 H0 Z", fill: "earth" },
  ],
};
/** the same book twice: with scene places (V5S) and with washes (an older told book) */
const book = (scene) => {
  const bd = scene ? { ...BACKDROP, sky: "sky", ground: "earth" } : BACKDROP;
  return {
    office: { label: "PIERCE & PIERCE", kind: "place", backdrop: bd },
    dorsia: { label: "DORSIA", kind: "place", backdrop: bd },
    card: { label: "BUSINESS CARD", kind: "object", reads: ["card"], paths: thing("accent") },
    restaurant: { label: "DINNER TABLE", kind: "object", reads: ["table"], paths: thing("#7A4A21") },
    menu: { label: "MENU", kind: "object", reads: ["menu"], paths: thing("#5B3A21") },
    pat: { label: "PATRICK BATEMAN", kind: "person", look: { outfit: "suit" }, carries: "card" },
    paul: { label: "PAUL OWEN", kind: "person", look: { outfit: "suit" }, holds: "briefcase" },
    marcus: { label: "MARCUS HALBERSTAM", kind: "person", look: { outfit: "suit" }, holds: "phone" },
  };
};
const V5 = book(true), WASH = book(false);

/** a passage that walks through every new path (rig prop, hands, at + keep, bare at, labels under, grow) */
const PASSAGE = [
  beat("p1", "dinner at Dorsia with the table and the men who look the same", { stage: { layout: "row", who: ["pat", "paul", "restaurant"], at: "dorsia", hands: "empty" }, events: [
    { on: "table", do: "stamp", who: "restaurant", text: "Booked" }, { on: "men", do: "label", who: "paul", text: "Vice president" }] }),
  beat("p2", "then he holds up a shoe and smiles at the club", { events: [{ on: "shoe", do: "change", who: "pat", holds: "shoe" }, { on: "club", do: "at" }] }),
  beat("p3", "later back at the office he sat with the table kept", { events: [{ on: "office", do: "at", who: "office", keep: ["restaurant"] }] }),
  beat("p4", "and then back at Dorsia again", { events: [{ on: "Dorsia", do: "at", who: "dorsia" }] }),
  beat("p5", "the menu the card and the table in a row", { stage: { layout: "row", who: ["restaurant", "menu", "card"], at: "office" }, events: [
    { on: "card", do: "label", who: "menu", text: "Prix fixe" }, { on: "row", do: "grow", who: "menu" }] }),
  beat("p6", "nobody is told here", null),
  beat("p7", "Patrick and Paul and Marcus at the office", { stage: { layout: "row", who: ["pat", "paul", "marcus"], at: "office" }, events: [{ on: "Marcus", do: "label", who: "paul", text: "Vice president" }] }),
];
/** sha256 of the wash passage's stages, compiled by told-compile.js at f9d42cfd (before these fixes) */
const WASH_GOLDEN = "98b761fe2252583c014885c5f966b84ac0022ac1560f4ec7ddb29775507dae60";
const stagesHash = (r) => sha(r.stages.map((s) => s && { items: s.items, cam: s.cam, backdrops: s.backdrops, plate: s.plate }));

module.exports = { PASSAGE, WASH, V5, PAL, stagesHash };
if (require.main !== module) return;

let n = 0;
const t = (name, fn) => { fn(); n++; console.log(`ok  ${name}`); };
const compile = (beats, ent) => C.compileTold(beats, ent, { palette: PAL });
const item = (s, id) => s.items.find((it) => it.id === id);
const live = (s) => (s.backdrops || []).filter((b) => !b.exit).map((b) => b.id);
const tileBottom = (it, f) => T.itemState(it, f).y + ((it.size || 40) + 44) / 2;

// ---- 1. hands ------------------------------------------------------------------------------------------------------
t("1 · V5S: an engine hand prop takes the hand — the carried drawing leaves on the word; a wash book keeps it", () => {
  const beats = [
    beat("b1", "Patrick hands over his card at the office", { stage: { layout: "solo", who: ["pat"], at: "office" } }),
    beat("b2", "then he holds up a shoe and smiles", { events: [{ on: "shoe", do: "change", who: "pat", holds: "shoe" }] }),
  ];
  const r = compile(beats, V5);
  assert.deepStrictEqual(r.errors, []);
  assert.ok(item(r.stages[0], "pat.held") && !item(r.stages[0], "pat.held").exit, "the card comes on in his hand (carries)");
  const held = item(r.stages[1], "pat.held");
  assert.ok(held && held.exit && held.exit.at === 50 && held.exit.dur === 6, `the card leaves on "shoe" (frame 50): ${JSON.stringify(held && held.exit)}`);
  assert.strictEqual(item(r.stages[1], "pat").holds, "shoe", "the rig holds the shoe");
  const w = compile(beats, WASH);
  assert.ok(!item(w.stages[1], "pat.held").exit, "an older told book: the card stays beside the prop, as it always did");
});

t("1 · V5S: \"hands\": \"empty\" — no carries, no default hand prop, for the whole stage; a person who stays puts theirs down", () => {
  const r = compile([
    beat("b1", "they were all interchangeable men at Dorsia", { stage: { layout: "row", who: ["pat", "paul", "marcus"], at: "dorsia", hands: "empty" } }),
    beat("b2", "and Patrick shook", { events: [{ on: "shook", do: "shake", who: "pat" }] }),
  ], V5);
  assert.deepStrictEqual(r.errors, []);
  for (const s of r.stages) {
    assert.ok(!s.items.some((it) => /\.held/.test(it.id)), "nothing drawn in a hand");
    assert.ok(s.items.filter((it) => it.kind === "figure").every((it) => it.holds == null && it.action !== "hold"), "no rig prop, no hold pose");
  }
  const r2 = compile([
    beat("b1", "Patrick and Paul at the office", { stage: { layout: "versus", who: ["pat", "paul"], at: "office" } }),
    beat("b2", "the same men again at the office", { stage: { layout: "versus", who: ["pat", "paul"], hands: "empty" } }),
  ], V5);
  assert.deepStrictEqual(r2.errors, []);
  assert.strictEqual(item(r2.stages[0], "paul").holds, "briefcase");
  const held = item(r2.stages[1], "pat.held");
  assert.ok(held && held.exit && held.exit.at === 8, `the card goes as the stage opens: ${JSON.stringify(held && held.exit)}`);
  assert.ok(item(r2.stages[1], "paul").holds == null && item(r2.stages[1], "pat").action !== "hold", "Paul puts the briefcase down, Patrick's hand is free");
  const w = compile([beat("b1", "they were all interchangeable men at Dorsia", { stage: { layout: "row", who: ["pat", "paul"], at: "dorsia", hands: "empty" } })], WASH);
  assert.ok(item(w.stages[0], "pat.held") && item(w.stages[0], "paul").holds === "briefcase", "an older told book ignores \"hands\"");
});

// ---- 2. the things of a place ----------------------------------------------------------------------------------------
t("2 · V5S: at a real change of place the old place's things leave before the new backdrop; people and their hands stay; keep keeps", () => {
  const beats = (keep) => [
    beat("b1", "dinner at Dorsia with the table booked", { stage: { layout: "versus", who: ["pat", "restaurant"], at: "dorsia" }, events: [{ on: "booked", do: "stamp", who: "restaurant", text: "Booked" }] }),
    beat("b2", "later back at the office he sat", { events: [{ on: "office", do: "at", who: "office", ...(keep ? { keep } : {}) }] }),
  ];
  const r = compile(beats(), V5);
  assert.deepStrictEqual(r.errors, []);
  const s2 = r.stages[1], office = s2.backdrops.find((b) => b.id === "office"), table = item(s2, "restaurant");
  assert.ok(office && office.enter, "the office fades in");
  assert.ok(table && table.exit && table.exit.at <= office.enter.at - office.enter.dur, `the table is gone before the office appears: table ${JSON.stringify(table.exit)} office ${JSON.stringify(office.enter)}`);
  assert.ok(!item(s2, "pat").exit && !item(s2, "pat.held").exit, "Patrick and the card in his hand stay");
  assert.ok(!r.stages[1].items.some((it) => it.id === "restaurant.stamp" && !it.exit), "what belongs to the table goes with it");
  assert.deepStrictEqual(live(s2), ["office"]);
  const k = compile(beats(["restaurant"]), V5);
  assert.ok(!item(k.stages[1], "restaurant").exit, "\"keep\": [\"restaurant\"] keeps the table");
  const w = compile(beats(), WASH);
  assert.ok(!item(w.stages[1], "restaurant").exit, "an older told book: the things stay, as they always did");
});

t("2 · V5S: a new stage at another place keeps what it names; its `keep` is honoured; the same place changes nothing", () => {
  const r = compile([
    beat("b1", "dinner at Dorsia with the table", { stage: { layout: "versus", who: ["pat", "restaurant"], at: "dorsia" } }),
    beat("b2", "the table at the office", { stage: { layout: "versus", who: ["pat", "restaurant"], at: "office" } }),
    beat("b3", "and again at the office", { events: [{ on: "office", do: "at", who: "office" }] }),
    beat("b4", "and then Dorsia", { events: [{ on: "Dorsia", do: "at", who: "dorsia" }] }),
  ], V5);
  assert.deepStrictEqual(r.errors, []);
  assert.ok(!item(r.stages[1], "restaurant").exit, "named in the stage's who: it comes along");
  assert.ok(!item(r.stages[2], "restaurant").exit, "an `at` to the place the stage is at already changes nothing");
  assert.ok(item(r.stages[3], "restaurant").exit, "it now belongs to the office: going on to Dorsia, it stays behind");
});

// ---- 3. bare `at` ------------------------------------------------------------------------------------------------------
t("3 · V5S: a bare `at` is a compile WARNING (not an error) that names the place the stage stays at; a wash book is as before", () => {
  const beats = [
    beat("b1", "Patrick at the office", { stage: { layout: "solo", who: ["pat"], at: "office" } }),
    beat("b2", "a deafeningly noisy club", { events: [{ on: "club", do: "at" }] }),
    beat("b3", "a deafeningly noisy club", { events: [{ on: "club", do: "at", at: "dorsia" }] }),
  ];
  const r = compile(beats, V5);
  assert.deepStrictEqual(r.errors, []);
  const w2 = r.warnings.filter((w) => w.beat === "b2" && /bare "at" changes nothing/.test(w.message));
  assert.ok(w2.length === 1 && /stays at "office"/.test(w2[0].message), JSON.stringify(r.warnings));
  assert.ok(r.warnings.some((w) => w.beat === "b3" && /"at": "dorsia" is a frame, not a place/.test(w.message)), "a place written in `at` is named as the mistake");
  assert.deepStrictEqual(live(r.stages[1]), ["office"], "the stage stays at the office");
  const w = compile(beats, WASH);
  assert.ok(!w.warnings.some((x) => /bare "at"/.test(x.message)), "an older told book: no warning");
});

// ---- 4. label tiles above the v1 crop -----------------------------------------------------------------------------
t("4 · a label tile under a person or a thing ends above CAM_SAFE_BOTTOM on a scene stage; 820 elsewhere (unchanged)", () => {
  assert.strictEqual(C.CAM_SAFE_BOTTOM, 795);
  const people = [beat("b1", "Patrick and Paul and Marcus at the office", { stage: { layout: "row", who: ["pat", "paul", "marcus"], at: "office" }, events: [{ on: "Marcus", do: "label", who: "paul", text: "Vice president" }] })];
  const r = compile(people, V5), tile = r.stages[0].items.find((it) => it.kind === "tile" && it.label === "VICE PRESIDENT");
  assert.deepStrictEqual(r.errors, []);
  assert.ok(tile && tileBottom(tile, 299) <= C.CAM_SAFE_BOTTOM + 0.01, `the whole tile above 795: centre ${tile && tile.y}, bottom ${tile && tileBottom(tile, 299)}`);
  const feet = r.stages[0].items.filter((it) => it.kind === "figure").map((it) => T.itemState(it, 299));
  assert.ok(feet.every((p) => p.y + 52 + 70 <= tile.y + 70 + 0.01), "the people stepped up so that both lines of labels fit (no label clamped onto the line above)");
  const w = compile(people, WASH), wt = w.stages[0].items.find((it) => it.kind === "tile" && it.label === "VICE PRESIDENT");
  assert.strictEqual(wt.y, C.SAFE.bottom - 40, "an older told stage keeps its 820 clamp (byte-identical)");
  // a thing's label that stands under its name plate follows it when it grows — and stays above 795 on a scene stage
  const things = [beat("b1", "the menu the card and the table in a row", { stage: { layout: "row", who: ["restaurant", "menu", "card"], at: "office" }, events: [
    { on: "card", do: "label", who: "menu", text: "Prix fixe" }, { on: "row", do: "grow", who: "menu" }] })];
  const g = compile(things, V5), lt = g.stages[0].items.find((it) => it.kind === "tile" && it.label === "PRIX FIXE");
  assert.deepStrictEqual(g.errors, []);
  for (const f of [lt.enter.at + 12, 150, 299]) assert.ok(tileBottom(lt, f) <= C.CAM_SAFE_BOTTOM + 0.01, `frame ${f}: tile bottom ${tileBottom(lt, f)}`);
});

// ---- byte-identical ------------------------------------------------------------------------------------------------
t("an older told book (washes, not V5S) compiles byte-identical through every new path", () => {
  const r = compile(PASSAGE, WASH);
  assert.deepStrictEqual(r.errors, []);
  assert.strictEqual(stagesHash(r), WASH_GOLDEN);
  const V1 = require("./fixtures-told-v1"), V2 = require("./fixtures-told-v2");
  assert.strictEqual(sha(C.compileTold(V1.BEATS, V1.ENT).stages.map((s) => s && { items: s.items, cam: s.cam })), V1.GOLDEN, "told v1 golden");
  assert.strictEqual(sha(C.compileTold(V2.BEATS, V2.ENT, { palette: V2.PAL }).stages.map((s) => s && { items: s.items, cam: s.cam, backdrops: s.backdrops, plate: s.plate })), V2.GOLDEN, "told v2 golden");
  const v = compile(PASSAGE, V5);
  assert.deepStrictEqual(v.errors, [], "the same passage compiles in a V5S book");
  assert.notStrictEqual(stagesHash(v), WASH_GOLDEN);
});

// ---- 5. merge (told-rules) -----------------------------------------------------------------------------------------
t("5 · merge: hands / keep are checked; a bare `at` is a warning only in a V5S book", () => {
  assert.ok(R.checkToldBeat({ stage: { layout: "solo", who: ["pat"], hands: "full" } }, "Patrick", V5).some((m) => /hands "full"/.test(m)));
  assert.deepStrictEqual(R.checkToldBeat({ stage: { layout: "solo", who: ["pat"], at: "office", hands: "empty", keep: ["card"] } }, "Patrick", V5), []);
  assert.ok(R.checkToldBeat({ events: [{ on: "office", do: "at", who: "office", keep: "card" }] }, "the office", V5).some((m) => /"keep" is a list/.test(m)));
  assert.deepStrictEqual(R.checkToldBeat({ events: [{ on: "club", do: "at" }] }, "the club", V5), [], "never a refusal");
  const bare = (ent) => R.toldWatch(ent)({ events: [{ on: "club", do: "at" }] }, "the club").filter((m) => /bare "at"/.test(m));
  assert.strictEqual(bare(V5).length, 1);
  assert.strictEqual(bare(WASH).length, 0);
  assert.strictEqual(R.isV5S(V5), true); assert.strictEqual(R.isV5S(WASH), false);
});

t("5a · merge: the beat's title / raw / own drawing landing after 60 % of the beat is a warning; early is not", () => {
  const late = (told, text) => R.toldWatch(V5)(told, text).filter((m) => /of the beat — the picture is complete only for its last third/.test(m));
  const text = "one two three four five six seven eight nine last";
  assert.ok(/title "The last word" lands on "last" at 90 %/.test(late({ events: [{ on: "last", do: "title", text: "The last word" }] }, text)[0] || ""));
  assert.deepStrictEqual(late({ events: [{ on: "two", do: "title", text: "Two words" }] }, text), []);
  assert.strictEqual(late({ events: [{ on: "nine", do: "raw", item: { kind: "burst" } }] }, text).length, 1, "a raw drawing on a late word");
  assert.strictEqual(late({ events: [{ on: "eight", do: "enter", who: "menu" }] }, text).length, 1, "an own drawing on a late word");
  assert.deepStrictEqual(late({ stage: { layout: "row", who: ["menu"] }, events: [{ on: "eight", do: "enter", who: "card" }] }, text), [], "a drawing already on the stage carries the beat");
  assert.deepStrictEqual(late({ events: [{ at: 0.8, do: "title", text: "Late" }] }, text).length, 1, "a fractional at counts too");
});

t("5b · merge: \"interchangeable\" people who differ in their hands or look are flagged; one look + empty hands is not", () => {
  const same = (ent, told, text) => R.toldWatch(ent)(told, text).filter((m) => /the narration says "/.test(m));
  const stage = { layout: "row", who: ["pat", "paul", "marcus"], at: "dorsia" };
  const w = same(V5, { stage }, "they were completely interchangeable");
  assert.ok(w.length === 1 && /differ in what they hold \(pat: card, paul: briefcase, marcus: phone\)/.test(w[0]) && /"hands": "empty"/.test(w[0]), String(w));
  assert.deepStrictEqual(same(V5, { stage: { ...stage, hands: "empty" } }, "they were completely interchangeable"), []);
  assert.deepStrictEqual(same(V5, { stage }, "they were completely different men"), [], "no sameness word, no hint");
  const looks = { ...V5, marcus: { ...V5.marcus, look: { outfit: "coat" } } };
  assert.ok(/in how they look/.test(same(looks, { stage: { ...stage, hands: "empty" } }, "they all look the same")[0] || ""));
  assert.deepStrictEqual(same(V5, { stage, events: ["pat", "paul", "marcus"].map((w0) => ({ at: 0, do: "change", who: w0, holds: "none" })) }, "they were identical"), [], "emptied by change … holds none");
});

t("5 · merge: a signature `carries` brought on stage while the narration does not name it is a warning", () => {
  const carry = (told, text, ent = V5) => R.toldWatch(ent)(told, text).filter((m) => /\(carries\)/.test(m));
  assert.strictEqual(carry({ stage: { layout: "solo", who: ["pat"], at: "office" } }, "he walks into the office").length, 1);
  assert.deepStrictEqual(carry({ stage: { layout: "solo", who: ["pat"], at: "office" } }, "he hands over his business card"), []);
  assert.deepStrictEqual(carry({ stage: { layout: "solo", who: ["pat"], at: "office" } }, "he studies the cards"), [], "a reading (plural) names it");
  assert.deepStrictEqual(carry({ stage: { layout: "solo", who: ["pat"], at: "office", hands: "empty" } }, "he walks into the office"), [], "hands empty: nothing is carried");
  const watch = R.toldWatch(V5);
  watch({ stage: { layout: "solo", who: ["pat"], at: "office" } }, "his business card");
  assert.deepStrictEqual(watch({ events: [{ on: "walks", do: "change", who: "pat", action: "point" }] }, "he walks on").filter((m) => /\(carries\)/.test(m)), [], "only when the person comes on, not every beat they stay");
});

t("5 · rules.md: a V5S book is told what `at`, keep and hands do; an older book keeps its text", () => {
  const v = R.toldSection(V5), w = R.toldSection(WASH);
  assert.ok(/A bare \\`at\\` \(no \\`who\\`\) changes NOTHING here|A bare `at` \(no `who`\) changes NOTHING here/.test(v), "the bare at");
  assert.ok(/"keep": \[ids\]/.test(v) && /"hands": "empty"/.test(v), "keep and hands");
  assert.ok(/\| `at` \| who \(a place\), keep\? \|/.test(v), "the V5S row of the events table");
  assert.ok(!/"hands": "empty"/.test(w) && /The event `at` changes the place while the things stay/.test(w), "an older book: no hands, the old sentence");
  assert.ok(!/no `who`: the plain ground again\)"/.test(w) && /\| `at` \| who \(a place\) \|/.test(w), "the table says to always name the place");
});

console.log(`\n${n} checks passed`);
