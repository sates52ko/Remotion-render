"use strict";
/** Shared test helper for the Melies 3B tests: esbuild SSR of an Antidote component (stubbed remotion) + a TS module loader. Pure node, seconds. */
const path = require("path");
const ROOT = path.resolve(__dirname, "..", "..");
const esbuild = require(require.resolve("esbuild", { paths: [ROOT] }));

function ssr(file, exportName, props, { ad = null, light = null } = {}) {
  const React = require(require.resolve("react", { paths: [ROOT] }));
  const E = (x) => (typeof x === "number" ? x : (t) => t);
  const base = {
    useCurrentFrame: () => props.localFrame ?? 120,
    useVideoConfig: () => ({ fps: 30, width: 1920, height: 1080, durationInFrames: 600 }),
    interpolate: (v, i, o) => { const t = Math.max(0, Math.min(1, (v - i[0]) / ((i[i.length - 1] - i[0]) || 1))); return o[0] + (o[o.length - 1] - o[0]) * t; },
    spring: () => 1,
    Easing: new Proxy({}, { get: () => E }),
    Img: (p) => React.createElement("img", { src: p.src, style: p.style }),
    staticFile: (x) => x,
    AbsoluteFill: (p) => React.createElement("div", null, p.children),
  };
  const remotionStub = new Proxy(base, { get: (t, k) => (k in t ? t[k] : () => null) });
  const compDir = path.join(ROOT, "src/engines/antidote/components");
  const res = esbuild.buildSync({
    stdin: {
      contents: `import React from "react"; import { renderToStaticMarkup } from "react-dom/server";
import { ${exportName} as C } from "./${file}"; import { ArtDirectionProvider } from "./artDirection"; import { SceneLightContext } from "./CinemaLight";
export const run = (props, ad, light) => renderToStaticMarkup(React.createElement(ArtDirectionProvider, { value: ad }, React.createElement(SceneLightContext.Provider, { value: light || { lighting: null, shotScale: null } }, React.createElement(C, props))));`,
      resolveDir: compDir, loader: "tsx",
    },
    bundle: true, write: false, platform: "node", format: "cjs", jsx: "automatic",
    external: ["react", "react-dom", "remotion"], logLevel: "silent",
  });
  const mod = { exports: {} };
  new Function("module", "exports", "require", res.outputFiles[0].text)(mod, mod.exports, (id) => (id === "remotion" ? remotionStub : require(require.resolve(id, { paths: [ROOT] }))));
  return mod.exports.run(props, ad, light);
}

function tsModule(rel) {
  const res = esbuild.buildSync({ entryPoints: [path.join(ROOT, rel)], bundle: true, write: false, platform: "node", format: "cjs", external: ["react", "remotion", "zod"], logLevel: "silent" });
  const mod = { exports: {} };
  new Function("module", "exports", "require", res.outputFiles[0].text)(mod, mod.exports, (id) => (id === "remotion" ? { interpolate: (v, i, o, opt = {}) => { let t = (v - i[0]) / ((i[i.length - 1] - i[0]) || 1); if (opt.extrapolateLeft === "clamp" || opt.extrapolateRight === "clamp" || true) t = Math.max(0, Math.min(1, t)); return o[0] + (o[o.length - 1] - o[0]) * (opt.easing ? opt.easing(t) : t); }, Easing: { out: (f) => (t) => 1 - f(1 - t), cubic: (t) => t * t * t, quad: (t) => t * t, poly: (n) => (t) => Math.pow(t, n) } } : require(require.resolve(id, { paths: [ROOT] }))));
  return mod.exports;
}

function runner(label) {
  const assert = require("assert");
  const tests = [];
  return {
    assert, test: (n, f) => tests.push([n, f]),
    async run() {
      let passed = 0, failed = 0;
      for (const [n, f] of tests) { try { await f(); passed++; console.log(`  ok   ${n}`); } catch (e) { failed++; console.log(`  FAIL ${n}\n       ${e.message.split("\n")[0]}`); } }
      console.log(`${label}: ${passed} passed, ${failed} failed`);
      process.exit(failed ? 1 : 0);
    },
  };
}
module.exports = { ROOT, ssr, tsModule, runner };
