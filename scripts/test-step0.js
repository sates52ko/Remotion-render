#!/usr/bin/env node
// STEP 0 (NotebookLM prompt) — the agent decides the engine and finishes the prompt; the operator is not asked to pick
// (2026-10-27, The Magician's Nephew: the rubric gave a fantasy Vox because of its frame year, the agent disagreed,
// asked the operator, and the prompt stayed a scaffold that looked "done"). Proves on a throwaway slug:
//   profile → rubric decision + rationale recorded; a contradicting override needs an argument and is recorded next
//   to the rubric's pick; a scaffold is NOT READY; the finished, book-specific English prompt is READY; a prompt
//   written for the other engine is NOT READY. Run: node scripts/test-step0.js
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

let failed = 0;
const t = (name, ok, info) => { console.log(`${ok ? "✓" : "✗"} ${name}${!ok && info ? `  (${String(info).slice(0, 300)})` : ""}`); if (!ok) failed++; };
const ROOT = path.join(__dirname, "..");
const SLUG = `zz-step0-test-${process.pid}`;
const DIR = path.join(ROOT, "books", SLUG);
const run = (...a) => spawnSync(process.execPath, [path.join(__dirname, "make-prompt.js"), ...a], { cwd: ROOT, encoding: "utf8", env: { ...process.env, USE_NVIDIA: "0" } });
const PORTAL = { kind: "fiction", world: "speculative", era: 1900, realPeople: false, format: "story", violence: "some", minorHarm: false, mustSee: ["two children with magic rings in an attic", "a dead city in another world", "a lion singing a new world into being"] };
const base = ["--title=Zz Portal Probe", "--author=A. Writer", "--genre=fantasy", `--slug=${SLUG}`];
try {
  let r = run(...base, `--profile=${JSON.stringify(PORTAL)}`);
  const book = () => JSON.parse(fs.readFileSync(path.join(DIR, "book.json"), "utf8"));
  t("decision: a speculative world with an early frame year → antidote, from the profile", r.status === 0 && book().engine === "antidote" && book().engineDecidedBy === "book-profile", r.stderr || r.stdout);
  t("decision: the rubric's pick, scores and reasons are recorded", book().engineRubric && book().engineRubric.pick === "antidote" && book().engineRubric.reasons.some((x) => /invented/.test(x)));
  r = run("--check", `--slug=${SLUG}`);
  t("scaffold: Step 0 is NOT READY (a scaffold is not done)", r.status === 1 && /STEP 0 NOT READY/.test(r.stdout) && /scaffold sentence/.test(r.stdout), r.stdout);
  // finish it the way an agent does: a book-specific thesis, opening image, setup and beats — English
  const md = fs.readFileSync(path.join(DIR, "prompt.notebooklm.md"), "utf8")
    .replace(/- Build the discussion around one arguable thesis about how "[^"]+" works as [^,\n]*, not a summary\./, '- Thesis to prove: "Zz Portal Probe" is a creation story told as a children\'s adventure, and its real subject is what a person does with power they cannot undo.\n\nTHE PARTS OF THIS BOOK (one each, in order):\n' + ["the attic and the two rings", "the wood between the worlds", "the bell in the dead city", "the London street", "the dark before creation", "the singing lion", "the garden and its apple", "the return home"].map((x, i) => `${i + 1}. ${x}`).join("\n"));
  fs.writeFileSync(path.join(DIR, "prompt.notebooklm.md"), md);
  r = run("--check", `--slug=${SLUG}`);
  t("finished: the book-specific English prompt is STEP 0 READY", r.status === 0 && /STEP 0 READY/.test(r.stdout), r.stdout);
  // the audio is recorded for the engine: a prompt written for the other engine is not done
  fs.writeFileSync(path.join(DIR, "prompt.notebooklm.md"), md.replace(/\*\*Engine:\*\* antidote/, "**Engine:** vox"));
  r = run("--check", `--slug=${SLUG}`);
  t("engine mismatch: a prompt written for vox on an antidote book is NOT READY", r.status === 1 && /written for vox but book.json says antidote/.test(r.stdout), r.stdout);
  fs.writeFileSync(path.join(DIR, "prompt.notebooklm.md"), md.replace("English only (US audience).", "Sadece İngilizce değil, Türkçe konuşun."));
  r = run("--check", `--slug=${SLUG}`);
  t("language: a paste block that is not English is NOT READY", r.status === 1 && /not English/.test(r.stdout), r.stdout);
  // 2026-11-11: the first minute and one drawable picture per beat are part of the spine, written for the engine
  t("spine: the scaffold carries FIRST MINUTE and the antidote PICTURE FIRST", /FIRST MINUTE \(this book's own opening/.test(md) && /- OPEN: /.test(md) && /- NAME IT: /.test(md) && /- PROMISE \(by 0:50\): /.test(md) && /PICTURE FIRST \(this becomes animation/.test(md));
  // 2026-11-18: the body is the book's own narrative form (lib/narrative-form.js), never the one spine
  const NF = require("./lib/narrative-form"), form1 = book().form;
  t("form: chosen for the book, recorded in book.json, written into the prompt (no fixed spine, no Depth Engine)", form1 && NF.FORMS[form1.key] && NF.candidates("fiction").includes(form1.key) && form1.part === NF.FORMS[form1.key].part && form1.by === "narrative-form" && md.includes(`**Form:** ${form1.key}`) && /THE FORM OF THIS FILM/.test(md) && new RegExp(`HOW EACH ${form1.part} IS DEVELOPED`).test(md) && /SPEECH \(/.test(md) && !/DEPTH ENGINE|STRUCTURE \(follow strictly\)/.test(md), JSON.stringify(form1));
  r = run(...base, `--profile=${JSON.stringify(PORTAL)}`);
  t("form: a re-run keeps the book's form (same choice, same date)", JSON.stringify(book().form) === JSON.stringify(form1));
  r = run(...base, `--profile=${JSON.stringify(PORTAL)}`, "--form=journey");
  t("form: an agent's choice needs its reason from the book", r.status === 1 && /--form-why=/.test(r.stderr), r.stderr);
  r = run(...base, `--profile=${JSON.stringify(PORTAL)}`, "--form=trial", "--form-why=it argues one claim the reader could reject outright");
  t("form: a form that is not one of the forms… is still a known key, so it is the agent's decision (recorded with its why)", r.status === 0 && book().form.key === "trial" && book().form.by === "agent" && /reject outright/.test(book().form.why) && /This is a TRIAL/.test(fs.readFileSync(path.join(DIR, "prompt.notebooklm.md"), "utf8")), r.stderr);
  r = run(...base, `--profile=${JSON.stringify(PORTAL)}`, "--form=summary", "--form-why=a plain summary of the whole book please");
  t("form: an unknown form is refused with the list", r.status === 1 && /--form="summary"/.test(r.stderr) && /journey — /.test(r.stderr), r.stderr);
  r = run(...base, `--profile=${JSON.stringify(PORTAL)}`, "--take=I think the uncle is let off far too lightly.");
  t("take: make-prompt no longer writes a producer's view into the audio prompt (producer-note.js records the operator's note)", r.status === 1 && /producer-note\.js/.test(r.stderr) && !book().take && !/READER'S VIEW/.test(fs.readFileSync(path.join(DIR, "prompt.notebooklm.md"), "utf8")), r.stderr);
  // back to the book's first form: the checks below edit the prompt that was written in it
  run(...base, `--profile=${JSON.stringify(PORTAL)}`, `--form=${form1.key}`, "--form-why=the first form again, for the checks that follow this one");
  fs.writeFileSync(path.join(DIR, "prompt.notebooklm.md"), md.replace("FIRST MINUTE", "OPENING"));
  r = run("--check", `--slug=${SLUG}`);
  t("spine: a prompt without the FIRST MINUTE block is NOT READY", r.status === 1 && /no FIRST MINUTE block/.test(r.stdout), r.stdout);
  fs.writeFileSync(path.join(DIR, "prompt.notebooklm.md"), md.replace("this becomes animation", "this is illustrated with photoreal scenes"));
  r = run("--check", `--slug=${SLUG}`);
  t("spine: PICTURE FIRST written for the other engine is NOT READY", r.status === 1 && /PICTURE FIRST is not the antidote version/.test(r.stdout), r.stdout);
  fs.writeFileSync(path.join(DIR, "prompt.notebooklm.md"), md.replace("English only (US audience).", "English only (US audience). Like an audiobook."));
  r = run("--check", `--slug=${SLUG}`);
  t("spine: the word audiobook in the paste block is warned", r.status === 0 && /says "audiobook"/.test(r.stdout), r.stdout);
  // 2026-11-11: the opening is this book's own, recorded and stable; the length follows the book; the book is asked in NotebookLM
  const op1 = book().opening;
  t("opening: chosen by the grammar, recorded in book.json, written into the prompt header", op1 && op1.hook && op1.by === "opening-grammar" && md.includes(`**Opening:** ${op1.hook}/${op1.naming}/${op1.promise}`), JSON.stringify(op1));
  r = run(...base, `--profile=${JSON.stringify(PORTAL)}`);
  t("opening: a re-run keeps the book's opening (same choice, same date)", JSON.stringify(book().opening) === JSON.stringify(op1));
  r = run(...base, `--profile=${JSON.stringify(PORTAL)}`, "--opening=object/author/map");
  t("opening: the agent may set it explicitly (recorded as the agent's)", r.status === 0 && book().opening.hook === "object" && book().opening.by === "agent" && /one object from the book in someone's hands/.test(fs.readFileSync(path.join(DIR, "prompt.notebooklm.md"), "utf8")));
  r = run(...base, `--profile=${JSON.stringify(PORTAL)}`, "--opening=magic/early/three");
  t("opening: an unknown opening is refused", r.status === 1 && /--opening=/.test(r.stderr), r.stderr);
  r = run(...base, `--profile=${JSON.stringify(PORTAL)}`, "--pages=420");
  let long = fs.readFileSync(path.join(DIR, "prompt.notebooklm.md"), "utf8");
  t("length: a 420-page book targets 32-40 minutes with 11 parts, recorded (Phase 6D band)", r.status === 0 && /LENGTH \(target 32-40 minutes, minimum 25/.test(long) && /- THE PARTS: 11 /.test(long) && /\*\*Target:\*\* 32-40 min/.test(long) && book().pages === 420, r.stderr);
  r = run(...base, `--profile=${JSON.stringify(PORTAL)}`, "--pages=640");
  long = fs.readFileSync(path.join(DIR, "prompt.notebooklm.md"), "utf8");
  t("length: a 640-page book targets 35-40 minutes with 12 parts (never an hour)", /LENGTH \(target 35-40 minutes, minimum 25/.test(long) && /- THE PARTS: 12 /.test(long));
  r = run("--check", `--slug=${SLUG}`);
  t("length: a long-form scaffold is still NOT READY (its beats line is generic at any tier)", r.status === 1 && /still generic|scaffold sentence/.test(r.stdout), r.stdout);
  r = run(...base, `--profile=${JSON.stringify(PORTAL)}`, "--pages=200");
  t("length: a short book asks 28-40 minutes, floor 25, 10 parts (Phase 6D band, no 45-65 bloat)", /LENGTH \(target 28-40 minutes, minimum 25/.test(fs.readFileSync(path.join(DIR, "prompt.notebooklm.md"), "utf8")));
  r = run("--brief", "--title=Zz Portal Probe", "--author=A. Writer", `--slug=${SLUG}`);
  const briefMd = fs.existsSync(path.join(DIR, "notebooklm-brief.md")) ? fs.readFileSync(path.join(DIR, "notebooklm-brief.md"), "utf8") : "";
  t("brief: the question for the NotebookLM chat is written; the book is never asked from the operator", r.status === 0 && /Answer only from the uploaded source of "Zz Portal Probe"/.test(briefMd) && /source-brief\.md/.test(r.stdout), r.stderr || r.stdout);
  r = run("--check", `--slug=${SLUG}`);
  t("brief: --check says when the prompt rests on memory (no returned answer)", /no source brief/.test(r.stdout), r.stdout);
  fs.writeFileSync(path.join(DIR, "prompt.notebooklm.md"), md); // back to the finished antidote prompt for the checks below
  run(...base, `--profile=${JSON.stringify(PORTAL)}`, "--reopen");
  fs.writeFileSync(path.join(DIR, "prompt.notebooklm.md"), md);
  // the agent's own override: refused without an argument, recorded with one — never an operator question
  r = run(...base, `--profile=${JSON.stringify(PORTAL)}`, "--engine=vox", "--engine-why=short");
  t("override: against the rubric without a capability argument → refused", r.status === 1 && /overrides the rubric/.test(r.stderr), r.stderr);
  const why = "every mustSee is a painted landscape (attic, dead city, newborn world) that photoreal Flux scenes show and a flat-vector rig cannot";
  r = run(...base, `--profile=${JSON.stringify(PORTAL)}`, "--engine=vox", `--engine-why=${why}`);
  t("override: with an argument it is the agent's decision, recorded from → to + why next to the rubric", r.status === 0 && book().engine === "vox" && book().engineOverride && book().engineOverride.from === "antidote" && book().engineOverride.to === "vox" && book().engineRubric.pick === "antidote", JSON.stringify(book().engineOverride));
  r = run(...base, `--profile=${JSON.stringify(PORTAL)}`);
  t("re-run without the override clears it (the record says what decided)", r.status === 0 && book().engine === "antidote" && !book().engineOverride);
  // the canonical procedure never sends the engine choice to the operator
  const skill = fs.readFileSync(path.join(ROOT, ".claude", "skills", "notebooklm-prompt", "SKILL.md"), "utf8");
  t("skill: no 'stop and discuss' about the engine; the decision is the agent's; done = --check READY", !/stop and discuss|then discuss/i.test(skill) && /never ask the operator to (choose|pick) the engine/i.test(skill) && /make-prompt\.js --check/.test(skill));
} finally {
  fs.rmSync(DIR, { recursive: true, force: true });
}
console.log(failed ? `\n${failed} FAILED` : "\nall step-0 checks passed");
process.exit(failed ? 1 : 0);
