#!/usr/bin/env node
"use strict";
/**
 * test-cinema-scene-fields.js — P2-8 (2026-12-05): the scene-level cinema fields the rules ask for (lighting, atmosphere,
 * shotScale, heroMoment) reach the screen. Before: storyboard merge refused them as "unsupported field" and
 * plan-antidote never carried them, so the engine's CinemaLight / AtmosphereOverlay / hero hold never fired (foundation:
 * 0 authored). Checks: the allowed values mirror schema.ts, bad values come back to the author, merge accepts and copies
 * them, plan carries them, the rules text names where they go.
 */
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const K = require("./lib/antidote-10x-keys");

const results = [];
function test(name, fn) {
  try { fn(); results.push(true); console.log(`  PASS  ${name}`); }
  catch (e) { results.push(false); console.log(`  FAIL  ${name}\n        ${e && e.stack ? e.stack.split("\n").slice(0, 3).join("\n        ") : e}`); }
}
const src = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");

console.log("\nP2-8 — scene-level cinema fields reach the screen\n");

test("allowed values mirror schema.ts (lighting / atmosphere / shotScale enums, heroMoment boolean)", () => {
  const schema = src("src/engines/antidote/schema.ts");
  const enumOf = (re) => JSON.parse("[" + re.exec(schema)[1] + "]");
  assert.deepStrictEqual(K.CINEMA_SCENE_FIELDS.lighting, enumOf(/lightingSchema = z\.enum\(\[([^\]]+)\]/));
  assert.deepStrictEqual(K.CINEMA_SCENE_FIELDS.shotScale, enumOf(/shotScaleSchema = z\.enum\(\[([^\]]+)\]/));
  assert.deepStrictEqual(K.CINEMA_SCENE_FIELDS.atmosphere, enumOf(/atmosphere: z\.enum\(\[([^\]]+)\]/));
  assert.ok(/heroMoment: z\.boolean\(\)/.test(schema));
});

test("bad values come back to the author; good ones are silent", () => {
  assert.deepStrictEqual(K.cinemaFieldProblems({ lighting: "neonNight", atmosphere: "rain", shotScale: "closeUp", heroMoment: true }), []);
  const p = K.cinemaFieldProblems({ lighting: "moody", atmosphere: "smoke", heroMoment: "yes" });
  assert.strictEqual(p.length, 3);
  assert.ok(/lighting "moody"/.test(p[0]) && /noirSpotlight/.test(p[0]));
  assert.deepStrictEqual(K.cinemaFieldProblems({}), []);
});

test("storyboard merge accepts them (no 'unsupported field'), validates and copies them into art.json", () => {
  const s = src("scripts/storyboard.js");
  assert.ok(/\.\.\.ALL_10X_KEYS, \.\.\.CINEMA_SCENE_KEYS, "told", "place"\]/.test(s), "KNOWN carries the cinema keys");
  assert.ok(/cinemaFieldProblems\(a\)\) P\(i, m\)/.test(s), "values are validated");
  assert.ok(/CINEMA_SCENE_KEYS\.filter\(\(ck\) => a\[ck\] != null\)/.test(s), "art.json beat copies them");
});

test("plan-antidote carries valid values onto the scene", () => {
  const s = src("scripts/plan-antidote.js");
  assert.ok(/for \(const \[k, allowed\] of Object\.entries\(CINEMA_SCENE_FIELDS\)\)/.test(s));
  assert.ok(/allowed\.includes\(A\[k\]\)\) out\[k\] = A\[k\]/.test(s));
});

test("rules text says where lighting / heroMoment go (top level of the beat)", () => {
  const CR = require("./lib/cinema-rules");
  const t = CR.cinemaRulesBlock({ book: { engineProfile: {} }, illustrated: true, heroMoments: [{ title: "Seldon's vault", beats: [10, 12], whyIconic: "x", visualTreatment: "three angles of the vault" }] });
  assert.ok(/`lighting` at the TOP LEVEL of the beat/.test(t));
  assert.ok(/"heroMoment": true/.test(t));
});

const failed = results.filter((r) => !r).length;
if (failed) { console.log(`\n${failed} of ${results.length} cinema-field tests FAILED.`); process.exit(1); }
console.log(`\nAll ${results.length} cinema-field tests passed.`);
