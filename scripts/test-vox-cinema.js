#!/usr/bin/env node
"use strict";
/**
 * test-vox-cinema.js — an author can reach the Vox cinema modes (2026-12-05). Before: the four scenes in
 * src/engines/vox/cinema.tsx drew only under the film-wide meta.artDirection switch, storyboard merge refused the types
 * and plan-vox never planned them. Checks every hop: the rules name them, the merge accepts + validates them, plan-vox
 * plans the plate / second half / isolated object as images and carries the props, the engine draws a cinema beat
 * without the switch. Opt-in: plan-vox on the-remains-of-the-day's designs without a cinema beat gave a byte-identical
 * config (checked by hand 2026-12-05; the source checks below hold the shape).
 */
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const VC = require("./lib/vox-cinema");

const results = [];
function test(name, fn) {
  try { fn(); results.push(true); console.log(`  PASS  ${name}`); }
  catch (e) { results.push(false); console.log(`  FAIL  ${name}\n        ${e && e.stack ? e.stack.split("\n").slice(0, 3).join("\n        ") : e}`); }
}
const src = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");

console.log("\nVox cinema modes — authored, planned, drawn\n");

test("the four types match the engine's CINEMA_SCENES", () => {
  const m = /CINEMA_SCENES[^=]*=\s*\{([^}]+)\}/.exec(src("src/engines/vox/cinema.tsx"));
  const keys = [...m[1].matchAll(/(\w+):/g)].map((x) => x[1]).sort();
  assert.deepStrictEqual(keys, [...VC.CINEMA_TYPES].sort());
});

test("merge validation: each mode says what it needs; a complete design is silent; non-cinema types untouched", () => {
  assert.deepStrictEqual(VC.cinemaDesignProblems({ type: "imagefocus" }), []);
  assert.deepStrictEqual(VC.cinemaDesignProblems({ type: "cinemaPanel", image: { subject: "a butler polishes silver at dawn" }, cinema: { camera: "pushIn" } }), []);
  assert.ok(VC.cinemaDesignProblems({ type: "cinemaPanel" }).some((p) => /image\.subject missing/.test(p)));
  assert.ok(VC.cinemaDesignProblems({ type: "cinemaPanel", image: { subject: "x y z" }, cinema: { camera: "zoom" } }).some((p) => /camera "zoom"/.test(p)));
  const split = VC.cinemaDesignProblems({ type: "cinemaSplit", image: { subject: "a" }, cinema: {} });
  assert.ok(split.some((p) => /right\.subject/.test(p)) && split.some((p) => /leftLabel/.test(p)));
  assert.deepStrictEqual(VC.cinemaDesignProblems({ type: "cinemaSplit", image: { subject: "a" }, cinema: { leftLabel: "1922", right: { subject: "b", label: "1956" } } }), []);
  assert.ok(VC.cinemaDesignProblems({ type: "cinemaStatement", image: { subject: "a" }, cinema: { card: "one two three four five six seven eight nine ten eleven twelve thirteen" } }).some((p) => /13 words/.test(p)));
  assert.ok(VC.cinemaDesignProblems({ type: "cinemaAnnotatedSplit", image: { subject: "a" }, cinema: { leftLabel: "a", right: { subject: "b", label: "c" } } }).some((p) => /Notes missing/.test(p)));
});

test("rules text names the modes and their fields (Vox rules.md)", () => {
  const t = VC.cinemaRulesBlock();
  for (const k of VC.CINEMA_TYPES) assert.ok(t.includes(k), k);
  assert.ok(/25–45% of the visual beats/.test(t) && !/at most 1 beat in 4/.test(t) && /≤ 12 words/.test(t), "Melies 3A: the cinema budget is 25-45 %");
  const sb = src("scripts/storyboard.js");
  assert.ok(/require\("\.\/lib\/vox-cinema"\)\.cinemaRulesBlock\(\)/.test(sb), "the Vox rules embed the block");
  assert.ok(/\|flow\|cinemaPanel\|cinemaSplit\|cinemaStatement\|cinemaAnnotatedSplit"/.test(sb), "the output schema lists the types");
});

test("merge accepts the types and validates them", () => {
  const sb = src("scripts/storyboard.js");
  assert.ok(/"reveal", "cinemaPanel", "cinemaSplit", "cinemaStatement", "cinemaAnnotatedSplit"\]\);/.test(sb) || /"cinemaPanel", "cinemaSplit", "cinemaStatement", "cinemaAnnotatedSplit"\]\);\n\s+let withImage/.test(sb), "TYPES");
  assert.ok(/vox-cinema"\)\.cinemaDesignProblems\(d\)\) P\(i, m\)/.test(sb));
});

test("plan-vox: an authored cinema type is kept, its pictures planned, its props carried", () => {
  const pv = src("scripts/plan-vox.js");
  assert.ok(/const CINEMA_TYPES = new Set\(\["cinemaPanel", "cinemaSplit", "cinemaStatement", "cinemaAnnotatedSplit"\]\)/.test(pv));
  assert.ok(/IMAGE_TYPES = new Set\(\[[^\]]*\.\.\.CINEMA_TYPES\]\)/.test(pv), "never demoted to imagefocus");
  assert.ok(/designAuthored\[i\] && CINEMA_TYPES\.has\(d\.type\) && d\.image && d\.image\.subject\) type = d\.type/.test(pv));
  assert.ok(/addImg\("", d\.image\.subject, "card"\)/.test(pv) && /addImg\("-b", c\.right\.subject, "card"\)\.path/.test(pv) && /addImg\("-obj", c\.cut\.subject, "cutout"\)\.cut/.test(pv));
  assert.ok(/props\.cinema = cinema;/.test(pv));
});

test("engine: a cinema beat draws without the film-wide artDirection switch", () => {
  const ix = src("src/engines/vox/index.tsx");
  assert.ok(/const S = CINEMA_SCENES\[beat\.type\] \|\| SCENES\[beat\.type\] \|\| StatementScene;/.test(ix));
  assert.ok(/config\.meta\.audio \? <Audio src=\{staticFile\(config\.meta\.audio\)\} \/> : null/.test(ix), "a silent still never calls staticFile(null)");
});

test("text over no picture (2026-12-07): a text beat that names a person of the book is reported; questions without a name, image beats and pronouns are not", () => {
  const cast = { mistress: { name: "The mistress" }, charles: { name: "Major Charles Osgood" }, narrator: { name: "Narrator" } };
  const beats = [
    { i: 21, narration: "beneath her stoic silence, the mistress hides her love", design: { type: "statement" } },
    { i: 34, narration: "Osgood turns her sanctuary into a slaughterhouse", design: { type: "quote" } },
    { i: 40, narration: "the mistress at the window", design: { type: "imagefocus", image: { subject: "a woman at a cabin window" } } },
    { i: 41, narration: "she hides it from everyone", design: { type: "statement" } },
    { i: 42, narration: "what does a house remember?", design: { type: "question" } },
    { i: 43, narration: "the mistress waits", design: { type: "cinemaStatement", image: { subject: "a woman alone in a cabin loft" }, cinema: { card: "She waits" } } },
  ];
  const r = VC.textOnlyPeople({ beats, cast });
  assert.deepStrictEqual(r.map((x) => x.i), [21, 34]);
  assert.deepStrictEqual(r[1].who, ["Major Charles Osgood"], "a surname alone finds the person; 'major' is not a name");
  assert.ok(/2 of 274 beats/.test(VC.textOnlyPeopleLine(r, 274)) && /cinemaStatement/.test(VC.textOnlyPeopleLine(r, 274)));
  assert.strictEqual(VC.textOnlyPeopleLine([], 274), null);
  assert.deepStrictEqual(VC.textOnlyPeople({ beats, cast: {} }), [], "no cast: nothing to compare");
});

test("merge wires it (Vox beats.json carries the narration as `text`) and the Coverage rule points text-about-someone to cinemaStatement", () => {
  const sb = src("scripts/storyboard.js");
  assert.ok(/VC\.textOnlyPeople\(\{ beats: emitted\.beats\.map\(\(e\) => \(\{ i: e\.i, narration: e\.narration \|\| e\.text,/.test(sb));
  assert.ok(/When the line is ABOUT someone of the book/.test(sb) && /`cinemaStatement` \(the plate shows who and where/.test(sb.replace(/\\`/g, "`")));
  assert.ok(/withImageNotCard > out\.length \* 0\.9/.test(sb), "a cinemaStatement does not count toward 'almost every beat is imagefocus'");
  assert.ok(/test\(String\(e\.narration \|\| e\.text \|\| ""\)\)/.test(sb), "the Vox place hint reads the narration too");
});

const failed = results.filter((r) => !r).length;
if (failed) { console.log(`\n${failed} of ${results.length} Vox cinema tests FAILED.`); process.exit(1); }
console.log(`\nAll ${results.length} Vox cinema tests passed.`);
