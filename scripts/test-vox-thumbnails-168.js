#!/usr/bin/env node
"use strict";
/**
 * test-vox-thumbnails-168.js - Melies Step 1D: the Vox thumbnail overhaul. Pure Node + esbuild SSR (react-dom/server,
 * remotion stubbed) - no Chromium, no render. The 168 px browse check itself (dynamicRange168 >= 90, contrastStd168 >= 24)
 * needs a rendered still, so what is pinned here is its CAUSE: no full-frame brightness crush, a directional scrim only,
 * a clean masthead band, zero split-half letterbox, and a layout pool that actually spreads.
 *   - all 5 Vox auto layouts in AUTO_LAYOUTS.vox (TS + JS) and USES with all four grammar axes
 *   - SSR of CinematicBleed / FullBleed / SplitFace / PortraitRight / MagazineCover
 *   - palette fallback: book.json palette -> visualDna.palette -> default; DNA display font
 *   - pickVariants (vox) spreads across layouts and keeps A/B/C distance >= 5
 */
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const esbuild = require(require.resolve("esbuild", { paths: [ROOT] }));
const React = require(require.resolve("react", { paths: [ROOT] }));
const { renderToStaticMarkup } = require(require.resolve("react-dom/server", { paths: [ROOT] }));
const G = require("./lib/thumbnail-grammar");
const { bookPalette, dnaDisplayFont } = require("./lib/book-palette");

let passed = 0, failed = 0;
const test = (name, fn) => {
  try { fn(); passed++; console.log(`  PASS  ${name}`); }
  catch (e) { failed++; console.log(`  FAIL  ${name}\n        ${e && e.stack ? e.stack.split("\n").slice(0, 4).join("\n        ") : e}`); }
};
const VOX_LAYOUTS = ["cinematic-bleed", "split-face", "full-bleed", "portrait-right", "magazine-cover"];

// ── bundle the Vox thumbnail with books.generated stubbed (it imports every book's config otherwise) ───────────────────
const BOOK_PAL = { paper: "#F1E9D8", ink: "#1B2A41", red: "#C2402A", gold: "#D9A441" };
const stubPlugin = {
  name: "stub-books-generated",
  setup(b) {
    b.onResolve({ filter: /books\.generated$/ }, () => ({ path: "books-generated-stub", namespace: "stub" }));
    b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: `export const BOOK_PALETTES = ${JSON.stringify({ "has-palette": BOOK_PAL })}; export const BOOK_BG_TINT = {};`, loader: "ts" }));
  },
};
(async () => {
const code = (await esbuild.build({
  stdin: {
    contents: `export { VoxThumbnail, CinematicBleed } from "./vox/thumbnail"; export { AUTO_LAYOUTS, THUMB_LAYOUTS, CTR_YELLOW } from "./thumbnail-shared";`,
    resolveDir: path.join(ROOT, "src", "engines"), loader: "ts",
  },
  bundle: true, write: false, platform: "node", format: "cjs", jsx: "automatic", plugins: [stubPlugin],
  external: ["react", "react-dom", "remotion", "react/jsx-runtime", "@remotion/*"], logLevel: "silent",
})).outputFiles[0].text;
const E = (x) => (typeof x === "number" ? x : (t) => t);
const remotionStub = new Proxy({
  AbsoluteFill: (p) => React.createElement("div", { style: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, ...(p.style || {}) } }, p.children),
  Img: (p) => React.createElement("img", { src: p.src, style: p.style }),
  staticFile: (x) => x, useCurrentFrame: () => 0, useVideoConfig: () => ({ fps: 30, width: 1280, height: 720, durationInFrames: 1 }),
  interpolate: (v, i, o) => o[0], spring: () => 1, Easing: new Proxy({}, { get: () => E }),
}, { get: (t, k) => (k in t ? t[k] : () => null) });
const mod = { exports: {} };
new Function("module", "exports", "require", code)(mod, mod.exports, (id) => {
  if (id === "remotion") return remotionStub;
  if (id.startsWith("@remotion/")) return new Proxy({}, { get: () => () => ({ fontFamily: "stub" }) });
  return require(require.resolve(id, { paths: [ROOT] }));
});
const { VoxThumbnail, CinematicBleed, AUTO_LAYOUTS, THUMB_LAYOUTS, CTR_YELLOW } = mod.exports;

const BASE = { title: "Bargaining for Advantage: Negotiation Strategies", author: "by G. Richard Shell", hook: "NEVER SPLIT THE DIFFERENCE", heroCut: "scenes/x/cut.png", heroImg: "scenes/x/hero.png", slug: "has-palette" };
const render = (grammar, extra = {}) => renderToStaticMarkup(React.createElement(VoxThumbnail, { ...BASE, grammar, ...extra }));
const G0 = (layout, over = {}) => ({ layout, textPos: "left", type: "block", treatment: "color", accent: "red", ...over });

console.log("\nMelies Step 1D - Vox thumbnails\n");

test("AUTO_LAYOUTS.vox (TS and JS) lists all 5 layouts; magazine-cover is a known layout", () => {
  assert.deepStrictEqual([...AUTO_LAYOUTS.vox].sort(), [...VOX_LAYOUTS].sort(), "TS");
  assert.ok(THUMB_LAYOUTS.includes("magazine-cover"));
  assert.deepStrictEqual([...new Set(G.candidates("vox").map((c) => c.layout))].sort(), [...VOX_LAYOUTS].sort(), "JS candidates()");
  assert.ok(/magazine-cover/.test(fs.readFileSync(path.join(ROOT, "scripts/lib/thumbnail-grammar.js"), "utf8")));
});

test("USES: every Vox layout scores all four grammar axes in distance() (weights textPos 2 / type 2 / treatment 1 / accent 1)", () => {
  for (const layout of VOX_LAYOUTS) {
    const a = G0(layout);
    assert.strictEqual(G.distance(a, G0(layout, { textPos: "right" })), 2, `${layout} textPos`);
    assert.strictEqual(G.distance(a, G0(layout, { type: "label" })), 2, `${layout} type`);
    assert.strictEqual(G.distance(a, G0(layout, { treatment: "mono" })), 1, `${layout} treatment`);
    assert.strictEqual(G.distance(a, G0(layout, { accent: "gold" })), 1, `${layout} accent`);
  }
  assert.strictEqual(G.distance(G0("full-bleed"), G0("magazine-cover")), 3, "layout alone = 3");
});

test("every Vox layout emits GrammarHook + BookAnchor, no 35% brightness crush, no CTR_YELLOW, on every text side", () => {
  for (const layout of VOX_LAYOUTS) {
    for (const textPos of ["left", "right", "bottom"]) {
      for (const type of ["block", "editorial", "label"]) {
        const h = render(G0(layout, { textPos, type }));
        for (const w of ["NEVER", "SPLIT", "DIFFERENCE"]) assert.ok(h.toUpperCase().includes(w), `${layout}/${textPos}/${type}: hook word ${w}`);
        assert.ok(h.includes("Bargaining for Advantage"), `${layout}/${textPos}: BookAnchor short title`);
        assert.ok(h.includes("Shell"), `${layout}/${textPos}: BookAnchor author`);
        assert.ok(!/brightness\(0\.35\)/.test(h), `${layout}/${textPos}: no brightness(0.35)`);
        assert.ok(!h.toUpperCase().includes(CTR_YELLOW.toUpperCase()), `${layout}/${textPos}: no CTR_YELLOW colour`);
      }
    }
  }
  assert.ok(!/brightness\(0\.35\)/.test(fs.readFileSync(path.join(ROOT, "src/engines/vox/thumbnail.tsx"), "utf8")), "not in the source either");
  const src = fs.readFileSync(path.join(ROOT, "src/engines/vox/thumbnail.tsx"), "utf8").split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join("\n");
  assert.ok(!/CTR_YELLOW/.test(src), "no CTR_YELLOW anywhere in vox/thumbnail.tsx code");
});

test("FullBleed: the photo is graded at dim 0.92 (not crushed) under a DIRECTIONAL scrim; the hook has no full-frame wash", () => {
  const h = render(G0("full-bleed", { textPos: "left" }));
  assert.ok(/brightness\(0\.874\)/.test(h), "0.95 x 0.92 = 0.874 exposure on a colour grade");
  assert.ok(/linear-gradient\(90deg/.test(h), "scrim runs from the left text side");
  const right = render(G0("full-bleed", { textPos: "right" }));
  assert.ok(/linear-gradient\(270deg/.test(right) && /scaleX\(-1\)/.test(right), "scrim from the right, photo mirrored");
  const bottom = render(G0("full-bleed", { textPos: "bottom" }));
  assert.ok(/linear-gradient\(0deg/.test(bottom), "bottom: scrim from below");
});

test("SplitFace + MagazineCover: object-fit cover, zero split-half letterbox (no auto-width image, no 110% scale hack)", () => {
  for (const layout of ["split-face", "magazine-cover"]) {
    for (const textPos of ["left", "right", "bottom"]) {
      const h = render(G0(layout, { textPos }));
      assert.ok(/object-fit:cover/.test(h), `${layout}/${textPos}: object-fit:cover`);
      assert.ok(/width:100%;height:100%/.test(h), `${layout}/${textPos}: the picture fills its box`);
      assert.ok(!/height:110%/.test(h) && !/width:auto/.test(h.replace(/<img[^>]*src="scenes\/x\/cut\.png"[^>]*>/g, "")), `${layout}/${textPos}: no letterboxing hack`);
    }
  }
  // text side is honoured: the photo box sits opposite the text
  const l = render(G0("split-face", { textPos: "left" })), r = render(G0("split-face", { textPos: "right" })), b = render(G0("split-face", { textPos: "bottom" }));
  assert.ok(/right:0;top:0;width:48%;height:100%/.test(l), "text left -> photo right half");
  assert.ok(/left:0;top:0;width:48%;height:100%/.test(r), "text right -> photo left half");
  assert.ok(/left:0;right:0;top:0;height:60%/.test(b), "text bottom -> photo on top");
  // no hero: the panel takes the whole frame
  assert.ok(/width:100%;height:100%/.test(renderToStaticMarkup(React.createElement(VoxThumbnail, { ...BASE, heroImg: undefined, heroCut: "", grammar: G0("split-face") }))));
});

test("MagazineCover: a 28% masthead band (book ground + accent rule) carries the hook; the hero fills the lower 72%", () => {
  const h = render(G0("magazine-cover"));
  const band = /data-masthead=""[^>]*style="([^"]*)"/.exec(h);
  assert.ok(band, "masthead band present");
  assert.ok(/top:0/.test(band[1]) && /height:28%/.test(band[1]), band[1]);
  assert.ok(/background:#1B2A41/i.test(band[1]), "ground = the book ink (light paper -> dark masthead)");
  assert.ok(/height:8px/.test(h), "crisp accent rule at the band's foot");
  assert.ok(/top:28%;bottom:0/.test(h), "hero box = lower 72%");
  // the hook lives in the band, not on the photo
  const hookAt = h.indexOf("NEVER"), photoAt = h.indexOf("<img"); // (React hoists a <link rel=preload> to the very top: look for the <img>)
  assert.ok(hookAt > 0 && hookAt < photoAt, "hook before (outside) the photo");
  assert.ok(/\bBargaining for Advantage/.test(h) && /top:224px/.test(h), "BookAnchor sits just under the band");
});

test("PortraitRight: honours textPos (left/right swap), book ground + a figure-ground disc, no ocean-tanker texture", () => {
  const left = render(G0("portrait-right", { textPos: "left" })), right = render(G0("portrait-right", { textPos: "right" }));
  assert.ok(/right:30px;top:50%;width:700px/.test(left) && /left:30px;top:50%;width:700px/.test(right), "figure disc swaps sides");
  assert.ok(/background:#1B2A41/i.test(left), "book ground");
  assert.ok(/background:#F1E9D8;opacity:0\.94/i.test(left), "backing disc in the opposite tone (figure-ground)");
  assert.ok(!/broll-ocean-tanker/.test(left + right), "no hard-coded ocean-tanker background");
  assert.ok(/scenes\/x\/cut\.png/.test(left), "the cutout is drawn");
  const mono = render(G0("portrait-right", { treatment: "mono" }));
  assert.ok(/grayscale\(1\)/.test(mono), "treatment reaches the cutout");
});

test("the channel Spine is retired on every grammar layout; legacy opt-in layouts keep it", () => {
  for (const layout of VOX_LAYOUTS) assert.ok(!/>BS</.test(render(G0(layout))), `${layout}: no Spine`);
  assert.ok(/>BS</.test(render(G0("text-poster"))), "text-poster keeps its legacy spine");
  assert.ok(/>BS</.test(render(G0("two-subject-vs"))), "two-subject-vs keeps its legacy spine");
});

test("CinematicBleed alone (exported): still no fixed yellow, and the DNA display font is used when given", () => {
  const h = renderToStaticMarkup(React.createElement(CinematicBleed, { ...BASE, grammar: G0("cinematic-bleed"), pal: BOOK_PAL, fontDisplay: "Bebas Neue" }));
  assert.ok(!h.toUpperCase().includes("#FFE500"));
  assert.ok(/font-family:&#x27;Bebas Neue&#x27;|font-family:'Bebas Neue'/.test(h), "fontDisplay leads the font stack");
  const plain = renderToStaticMarkup(React.createElement(CinematicBleed, { ...BASE, grammar: G0("cinematic-bleed"), pal: BOOK_PAL }));
  assert.ok(!/Bebas/.test(plain), "no fontDisplay: the channel stack, unchanged shape");
});

test("palette: book palette -> visualDna palette -> default (book.json palette null)", () => {
  // helper (render-thumbnails.js / gen-books-registry.js / thumbnail-art-director.js)
  const dna = { bg: "#102030", surface: "#203040", ink: "#F0EAD6", accent: "#E4572E", accent2: "#F2C14E" };
  assert.deepStrictEqual(bookPalette({ palette: null, visualDna: { palette: dna } }), { paper: "#102030", ink: "#F0EAD6", red: "#E4572E", gold: "#F2C14E" }, "bg -> paper, accent -> red, accent2 -> gold");
  assert.deepStrictEqual(bookPalette({ palette: BOOK_PAL, visualDna: { palette: dna } }), BOOK_PAL, "an own palette wins");
  assert.strictEqual(bookPalette({}), null);
  assert.strictEqual(bookPalette({ palette: null, visualDna: { palette: { bg: "nope" } } }), null, "garbage is not a palette");
  assert.strictEqual(bookPalette({ visualDna: { palette: { ...dna, accent2: undefined } } }).gold, "#E4572E", "no accent2: gold = accent");
  assert.strictEqual(dnaDisplayFont({ visualDna: { fonts: { display: "Bebas Neue" } } }), "Bebas Neue");
  assert.strictEqual(dnaDisplayFont({}), null);
  // the component: a slug with no BOOK_PALETTES entry takes props.palette, else the default
  const noEntry = { ...BASE, slug: "no-entry" };
  const viaProp = renderToStaticMarkup(React.createElement(VoxThumbnail, { ...noEntry, grammar: G0("full-bleed"), palette: { paper: "#102030", ink: "#F0EAD6", red: "#E4572E", gold: "#F2C14E" } }));
  assert.ok(viaProp.includes("--vox-paper:#102030") && viaProp.includes("--vox-red:#E4572E"), "the DNA palette is used");
  const dflt = renderToStaticMarkup(React.createElement(VoxThumbnail, { ...noEntry, grammar: G0("full-bleed") }));
  assert.ok(dflt.includes("--vox-paper:#DAD9D5"), "no palette anywhere: the engine default");
  const own = renderToStaticMarkup(React.createElement(VoxThumbnail, { ...BASE, grammar: G0("full-bleed"), palette: { paper: "#102030", ink: "#F0EAD6", red: "#E4572E", gold: "#F2C14E" } }));
  assert.ok(own.includes(`--vox-paper:${BOOK_PAL.paper}`), "a book with its own palette ignores the fallback prop");
  // the registry generator + render + art director use the same helper
  for (const f of ["scripts/gen-books-registry.js", "scripts/render-thumbnails.js", "scripts/thumbnail-art-director.js"]) assert.ok(/book-palette/.test(fs.readFileSync(path.join(ROOT, f), "utf8")), `${f} reads the DNA fallback`);
  assert.ok(/fontDisplay: dnaFont/.test(fs.readFileSync(path.join(ROOT, "scripts/render-thumbnails.js"), "utf8")), "render passes fontDisplay");
});

test("pickVariants (vox): spreads across layouts - no collapse onto full-bleed - and A/B/C stay >= 5 design units apart", () => {
  const slugs = ["dune", "emma", "beloved", "walden", "ulysses", "persuasion", "middlemarch", "hamnet", "the-road", "circe", "educated", "sapiens", "outliers", "quiet", "grit", "range", "deep-work", "essentialism"];
  const aLayouts = {}, anyLayouts = new Set();
  for (const slug of slugs) {
    const vs = G.pickVariants({ slug, engine: "vox", history: [], n: 3 });
    assert.strictEqual(vs.length, 3, `${slug}: three variants`);
    for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) assert.ok(G.distance(vs[i], vs[j]) >= 5, `${slug}: ${"ABC"[i]}/${"ABC"[j]} distance ${G.distance(vs[i], vs[j])}`);
    aLayouts[vs[0].layout] = (aLayouts[vs[0].layout] || 0) + 1;
    vs.forEach((v) => anyLayouts.add(v.layout));
  }
  assert.ok(Object.keys(aLayouts).length >= 3, `A uses >= 3 layouts: ${JSON.stringify(aLayouts)}`);
  assert.ok((aLayouts["full-bleed"] || 0) <= slugs.length / 2, `full-bleed is not the default for most books: ${JSON.stringify(aLayouts)}`);
  assert.ok(anyLayouts.has("magazine-cover") || (aLayouts["magazine-cover"] || 0) > 0 || G.candidates("vox").some((c) => c.layout === "magazine-cover"), "magazine-cover is reachable");
  assert.ok(anyLayouts.size >= 4, `variants across the pool touch >= 4 of 5 layouts: ${[...anyLayouts].join(", ")}`);
  // with a channel history of two recent bleeds, the picker moves away from them
  const history = [1, 2].map((i) => ({ slug: `h${i}`, published: true, grammar: { layout: "cinematic-bleed", textPos: "left", type: "block", treatment: "color", accent: "red" } }));
  const away = G.pickVariants({ slug: "newbook", engine: "vox", history, n: 3 });
  assert.notStrictEqual(away[0].layout, "cinematic-bleed", "A avoids the layout the channel just used");
});

console.log(`\n${passed}/${passed + failed} passed`);
process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
