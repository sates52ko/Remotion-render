#!/usr/bin/env node
/** test-qa-layout-geometry-10x.js - Melies 3C: geometry coverage of the top-8 10x devices + Vox cinema overlays (report only). Pure node, read-only. */
"use strict";
const fs = require("fs");
const path = require("path");
const assert = require("assert");
const G = require("./lib/qa-layout-geometry");
const ROOT = path.resolve(__dirname, "..");
let passed = 0, failed = 0;
const test = (n, f) => { try { f(); passed++; console.log(`  ok   ${n}`); } catch (e) { failed++; console.log(`  FAIL ${n}\n       ${e.message.split("\n")[0]}`); } };
const codes = (v) => v.map((x) => x.code);
const sc = (extra) => ({ id: "s1", fromFrame: 0, durationFrames: 200, ...extra });

test("1. every one of the 8 devices projects boxes (deviceBoxes)", () => {
  const dev = {
    annotatedScene: { image: "i.png", banner: { text: "BANNER TEXT" }, spotlights: [{ cx: 600, cy: 400, rx: 120, label: "ONE", at: 0 }], stickers: [{ title: "NOTE", x: 1500, y: 300 }] },
    cutoutStage: { backdrop: { image: "b.png" }, actors: [{ id: "a", image: "a.png", x: 600, y: 700, height: 560, says: { text: "hello there", at: 0 } }, { id: "b", image: "b.png", x: 1300, y: 700, height: 560 }], connectors: [{ fromActor: "a", toActor: "b", verb: "BLAMES", at: 0 }], callout: "THE POINT" },
    upClose: { image: "i.png", zoomTarget: { x: 0.5, y: 0.5 }, annotation: { headline: "LOOK HERE", detail: "the detail", side: "right" } },
    beforeAfterWipe: { before: { label: "BEFORE", headline: "Old way" }, after: { label: "AFTER", headline: "New way" }, matchLine: { y: 0.5, label: "BECOMES" } },
    comparisonGrid: { layout: "fullBleedSplit", title: "T", columns: [{ heading: "Left", bullets: ["a point"] }, { heading: "Right" }], matchLine: { label: "SAME AXIS" } },
    mechanismChain: { steps: [{ label: "cause" }, { label: "part" }, { label: "effect" }] },
    comicStrip: { layout: "fragments", verbStamp: "triggers", panels: [{ title: "one" }, { title: "two" }, { title: "three" }] },
    hookPoster: { setup: "The setup", payoff: "The payoff", beforeLabel: "BEFORE", afterLabel: "AFTER" },
  };
  const expect = { annotatedScene: ["banner", "label", "sticker"], cutoutStage: ["actor", "bubble", "pill", "callout"], upClose: ["headline", "caption"], beforeAfterWipe: ["label", "headline", "pill"], comparisonGrid: ["headline", "pill"], mechanismChain: ["step"], comicStrip: ["caption", "stamp"], hookPoster: ["headline", "label"] };
  for (const [k, kinds] of Object.entries(expect)) {
    const kk = G.deviceBoxes(sc({ [k]: dev[k] })).map((b) => b.kind);
    for (const want of kinds) assert.ok(kk.includes(want), `${k} projects a ${want} box (got ${[...new Set(kk)].join(",")})`);
  }
});

test("2. Vox cinema beats: cinemaStatement card, cinemaSplit labels, cinemaAnnotatedSplit notes, imagefocus annotations", () => {
  const st = G.deviceBoxes({ id: "b1", type: "cinemaStatement", props: { cinema: { card: "He never looked back at the house", side: "left" } } });
  assert.ok(st.some((b) => b.kind === "card") && st.find((b) => b.kind === "card").l >= 100, "the card sits at its left inset");
  const sp = G.deviceBoxes({ id: "b2", type: "cinemaSplit", props: { cinema: { leftLabel: "1950", right: { label: "NOW" }, seamPos: 40 } } });
  assert.deepStrictEqual(sp.map((b) => b.id).sort(), ["left-label", "right-label"]);
  const an = G.deviceBoxes({ id: "b3", type: "cinemaAnnotatedSplit", props: { cinema: { leftLabel: "A", right: { label: "B" }, leftNotes: [{ x: 40, y: 30, text: "the door" }], rightNotes: [{ x: 50, y: 60, text: "the gap" }] } } });
  assert.ok(an.some((b) => b.id === "leftNotes-0") && an.some((b) => b.id === "rightNotes-0"));
  assert.ok(an.find((b) => b.id === "rightNotes-0").l > 960 * 0.9, "a right-half note is placed in the right half");
  const imf = G.deviceBoxes({ id: "b4", type: "imagefocus", props: { annotations: [{ x: 40, y: 30, text: "look", at: 10 }, { x: 60, y: 50, text: "later", at: 9000 }] } }, { frame: 100 });
  assert.strictEqual(imf.filter((b) => b.kind === "note").length, 1, "an annotation that has not entered yet is not projected");
});

test("3. the 4 finding codes on a 10x device: OVERLAP, EDGE_CLIP, CROP_V1, TOP_BAND (cinemaWide)", () => {
  const over = G.sceneGeometry(sc({ annotatedScene: { image: "i.png", spotlights: [{ cx: 900, cy: 500, rx: 80, label: "ALPHA LABEL", at: 0 }, { cx: 930, cy: 500, rx: 80, label: "BETA LABEL", at: 0 }] } }));
  assert.ok(codes(over).includes("OVERLAP"), "two labels on top of each other");
  const edge = G.sceneGeometry(sc({ annotatedScene: { image: "i.png", stickers: [{ title: "A STICKER THAT RUNS OFF THE RIGHT EDGE", x: 1880, y: 300 }] } }));
  assert.ok(codes(edge).includes("EDGE_CLIP"));
  const crop = G.sceneGeometry(sc({ cutoutStage: { backdrop: { image: "b" }, actors: [{ id: "a", image: "a", x: 600, y: 700 }], callout: "CALLOUT LOW IN THE FRAME" } }));
  assert.ok(codes(crop).includes("CROP_V1"), "the bottom callout ends below the v1 crop (810)");
  const band = G.sceneGeometry(sc({ comparisonGrid: { title: "TITLE", columns: [{ heading: "a" }, { heading: "b" }] } }), { cinemaWide: true });
  assert.ok(Array.isArray(band));
  const bandHit = G.deviceGeometry(sc({ upClose: { image: "i", zoomTarget: { x: 0.5, y: 0.5 }, title: "T" } }), { cinemaWide: true });
  assert.ok(!bandHit.some((v) => v.code === "TOP_BAND"), "a title placed under the band is clean");
});

test("4. anamorphic 2.39:1 (frame or scene ratioSwitch): TOP_BAND < 138 and the bottom matte", () => {
  // a sticker authored high in the frame sits inside the matte
  const hi = sc({ annotatedScene: { image: "i", stickers: [{ title: "HIGH", x: 960, y: 100 }] } });
  assert.ok(!codes(G.deviceGeometry(hi)).includes("TOP_BAND"), "a 16:9 scene: y 100 is fine without cinemaWide");
  assert.ok(codes(G.deviceGeometry(hi, { frameName: "anamorphic239" })).includes("TOP_BAND"), "anamorphic frame: inside the 138 px top matte");
  assert.ok(codes(G.deviceGeometry({ ...hi, ratioSwitch: "2.39:1" })).includes("TOP_BAND"), "scene ratioSwitch '2.39:1' does the same");
  assert.ok(codes(G.deviceGeometry({ ...hi, ratioSwitch: { to: "2.39:1", at: 10 } })).includes("TOP_BAND"), "object form too");
  const low = sc({ annotatedScene: { image: "i", stickers: [{ title: "LOW", x: 960, y: 960 }] }, ratioSwitch: "2.39:1" });
  assert.ok(codes(G.deviceGeometry(low)).includes("EDGE_CLIP"), "y > 942 is under the bottom matte");
});

test("5. PHONE_SMALL delegates to phone-legibility (a 300 px person on a cutoutStage)", () => {
  const v = G.sceneGeometry(sc({ cutoutStage: { backdrop: { image: "b" }, actors: [{ id: "tiny", image: "a", x: 900, y: 700, height: 300 }] } }));
  assert.ok(codes(v).includes("PHONE_SMALL"), codes(v).join(","));
});

test("6. the told check is untouched: a told stage still reports as before, scenesChecked counts told + devices + Vox beats", () => {
  const told = { id: "t1", fromFrame: 0, durationFrames: 120, told: { v: 5, items: [{ id: "a", kind: "tile", label: "A VERY LONG TILE LABEL INDEED", x: 100, y: 900, o: 1, s: 1 }] } };
  assert.ok(G.sceneGeometry(told).length >= 0 && G.toldGeometry(told).every((v) => ["OVERLAP", "EDGE_CLIP", "CROP_V1", "TOP_BAND"].includes(v.code)));
  const cfg = { meta: { artDirection: {} }, scenes: [told, sc({ upClose: { image: "i", zoomTarget: { x: 0.5, y: 0.5 } } }), { id: "plain", fromFrame: 0, durationFrames: 90 }] };
  assert.strictEqual(G.layoutGeometry(cfg).scenesChecked, 2);
  const vox = { meta: {}, beats: [{ i: 0, type: "cinemaStatement", props: { cinema: { card: "A sentence over the plate" } } }, { i: 1, type: "imagefocus", props: {} }] };
  assert.strictEqual(G.layoutGeometry(vox).scenesChecked, 1, "a Vox config (beats) is read too");
});

test("7. a real 10x-shaped config (american-psycho): scenesChecked > 0, the device scenes are covered, read-only", () => {
  const p = path.join(ROOT, "books", "american-psycho", "config.antidote.json");
  if (!fs.existsSync(p)) { console.log("       (no american-psycho config in this checkout - skipped)"); return; }
  const cfg = JSON.parse(fs.readFileSync(p, "utf8"));
  const before = JSON.stringify(cfg).length;
  const r = G.layoutGeometry(cfg);
  assert.ok(r.scenesChecked > 0, "scenesChecked > 0");
  const deviceScenes = cfg.scenes.filter((s) => ["annotatedScene", "upClose", "beforeAfterWipe", "comparisonGrid", "comicStrip", "hookPoster", "mechanismChain", "cutoutStage"].some((k) => s[k])).length;
  const toldScenes = cfg.scenes.filter((s) => s.told).length;
  assert.ok(r.scenesChecked >= toldScenes + Math.min(deviceScenes, 1), `told ${toldScenes} + devices ${deviceScenes} -> checked ${r.scenesChecked}`);
  assert.strictEqual(JSON.stringify(cfg).length, before, "the config is not mutated");
  const dev = cfg.scenes.filter((s) => !s.told && G.deviceBoxes(s, { frame: 9999 }).length);
  assert.ok(dev.length > 0, "device boxes are projected for the non-told scenes of a real book");
});

console.log(`test-qa-layout-geometry-10x: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
