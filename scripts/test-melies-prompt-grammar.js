#!/usr/bin/env node
"use strict";
/**
 * test-melies-prompt-grammar.js - Melies Step 2C: physical-cause Flux prompts (law 5: the cause of the picture, not its mood).
 *   - physical-prompt.js imagePrompt / placePrompt: zero mood buzzwords, the five slots, the colour contract / era / place
 *     light + stand honoured, a plain legacy place string still works
 *   - plan-vox.js really builds its prompts with it (an end-to-end run on a small VTT, plus a temp book with a bible)
 *   - the story-bible's optional fields (places[].light / .stand, world.colorContract, heroMoments[].shots): shape-checked when
 *     present, never required, every real bible in books/ still clean
 *   - both rules.md blocks (cinema-rules.js for Antidote, vox-cinema.js for Vox) carry the 5-slot formula, the bans, the key-side /
 *     180-degree rule and the Flux cutout character budget
 */
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const P = require("./lib/physical-prompt");

let passed = 0, failed = 0;
const test = (n, f) => { try { f(); passed++; console.log(`  PASS  ${n}`); } catch (e) { failed++; console.log(`  FAIL  ${n}\n        ${String(e && e.stack || e).split("\n").slice(0, 5).join("\n        ")}`); } };
const BANNED = /cinematic lighting|filmic|atmospheric|8k|masterpiece|\bcinematic\b|moody|low-key lighting|dramatic atmosphere/i;

console.log("\nMelies Step 2C - physical prompt grammar\n");

test("imagePrompt: the five slots, zero mood buzzwords, an author's buzzwords scrubbed", () => {
  for (const style of ["card", "cutout"]) for (const genre of ["drama", "thriller", "romance", "history"]) {
    const p = P.imagePrompt("a cinematic, atmospheric 8k masterpiece of a woman at a kitchen table, moody low-key lighting", style, { genre });
    assert.ok(!BANNED.test(p), `${style}/${genre}: ${p}`);
    assert.ok(/key|window light|lamp|panel|neon/i.test(p), "a motivated key");
    assert.ok(/camera-(left|right)|top-down/.test(p), "a key SIDE");
    assert.ok(/tonal (step|separation)/.test(p), "figure-ground separation");
    assert.ok(/clean (sharp |outer )?edge/.test(p), "edges");
    assert.ok(/no text, no words, no letters/.test(p) && /no watermark/.test(p), "NO_TEXT");
    assert.ok(/woman at a kitchen table/.test(p), "the subject survives the scrub");
  }
  assert.ok(/^eye-level medium shot of /.test(P.imagePrompt("x", "card")), "stand / framing first");
  assert.ok(/^full-figure view, eye level/.test(P.imagePrompt("x", "cutout")) && /plain seamless studio sheet/.test(P.imagePrompt("x", "cutout")));
  assert.ok(!/place|room|street/.test(P.imagePrompt("a tin cup", "cutout").replace(/studio sheet/, "")), "a cutout names no place");
  assert.strictEqual(P.scrub("cinematic, filmic, atmospheric"), "", "nothing but filler -> nothing");
  assert.ok(P.imagePrompt("a hand", "card").length < 800, "inside Flux's 800");
});

test("imagePrompt: the colour contract (DNA baseLight), bible colorContract, era and slug palette are used", () => {
  const dna = { paletteWords: "Prussian blue, ochre and bone white color palette", cinematography: { colorContract: { baseLight: "hardSide" } } };
  const a = P.imagePrompt("a door", "card", { genre: "drama", dna });
  assert.ok(/hard side key from camera-left at ninety degrees/.test(a), a);
  assert.ok(/Prussian blue, ochre and bone white color palette/.test(a), "DNA pigment lock");
  const b = P.imagePrompt("a door", "card", { genre: "drama", dna, contract: { basePalette: "oxblood, tobacco brown and cream" }, era: "1920s Chicago" });
  assert.ok(/oxblood, tobacco brown and cream/.test(b) && !/Prussian/.test(b), "the bible's contract wins the palette");
  assert.ok(/period details of 1920s Chicago/.test(b), "world.era");
  assert.ok(/warm practical lamp/.test(P.imagePrompt("x", "card", { genre: "romance" })), "romance key as a lamp");
  assert.ok(/one hard key from camera-left/.test(P.imagePrompt("x", "card", { genre: "thriller" })), "thriller key as a lamp");
  assert.ok(/my slug palette/.test(P.imagePrompt("x", "card", { genre: "drama", slugPalette: "my slug palette" })));
  for (const bl of Object.keys(P.KEY_FOR)) assert.ok(P.imagePrompt("x", "card", { dna: { cinematography: { colorContract: { baseLight: bl } } } }).includes(P.KEY_FOR[bl]), bl);
  assert.strictEqual(P.imagePrompt("x", "card", { genre: "drama" }), P.imagePrompt("x", "card", { genre: "drama" }), "deterministic");
});

test("placePrompt: place.light / place.stand declared; a legacy plain string still builds the same kind of prompt", () => {
  const legacy = P.placePrompt("a bare plank kitchen with one oil lamp", undefined, { genre: "drama" });
  const asString = P.placePrompt("a bare plank kitchen with one oil lamp", "a bare plank kitchen with one oil lamp", { genre: "drama" });
  assert.strictEqual(legacy, asString, "a string placeObj is ignored, not an error");
  for (const p of [legacy, asString]) {
    assert.ok(/^wide eye-level establishing view of an empty place: a bare plank kitchen/.test(p) && /No people, no figures, nobody/.test(p) && /calm open middle third/.test(p) && /no text/.test(p) && /no signs with writing/.test(p), p);
    assert.ok(!BANNED.test(p), p);
  }
  const rich = P.placePrompt("a bare plank kitchen", { look: "ignored", light: "cold north window light from camera-left at dawn, hard", stand: "low wide 24mm, camera at table height" }, { genre: "romance", era: "1930s Oklahoma", contract: { basePalette: "dust ochre and slate" } });
  assert.ok(/^low wide 24mm, camera at table height of an empty place: a bare plank kitchen\./.test(rich), rich);
  assert.ok(/cold north window light from camera-left at dawn, hard\./.test(rich), "the bible's light replaces the genre key");
  assert.ok(!/warm practical lamp/.test(rich) && /dust ochre and slate/.test(rich) && /1930s Oklahoma/.test(rich));
  assert.ok(!BANNED.test(rich));
  const onlyLight = P.placePrompt("a street", { light: "low sun from camera-right, golden hour, hard" }, {});
  assert.ok(/^wide eye-level establishing view/.test(onlyLight) && /low sun from camera-right/.test(onlyLight), "light alone: the stand defaults");
  const onlyStand = P.placePrompt("a street", { stand: "high angle, 50mm" }, { genre: "thriller" });
  assert.ok(/^high angle, 50mm of an empty place/.test(onlyStand) && /one hard key from camera-left/.test(onlyStand), "stand alone: the genre key");
});

test("plan-vox.js builds its prompts with physical-prompt.js; no buzzword is left in its own text", () => {
  const src = fs.readFileSync(path.join(ROOT, "scripts/plan-vox.js"), "utf8");
  assert.ok(/require\("\.\/lib\/physical-prompt"\)/.test(src) && /PHYS\.imagePrompt\(subject, style, PHYS_CTX\)/.test(src) && /PHYS\.placePrompt\(look, placeObj, PHYS_CTX\)/.test(src));
  assert.ok(/placePrompt\(BOOK_PLACES\[id\]\.look, BOOK_PLACES\[id\]\)/.test(src), "places pass their light / stand");
  assert.ok(/light: p\.light\.trim\(\)/.test(src) && /stand: p\.stand\.trim\(\)/.test(src), "BOOK_PLACES reads them from the bible");
  const code = src.split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join("\n");
  assert.ok(!/cinematic editorial still|high detail, 8k|moody low-key lighting|"cinematic, filmic, atmospheric"/.test(code), "the old filler is gone");
});

test("plan-vox.js end to end: every image + place prompt of a real run is buzzword-free; the bible's light / stand / contract / era reach it", () => {
  const vtt = path.join(ROOT, "public/captions/captions.vtt");
  if (!fs.existsSync(vtt)) { console.log("        (no sample VTT: skipped the run)"); return; }
  const slug = "zz-melies-2c";
  const dir = path.join(ROOT, "books", slug);
  const out = path.join(require("os").tmpdir(), `${slug}.json`);
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "story-bible.json"), JSON.stringify({
      world: { era: "1930s Oklahoma", colorContract: { basePalette: "dust ochre, slate blue and bone white", contrastStrand: "rust red for the rival" } },
      places: { kitchen: { look: "a bare plank kitchen with one oil lamp and a tin stove", mentions: 4, set: "office", light: "cold north window light from camera-left at dawn, hard", stand: "wide eye-level 35mm" } },
    }));
    const r = spawnSync(process.execPath, [path.join(ROOT, "scripts/plan-vox.js"), `--vtt=${vtt}`, `--slug=${slug}`, "--title=Zz Two C", "--author=A B", "--genre=drama", `--out=${out}`, "--no-designs", "--until=240", "--legacy-edit"], { encoding: "utf8", timeout: 280000 });
    assert.strictEqual(r.status, 0, (r.stdout || "").slice(-300) + (r.stderr || "").slice(-400));
    const cfg = JSON.parse(fs.readFileSync(out, "utf8"));
    const prompts = [...cfg.beats.flatMap((b) => b.images.map((i) => i.prompt)), ...((cfg.meta.placeImages || []).map((p) => p.prompt))];
    assert.ok(prompts.length >= 4, `${prompts.length} prompts`);
    for (const p of prompts) assert.ok(!BANNED.test(p), p);
    const place = cfg.meta.placeImages.find((p) => p.id === "kitchen");
    assert.ok(place && /^wide eye-level 35mm of an empty place/.test(place.prompt) && /cold north window light from camera-left at dawn, hard\./.test(place.prompt), place && place.prompt);
    assert.ok(prompts.filter((p) => p !== place.prompt).every((p) => /dust ochre, slate blue and bone white/.test(p) && /period details of 1930s Oklahoma/.test(p)), "contract + era in every beat prompt");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); try { fs.rmSync(out); } catch {} }
});

test("plan-bible: places[].light / .stand, world.colorContract and heroMoments[].shots are validated when present, never required", () => {
  const ok = { world: { era: "1930s", colorContract: { basePalette: "dust ochre and slate", contrastStrand: "rust red" } }, places: { kitchen: { set: "office", look: "a bare kitchen", light: "cold north window light from camera-left", stand: "wide eye-level 35mm" } },
    heroMoments: [{ title: "The pot", shots: [{ role: "establishing", desc: "wide of the kitchen" }, { role: "insert", desc: "the pot on the stove" }, { role: "reaction", desc: "her face" }] }, { title: "The road", shots: ["wide road at dusk", "close on the boots"] }] };
  assert.deepStrictEqual(P.bibleProblems(ok), []);
  assert.deepStrictEqual(P.bibleProblems({ world: { era: "x" }, places: { a: { set: "office", look: "x" } }, heroMoments: [{ title: "t" }] }), [], "a bible without the fields has no problem");
  assert.deepStrictEqual(P.bibleProblems(null), []); assert.deepStrictEqual(P.bibleProblems({}), []);
  const bad = (patch) => P.bibleProblems({ ...ok, ...patch });
  assert.ok(bad({ places: { k: { light: "x" } } }).some((p) => /places\.k\.light/.test(p)));
  assert.ok(bad({ places: { k: { stand: 7 } } }).some((p) => /places\.k\.stand/.test(p)));
  assert.ok(bad({ places: { k: { light: "dramatic atmospheric glow" } } }).some((p) => /mood word/.test(p)), "a mood word is not a cause");
  assert.ok(bad({ world: { colorContract: "blue" } }).some((p) => /colorContract must be/.test(p)));
  assert.ok(bad({ world: { colorContract: { contrastStrand: "red" } } }).some((p) => /basePalette/.test(p)));
  assert.ok(bad({ world: { colorContract: { basePalette: "dust ochre", contrastStrand: "" } } }).some((p) => /contrastStrand/.test(p)));
  assert.ok(bad({ heroMoments: [{ title: "t", shots: ["only one shot here"] }] }).some((p) => /2-3 shots/.test(p)));
  assert.ok(bad({ heroMoments: [{ title: "t", shots: ["a", "b", "c", "d"].map((x) => x.repeat(8)) }] }).some((p) => /2-3 shots/.test(p)));
  assert.ok(bad({ heroMoments: [{ title: "t", shots: [{ role: "zoomy", desc: "a thing" }, { role: "detail", desc: "b thing" }] }] }).some((p) => /role "zoomy"/.test(p)));
  assert.ok(bad({ heroMoments: [{ title: "t", shots: [{ role: "detail" }, { role: "payoff", desc: "x y z" }] }] }).some((p) => /needs a description/.test(p)));
  // every real bible in books/ stays clean (additive, backward compatible)
  const dir = path.join(ROOT, "books");
  let n = 0;
  for (const s of fs.readdirSync(dir)) {
    const f = path.join(dir, s, "story-bible.json");
    if (!fs.existsSync(f)) continue;
    assert.deepStrictEqual(P.bibleProblems(JSON.parse(fs.readFileSync(f, "utf8").replace(/^﻿/, ""))), [], `${s}: existing bible unaffected`); n++;
  }
  console.log(`        (${n} existing bible(s) checked)`);
  const pb = fs.readFileSync(path.join(ROOT, "scripts/plan-bible.js"), "utf8");
  assert.ok(/errs\.push\(\.\.\.require\("\.\/lib\/physical-prompt"\)\.bibleProblems\(b\)\)/.test(pb), "validate() checks the shape");
  for (const k of ["places[id].light", "places[id].stand", "world.colorContract", "heroMoments[].shots", "OPTIONAL PHYSICAL FIELDS"]) assert.ok(pb.includes(k), `--emit documents ${k}`);
});

test("both rules blocks carry the 5-slot formula, the buzzword bans, the key-side / 180-degree rule and the cutout budget", () => {
  const antidote = require("./lib/cinema-rules").cinemaRulesBlock({ book: { visualDna: { medium: "swissRiso", label: "risograph", artLock: "x", polarity: "dark", palette: { bg: "#111111", accent: "#ff0000" }, frame: "fullBleed16x9", caption: "inkLabel" } }, illustrated: true, heroMoments: [] });
  const vox = require("./lib/vox-cinema").cinemaRulesBlock();
  for (const [name, text] of [["cinema-rules", antidote], ["vox-cinema", vox]]) {
    assert.ok(/Stand\/Distance -> Framing\/Glass -> Motivated Key \(source \+ side \+ hardness\) -> Blocking & Figure-Ground \(squint separation\) -> Clean\/Dirty Edges/.test(text), `${name}: the formula`);
    for (const w of ["cinematic lighting", "dramatic atmosphere", "lonely", "patterned", "8k", "masterpiece", "pops"]) assert.ok(text.includes(`\"${w}\"`), `${name}: bans "${w}"`);
    assert.ok(/No readable text in a Flux picture/.test(text) && /speech balloon/.test(text), `${name}: no text / balloons in Flux`);
    assert.ok(/SAME key side/.test(text) && /180-degree axis/.test(text) && /match height and size/.test(text) && /Cut-in|cut-in/.test(text) && /reverse/.test(text), `${name}: key side across cut-ins / inserts / reverses`);
    assert.ok(/maxSubjectChars = 800 - artLock\.length - 2 - 149/.test(text) && /about 429/.test(text), `${name}: the cutout budget`);
    assert.ok(/places\[id\]\.light/.test(text) && /world\.colorContract/.test(text) && /heroMoments\[\]\.shots/.test(text), `${name}: the bible fields`);
  }
  assert.strictEqual(P.cutoutBudget(220), 429);
  assert.ok(P.cutoutBudget(220) === require("./lib/build-10x-prompts").FLUX_PROMPT_LIMIT - 220 - 2 - require("./lib/build-10x-prompts").CUTOUT_TAIL_LEN, "the same number build-10x-prompts enforces");
  // landmines
  assert.ok(/25–45% of the visual beats/.test(vox) && /≤ 12 words/.test(vox), "vox-cinema: the Step 3A budget (25-45 %) and the 12-word statement (test-vox-cinema.js:46)");
  assert.ok(/visual DNA/.test(fs.readFileSync(path.join(ROOT, "scripts/lib/cinema-rules.js"), "utf8")) && /visual DNA/.test(antidote), "test-antidote-phase5a-dna.js:129");
  assert.ok(/lighting/.test(antidote) && /heroMoment/.test(antidote), "test-cinema-scene-fields.js:45");
});

console.log(`\n${passed}/${passed + failed} passed`);
process.exit(failed ? 1 : 0);
