#!/usr/bin/env node
/**
 * test-portrait-grounding.js — the part-vs-person check on a synthetic recording (seconds, no network).
 *   node scripts/test-portrait-grounding.js
 * Fixture = the North Woods failure (2026-12-05): part 4 is announced for Lillian S. but tells the nurse Ana's story.
 */
const PG = require("./lib/portrait-grounding");
const { checkNotebookPrompt } = require("./lib/notebooklm-prompt-check");
let fails = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "✓" : "✗"} ${name}${ok ? "" : ` — ${detail}`}`); if (!ok) fails++; };

const brief = `**4. PEOPLE**
* **Alice Osgood:** Four on arrival. Pink chintz dress, callused hands; wants love, marriage, an orchard of her own.
* **Phalen:** slave catcher; lean face, beaver hat; wants to take Esther quietly.
* **Esther:** eighteen, scarred, a fugitive with her baby.
* **William Teale:** painter, leg brace, scars; wants to paint nature and be with Erasmus Nash.
* **Nurse Ana:** fifty-four; wears Teale's mittens and scarf; wants to keep Teale to herself.
* **Lillian S.:** small, tragic; wants to protect her son Robert.
* **Robert S.:** eighteen, schizophrenic; wants to repair the Rupture with his Stitchings.
* **Harlan Kane:** broom moustache; convict who forges letters signed as Lillian's missing son.
**5. SCENES TO SEE (12)**
1. Mary swings the axe in the orchard at Alice.
2. Phalen strikes a match over the pantry floor and finds Esther's trail.
3. Nurse Ana tears Nash's letter into strips and feeds the stove while Teale sleeps.
4. Lillian signs the consent for Robert's surgery while the psychiatrist waits.
5. Harlan Kane writes forged letters as Lillian's son from the prison.
**6. NUMBERS AND NAMES**
`;
const cue = (t) => t;
const part = (n, name, body) => [`${["", "one", "two", "three", "four", "five"][n]} ${name}.`, ...body];
const span = (n, title, text) => [`Portrait ${["", "one", "two", "three", "four", "five"][n]}, ${title}.`, ...text.split("|")];
const good = [
  ...span(1, "Alice Osgood", "She wears pink chintz and runs uphill|her callused hands hold the orchard fence|she wants love and marriage and children of her own|the orchard keeps her instead|and so Alice waits among the apple trees for years|a long list of ordinary days follows with the sheep and the stones"),
  ...span(2, "Phalen the slave catcher", "The slave catcher strikes a match over the pantry floor|he follows Esther's trail with a lean patient face|his beaver hat is brushed and the match burns down|a fugitive and her baby are somewhere ahead of him|he wants to take her quietly and go home|the pantry stays dark around him"),
  ...span(3, "William Teale", "The painter limps in his leg brace through the snow|he writes to Erasmus Nash about the paint and the light|his scars ache in the cold and he wants only nature|his nurse Ana tears a letter into strips for the stove|he sleeps and never knows|the room stays quiet"),
  ...span(4, "Lillian S., Robert's mother", "Lillian signs the consent for Robert's surgery|the psychiatrist waits and she thinks of her son|Robert sees a Rupture and mends it with Stitchings|later Harlan Kane writes forged letters from prison signed as her son|she reads them in the blizzard and answers|the convict wants only her money"),
  ...span(5, "Esther", "Esther runs with her baby through the woods|the scarred fugitive keeps moving north|the slave catcher is somewhere behind her|she wants Canada|the baby sleeps|the woods close behind them"),
];
// the failure: the span announced for Lillian tells Ana's story (nurse, stove, Nash's letter, Teale's mittens)
const bad = good.slice();
const lp = bad.findIndex((c) => /Portrait four/.test(c));
bad.splice(lp + 1, 6, "Nurse Ana wears Teale's mittens and scarf in the cold|she meets the postman in the snow and takes Nash's letter|she tears the letter into strips and feeds the stove|she wants to keep Teale to herself|the painter sleeps in his bed|and she says nothing");
const parts = ["Alice Osgood", "Phalen the slave catcher", "William Teale", "Lillian S., Robert's mother", "Esther"];

check("ASR spellings match: Teal/Teale, Ozgood/Osgood, Failen/Phalen", PG.sameName("Teal", "Teale") && PG.sameName("Ozgood", "Osgood") && PG.sameName("Failen", "Phalen"));
check("different people never match: Alice/Mary, Helen/Nora", !PG.sameName("Alice", "Mary") && !PG.sameName("Helen", "Nora"));
const people = PG.briefPeople(brief);
check("brief people read from the verbatim NotebookLM form (8)", people.length === 8, `got ${people.length}: ${people.map((p) => p.name).join(", ")}`);
const g = PG.groundParts({ cues: good, form: "portraits", parts, brief, minPeople: 6 });
check("a recording whose parts tell their own person is OK", g.status === "OK", `${g.status} weak ${g.weak} ${JSON.stringify(g.parts.map((p) => [p.n, p.rank, p.ratio]))}`);
const b = PG.groundParts({ cues: bad, form: "portraits", parts, brief, minPeople: 6 });
check("a part announced for Lillian that tells Ana's story is REVIEW, part 4", b.status === "REVIEW" && b.weak.join() === "4", `${b.status} weak ${b.weak} ${JSON.stringify(b.parts.map((p) => [p.n, p.rank, p.ratio]))}`);
check("no source brief → n/a (nothing to compare), never a guess", PG.groundParts({ cues: bad, form: "portraits", parts, brief: null }).status === "n/a");
check("fewer than three announced parts → n/a", PG.groundParts({ cues: ["Hello there", "Portrait one, Alice Osgood."], form: "portraits", parts, brief, minPeople: 6 }).status === "n/a");
{ const nn = PG.neverNamed(brief, bad); check("people the recording never names are listed: Harlan Kane in the bad one", nn.includes("Harlan Kane") && !nn.includes("Alice Osgood"), nn.join()); }

// Step 0: a person with a scene of their own and no part line is an orphan
const orphans = PG.orphanPeople(brief, ["1. Alice Osgood — pink chintz", "2. Phalen the slave catcher — a match, Esther", "3. William Teale — a leg brace", "4. Lillian S. and her son Robert — consent papers"]);
check("Ana (scene 3) and Harlan Kane (scene 5) are orphans of a part list that omits them", orphans.map((o) => o.name).sort().join() === "Harlan Kane,Nurse Ana", orphans.map((o) => o.name).join());
check("naming Ana inside Teale's line and Kane inside Lillian's line clears them", PG.orphanPeople(brief, ["1. Alice Osgood", "2. Phalen and Esther", "3. William Teale — nurse Ana burns Nash's letter", "4. Lillian S. and Robert — Harlan Kane's letters"]).length === 0);

// the prompt check carries the warning (a warning, never an error)
const md = (lines) => `# P\n**Engine:** vox **Form:** portraits\n\n\`\`\`\nLENGTH (target)\nTHE FORM OF THIS FILM\nHOW EACH x\nSPEECH (x)\nHARD RULES\nFIRST MINUTE\n- OPEN: a\n- NAME IT: b\n- PROMISE c\nPICTURE FIRST photoreal scenes\nThesis to prove: t "The Book"\n${lines}\n${"x".repeat(1500)}\n\`\`\`\n`;
const r = checkNotebookPrompt(md("1. Alice Osgood\n2. Phalen\n3. William Teale\n4. Lillian S.\n5. Esther\n6. Someone"), { title: "The Book", engine: "vox", form: "portraits", brief });
check("checkNotebookPrompt warns about orphans, does not fail on them", r.warnings.some((w) => /Nurse Ana|Harlan Kane/.test(w)) && !r.errors.some((e) => /orphan|source brief/.test(e)), JSON.stringify(r));

console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);
