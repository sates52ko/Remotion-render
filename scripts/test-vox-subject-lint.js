#!/usr/bin/env node
"use strict";
/**
 * test-vox-subject-lint.js — a Vox image subject that frames a body part instead of the person is named at merge
 * (2026-12-07, north-woods: 9 of 224 subjects led with hands; both the blind mute test sampled read NONE). Report only.
 */
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const L = require("./lib/vox-subject-lint");

const results = [];
function test(name, fn) {
  try { fn(); results.push(true); console.log(`  PASS  ${name}`); }
  catch (e) { results.push(false); console.log(`  FAIL  ${name}\n        ${e && e.stack ? e.stack.split("\n").slice(0, 3).join("\n        ") : e}`); }
}
console.log("\nVox — body part, not the person\n");

test("north-woods' real subjects that lead with a body part are found", () => {
  for (const s of [
    "a hand in a pink chintz cuff pressed to a chest, damp mossy woods blurred behind, eyes out of frame, 1780s New England",
    "a painter's hands trembling on brushes at an easel by a window, metal leg braces on the legs below the smock",
    "close-up of gloved hands tying a thin thread to a brass candlestick in a dim parlor, no face, 1900s",
    "close-up of a woman's gloved hands in 1950s style gripping a leather purse clasp, knuckles white, no face",
    "Two pairs of hands side by side on an orchard fence rail",
    "cinematic editorial still: hands counting coins from an envelope on a desk under a lamp",
  ]) assert.ok(L.leadingBodyPart(s), s);
});

test("the person in the picture is not reported (possessive, the person first, look-alike words)", () => {
  for (const s of [
    "a woman in a pink chintz gown alone in mossy woods, her hand pressed to her chest, face turned away",
    "a man rubs his eyes at a kitchen table at dawn",
    "an old man shields his eyes from the sun on a porch",
    "the handbook open on a desk under a lamp",
    "a handsome soldier at the orchard gate",
    "footsteps in fresh snow leading to a cabin",
  ]) assert.strictEqual(L.leadingBodyPart(s), null, s);
});

test("bodyPartSubjects reads image and compare subjects; the line names beats and the fix", () => {
  const r = L.bodyPartSubjects([
    { i: 77, design: { type: "imagefocus", image: { subject: "a hand in a pink cuff pressed to a chest" } } },
    { i: 78, design: { type: "imagefocus", image: { subject: "a woman alone at a cabin window" } } },
    { i: 79, design: { type: "compare", compare: { left: { subject: "a farmhouse in 1780" }, right: { subject: "hands on a fence rail" } } } },
    { i: 80, design: { type: "statement", image: null } },
  ]);
  assert.deepStrictEqual(r.map((x) => `${x.i}:${x.part}`), ["77:hand", "79:hands"]);
  const line = L.bodyPartLine(r);
  assert.ok(/2 image subject\(s\)/.test(line) && /beats 77, 79/.test(line) && /report only/.test(line));
  assert.strictEqual(L.bodyPartLine([]), null);
});

test("merge wires it and the image rule says the person is in the picture", () => {
  const sb = fs.readFileSync(path.join(__dirname, "storyboard.js"), "utf8");
  assert.ok(/SL\.bodyPartLine\(SL\.bodyPartSubjects\(emitted\.beats\.map/.test(sb));
  assert.ok(/The PERSON is in\nthe picture/.test(sb.replace(/\r/g, "")));
});

const failed = results.filter((r) => !r).length;
if (failed) { console.log(`\n${failed} of ${results.length} subject-lint tests FAILED.`); process.exit(1); }
console.log(`\nAll ${results.length} subject-lint tests passed.`);
