#!/usr/bin/env node
/** test-melies-camera-light.js - Melies 3B camera + light: blocking / anti-crop, CPU-safe rack focus, epiphany. Pure node + esbuild SSR. */
"use strict";
const { ssr, tsModule, runner } = require("./lib/melies-ssr");
const { assert, test, run } = runner("test-melies-camera-light");
const NOBLUR = (s, what) => { assert.ok(!/blur\(/.test(s), `${what}: no blur()`); assert.ok(!/backdrop-?filter/i.test(s), `${what}: no backdrop-filter`); assert.ok(!/feGaussianBlur/.test(s), `${what}: no feGaussianBlur`); };

const CL = tsModule("src/engines/antidote/components/CinemaLight.tsx");
const RF = tsModule("src/engines/antidote/rackFocus.ts");
const F = { x: 700, y: 700, h: 560 }, P = { x: 1300, y: 700, h: 560 };

test("1. shotCamera: wide is untouched; blocking tight/open headroom move the crown; anti-crop never lets the head leave the frame", () => {
  assert.deepStrictEqual(CL.shotCamera("wide", F, P), { k: 1, cx: 960, cy: 540, blur: 0 });
  const std = CL.shotCamera("closeUp", F, P, { minTop: 84 });
  const tight = CL.shotCamera("closeUp", F, P, { minTop: 84, blocking: "tightHeadroom" });
  const open = CL.shotCamera("closeUp", F, P, { minTop: 84, blocking: "openHeadroom" });
  const crown = (c) => (F.y - F.h / 2 - c.cy) * c.k + 540;
  assert.ok(crown(open) > crown(tight), `open headroom (${crown(open).toFixed(0)}) leaves more room than tight (${crown(tight).toFixed(0)})`);
  for (const c of [std, tight, open]) assert.ok(crown(c) >= 84 + 8 - 1, `crown ${crown(c).toFixed(0)} is inside the frame (anti-crop)`);
  const tall = CL.shotCamera("closeUp", { x: 700, y: 450, h: 800 }, null, { minTop: 110, blocking: "tightHeadroom" }); // head at world y 50: the world clamp would crop it
  assert.ok((50 - tall.cy) * tall.k + 540 >= 110 + 8 - 1, `a head near the world top is zoomed in until the crown clears minTop (k=${tall.k.toFixed(2)})`);
});

test("2. shotCamera shortSide: the focus sits a third in from the nearer edge", () => {
  const l = CL.shotCamera("medium", { x: 500, y: 700, h: 560 }, null, { blocking: "shortSide" });
  const r = CL.shotCamera("medium", { x: 1400, y: 700, h: 560 }, null, { blocking: "shortSide" });
  assert.ok(Math.abs((500 - l.cx) * l.k + 960 - 1920 * 0.36) < 90, `left focus lands ~36 % in (${((500 - l.cx) * l.k + 960).toFixed(0)})`);
  assert.ok(Math.abs((1400 - r.cx) * r.k + 960 - 1920 * 0.64) < 90, "right focus lands ~64 % in");
});

test("3. rackFocus math: nothing before the first event; focused vs receded; snap is faster than rack; filter has no blur", () => {
  const ev = [{ at: 30, targetId: "a" }, { at: 120, targetId: "b", mode: "snap" }];
  const keyOf = (t) => String(t);
  assert.strictEqual(RF.rackState(10, ev, "a", keyOf), null);
  assert.strictEqual(RF.rackLook(null).filter, undefined);
  const fa = RF.rackLook(RF.rackState(100, ev, "a", keyOf)), fb = RF.rackLook(RF.rackState(100, ev, "b", keyOf));
  assert.ok(fa.opacity > fb.opacity && fa.scale > fb.scale, "focused a is brighter + larger than receded b");
  assert.ok(fb.opacity <= 0.5, "receded opacity ~0.48");
  const mid = RF.rackState(120 + 4, ev, "b", keyOf); // 4 f into an 8 f snap
  assert.ok(Math.abs(mid.w - 0.5) < 1e-6, `snap is half-way after 4 of 8 frames (w=${mid.w})`);
  assert.ok(RF.rackState(124, [{ at: 120, targetId: "x" }, { at: 30, targetId: "b" }], "x", keyOf).w > 0, "events are sorted by time");
  NOBLUR(fa.filter + fb.filter, "rack filter");
  assert.deepStrictEqual(RF.rackPoint(0, [{ at: 5, targetId: 0 }], () => ({ x: 1, y: 1 })), null);
});

const actor = (id, x, extra = {}) => ({ id, image: `a/${id}.png`, x, y: 760, height: 560, at: 0, ...extra });
const cutout = (extra = {}) => ({ backdrop: { image: "b.png" }, actors: [actor("anna", 600), actor("ben", 1300)], ...extra });

test("4. CutoutStage rackFocus: the targeted actor stays lit, the other recedes - brightness / opacity only, never blur", () => {
  const html = ssr("CutoutStage.tsx", "CutoutStage", { spec: cutout({ rackFocus: [{ at: 10, targetId: "ben" }] }), localFrame: 200 });
  assert.ok(/brightness\(1\.0[5-7]/.test(html), "the focused actor is lifted");
  assert.ok(/brightness\(0\.6[89]/.test(html), "the other actor recedes");
  const rackStyles = html.match(/style="[^"]*brightness[^"]*"/g) || [];
  NOBLUR(rackStyles.join(" "), "rack-styled elements");
  const none = ssr("CutoutStage.tsx", "CutoutStage", { spec: cutout(), localFrame: 200 });
  assert.ok(!/brightness\(/.test(none), "no rackFocus = no filter at all");
  const byIndex = ssr("CutoutStage.tsx", "CutoutStage", { spec: cutout({ rackFocus: [{ at: 10, targetId: 1 }] }), localFrame: 200 });
  assert.ok(/brightness\(0\.6[89]/.test(byIndex), "a numeric targetId addresses the actor by index");
});

test("5. AnnotatedScene rackFocus: a zero-blur scrim outside the active spotlight; inactive chips recede", () => {
  const spec = { image: "scenes/x/a.png", spotlights: [{ cx: 500, cy: 400, rx: 120, label: "One", at: 0 }, { cx: 1400, cy: 500, rx: 120, label: "Two", at: 0 }], rackFocus: [{ at: 20, targetId: 1 }] };
  const html = ssr("AnnotatedScene.tsx", "AnnotatedScene", { spec, localFrame: 200 });
  assert.ok(/data-rack-scrim="on"/.test(html), "scrim present once the first rack event has started");
  assert.ok(/radial-gradient\(ellipse/.test(html.split('data-rack-scrim="on"')[1].slice(0, 400)));
  const before = ssr("AnnotatedScene.tsx", "AnnotatedScene", { spec, localFrame: 5 });
  assert.ok(!/data-rack-scrim/.test(before), "no scrim before the rack starts");
  const scrim = html.split('data-rack-scrim="on"')[1].slice(0, 500);
  NOBLUR(scrim, "scrim");
  const chip0 = html.match(/data-label-chip="0"[^>]*style="([^"]*)"/), chip1 = html.match(/data-label-chip="1"[^>]*style="([^"]*)"/);
  assert.ok(chip0 && chip1, "both chips render");
  const op = (m) => Number((m[1].match(/opacity:([\d.]+)/) || [])[1]);
  assert.ok(op(chip0) < op(chip1), `the inactive chip (${op(chip0)}) is dimmer than the active one (${op(chip1)})`);
});

test("6. epiphany: dim before the moment, lifts as a warm key rises; defaults; pure opacity + gradients (no blur)", () => {
  const sp = { at: 60, dur: 24, preDim: 0.4, x: 30, y: 40 };
  const s0 = CL.epiphanyState(sp, 0, 300), sAt = CL.epiphanyState(sp, 60, 300), sMid = CL.epiphanyState(sp, 72, 300), sEnd = CL.epiphanyState(sp, 100, 300);
  assert.ok(Math.abs(s0.dim - 0.4) < 1e-9 && s0.key === 0, "before: fully pre-dimmed, no key");
  assert.ok(sAt.dim > 0.39, "at the cue the lift has not started");
  assert.ok(sMid.dim < s0.dim && sMid.key > 0, "mid-lift: dim falling, key rising");
  assert.ok(sEnd.dim === 0 && sEnd.key > 0.6, "after: dim gone, warm key held");
  const d = CL.epiphanyState({}, 0, 300);
  assert.ok(Math.abs(d.dim - 0.32) < 1e-9 && d.x === 50, "defaults: preDim 0.32, centred");
  assert.ok(CL.epiphanyState({}, 119, 300).dim > 0.3 && CL.epiphanyState({}, 120, 300).dim > 0.3, "default at = 40 % of the scene (frame 120 of 300)");
  const html = ssr("CinemaLight.tsx", "Epiphany", { spec: sp, durationFrames: 300, localFrame: 72 });
  assert.ok(/data-epiphany="on"/.test(html) && /mix-blend-mode:multiply/.test(html) && /radial-gradient/.test(html));
  NOBLUR(html, "epiphany");
});

test("7. nothing new animates blur: the 3B light + rack sources contain no animated blur / backdrop-filter", () => {
  const fs = require("fs"), path = require("path");
  const src = fs.readFileSync(path.join(__dirname, "../src/engines/antidote/rackFocus.ts"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  assert.ok(!/blur|backdropFilter|feGaussianBlur|Math\.random/.test(src), "rackFocus.ts is clean");
  const cl = fs.readFileSync(path.join(__dirname, "../src/engines/antidote/components/CinemaLight.tsx"), "utf8");
  const epi = cl.slice(cl.indexOf("export type EpiphanySpec"));
  assert.ok(!/blur\(|backdropFilter|transition:|Math\.random/.test(epi.replace(/\/\*[\s\S]*?\*\//g, "")), "the epiphany layer is clean");
});

run();
