#!/usr/bin/env node
/**
 * test-antidote-phase6a-identity.js — Phase 6A (2026-12-02) P0 fixes + multi-axis identity:
 * the Flux lock keeps the medium AND the palette (JS + Python), OKLCH / CIEDE2000 colour science, the 4-layer WCAG
 * palettes, the windowed ΔE2000 allocator (a 40-book run: 0 collisions), the worktree-aware registry, painter pigments,
 * picture-carrying diagrams counted as illustrated, the Lab sameness axis (trueSamenessV2), the DNA soft-light grade.
 * Pure node + one python call + esbuild SSR (seconds). The 100-book run: node scripts/plan-visual-dna.js simulate
 */
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const assert = require("assert");
const { spawnSync } = require("child_process");
const ROOT = path.resolve(__dirname, "..");
const DNA = require("./lib/visual-dna");
const CS = require("./lib/color-science");
const B10 = require("./lib/build-10x-prompts");

let passed = 0, failed = 0;
const tests = [];
const test = (n, f) => tests.push([n, f]);

test("1. P0: the concise Flux lock keeps the medium clause(s) and the DNA palette words (buildPrompts10x)", () => {
  for (const medium of ["ukiyoeWoodblock", "cyanotype", "silkscreenPop", "artDecoLithograph"]) {
    const dna = DNA.planDna({ slug: `p-${medium}`, registry: { films: {} }, opts: { medium } });
    const pack = DNA.packWithDna({ artLock: "old pack lock", id: "x" }, { visualDna: dna });
    const out = B10.buildPrompts10x({ slug: "p", pack, beats: [{ i: 0, assetRequests: [{ id: "a1", prompt: "an empty harbour at dawn", path: "books/p/a1.jpg" }] }] });
    const lock = out.artLock || (out.scenes[0] && out.scenes[0].artLock) || "";
    assert.ok(lock.includes(dna.paletteWords), `${medium}: palette kept — "${lock}"`);
    const clauses = B10.splitArtLock(lock).clauses;
    assert.ok(clauses.length >= 2 && lock.startsWith(DNA.MEDIA[medium].artLock.split(",")[0]), `${medium}: >= 2 medium clauses, medium first`);
    assert.ok(lock.length <= 220);
  }
  // a tight limit drops MIDDLE clauses only
  const tight = B10.conciseArtLock("ukiyo-e woodblock print, flat bold color areas, carved outlines, washi paper grain, deep azure, rose and pale azure color palette", { maxLen: 110 });
  assert.ok(tight.startsWith("ukiyo-e woodblock print") && tight.endsWith("deep azure, rose and pale azure color palette") && !tight.includes("washi"), tight);
  // a plain pack lock (no palette) is kept whole when it fits
  assert.strictEqual(B10.conciseArtLock("editorial gouache, fine ink, warm paper"), "editorial gouache, fine ink, warm paper");
});

test("2. P0: generate-assets.py trims middle clauses only — clause 0 and the palette are never removed", () => {
  const src = fs.readFileSync(path.join(ROOT, "scripts/antidote-v2-pilot/generate-assets.py"), "utf8");
  assert.ok(/clauses\.pop\(-2 if len\(clauses\) > 2 else -1\)/.test(src) && /def split_art_lock/.test(src));
  const code = `import re\n${src.slice(src.indexOf("def split_art_lock"), src.indexOf("\n\n\n", src.indexOf("def split_art_lock")))}\nprint(split_art_lock("ukiyo-e woodblock print, flat bold color areas, carved outlines, deep azure, rose and pale azure color palette"))`;
  const r = spawnSync("python", ["-I", "-c", code], { encoding: "utf8" });
  if (r.error) { console.log("        (python not on PATH — source checks only)"); return; }
  assert.ok(/\['ukiyo-e woodblock print', 'flat bold color areas', 'carved outlines'\], 'deep azure, rose and pale azure color palette'/.test(r.stdout), r.stdout + r.stderr);
});

test("3. colour science: CIEDE2000 matches Sharma (2005) reference pairs; OKLCH layers give >= 7:1", () => {
  const pairs = [[[50, 2.6772, -79.7751], [50, 0, -82.7485], 2.0425], [[50, -1.3802, -84.2814], [50, 0, -82.7485], 1.0], [[2.0776, 0.0795, -1.135], [0.9033, -0.0636, -0.5514], 0.9082], [[50, 2.5, 0], [73, 25, -18], 27.1492], [[22.7233, 20.0904, -46.694], [23.0331, 14.973, -42.5619], 2.0373]];
  for (const [a, b, e] of pairs) assert.ok(Math.abs(CS.deltaE2000(a, b) - e) < 1e-3, `ΔE ${CS.deltaE2000(a, b)} vs ${e}`);
  const L = DNA.LAYERS;
  for (const hue of [0, 60, 140, 220, 300]) for (const [d, l] of [[L.deepDark, L.brightLight], [L.midDark, L.brightLight], [L.deepDark, L.tintedLight], [L.midDark, L.tintedLight]]) {
    assert.ok(CS.contrast(CS.oklch(d, 0.06, hue), CS.oklch(l, 0.04, hue)) >= 7, `hue ${hue}: L${d} on L${l} >= 7:1`);
  }
  for (const hue of [10, 200]) for (const pol of ["dark", "light"]) {
    const p = DNA.paletteOklch({ hue, accentHue: hue + 180, polarity: pol });
    assert.ok(CS.contrast(p.ink, p.bg) >= 7, `${pol} ink/bg`);
  }
});

test("4. painter pigments: >= 48 names, nearest by ΔE2000, no Flux-filter word; DNA palette words use them", () => {
  assert.ok(CS.PIGMENTS.length >= 48);
  for (const n of ["Prussian blue", "verdigris teal", "burnt sienna", "ochre gold", "celadon sage"]) assert.ok(CS.PIGMENTS.some(([x]) => x === n), n);
  assert.ok(!CS.PIGMENTS.some(([x]) => /blood|bleed|gore|flesh|wound/i.test(x)), "no pigment name trips the Flux filter");
  assert.strictEqual(CS.pigmentName("#003153"), "Prussian blue");
  assert.strictEqual(CS.pigmentName("#43B3AE"), "verdigris teal");
  const d = DNA.planDna({ slug: "pig", registry: { films: {} } });
  const names = CS.PIGMENTS.map(([x]) => x);
  for (const w of d.paletteWords.replace(/ color palette$/, "").split(/, | and /)) assert.ok(names.includes(w.replace(/^(deep|pale) /, "")), `"${w}" is a pigment`);
});

test("5. allocator: 40 books in a row — 0 triad collisions in the 24-book window, all readable, media spread", () => {
  let reg = { films: {} }; const books = [];
  for (let i = 0; i < 40; i++) { const slug = `t6-${i}`, at = `2099-01-${String(i + 1).padStart(2, "0")}`; const d = DNA.planDna({ slug, registry: reg, opts: { at } }); books.push(d); reg = DNA.registerFilm(reg, slug, { source: "planned", medium: d.medium, caption: d.caption, frame: d.frame, light: d.light, palette: d.palette, triad: d.triad, at }); }
  for (let i = 0; i < books.length; i++) {
    assert.ok(books[i].meetsTarget, `book ${i} meets the window target`);
    assert.ok(CS.contrast(books[i].palette.ink, books[i].palette.bg) >= 7);
    for (let j = Math.max(0, i - DNA.WINDOW); j < i; j++) assert.ok(DNA.triadDistance(books[i].triad, books[j].triad) >= DNA.TRIAD_TARGET, `books ${j}/${i} ΔE ${DNA.triadDistance(books[i].triad, books[j].triad).toFixed(1)}`);
  }
  assert.ok(new Set(books.map((b) => b.medium)).size >= 16, "media spread");
  assert.strictEqual(DNA.MEDIUM_IDS.length, 20);
  // deterministic
  assert.deepStrictEqual(DNA.planDna({ slug: "same", registry: reg }), DNA.planDna({ slug: "same", registry: reg }));
  // a v2 DNA is checked by ΔE, a too-close one is flagged
  const twin = { ...books[39], version: 2 };
  assert.ok(DNA.dnaProblems(twin, reg, "other-slug").some((p) => /ΔE2000/.test(p)));
});

test("6. readRegistryWithWorktrees: picks up DNAs planned in this checkout and in sibling wt-book-* worktrees", () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "dna-wt-"));
  const root = path.join(base, "wt-antidote-v2"), sib = path.join(base, "wt-book-zeta");
  const pal = DNA.paletteOklch({ hue: 30, accentHue: 210, polarity: "dark" });
  const w = (p, o) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, JSON.stringify(o)); };
  w(path.join(root, "data", "visual-dna-registry.json"), { films: { old: { source: "measured", hist: new Array(64).fill(1 / 64), at: "2026-01-01" } } });
  w(path.join(root, "books", "alpha", "book.json"), { visualDna: { medium: "cyanotype", palette: pal, plannedAt: "2026-12-01" } });
  w(path.join(sib, "books", "zeta", "book.json"), { visualDna: { medium: "oilImpasto", palette: pal, plannedAt: "2026-12-02" } });
  w(path.join(sib, "books", "nodna", "book.json"), { title: "x" });
  const reg = DNA.readRegistryWithWorktrees(root);
  assert.deepStrictEqual(Object.keys(reg.films).sort(), ["alpha", "old", "zeta"]);
  assert.strictEqual(reg.films.zeta.triad.length, 3);
  assert.deepStrictEqual(DNA.orderedFilms(reg).map((x) => x.slug), ["old", "alpha", "zeta"], "ordered by date");
  fs.rmSync(base, { recursive: true, force: true });
});

test("7. cinema-metrics + variety lint: a diagram carrying Flux pictures is illustrated, not a text card", () => {
  const CM = require("./lib/cinema-metrics");
  const V = require("./lib/v2-variety-lint");
  for (const s of [{ comparisonGrid: { columns: [{ image: "a.jpg" }] } }, { visualEquation: { nodes: [{ image: "a" }] } }, { mechanismChain: { steps: [{ image: "m" }] } }, { cohortGrid: { insetImage: { path: "c" } } }, { realAnchor: { image: "r" } }, { bg: { image: { path: "b" } } }, { cutoutStage: { actors: [{ poses: [{ image: "p" }] }] } }]) {
    assert.strictEqual(CM.sceneKind(s), "illustrated", JSON.stringify(s));
  }
  assert.strictEqual(CM.sceneKind({ mechanismChain: { steps: [{ text: "x" }] } }), "textCard");
  assert.strictEqual(V.isTextHeavy10x({ mechanismChain: { steps: [{ image: "m" }] } }), false);
  assert.strictEqual(V.isTextHeavy10x({ mechanismChain: { steps: [{ text: "m" }] } }), true);
});

test("8. sameness: Lab 512 histogram, chance-corrected palette, trueSamenessV2 beside the unchanged old fields", () => {
  const VS = require("./lib/visual-sameness");
  const img = (fn) => { const w = 96, h = 54, d = new Uint8Array(w * h * 3); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d.set(fn(x, y), (y * w + x) * 3); return { width: w, height: h, channels: 3, data: d }; };
  const blue = VS.histLab512(img((x) => [20, 40, 90 + (x % 40)])), blue2 = VS.histLab512(img((x, y) => [25, 45, 100 + (y % 30)])), orange = VS.histLab512(img((x) => [100 + (x % 40), 50, 20]));
  assert.strictEqual(blue.length, 512); assert.ok(Math.abs(blue.reduce((a, b) => a + b, 0) - 1) < 1e-9);
  assert.ok(VS.excessPaletteOf([{ lab: blue }], [{ lab: blue2 }]).excessPalette > 0.8, "same hues alike");
  assert.ok(VS.excessPaletteOf([{ lab: blue }], [{ lab: orange }]).excessPalette < 0.1, "opposite hues not");
  const g = new Float64Array(VS.N * VS.N).map((_, i) => (i * 37) % 255);
  const fr = (lab) => ({ hash: VS.phash(g), hist: new Array(64).fill(1 / 64), dark: 0, edge: VS.edgeSig(g), lab });
  const r = VS.compareFilms([fr(blue)], [fr(orange)]);
  for (const k of ["layout", "palette", "alike", "trueSameness", "excessPalette", "trueSamenessV2"]) assert.ok(k in r, k);
  assert.strictEqual(VS.TRUE_TARGET_V2, 0.1);
  const old = VS.compareFilms([{ hash: VS.phash(g), hist: new Array(64).fill(1 / 64), dark: 0 }], [{ hash: VS.phash(g), hist: new Array(64).fill(1 / 64), dark: 0 }]);
  assert.ok(!("trueSamenessV2" in old), "old records (no lab) keep the old fields only");
});

test("9. CinemaLight: a DNA book gets a soft-light palette grade 0.08–0.12; a book without DNA does not", () => {
  const esbuild = require(require.resolve("esbuild", { paths: [ROOT] }));
  const code = esbuild.buildSync({ entryPoints: [path.join(ROOT, "src/engines/antidote/components/CinemaLight.tsx")], bundle: true, write: false, platform: "node", format: "cjs", jsx: "automatic", external: ["react", "remotion", "@remotion/*"], logLevel: "silent" }).outputFiles[0].text;
  const mod = { exports: {} }; new Function("module", "exports", "require", code)(mod, mod.exports, (id) => (id === "remotion" ? {} : require(require.resolve(id, { paths: [ROOT] }))));
  const { dnaGradeOf, DNA_GRADE } = mod.exports;
  const pal = { bg: "#102030", accent: "#E0A040" };
  const g = dnaGradeOf({ dnaMedium: "cyanotype" }, pal);
  assert.ok(g && /#E0A040/.test(g.background) && g.opacity >= 0.08 && g.opacity <= 0.12);
  assert.ok(dnaGradeOf({ dnaMedium: "cyanotype" }, pal, true).opacity >= 0.08);
  assert.strictEqual(dnaGradeOf({}, pal), null); assert.strictEqual(dnaGradeOf(null, pal), null);
  assert.strictEqual(dnaGradeOf({ dnaMedium: "x", paletteGrade: false }, pal), null);
  assert.ok(DNA_GRADE.opacity <= 0.12 && DNA_GRADE.softOpacity >= 0.08);
  assert.ok(/mixBlendMode: "soft-light"/.test(fs.readFileSync(path.join(ROOT, "src/engines/antidote/components/CinemaLight.tsx"), "utf8")));
});

(async () => {
  for (const [n, f] of tests) { try { await f(); passed++; console.log(`  PASS  ${n}`); } catch (e) { failed++; console.log(`  FAIL  ${n}\n        ${String(e && e.stack || e).split("\n").slice(0, 4).join("\n        ")}`); } }
  console.log(failed ? `\n${failed} of ${passed + failed} Phase 6A identity tests FAILED` : `\nAll ${passed} Antidote Phase 6A (P0 prompt lock + multi-axis identity) tests passed.`);
  process.exit(failed ? 1 : 0);
})();
