#!/usr/bin/env node
/** test-qa-melies-craft.js - Melies 3C: the six Area-8 craft checks (Antidote scenes + Vox beats), explains-lint state-delta + Vox causal routing, cinema-audit wiring. Report only. */
"use strict";
const assert = require("assert");
const C = require("./lib/qa-melies-craft");
const EL = require("./lib/explains-lint");
let passed = 0, failed = 0;
const test = (n, f) => { try { f(); passed++; console.log(`  ok   ${n}`); } catch (e) { failed++; console.log(`  FAIL ${n}\n       ${e.message.split("\n")[0]}`); } }
const sc = (i, extra = {}) => ({ id: `scene-${i}`, fromFrame: i * 100, durationFrames: 100, ...extra });
const film = (n, f) => ({ meta: {}, scenes: Array.from({ length: n }, (_, i) => sc(i, f(i))) });
const has = (r, code) => r.findings.some((x) => x.code === code);

test("1. UNMOTIVATED_TRANSITION_SPAM: < 50 % hard cuts on >= 10 transitions (a modulo blur) is flagged; a motivated film is not", () => {
  const spam = C.meliesCraft(film(14, (i) => ({ transition: { type: i % 2 ? "blurCut" : "dissolve", frames: 10 } })));
  assert.ok(has(spam, "UNMOTIVATED_TRANSITION_SPAM") && spam.summary.hardCutShare < 0.5);
  const ok = C.meliesCraft(film(14, (i) => (i % 5 === 0 ? { transition: { type: "dissolve", frames: 10 } } : {})));
  assert.ok(!has(ok, "UNMOTIVATED_TRANSITION_SPAM"));
  const few = C.meliesCraft(film(6, () => ({ transition: { type: "dissolve" } })));
  assert.ok(!has(few, "UNMOTIVATED_TRANSITION_SPAM"), "fewer than 10 transitions: too few to judge");
  const vox = C.meliesCraft({ beats: Array.from({ length: 13 }, (_, i) => ({ i, id: `b${i}`, type: "imagefocus", durationFrames: 100, transition: { type: "blurCut" } })) });
  assert.ok(has(vox, "UNMOTIVATED_TRANSITION_SPAM"), "works on Vox beats");
});

test("2. NO_BASELINE_CONTRAST: a marked look (roll / smash / 2.39:1) > 2 in a row or > 20 % of the film", () => {
  const run = C.meliesCraft(film(12, (i) => (i >= 3 && i <= 5 ? { roll: 6 } : {})));
  assert.ok(has(run, "NO_BASELINE_CONTRAST") && run.summary.longestMarkedRun === 3);
  const share = C.meliesCraft(film(10, (i) => (i % 3 === 0 ? { transition: { type: "cut", cutKind: "smash" } } : i === 1 ? { ratioSwitch: "2.39:1" } : {})));
  assert.ok(has(share, "NO_BASELINE_CONTRAST"), `${share.summary.markedShare}`);
  const fine = C.meliesCraft(film(12, (i) => (i === 4 ? { ratioSwitch: { to: "2.39:1" } } : i === 9 ? { camera: { dutch: true } } : {})));
  assert.ok(!has(fine, "NO_BASELINE_CONTRAST"), "two isolated marked beats among level ones are the intended use");
});

const duo = (i, ax, bx, extra = {}) => sc(i, { cutoutStage: { backdrop: { image: "b" }, actors: [{ id: "anna", image: "a", x: ax, y: 700 }, { id: "ben", image: "b", x: bx, y: 700 }] }, ...extra });
test("3. AXIS_FLIP_180: consecutive two-person beats swapping the pair's sides; a wide / neutral beat in between resets", () => {
  const flip = C.meliesCraft({ scenes: [duo(0, 500, 1300), duo(1, 1300, 500)] });
  assert.ok(has(flip, "AXIS_FLIP_180"));
  const same = C.meliesCraft({ scenes: [duo(0, 500, 1300), duo(1, 450, 1350)] });
  assert.ok(!has(same, "AXIS_FLIP_180"), "same sides = the line is kept");
  const wide = C.meliesCraft({ scenes: [duo(0, 500, 1300), sc(1, { shotScale: "wide" }), duo(2, 1300, 500)] });
  assert.ok(!has(wide, "AXIS_FLIP_180"), "a neutral beat between resets the axis");
  const wide2 = C.meliesCraft({ scenes: [duo(0, 500, 1300), duo(1, 1300, 500, { shotScale: "wide" })] });
  assert.ok(!has(wide2, "AXIS_FLIP_180"), "a wide two-person beat is the neutral");
});

test("4. DEAD_STRETCH_ON_NON_HERO: a > 4 s drought counts, a heroMoment / staticHold beat does not", () => {
  const long = (extra) => ({ scenes: [{ id: "a", fromFrame: 0, durationFrames: 300, ...extra }, { id: "b", fromFrame: 300, durationFrames: 300 }] });
  const r = C.meliesCraft(long({}));
  assert.ok(r.summary.deadOnNonHero >= 2 && has(r, "DEAD_STRETCH_ON_NON_HERO"));
  const hero = C.meliesCraft(long({ heroMoment: true }));
  const hold = C.meliesCraft(long({ staticHold: true }));
  assert.strictEqual(hero.summary.deadOnNonHero, r.summary.deadOnNonHero - 1, "a hero moment is exempt");
  assert.strictEqual(hold.summary.deadOnNonHero, r.summary.deadOnNonHero - 1, "a static hold is exempt");
});

test("5. MOOD_BUZZWORD_PROMPT: mood words with no physical light; concrete light passes; prompts.10x.json and Vox image prompts are read", () => {
  const bad = C.meliesCraft({ scenes: [sc(0, { images: [{ prompt: "a man in a room, cinematic lighting, 8k, masterpiece" }] })] });
  assert.ok(has(bad, "MOOD_BUZZWORD_PROMPT"));
  const good = C.meliesCraft({ scenes: [sc(0, { images: [{ prompt: "a man in a room, dramatic atmosphere, one bulb overhead, hard shadow to the right" }] })] });
  assert.ok(!has(good, "MOOD_BUZZWORD_PROMPT"), "a named source and direction makes the mood word concrete");
  const file = C.meliesCraft({ scenes: [sc(0)] }, { prompts: { scenes: [{ id: "scene-0", prompt: "a harbour, filmic, masterpiece" }] } });
  assert.ok(has(file, "MOOD_BUZZWORD_PROMPT") && file.summary.promptsChecked === 1, "prompts.10x.json content");
  const vox = C.meliesCraft({ beats: [{ i: 0, type: "imagefocus", durationFrames: 100, image: { prompt: "a street at night, dramatic atmosphere" } }] });
  assert.ok(has(vox, "MOOD_BUZZWORD_PROMPT"), "a Vox beat's image prompt");
  assert.ok(!C.BUZZ.test("a quiet kitchen, window light from the left"));
});

test("6. EXPLAINS_CEILING: reports readyOfAll and the causal beats staged as a place", () => {
  const cfg = { scenes: [sc(0, { narration: "He quit because the debt grew.", cutoutStage: { backdrop: { image: "b" }, actors: [] } }), sc(1, { mechanismChain: { steps: [{ label: "debt", image: "d.png" }, { label: "stress", image: "s.png" }, { label: "quit", image: "q.png" }] } }), sc(2)] };
  const r = C.meliesCraft(cfg);
  assert.ok(has(r, "EXPLAINS_CEILING"));
  assert.strictEqual(r.summary.causalOpportunities, 1);
  assert.ok(r.summary.readyOfAll > 0 && r.summary.readyOfAll <= 1);
  const caps = C.meliesCraft({ captions: [{ startFrame: 0, endFrame: 100, text: "It fell apart because nobody listened." }], scenes: [sc(0, { cutoutStage: { backdrop: { image: "b" }, actors: [] } })] });
  assert.strictEqual(caps.summary.causalOpportunities, 1, "narration read from the captions when the scene has none");
});

test("7. explains-lint STATE_DELTA_MISSING: same image or >= 80 % word overlap on beforeAfterWipe / comparisonGrid", () => {
  const same = EL.lintScene({ id: "s", beforeAfterWipe: { before: { label: "BEFORE", headline: "x", image: "a.png" }, after: { label: "AFTER", headline: "y", image: "a.png" } } });
  assert.ok(same.problems.some((p) => /STATE_DELTA_MISSING.*SAME picture/.test(p)) && !same.ready);
  const words = EL.lintScene({ id: "s", beforeAfterWipe: { before: { label: "A", headline: "Savings grow slowly every month", image: "a.png" }, after: { label: "B", headline: "Savings grow slowly every month", image: "b.png" } } });
  assert.ok(words.problems.some((p) => /same thing on both sides/.test(p)), words.problems.join("|"));
  const cg = EL.lintScene({ id: "s", comparisonGrid: { columns: [{ heading: "Debt snowball payments", bullets: ["smallest balance first"], image: "a.png" }, { heading: "Debt snowball payments", bullets: ["smallest balance first"], image: "b.png" }] } });
  assert.ok(cg.problems.some((p) => /STATE_DELTA_MISSING/.test(p)));
  const real = EL.lintScene({ id: "s", beforeAfterWipe: { before: { label: "BEFORE", headline: "Cash trapped in a drawer", image: "a.png" }, after: { label: "AFTER", headline: "Interest compounds in the bank", image: "b.png" } } });
  assert.ok(!real.problems.some((p) => /STATE_DELTA/.test(p)), "two real states are clean");
  assert.deepStrictEqual(EL.stateDeltaProblems({ annotatedScene: {} }), []);
});

test("8. causalOpportunity routes a VOX imagefocus / statement beat to flow / network / trendline / compare / cinemaSplit", () => {
  const v = (type, narration, extra = {}) => EL.causalOpportunity({ i: 1, type, narration, ...extra });
  const cause = v("imagefocus", "The bank failed because depositors panicked.");
  assert.ok(cause && cause.engine === "vox" && /flow/.test(cause.suggest), JSON.stringify(cause));
  const cmp = v("statement", "Their city was growing whereas ours was shrinking.");
  assert.ok(cmp && cmp.kind === "compare" && /cinemaSplit/.test(cmp.suggest));
  const data = v("imagefocus", "Prices rose 40 percent in a single year.");
  assert.ok(data && data.kind === "data" && /trendline/.test(data.suggest));
  const net = v("imagefocus", "Every firm was connected to the same three banks.");
  assert.ok(net && /network/.test(net.suggest));
  assert.strictEqual(v("cinemaSplit", "because it changed"), null, "a beat already staged with a split is not an opportunity");
  assert.strictEqual(v("flow", "because it changed"), null);
  assert.strictEqual(v("imagefocus", "A quiet morning in the harbour."), null);
  assert.ok(EL.causalOpportunity({ cutoutStage: { actors: [] }, narration: "He left because she asked." }), "the Antidote path is unchanged");
});

test("9. explain-assets worklist carries Vox opportunities (the storyboard merge writes explains-worklist for a Vox book)", () => {
  const EA = require("./lib/explain-assets");
  const w = EA.explainWorklist([{ i: 3, type: "imagefocus", narration: "Rents doubled, so families left." }, { i: 4, type: "statement", narration: "A calm day." }], { slug: "t" });
  assert.strictEqual(w.opportunities.length, 1);
  assert.strictEqual(w.opportunities[0].staged, "imagefocus");
  assert.ok(/beat 3 · imagefocus/.test(EA.worklistMd(w, "t")));
  const src = require("fs").readFileSync(require("path").join(__dirname, "storyboard.js"), "utf8");
  assert.ok(/Melies 3C: a Vox beat whose narration/.test(src), "the Vox merge branch emits the worklist");
});

test("10. cinema-audit Area 8 is wired, report only; Areas 1-7 are intact", () => {
  const { audit } = require("./cinema-audit");
  const r = audit(film(12, (i) => ({ transition: { type: "dissolve" }, ...(i === 2 ? { narration: "x" } : {}) })));
  assert.ok(r.summary.meliesCraft && r.findings.some((f) => f.area === "meliesCraft"), "Area 8 findings carry area meliesCraft");
  for (const k of ["singleWorld", "illustrated", "composition", "text", "hero", "cards", "motion"]) assert.ok(r.summary[k] !== undefined, `area ${k} still reported`);
  const policy = require("fs").readFileSync(require("path").join(__dirname, "..", "data", "quality-policy.json"), "utf8");
  assert.ok(!/meliesCraft|STATE_DELTA|AXIS_FLIP/.test(policy), "no policy bar mentions the new checks");
});

console.log(`test-qa-melies-craft: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
