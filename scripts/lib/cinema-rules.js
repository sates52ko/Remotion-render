/**
 * cinema-rules.js — Phase 4 "Single-World Cinema" (2026-11-30): what storyboard.js prep writes into rules.md /
 * PROMPTS.md for a book that opted in (book.json `cinema: 4`), and the story bible's hero moments.
 *
 * american-psycho (published 2026-11-30, operator: "güvenli bir sunum gibi, beğenmedim"): 71 % small flat-rig told
 * stages on 6 backdrops in an `editorialNoir` (painted) book, 12 of 80 Flux calls used, the business-card scene a man
 * pointing at a blank sign, headlines echoing the narration, name plates on every frame.
 */
"use strict";

/** hero moments of a story bible: [{title, beats: [from, to] | null, whyIconic, visualTreatment}] (invalid rows dropped) */
function heroMomentsOf(bible) {
  const rows = Array.isArray(bible && bible.heroMoments) ? bible.heroMoments : [];
  return rows.filter((h) => h && typeof h.title === "string" && h.title.trim()).map((h) => ({
    title: h.title.trim(),
    beats: beatRange(h.beatsHint != null ? h.beatsHint : h.beats),
    whyIconic: typeof h.whyIconic === "string" ? h.whyIconic.trim() : "",
    visualTreatment: typeof h.visualTreatment === "string" ? h.visualTreatment.trim() : "",
  }));
}

/** "12-18" | "beats 12–18" | [12, 18] | 12 -> [from, to] (inclusive), else null */
function beatRange(v) {
  if (Array.isArray(v) && v.length && v.every((x) => Number.isFinite(Number(x)))) { const a = v.map(Number); return [Math.min(...a), Math.max(...a)]; }
  if (Number.isFinite(Number(v)) && v !== "" && v !== null) return [Number(v), Number(v)];
  if (typeof v === "string") { const m = v.match(/(\d+)\s*(?:[-–—]|to|\.\.)\s*(\d+)/i); if (m) return [Math.min(+m[1], +m[2]), Math.max(+m[1], +m[2])]; const one = v.match(/(\d+)/); if (one) return [+one[1], +one[1]]; }
  return null;
}

/** problems with a bible's hero moments for a cinema book (5–8 rows, each with a range and a treatment) */
function heroMomentProblems(bible) {
  const rows = heroMomentsOf(bible);
  const out = [];
  if (rows.length < 5 || rows.length > 8) out.push(`story-bible.json heroMoments: ${rows.length} — list the book's 5–8 iconic moments ({title, beatsHint, whyIconic, visualTreatment}); a viewer who knows the book waits for them`);
  for (const h of rows) {
    if (!h.beats) out.push(`heroMoments "${h.title}": beatsHint gives no beat range ("12-16")`);
    if (h.visualTreatment.length < 20) out.push(`heroMoments "${h.title}": visualTreatment too short — say how it is staged (which devices, which images, which angles)`);
  }
  return out;
}

const violent = (book) => { const v = book && book.engineProfile && book.engineProfile.violence; return v === "central" || v === "some"; };

/**
 * The rules.md block for a cinema book. `illustrated` = castMode "illustrated" and not minorHarm.
 */
function cinemaRulesBlock({ book = {}, illustrated = false, heroMoments = [] } = {}) {
  const L = [];
  L.push("", "## Single-World Cinema (Phase 4 — this book is held to it: `cinema: 4`)", "");
  const dna = book && book.visualDna;
  if (dna && dna.medium) {
    L.push(`**This book's visual DNA (Phase 5a — its own, allocated away from every film on the channel):** medium **${dna.label}** —`,
      `every Flux image is drawn in it ("${dna.artLock}" is added to each prompt: never write another style, "photo" or "3D" into a`,
      `prompt). Palette: ${dna.polarity}, ground ${dna.palette.bg}, accent ${dna.palette.accent}. Frame: ${dna.frame}. Captions: ${dna.caption}.`, "");
  }
  L.push("The film is a cinematic documentary of ONE world, not a slide deck. What a muted viewer sees changes shot to shot:", "");
  if (illustrated) {
    L.push("- **Painted world only.** This book's style is painted (castMode \"illustrated\"): **no `told` stage and no flat-vector `cast`** — merge refuses them.",
      "  People appear as Flux cutouts on a painted stage (`cutoutStage` with `shotScale`), places and objects as `annotatedScene`,",
      "  `editorialSpread`, `upClose`, `comicStrip` (image panels), `hookPoster`, `evidenceBoard` / `beforeAfterWipe` with images.",
      "- **At least half the film shows a Flux image of the book's world** (`illustratedShare` ≥ 50 %, goal 60–75 %). There is NO Flux",
      "  budget (operator 2026-12-01): give every important beat its own image; a hero moment gets several (establishing, detail,",
      "  reaction). Reuse an image from another angle only when it is the same place at the same moment. Word/graphic cards at most 25 %.");
  } else {
    L.push("- **Told stages are filmed, not diagrammed.** Give each told stage a `shot` (wide / medium / closeUp / twoShot / overShoulder);",
      "  a close-up fills 60–75 % of the frame height. The default far wide shot is for establishing a place, not for every beat.");
  }
  L.push("- **Shot scale changes.** `shotScale` on the scene (`wide` establishes a place; `medium`, `closeUp`, `twoShot`, `overShoulder` carry the",
    "  people). The same shot + place at most **2 scenes in a row** (an authored `continue` counts — it is the same frame again);",
    "  one place at most **25 %** of the film. Merge / qa report every run.",
    "- **Light.** `lighting` on the scene: `noirSpotlight`, `neonNight`, `candlelight`, `coldFluorescent`, `warmDaylight`, `starkContrast`",
    "  (or `auto`). Choose it from the PLACE and the MOMENT (a night club is `neonNight`, an interrogation `coldFluorescent`, dinner",
    "  `candlelight`), not one light for the whole film.",
    "- **Words on screen are few and new.** A headline / callout never repeats the narration (≥ 70 % of its words in the sentence being",
    "  said is an echo — the subtitle already says it): 2–5 words of what the image does NOT say, or no headline at all. A person's name",
    "  plate appears on their first appearance (and after a long absence) only. Never put the narration's STRUCTURE on screen",
    "  (\"STATION ONE\", \"ACT I\", \"CHAPTER 1\" — only a `chapterInterstitial` names a part).",
    "- **Cards are read on a phone.** A card's picture fills at least a third of it; body text ≥ 28 px, headings ≥ 46 px; no tiny icons in a",
    "  dark void.");
  if (violent(book)) {
    L.push("- **Violence is implied, never shown (this book's violence is " + book.engineProfile.violence + ").** No blood, weapon, wound or body, in a",
      "  Flux prompt or a drawing. Carry the act with cinematic psychological tension: the aftermath object in focus, a cut-away on the",
      "  verb, the place after (empty, lit coldly), the face before. An empty place alone reads as NO violence (american-psycho run3",
      "  184 / 187): name the act on screen in 2–4 words on the verb. Flux surfaces are clean, blank and unlabelled (wordless editorial",
      "  art) — the engine writes the words.");
  }
  L.push("", "### Motion — film the passage, not the slide (Phase 5b)", "",
    "- **Sequences of 3–5 beats**: establish (wide, the place; an `atmosphere`: rain / snow / dust / fog / embers) → escalate",
    "  (medium, the people; `cameraBeats` cut shot / reverse shot inside one cutoutStage) → detail (closeUp or an",
    "  annotatedScene whose camera TOURS its spotlights on their words — on by default) → turn (a light change, a",
    "  `matchCut` / `inkBleed` / `filmSplice` / `irisShutter` / `venetianWipe` transition) → payoff (the hero image, held).",
    "- **Something changes every 4 s**: a tour stop, an in-scene cut, a pose (`poses`), an entry on a word. A still picture",
    "  under 4+ s of narration is reported (cinema-audit \"motion\"). Transitions carry the movement through the cut (the",
    "  outgoing scene moves with the incoming one); before a hero moment, hold still.",
    "- **No idle wobble**: atmosphere falls, rises or drifts one way; nothing bobs, breathes or flickers.");
  if (heroMoments.length) {
    L.push("", "### HERO MOMENTS — the scenes a viewer who knows the book waits for", "",
      "Each is staged as **2–3 consecutive beats from different angles** (establishing → detail → reaction), each with its own Flux",
      "image or a rich sequence (`cutoutStage` closeUp/twoShot, `annotatedScene`, `upClose`, multi-panel `comicStrip`). A hero moment",
      "carried by a text slide or a blank sign is a failure the qa reports.", "");
    for (const h of heroMoments) L.push(`- **${h.title}**${h.beats ? ` (beats ${h.beats[0]}–${h.beats[1]})` : ""} — ${h.whyIconic || "iconic"}. Treatment: ${h.visualTreatment || "(write one)"}`);
  }
  L.push("");
  return L.join("\n");
}

/** the hero moments whose beats fall in [from, to] (for a chunk's PROMPTS entry) */
function heroMomentsIn(heroMoments, from, to) {
  return (heroMoments || []).filter((h) => h.beats && h.beats[1] >= from && h.beats[0] <= to);
}

module.exports = { heroMomentsOf, beatRange, heroMomentProblems, cinemaRulesBlock, heroMomentsIn };
