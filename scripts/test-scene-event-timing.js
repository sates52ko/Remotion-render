#!/usr/bin/env node
"use strict";
// test-scene-event-timing.js — an authored event timed past its scene's end is found (2026-12-05, foundation scene-73)
const S = require("./lib/scene-event-timing");

let failed = 0, passed = 0;
const t = (name, ok, info) => { console.log(`${ok ? "  ✓" : "  ✗"} ${name}${!ok && info ? `  (${JSON.stringify(info)})` : ""}`); ok ? passed++ : failed++; };

const scene = (d, cs, extra = {}) => ({ id: "scene-73", durationFrames: d, cutoutStage: cs, ...extra });
// foundation scene-73 as shipped
let x = S.eventsPastEnd(scene(242, { actors: [{ id: "a", at: 12, actionAt: 252 }], banner: { text: "x", at: 60 } }), 242);
t("actionAt 252 in a 242-frame scene → found", x.length === 1 && x[0].path === "cutoutStage.actors.0.actionAt" && x[0].at === 252, x);
x = S.eventsPastEnd(scene(329, { cameraBeats: [{ at: 0 }, { at: 330 }] }), 329);
t("a cameraBeat at 330 of 329 → found", x.length === 1 && x[0].path === "cutoutStage.cameraBeats.1.at", x);
t("an event at the last frame (241 of 242) is inside", S.eventsPastEnd(scene(242, { actors: [{ actionAt: 241 }] }), 242).length === 0);
t("an event exactly at durationFrames is dead (frames are 0..d-1)", S.eventsPastEnd(scene(242, { banner: { at: 242 } }), 242).length === 1);
t("analysis fields a planner adds are never read", S.eventsPastEnd(scene(100, null, { audioEvents: [{ at: 500 }], director: { cutAt: 900 }, narrative: { at: 400 } }), 100).length === 0);
t("_private keys inside a device are skipped", S.eventsPastEnd(scene(100, { _seal: { at: 999 }, actors: [] }), 100).length === 0);
t("a non-time number (height 280, x 960) is not an event", S.eventsPastEnd(scene(100, { actors: [{ x: 960, y: 820, height: 280 }] }), 100).length === 0);
t("no duration known → nothing reported (never guessed)", S.eventsPastEnd(scene(undefined, { actors: [{ actionAt: 999 }] }), undefined).length === 0);
const cfg = { scenes: [scene(242, { actors: [{ actionAt: 252 }] }), { id: "scene-74", durationFrames: 90, editorialSpread: { revealAt: 30 } }] };
x = S.configEventsPastEnd(cfg);
t("config scan names scene, path, frame and duration", x.length === 1 && x[0].scene === "scene-73" && x[0].index === 0 && x[0].durationFrames === 242, x);
t("the author's line says it never shows and the latest frame to use", /never shows on screen; time it at most 232/.test(S.fixLine({ path: "cutoutStage.actors.0.actionAt", at: 252 }, 242)));

console.log(failed ? `\n${failed} failed, ${passed} passed` : `\nAll ${passed} scene-event-timing tests passed.`);
process.exit(failed ? 1 : 0);
