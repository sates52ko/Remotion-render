#!/usr/bin/env node
"use strict";
/**
 * test-asr-names.js — ASR name garbles are found before authoring (2026-12-07, north-woods shipped "Arasmus" for
 * Erasmus Nash — said once, and the cast only had "Nash" — plus "Anna" / "Norah", which plan-bible had suggested and
 * nobody acted on). Checks: the source brief's full names count, a single mention one letter off is suggested,
 * possessives are not garbles, plan-bible passes it all, storyboard prep says it again.
 */
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const V = require("./lib/vtt-names");

const results = [];
function test(name, fn) {
  try { fn(); results.push(true); console.log(`  PASS  ${name}`); }
  catch (e) { results.push(false); console.log(`  FAIL  ${name}\n        ${e && e.stack ? e.stack.split("\n").slice(0, 3).join("\n        ") : e}`); }
}
console.log("\nASR names — found before authoring\n");

// north-woods' own lines (config.vox.json beat texts, names as shipped)
const NW = " As she reads the names of ghosts she shouldn't know Alice on F and William plus Arasmus. Anna holds the lamp. Anna waits. " +
  "Anna listens. Anna sees it. Anna knows. Norah walks the orchard. Norah counts. Norah stops. Norah reads. Norah runs. Alice's letters. Alice's room. Alice's bed. Alice's dress. ";
const CAST = ["Ana", "Nora", "Alice Osgood", "Nash", "William Henry Teale"];

test("the old call (cast only, ≥ 2 mentions) misses Arasmus — the shipped bug", () => {
  const r = V.suggestNameMismatches(NW, CAST, { maxDistance: 2, minMentions: 2 }).map((m) => m.asrToken);
  assert.ok(!r.includes("Arasmus"));
});

test("with the brief's full name and singleMaxDistance 1: Arasmus → Erasmus; Anna, Norah still found; Alice's is Alice", () => {
  const r = V.suggestNameMismatches(NW, [...CAST, "Erasmus Nash"], { maxDistance: 2, minMentions: 2, singleMaxDistance: 1 });
  const pairs = r.map((m) => `${m.asrToken}->${m.castName}`);
  assert.ok(pairs.includes("Arasmus->Erasmus"), pairs.join(","));
  assert.ok(pairs.includes("Anna->Ana") && pairs.includes("Norah->Nora"), pairs.join(","));
  assert.ok(!r.some((m) => /'s$/.test(m.asrToken)), "a possessive is the name itself");
});

test("a single mention two letters off, or a short word, is not suggested (noise stays out)", () => {
  const r = V.suggestNameMismatches(" Arosmas came. Ann left. ", ["Erasmus", "Ana"], { maxDistance: 2, minMentions: 2, singleMaxDistance: 1 });
  assert.deepStrictEqual(r, []);
  assert.deepStrictEqual(V.suggestNameMismatches(" Arasmus came. ", ["Erasmus"], { maxDistance: 2, minMentions: 2 }), [], "default: single mentions off");
});

test("plan-bible adds the source brief's people and cast aliases, singleMaxDistance 1", () => {
  const s = fs.readFileSync(path.join(__dirname, "plan-bible.js"), "utf8");
  assert.ok(/briefPeople\(brief\)\.map\(\(p\) => p\.name\)/.test(s) && /singleMaxDistance: 1/.test(s) && /c\.aliases/.test(s));
});

test("storyboard prep says the garbles still in the narration again, before authoring (report only)", () => {
  const s = fs.readFileSync(path.join(__dirname, "storyboard.js"), "utf8");
  assert.ok(/ASR names still in the narration/.test(s) && /VN\.suggestNameMismatches\(text, names, \{ maxDistance: 2, minMentions: 2, singleMaxDistance: 1 \}\)/.test(s));
  assert.ok(/catch \{ \/\* a report: never stops prep \*\/ \}/.test(s));
});

const failed = results.filter((r) => !r).length;
if (failed) { console.log(`\n${failed} of ${results.length} ASR-name tests FAILED.`); process.exit(1); }
console.log(`\nAll ${results.length} ASR-name tests passed.`);
