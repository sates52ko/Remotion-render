#!/usr/bin/env node
/**
 * ci-tsc.js — `tsc --noEmit` on a GitHub runner, judged against a BASE commit (2026-12-02).
 *
 *   node scripts/ci-tsc.js [--base=<sha>] [--out=out/ci] [--heap=8192]
 *
 * The repo carries pre-existing type errors (measured ~49, untouched by design), so "tsc is clean" is not the bar —
 * "no NEW error" is. This runs tsc on HEAD, then on <base> in a temporary git worktree (same node_modules), and
 * compares error SIGNATURES (file + TS code + message; line numbers ignored so an edit above an old error does not
 * re-flag it). Exit 1 only for a new signature. Writes <out>/tsc-report.{json,md} and a table to
 * $GITHUB_STEP_SUMMARY. Heavy (two full program checks, ~8 GB heap): run it on Actions (typecheck.yml), never on
 * the PC. Without --base it only reports HEAD's errors (exit 0).
 */
"use strict";
const fs = require("fs");
const path = require("path");
const { spawnSync, execFileSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };

/** parse tsc output -> [{file, line, code, msg}] (pure, tested) */
function parseTsc(text) {
  const out = [];
  const re = /^(.+?)\((\d+),(\d+)\): error (TS\d+): (.*)$/;
  for (const raw of String(text).split(/\r?\n/)) {
    const m = raw.match(re);
    if (m) out.push({ file: m[1].replace(/\\/g, "/"), line: Number(m[2]), code: m[4], msg: m[5].trim() });
    else if (out.length && /^\s{2,}\S/.test(raw)) out[out.length - 1].msg += " " + raw.trim();
  }
  return out;
}
const sig = (e) => `${e.file}|${e.code}|${e.msg}`;

/** errors on HEAD that the base did not have (multiset: two identical errors where base had one = one new) */
function newErrors(head, base) {
  const left = new Map();
  for (const e of base) left.set(sig(e), (left.get(sig(e)) || 0) + 1);
  const fresh = [];
  for (const e of head) { const k = sig(e), n = left.get(k) || 0; if (n > 0) left.set(k, n - 1); else fresh.push(e); }
  const fixed = [...left.values()].reduce((a, n) => a + n, 0);
  return { fresh, fixed };
}

function runTsc(cwd, heap) {
  const tsc = path.join(ROOT, "node_modules", "typescript", "bin", "tsc");
  const t0 = Date.now();
  const r = spawnSync(process.execPath, [`--max-old-space-size=${heap}`, tsc, "--noEmit", "-p", path.join(cwd, "tsconfig.json")], { cwd, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  const text = (r.stdout || "") + (r.stderr || "");
  if (r.status !== 0 && !/error TS\d+/.test(text)) throw new Error(`tsc crashed in ${cwd} (exit ${r.status}, signal ${r.signal}):\n${text.slice(-2000)}`);
  return { errors: parseTsc(text), seconds: Math.round((Date.now() - t0) / 1000) };
}

function main() {
  const base = arg("base", ""), out = path.resolve(ROOT, arg("out", "out/ci")), heap = Number(arg("heap", "8192"));
  fs.mkdirSync(out, { recursive: true });
  const headSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim();
  const head = runTsc(ROOT, heap);
  console.log(`HEAD ${headSha.slice(0, 8)}: ${head.errors.length} errors (${head.seconds} s)`);
  let baseRun = null, cmp = { fresh: [], fixed: 0 };
  if (base) {
    const wt = path.join(path.dirname(ROOT), `tsc-base-${process.pid}`);
    execFileSync("git", ["worktree", "add", "--detach", wt, base], { cwd: ROOT, stdio: "inherit" });
    try {
      fs.symlinkSync(path.join(ROOT, "node_modules"), path.join(wt, "node_modules"), "junction");
      baseRun = runTsc(wt, heap);
      console.log(`BASE ${base.slice(0, 8)}: ${baseRun.errors.length} errors (${baseRun.seconds} s)`);
      cmp = newErrors(head.errors, baseRun.errors);
    } finally { spawnSync("git", ["worktree", "remove", "--force", wt], { cwd: ROOT }); }
  }
  const report = { head: headSha, base: base || null, headErrors: head.errors.length, baseErrors: baseRun ? baseRun.errors.length : null, newErrors: cmp.fresh, fixed: cmp.fixed, all: head.errors };
  fs.writeFileSync(path.join(out, "tsc-report.json"), JSON.stringify(report, null, 2));
  const md = ["## tsc --noEmit", "", "| | errors |", "|---|---|", `| HEAD \`${headSha.slice(0, 8)}\` | ${head.errors.length} |`];
  if (baseRun) md.push(`| base \`${base.slice(0, 8)}\` | ${baseRun.errors.length} |`, `| **new** | **${cmp.fresh.length}** |`, `| fixed | ${cmp.fixed} |`);
  if (cmp.fresh.length) md.push("", "### New errors", "", ...cmp.fresh.map((e) => `- \`${e.file}:${e.line}\` ${e.code} ${e.msg.replace(/\|/g, "\\|")}`));
  fs.writeFileSync(path.join(out, "tsc-report.md"), md.join("\n") + "\n");
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md.join("\n") + "\n");
  console.log(md.join("\n"));
  if (cmp.fresh.length) { console.log(`\nFAIL: ${cmp.fresh.length} new type error(s) vs ${base}`); process.exit(1); }
  console.log(base ? `\nPASS: no new type error vs ${base}` : "\nREPORT: no base given");
}

if (require.main === module) main();
module.exports = { parseTsc, newErrors, sig };
