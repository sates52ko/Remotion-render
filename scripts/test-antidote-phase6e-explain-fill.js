#!/usr/bin/env node
/**
 * test-antidote-phase6e-explain-fill.js — the merge FILLS what explains-lint finds missing (drafts), the Character /
 * Place Bible prompt lock, the preview / package report rows, and the CI tsc comparator. Pure node (seconds).
 * Run: node scripts/test-antidote-phase6e-explain-fill.js
 */
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const assert = require("assert");
const ROOT = path.resolve(__dirname, "..");
const EA = require("./lib/explain-assets");
const B = require("./lib/build-10x-prompts");

let passed = 0, failed = 0;
const tests = [];
const test = (n, f) => tests.push([n, f]);

const bible = {
  world: { era: "1950s English country house" },
  places: { "darlington-hall": { name: "Darlington Hall", look: "a grey stone manor with tall sash windows and a gravel forecourt" } },
  cast: { stevens: { name: "Mr Stevens", look: "a tall thin butler in a black tailcoat, grey hair combed flat" } },
  signatureObjects: [{ key: "ford", name: "the Ford", look: "a dark green 1930s Ford saloon with chrome headlamps" }],
};
const chainBeat = {
  i: 7, narration: "Fear floods the body with adrenaline, which narrows attention until only the threat is left.",
  shotIntent: { job: "mechanism-flow" },
  mechanismChain: { steps: [{ label: "Fear", image: "scenes/demo/fear.png" }, { label: "Adrenaline", detail: "the body floods" }, { label: "Narrowed attention", image: { path: "scenes/demo/narrow.png" } }] },
};

test("1. an explain device's referenced picture with no assetRequest gets a DRAFTED prompt (beat unchanged)", () => {
  const before = JSON.stringify(chainBeat);
  const r = B.buildPrompts10x({ slug: "demo", beats: [chainBeat], pack: { artLock: "gouache" }, durationMin: 30 });
  const ids = r.scenes.map((s) => s.id).sort();
  assert.deepStrictEqual(ids, ["fear", "narrow"]);
  const fear = r.scenes.find((s) => s.id === "fear");
  assert.strictEqual(fear.drafted, "mechanismChain.steps[0]");
  assert.ok(/Fear/.test(fear.prompt) && /no text/.test(fear.prompt), fear.prompt);
  assert.strictEqual(r.missingRefs.length, 0, "the references are filled, not reported missing");
  assert.ok(r.advisories.some((a) => a.kind === "drafted"));
  assert.strictEqual(JSON.stringify(chainBeat), before, "authorship: the beat is never changed");
  assert.ok(B.collectReferencedImages([chainBeat]).includes("scenes/demo/narrow.png"), "{path} images are collected");
});

test("2. an author's own assetRequest wins over a draft; on disk = not drafted", () => {
  const beat = { ...chainBeat, assetRequests: [{ id: "fear", prompt: "a racing heart drawn as a red engine" }] };
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "p6e-"));
  fs.mkdirSync(path.join(tmp, "scenes", "demo"), { recursive: true });
  fs.writeFileSync(path.join(tmp, "scenes", "demo", "narrow.png"), "x");
  const r = B.buildPrompts10x({ slug: "demo", beats: [beat], pack: {}, durationMin: 30, publicRoot: tmp });
  assert.deepStrictEqual(r.scenes.map((s) => [s.id, !!s.drafted]), [["fear", false]]);
  assert.ok(/red engine/.test(r.scenes[0].prompt));
});

test("3. Character / Place Bible lock: the same entity carries the same words every time; people not on minorHarm", () => {
  const a = EA.continuityOf("the forecourt of Darlington Hall at dawn", {}, bible);
  const b = EA.continuityOf("rain on the windows of darlington hall", {}, bible);
  assert.ok(a.tail.includes("Darlington Hall: a grey stone manor") && a.tail === b.tail, "deterministic");
  assert.ok(a.tail.includes("world: 1950s English country house"));
  const c = EA.continuityOf("Stevens polishes the silver beside the Ford", { place: "darlington-hall" }, bible);
  assert.deepStrictEqual(c.refs, ["place:darlington-hall", "cast:stevens", "object:ford"]);
  const mh = EA.continuityOf("Stevens polishes the silver", {}, bible, { minorHarm: true });
  assert.ok(!mh.refs.some((r) => r.startsWith("cast:")), "no people on a minorHarm book");
  const r = B.buildPrompts10x({ slug: "demo", beats: [{ i: 1, annotatedScene: {}, assetRequests: [{ id: "hall", prompt: "Darlington Hall under snow" }, { id: "own", prompt: "Darlington Hall", continuity: false }] }], pack: {}, durationMin: 30, bible });
  assert.deepStrictEqual(r.scenes.find((s) => s.id === "hall").continuity, ["place:darlington-hall"]);
  assert.ok(!r.scenes.find((s) => s.id === "own").continuity, "continuity:false opts out");
  assert.ok(EA.continuityOf("an empty field", {}, null).tail === "", "no bible, no tail");
});

test("4. worklist: drafted mechanismSpec + the pictures to add, for explain beats that are not ready", () => {
  const words = { i: 9, narration: "Because the steward lies, the house loses its trust.", shotIntent: { job: "mechanism-flow" }, mechanismChain: { steps: [{ label: "A lie" }, { label: "Doubt" }, { label: "Lost trust" }] } };
  const w = EA.explainWorklist([chainBeat, words, { i: 10, narration: "x" }], { slug: "demo", bible });
  assert.strictEqual(w.explainBeats, 2);
  const it = w.items.find((x) => x.beat === 9);
  assert.deepStrictEqual(it.draftSpec && [it.draftSpec.cause, it.draftSpec.effect, it.draftSpec.from], ["A lie", "Lost trust", "device"]);
  assert.strictEqual(it.pictures.length, 3);
  assert.ok(it.pictures[0].path.startsWith("scenes/demo/b9-mechanismChain-"));
  const n = EA.draftMechanismSpec({ narration: "The house loses its trust because the steward lies." });
  assert.deepStrictEqual([n.cause, n.effect, n.from], ["the steward lies", "The house loses its trust", "narration"]);
  const md = EA.worklistMd(w, "demo");
  assert.ok(/Explain-ready: \*\*\d\/2\*\*/.test(md) && /draft mechanismSpec/.test(md));
  const sb = fs.readFileSync(path.join(ROOT, "scripts/storyboard.js"), "utf8");
  assert.ok(/explains-worklist\.md/.test(sb) && /explainWorklist/.test(sb) && /\n\s+bible,\n/.test(sb), "merge writes the worklist and passes the bible");
});

test("5. report rows: preview-ready (explains-lint + first 30 s, advisory) and the YPP dossier in the upload bundle", () => {
  const pr = fs.readFileSync(path.join(ROOT, "scripts/preview-ready.js"), "utf8");
  assert.ok(/explain beats draw HOW \(explains-lint, report-only\)/.test(pr) && /first 30 s \(first-30s, report-only\)/.test(pr));
  assert.ok((pr.match(/report-only\)", advisory: true, ok: true/g) || []).length >= 4, "never a block");
  const pk = fs.readFileSync(path.join(ROOT, "scripts/package-youtube.js"), "utf8");
  assert.ok(/ypp-dossier\.md/.test(pk) && /never a block/.test(pk));
  const F = require("./lib/first-30s");
  const cues = F.cuesFromVtt("WEBVTT\n\n00:00:00.400 --> 00:00:03.000\n<c>In</c> 1956 a butler\n\n00:00:03.000 --> 00:00:06.000\nIn 1956 a butler\ndrives west\n");
  assert.deepStrictEqual(cues.map((c) => c.text), ["In 1956 a butler", "drives west"]);
  const skill = fs.readFileSync(path.join(ROOT, ".claude/skills/preview-hazirla/SKILL.md"), "utf8");
  assert.ok(/Açıklayan sahne \/ ilk 30 sn/.test(skill), "the hand-off template carries the line");
});

test("6. CI tsc: only a NEW error signature fails; line moves are not new", () => {
  const T = require("./ci-tsc");
  const head = T.parseTsc("src/a.tsx(30,4): error TS2322: Type x.\n  detail\nsrc/b.ts(1,1): error TS6133: unused.\n");
  const base = T.parseTsc("src/a.tsx(9,4): error TS2322: Type x. detail\n");
  const r = T.newErrors(head, base);
  assert.deepStrictEqual(r.fresh.map((e) => e.file), ["src/b.ts"]);
  assert.strictEqual(T.newErrors(base, head).fixed, 1);
  const wf = fs.readFileSync(path.join(ROOT, ".github/workflows/typecheck.yml"), "utf8");
  assert.ok(/ci\/typecheck\/\*\*/.test(wf) && /ci-tsc\.js --base=/.test(wf) && !/god-mode"\s*$/m.test(wf));
});

(async () => {
  for (const [n, f] of tests) {
    try { await f(); passed++; console.log(`  ✓ ${n}`); } catch (e) { failed++; console.log(`  ✗ ${n}\n    ${e && e.stack ? e.stack.split("\n").slice(0, 3).join("\n    ") : e}`); }
  }
  console.log(failed ? `${failed} failed, ${passed} passed` : `All ${passed} Antidote Phase 6E (explain fill) tests passed.`);
  process.exit(failed ? 1 : 0);
})();
