#!/usr/bin/env node
/**
 * make-book.js — ONE COMMAND that turns (audio + word-level VTT + book meta)
 * into a preview-ready Vox video + YouTube upload pack.
 *
 * Runs, in order:
 *   0. check-vtt.js         pre-flight: right book + full-length + not a copy
 *   0.5 master-audio.js     two-pass loudnorm -> -14 LUFS (YouTube playback target)
 *   1. plan-vox.js          VTT -> beats/archetypes/word-anchored sync/captions
 *   2. gen-vox-images.py    Flux images for every beat that needs one
 *   3. cutout.py            rembg transparency for subject cut-outs
 *   4. plan-meta.js         CTR/SEO titles, description, tags, chapters, thumb brief
 *   4.1 clean-vtt.js        YouTube-safe CC (public/captions/<slug>.clean.vtt)
 *   5. thumbnail art director → five governed visual concepts
 *   5.1 gen-thumbnail.py    generate concept candidates + select/cut winner
 *   6. verify-assets.js     every referenced asset exists (fail fast)
 *   7. gen-books-registry   registers the book as a Remotion composition
 *   5.4 thumbnail-grammar   channel-aware layout/type/grade pick + Test & Compare variants (no LLM)
 *   8. render-thumbnails    out/thumbnail-<slug>{,-b,-c}.png — A + B/C (remotion still = fallback)
 *
 * Produces the full YouTube publish pack (youtube-<slug>.md, clean.vtt, thumbnail png)
 * automatically — all render-independent, ready before the video renders.
 *
 * Usage:
 *   node scripts/make-book.js --slug=my-book --title="My Book" --author="Author" --genre=romance
 *   (audio auto-detected at public/audio/<slug>.(m4a|mp3), VTT at public/captions/<slug>.vtt)
 *
 *   --render  also dispatches the render across the whole worker pool and waits for
 *             out/<slug>.mp4 — i.e. audio+VTT in, finished video out, one command.
 *
 * Options: --audio=..  --vtt=..  --until=<sec>  --skip-images  --skip-master  --no-llm
 *          Vox images: --images-only  --image-beats=<ids>  --image-max-calls=N  --images-dry-run  --image-retry-failed
 *          --render [--segments=pool|N]
 */
const { execSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const { rel, readManifest, findAudio: pathsFindAudio } = require("./lib/paths");
const { chooseNarration } = require("./lib/audio-source");
const { analyzeEngineFromVtt } = require("./lib/vtt");

const ROOT = path.join(__dirname, "..");
const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const m = a.match(/^--([^=]+)=(.*)$/);
    return m ? [m[1], m[2]] : [a.replace(/^--/, ""), true];
  }),
);

const TITLE = args.title;
const AUTHOR = args.author || "";
const GENRE = (args.genre || "drama").toLowerCase();
if (!TITLE) {
  console.error('Kullanım: node scripts/make-book.js --slug=<slug> --title="Kitap" --author="Yazar" --genre=romance');
  process.exit(1);
}
const slugify = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const SLUG = args.slug || slugify(TITLE);
// Which code plans this book? Stops on code that is not a commit (scripts/lib/production-guard.js).
require("./lib/production-guard").productionGuard({ slug: SLUG, step: "make-book" });

// ── locate inputs ─────────────────────────────────────────────────────────
function findVtt() {
  const cands = args.vtt ? [args.vtt] : [`public/captions/${SLUG}.vtt`, `public/captions/captions.vtt`];
  return cands.find((c) => fs.existsSync(path.join(ROOT, c))) || null;
}
const VTT = findVtt();

// The narration (.m4a or .mp3 — scripts/lib/audio-source.js). A NEW book (no config yet) checks every candidate
// by its real format, decodes it, matches its length to the captions and records the choice in book.json →
// audioSource (the smaller valid file of one recording). A book that is already planned keeps the file it was
// built from — its audio is pinned (paths.findAudio: audioSource, else m4a → mp3 → wav).
function findAudio() {
  if (args.audio) return args.audio.replace(/^public\//, "");
  const planned = ["config.vox.json", "config.antidote.json"].some((f) => fs.existsSync(path.join(ROOT, "books", SLUG, f)));
  if (planned) return (pathsFindAudio(SLUG) || "").replace(/^public\//, "") || null;
  const pick = chooseNarration(ROOT, SLUG, { vtt: VTT });
  if (!pick.checked.length) return null; // reported with the other missing inputs below
  pick.warnings.forEach((w) => console.warn(`   ⚠ audio: ${w}`));
  if (pick.problems.length) {
    pick.problems.forEach((p) => console.error(`   ❌ audio: ${p}`));
    process.exit(1);
  }
  const manifestFile = path.join(ROOT, "books", SLUG, "book.json");
  if (fs.existsSync(manifestFile)) {
    const m = JSON.parse(fs.readFileSync(manifestFile, "utf8"));
    if (m.audioSource !== pick.rel) {
      m.audioSource = pick.rel;
      fs.writeFileSync(manifestFile, JSON.stringify(m, null, 2) + "\n");
    }
  }
  console.log(`   audio  : ${pick.rel} — ${pick.reason}, ${pick.duration.toFixed(1)} s`);
  return pick.rel.replace(/^public\//, "");
}
const AUDIO = findAudio();

// Engine is decided at Step 0 (make-prompt) and recorded in books/<slug>/book.json.
// make-book READS it as the source of truth — it does not re-decide. --engine overrides.
const MANIFEST = readManifest(SLUG);
// No silent default: make-book assumed "vox" while storyboard.js assumed
// "antidote", so an undecided book could be authored for one engine and planned
// for the other. The decision is Step 0's (make-prompt); missing = stop.
if (!args.engine && !MANIFEST?.engine) {
  console.error(`❌ books/${SLUG}/book.json has no engine. Decide it at Step 0: node scripts/make-prompt.js ... [--engine=vox|antidote --engine-why="..."]`);
  process.exit(1);
}
const ENGINE = (args.engine || MANIFEST.engine).toLowerCase();
if (!["vox", "antidote"].includes(ENGINE)) {
  console.error(`❌ Bilinmeyen engine "${ENGINE}" (book.json). Sadece: vox | antidote`);
  process.exit(1);
}

// VTT-based engine cross-check: warn if book.json engine contradicts actual content
const vttForCheck = VTT && fs.existsSync(path.join(ROOT, VTT)) ? path.join(ROOT, VTT) : null;
const vttSignal = vttForCheck ? analyzeEngineFromVtt(fs.readFileSync(vttForCheck, "utf8"), { world: (MANIFEST?.engineProfile || {}).world, realPeople: (MANIFEST?.engineProfile || {}).realPeople, periodLook: (MANIFEST?.engineProfile || {}).periodLook }) : null;

console.log(`\n══ MAKE BOOK: ${TITLE}${AUTHOR ? " — " + AUTHOR : ""} (${GENRE}) ══`);
console.log(`   slug   : ${SLUG}`);
console.log(`   engine : ${ENGINE.toUpperCase()}${MANIFEST?.engine ? "" : "  (book.json'da engine yok → vox varsayıldı; make-prompt ile karar yaz)"}`);
if (MANIFEST?.engineRationale) console.log(`            ${MANIFEST.engineRationale}`);
if (vttSignal && vttSignal.confidence === "strong" && vttSignal.pick !== ENGINE) {
  console.warn(`\n   ⚠  VTT ANALİZİ UYARISI: İçerik ${vttSignal.pick.toUpperCase()} diyor (${vttSignal.antidoteScore} vs ${vttSignal.voxScore}, güçlü)`);
  console.warn(`      ama book.json engine=${ENGINE}. Yanlış motor olabilir — kontrol et!`);
  (vttSignal.reasons || []).forEach((r) => console.warn(`      · ${r}`));
  (vttSignal.risks || []).forEach((r) => console.warn(`      ⚠ ${r}`));
  console.warn(`      Değiştirmek: book.json'da "engine": "${vttSignal.pick}" yap veya --engine=${vttSignal.pick}\n`);
}
console.log(`   audio  : ${AUDIO || "❌ BULUNAMADI"}`);
console.log(`   vtt    : ${VTT || "❌ BULUNAMADI"}\n`);

const problems = [];
if (!AUDIO) problems.push(`Ses dosyası yok. Koy: public/audio/${SLUG}.mp3 veya .m4a  (veya --audio=... ver)`);
if (!VTT) problems.push(`VTT yok. Koy: public/captions/${SLUG}.vtt  (veya --vtt=... ver)`);
if (problems.length) {
  problems.forEach((p) => console.error("  ⚠ " + p));
  process.exit(1);
}

const q = (s) => `"${String(s).replace(/"/g, '\\"')}"`;

// ── ANTIDOTE branch ─────────────────────────────────────────────────────────
// Flat-vector rigged characters + kinetic text (no Flux/rembg). plan-antidote
// emits a render-ready books/<slug>/config.antidote.json scaffold that Claude
// then art-directs. The Vox-only steps (Flux images, cut-outs, Flux thumbnail)
// don't apply, so we run: plan → register → hub index, then hand off to Claude.
// From here on, the previous run's completion marker no longer stands: only this run's success exit marks done
// (lib/make-book-marker.js — a failed or interrupted run leaves "running", never an old "done").
require("./lib/make-book-marker").markStarted(ROOT, SLUG, { engine: ENGINE });

if (ENGINE === "antidote") {
  const ACFG = rel.antidoteConfig(SLUG);
  const t0a = Date.now();
  step(0, "VTT ön-kontrol", `node scripts/check-vtt.js --slug=${SLUG} --vtt=${VTT} --audio=${AUDIO} --title=${q(TITLE)} --author=${q(AUTHOR)}`);
  if (fs.existsSync(path.join(ROOT, "books", SLUG, "names.json"))) {
    step(0.15, "VTT isim düzeltme (books/<slug>/names.json)", `node scripts/fix-vtt-names.js --slug=${SLUG}`);
  }
  step(0.8, "Art Director (Ön Yapım, Dünya & Varlık Analizi)",
    `node scripts/preproduce.js --slug=${SLUG} --title=${q(TITLE)} --author=${q(AUTHOR)} --genre=${GENRE} --vtt=${VTT}`);
  // 0.9) READ THE BOOK. One pass over the whole narration -> books/<slug>/story-bible.json
  // (era + anachronism forbid list, cast with a reusable `look`, real places, the book's own
  // recurring objects). Everything downstream that knows what a beat is ABOUT is grounded in
  // this file. Heuristic here; the authored version is `plan-bible.js --emit` -> Claude ->
  // `--bible`, and an existing story-bible.json is never overwritten.
  if (!args["skip-plan"] && !fs.existsSync(path.join(ROOT, "books", SLUG, "story-bible.json"))) {
    step(0.9, "Kitabı oku (story bible: dönem, kadro, mekânlar, nesneler)",
      `node scripts/plan-bible.js --slug=${SLUG} --vtt=${VTT}`, { optional: true });
  }
  if (!args["skip-plan"]) {
    const APLAN = `node scripts/plan-antidote.js --vtt=${VTT} --slug=${SLUG} --title=${q(TITLE)} --author=${q(AUTHOR)} --genre=${GENRE}${args.until ? ` --until=${args.until}` : ""}`;
    step(1, "Plan (VTT → sahneler, kinetik metin, altyazı) [Antidote]", APLAN);
    // 1.2-1.3) Briefs are derived FROM a planned config (they need the final scene
    // segmentation to fingerprint against), so the plan runs twice: once to segment, once
    // knowing what each scene is about. Planning is seconds; the second pass is what turns
    // "an icon picked by rnd(seed + i*7)" into "the icon this sentence is about".
    step(1.2, "Beat brief'leri (her sahnenin KONUSU)", `node scripts/plan-briefs.js --slug=${SLUG}`, { optional: true });
    if (fs.existsSync(path.join(ROOT, "books", SLUG, "beat-briefs.json"))) {
      step(1.3, "Yeniden plan (brief'lerle)", `${APLAN} --briefs=books/${SLUG}/beat-briefs.json`);
    }
    // 1.35-1.4) Macro Sequence Arcs & Semantic Visual Alignment (Antidote 6.0)
    step(1.35, "Makro Merak Döngüleri (Sequence Arcs)", `node scripts/plan-sequence-arcs.js --slug=${SLUG}`, { optional: true });
    step(1.4, "Semantik Görsel Düzenleme & Üç Katman Kuralı", `node scripts/apply-semantic-arcs.js --slug=${SLUG}`, { optional: true });
    if (fs.existsSync(path.join(ROOT, "books", SLUG, "prompts.10x.json")) && !args["skip-images"]) {
      const isMinorHarm = Boolean(MANIFEST?.minorHarm === true || MANIFEST?.engineProfile?.minorHarm === true || MANIFEST?.profile?.minorHarm === true);
      // operator 2026-12-01: no Flux cap for a non-minorHarm book (an explicit --image-max-calls is still honoured);
      // a minorHarm book keeps its safety cap of 25
      const cap = isMinorHarm ? Math.min(25, Number(args["image-max-calls"]) || 25) : (Number(args["image-max-calls"]) > 0 ? Number(args["image-max-calls"]) : null);
      step(1.45, isMinorHarm ? "Antidote 10x sembolik varlık üretimi (minorHarm safe Flux <=25)" : "Antidote 10x varlık üretimi (Flux + cutout, sınırsız)",
        `node scripts/antidote-10x-assets.js --slug=${SLUG}${cap ? ` --max-calls=${cap}` : ""}${args["images-dry-run"] ? " --dry-run" : ""}${args["allow-missing-images"] ? " --allow-missing" : ""}`); // a still-missing Flux image stops here, named (2026-11-30); --allow-missing-images = the operator lets it render without
    }
  } else if (!fs.existsSync(path.join(ROOT, ACFG))) {
    console.error(`❌ --skip-plan ama ${ACFG} yok.`); process.exit(1);
  }
  // VISUAL EVENT BUDGET — the plan is measured, not eyeballed. A generated film
  // has no one watching the cut, so "nothing has happened for twelve seconds"
  // is invisible until the render is done and 35 minutes long. Advisory here
  // (optional: true) so it reports without stopping an unattended run; the
  // numbers go in the log and Claude art-directs against them.
  step(1.5, "Görsel olay denetimi (dead-air bütçesi)",
    `node scripts/audit-antidote.js --slug=${SLUG} --soft`, { optional: true });
  // ...and its sibling: audit-antidote asks whether the picture CHANGES often
  // enough, never whether it is about the right thing. A film in which every
  // icon is wrong passes it cleanly. Advisory for now (49/49 books are over
  // budget on the 2026-09-12 baseline, so a hard gate would stop every run);
  // Phase 5 of VISUAL_RELEVANCE_PLAN.md turns it into a real gate.
  step(1.6, "Anlam denetimi (anlatım ↔ görsel uyumu)",
    `node scripts/audit-relevance.js --slug=${SLUG} --soft`, { optional: true });
  // 1.7) COGNITIVE REDUNDANCY & ILLUSTRATED RADIO AUDIT
  // Checks VO-text echo rate (parrot quotes), triple redundancy, and static scenes.
  step(1.7, "Bilişsel Yük & Semantik Redundancy Denetimi",
    `node scripts/audit-semantic-redundancy.js --slug=${SLUG} --soft`, { optional: true });
  // 1.75) NARRATIVE DIRECTOR CORE (Phase 1)
  step(1.75, "Anlatı Yönetmeni & 6 Altın Kural Denetimi (God Mode Phase 1)",
    `node scripts/audit-narrative.js --slug=${SLUG} --soft`, { optional: true });
  // 1.8) STAGNATION ENGINE (Phase 2)
  step(1.8, "Görsel Durgunluk & Durum Parmak İzi Denetimi (God Mode Phase 2)",
    `node scripts/audit-stagnation.js --slug=${SLUG} --soft`, { optional: true });
  // 1.85) PROMISE / PAYOFF ENGINE (Phase 3)
  step(1.85, "Vaat & Karşılık Yaşam Döngüsü Denetimi (God Mode Phase 3)",
    `node scripts/audit-promises.js --slug=${SLUG} --soft`, { optional: true });
  // 1.86) NOVELTY BUDGET ENGINE (Phase 4)
  step(1.86, "Görsel Yenilik Bütçesi Denetimi (God Mode Phase 4)",
    `node scripts/audit-novelty.js --slug=${SLUG} --soft`, { optional: true });
  // 1.87) CHAPTER-LEVEL NARRATIVE ARCS (Phase 6)
  step(1.87, "Bölüm Düzeyi Merak Döngüsü Denetimi (God Mode Phase 6)",
    `node scripts/audit-chapters.js --slug=${SLUG} --soft`, { optional: true });
  // 1.88) AUDIO DIRECTOR SOUND DESIGN (Phase 7)
  step(1.88, "Ses Yönetmeni & Dokunsal SFX Denetimi (God Mode Phase 7)",
    `node scripts/audit-audio.js --slug=${SLUG} --soft`, { optional: true });
  // 1.885) operator-approved single-relation rollout (cycle 17, runbook §2d): the beats recorded in
  // books/<slug>/single-relation/active.json get their validated contract back on the freshly planned config, sealed as
  // the authored decision — BEFORE hard-gate, the authored-lock restore, the plan manifest and every gate, so they
  // judge the film that renders. No record = nothing to do.
  step(1.885, "Single-relation rollout (recorded B scenes re-applied before the gates)",
    `node scripts/single-relation-rollout.js reapply --slug=${SLUG} --write --pipeline`);
  // 1.886) FILM FLOW 2 — the picture shows what the narration names (2026-11-14). The told beats the authors wrote
  // (art.json `told`, things from storyboard/entities.json) are compiled against the freshly planned config's word
  // timings and put on their scenes, sealed as the authored decision — BEFORE hard-gate, the authored-lock restore
  // and every gate, so they judge the film that renders. A told beat that does not compile stops the build (a film
  // is never half-told by accident). No told beat = nothing to do.
  step(1.886, "Film Flow 2: told stages (what the narration names is on screen)",
    `node scripts/told.js apply --slug=${SLUG} --write --pipeline`);
  // 1.89) GOD MODE PRE-RENDER HARD GATES (Phase 10)
  step(1.89, "God Mode 8 Altın Kural Kapısı (Pre-Render Hard Gate)",
    `node scripts/hard-gate.js --slug=${SLUG} --auto-fix`);
  // hard-gate --auto-fix is the last AUTOMATED writer of composition: record
  // what the pipeline planned, so a later hand edit cannot pass a gate by
  // deleting it (composition-integrity check at 1.897 and in render.js).
  step(1.8905, "Plan Manifest (pipeline composition snapshot)",
    `node scripts/composition-integrity.js --slug=${SLUG} --snapshot --replan`);
  // P1.1 is separate from the retention gate: it rejects missing book/world
  // provenance and demands explicit subject/relation/state evidence.
  step(1.8906, "Authored staging lock (post-plan engines may not restage authored beats)",
    `node scripts/gate-authorship.js --slug=${SLUG} --restore --report-only`);
  step(1.894, "Provenance Enjeksiyonu (P1.2)",
    `node scripts/inject-provenance.js --slug=${SLUG}`);
  // --preview-only (runbook §3, preview-hazirla): a preview needs 0 BLOCK; REVIEW findings are reported as
  // quality debt (data/quality-policy.json narrativeFirewall.previewReady, operator decision 2026-10-16).
  step(1.895, "Narrative Visual Firewall (book provenance + subject/relation)",
    `node scripts/validate-narrative-visual-firewall.js --slug=${SLUG}${args["preview-only"] ? " --preview-only" : ""}`);
  // Last text write happened above (apply-semantic-arcs, hard-gate auto-fix), so
  // this is where every printed string is final. Blocking: no meaningless copy ships.
  step(1.896, "Screen-Text Gate (every on-screen string readable + said in-scene)",
    `node scripts/validate-screen-text.js --slug=${SLUG}`);
  step(1.897, "Composition Integrity (no PASS by deletion/remap)",
    `node scripts/composition-integrity.js --slug=${SLUG}`);
  // Faz 0: LAST, after every stage that can still add a prop (hard-gate
  // auto-fix included). Blocking: an unauthored film — or one an engine
  // decorated with its own guesses — does not go on.
  step(1.898, "Authorship Gate (every beat authored, no engine-invented subject)",
    `node scripts/gate-authorship.js --slug=${SLUG} --engine=antidote`);
  // P9-A O1/O2/O3: proposition-loss observability — the plan's CONCEPT_REFUSED
  // events are recorded (books/<slug>/proposition-loss.report.json + the audit
  // chain doc). Since P9-A.1, DROPPED severity is HARD: the authorship gate
  // (step 1.898) fails the build for an unfrozen book when authored meaning
  // never reached the screen. UNSTAGED stays report-only until P9-B.
  step(1.8982, "Proposition-Loss Telemetry (author-given meaning that never reached the screen)",
    `node scripts/p9a-proposition-telemetry.js --books=${SLUG}`);
  // Deterministic, no LLM: every cast member keeps one look across the film.
  step(1.8985, "Continuity Gate (one identity = one role = one wardrobe)",
    `node scripts/gate-continuity.js --slug=${SLUG}`);
  try {
    const cfg10x = JSON.parse(fs.readFileSync(path.join(ROOT, ACFG), "utf8"));
    const { hasAny10xDevice } = require("./lib/antidote-10x-keys");
    if (cfg10x?.meta?.artDirection || (cfg10x?.scenes || []).some(hasAny10xDevice)) {
      step(1.8988, "Antidote 10x QA Kapısı (Variety + Safe-Zone + Grounding)",
        `node scripts/qa-antidote-10x.js --slug=${SLUG}`);
    }
    // Phase 4 Single-World Cinema: the craft report (never a mute bar) → books/<slug>/cinema-audit.json
    step(1.8989, "Cinema audit (Single-World, kompozisyon, yazı hijyeni, kahraman sahneler — rapor)",
      `node scripts/cinema-audit.js --slug=${SLUG}`, { optional: true });
  } catch {}
  // Mastering is NOT Vox-specific: raw NotebookLM audio sits ~-25 LUFS and
  // YouTube never boosts quiet uploads, so an un-mastered Antidote book plays
  // ~11 dB below every other video too. Runs AFTER the plan so --update-config
  // re-points the freshly written meta.audio at the mastered file.
  if (!args["skip-master"]) {
    step(0.5, "Ses mastering (loudnorm → -14 LUFS)",
      `node scripts/master-audio.js --slug=${SLUG} --update-config`, { optional: true });
  } else {
    console.log(`\n── [0.5] Ses mastering atlandı (--skip-master)`);
  }
  // YouTube pack — now Antidote-native (plan-antidote-meta). Deterministic scaffold
  // + needsClaudeRefine, exactly like Vox: titles/description/tags + chapters from
  // the scene/act timeline, then Claude hand-refines from the VTT before upload.
  const A_META = rel.youtubeMeta(SLUG);
  const A_CLEAN_VTT = `public/captions/${SLUG}.clean.vtt`;
  // --skip-pack: art-direction iteration loop — re-plan + every gate, without
  // regenerating the YouTube pack and Flux thumbnails (~30 min) each pass.
  const PACK = !args["skip-pack"];
  if (!PACK) console.log(`
── [4-5.3, 8] YouTube paketi + thumbnail atlandı (--skip-pack)`);
  if (PACK) step(4, "YouTube metadata (CTR + SEO) [Antidote]", `node scripts/plan-antidote-meta.js --slug=${SLUG}`, { optional: true });
  if (PACK) step(4.1, "Temiz altyazı (YouTube CC)", `node scripts/clean-vtt.js ${VTT} ${A_CLEAN_VTT} --slug=${SLUG}`, { optional: true });
  // 5) Governed multi-concept thumbnail pipeline. The critic sees the entire
  // channel history so a visually strong but repetitive template cannot win.
  const A_CONCEPTS = `books/${SLUG}/thumbnail-concepts.json`;
  if (PACK) step(5, "Thumbnail art director (5 özgün konsept)", `node scripts/thumbnail-art-director.js --slug=${SLUG}`, { optional: true });
  // Antidote thumbnails default to the book's own hero scene; `--flux-thumb` or
  // `book.json: { thumbnailHeroFlux: true }` opts into a book-artLock-matched Flux hero cover.
  const A_FLUX = !!args["flux-thumb"] || MANIFEST?.thumbnailHeroFlux === true;
  const A_MINOR_HARM = Boolean(MANIFEST?.minorHarm === true || MANIFEST?.engineProfile?.minorHarm === true || MANIFEST?.profile?.minorHarm === true);
  if (PACK && A_FLUX) step(5.1, "Thumbnail aday görselleri (Flux, kitap artLock)", `python scripts/gen-thumbnail.py ${A_META} --concepts=${A_CONCEPTS}`, { optional: true });
  if (PACK) step(5.2, "Thumbnail critic (CTR + özgünlük + vaat güvenliği)", `node scripts/thumbnail-critic.js --slug=${SLUG}`, { optional: true });
  if (PACK && A_FLUX && !A_MINOR_HARM) step(5.3, "Kazanan thumbnail cut-out", `python scripts/gen-thumbnail.py ${A_META} --concepts=${A_CONCEPTS} --winner-only`, { optional: true });
  // Channel-aware layout/type/position pick — farthest from the last videos. No LLM.
  if (PACK) step(5.4, "Thumbnail grammar (kanal çeşitliliği)", `node scripts/thumbnail-grammar.js --slug=${SLUG} --write`, { optional: true });
  step(7, "Kompozisyon kaydı", `node scripts/gen-books-registry.js`);
  // Thumbnail PNG (code-rendered Thumb-<slug>; no --gl=angle on this GPU-less box).
  const A_THUMB = `out/thumbnail-${SLUG}.png`;
  // A + Test & Compare B/C from one slim bundle; plain `remotion still` is the fallback for A.
  if (PACK && !step(8, "Thumbnail PNG + Test & Compare varyantları", `node scripts/render-thumbnails.js --slug=${SLUG}`, { optional: true }))
    step(8.1, "Thumbnail PNG (Remotion still, yedek)", `npx remotion still Thumb-${SLUG} ${A_THUMB} --frame=0 --puppeteer-timeout=120000`, { optional: true, retries: 2 });
  step(9, "Kitap hub index", `node scripts/gen-book-readme.js ${SLUG}`, { optional: true });
  recordMakeBookDone(ACFG);
  console.log(`\n═══════════════════════════════════════════`);
  console.log(`✅ HAZIR (Antidote scaffold) — ${TITLE}  (${((Date.now() - t0a) / 1000).toFixed(0)}s)`);
  console.log(`   (preview: make-book is ONE step — the sealed mute test, fix rounds and preview-ready follow)${require("./lib/next-step").nextStepLine(SLUG, "make-book")}`);
  console.log(`\n📺 ÖNİZLE (Studio):  npm run dev → http://localhost:3000/Antidote-${SLUG}`);
  console.log(`\n✍  CLAUDE ŞİMDİ ART-DIRECT ETMELİ: ${ACFG}`);
  console.log(`   her sahne için karakter/ifade/aksiyon + kinetik metni elle düzenle (scaffold yalnızca zamanlama+yer tutucu).`);
  console.log(`\n📤 YÜKLEME PAKETİ: ${rel.youtubeMd(SLUG)} · ${A_THUMB} · ${A_CLEAN_VTT}`);
  // Surface the mandatory Claude refine of the YouTube pack (same rule as Vox).
  try {
    const meta = JSON.parse(fs.readFileSync(path.join(ROOT, A_META), "utf8"));
    if (meta.needsClaudeRefine) {
      console.log(`\n⚠  META ELDE GEÇİRME (ZORUNLU — scaffold): ${A_CLEAN_VTT} anlatımını oku, sonra ${rel.youtubeMd(SLUG)} + ${A_META} içinde:`);
      console.log(`     • chapters → GERÇEK konu geçişleri (mekanik 150sn DEĞİL)`);
      console.log(`     • titleAngles (≥2: myth/book/VTT'den birebir quote) → 5 başlık: kitap adı + yazar + Summary/Explained/Review`);
      console.log(`       + KİTABA ÖZGÜ counter-narrative açı (jenerik "Ending Everyone Gets Wrong" YASAK) · node scripts/lint-titles.js --slug=${SLUG} PASS olmalı`);
      console.log(`     • açıklama kancası = videonun cold-open cümlesi · thumbnail.hook kitaba özgü & özgün`);
      console.log(`   sonra meta'da "refinedBy":"claude-hand-refined" işaretle.`);
    }
  } catch {}
  console.log(`═══════════════════════════════════════════\n`);
  process.exit(0);
}

// ── VOX branch (default) ─────────────────────────────────────────────────────
const CFG = rel.voxConfig(SLUG);
const META = rel.youtubeMeta(SLUG);

// Written ONLY when every blocking step passed (the two success exits). A failed gate that writes no report of its
// own (continuity, composition integrity) leaves no marker, so preview-state never reads a failed run as done
// (2026-10-23). The config hash binds the marker to the film it finished.
function recordMakeBookDone(cfgRel) {
  try {
    let head = null;
    try { head = require("child_process").execFileSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, stdio: ["ignore", "pipe", "ignore"] }).toString().trim(); } catch {}
    require("./lib/make-book-marker").markDone(ROOT, SLUG, { configRel: cfgRel, engine: ENGINE, vtt: VTT, audio: AUDIO ? path.join("public", AUDIO) : null,
      extra: { head, previewOnly: !!args["preview-only"], skipPack: !!args["skip-pack"] } });
  } catch (e) { console.warn(`⚠ make-book.done.json yazılamadı: ${e.message}`); }
}

function step(n, label, cmd, { optional = false, retries = 0 } = {}) {
  console.log(`\n── [${n}] ${label}`);
  console.log(`   $ ${cmd}`);
  for (let attempt = 1; ; attempt++) {
    try {
      execSync(cmd, { cwd: ROOT, stdio: "inherit" });
      return true;
    } catch (e) {
      // `retries` is for steps that fail for TRANSIENT reasons, not wrong input —
      // chiefly the Remotion browser launch, which times out when the machine is
      // busy (this box is GPU-less and often has a Studio/dev server up). Retrying
      // is the difference between an unattended run producing the thumbnail and
      // silently skipping it.
      if (attempt <= retries) {
        console.warn(`   ⚠ başarısız — ${attempt}/${retries} yeniden deneniyor (10s)...`);
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10000);
        continue;
      }
      if (optional) {
        console.warn(`   ⚠ atlandı (hata): ${label}`);
        return false;
      }
      console.error(`\n❌ ADIM BAŞARISIZ: ${label}`);
      process.exit(1);
    }
  }
}

const t0 = Date.now();

// 0) pre-flight: VTT is the RIGHT book, full-length, not a copy of another book
step(
  0,
  "VTT ön-kontrol (doğru kitap + tam uzunluk + kopya değil)",
  `node scripts/check-vtt.js --slug=${SLUG} --vtt=${VTT} --audio=${AUDIO} --title=${q(TITLE)} --author=${q(AUTHOR)}`,
);
if (fs.existsSync(path.join(ROOT, "books", SLUG, "names.json"))) {
  step(0.15, "VTT isim düzeltme (books/<slug>/names.json)", `node scripts/fix-vtt-names.js --slug=${SLUG}`);
}

// 0.5) master the narration (two-pass EBU R128 → -14 LUFS).
//   Raw NotebookLM audio sits ~-25 LUFS. YouTube only ATTENUATES loud uploads —
//   it never boosts quiet ones — so an un-mastered upload plays ~11 dB below every
//   other video on the platform (hard to hear on a phone, reads as amateur).
//   Duration is preserved, so VTT/beat timings are unaffected; the plan below is
//   simply pointed at the mastered file.
// IMAGE CONTROL (cycle 8, 2026-11-02 — Hamnet: 58 CONTENT_FILTERED images were re-tried on every make-book run although
// only 11 beats had new prompts). Flags pass through to gen-vox-images.py:
//   --image-beats=beat-012,beat-019   only these beats' images (zero Flux calls for every other image)
//   --image-max-calls=N               at most N Flux requests
//   --images-dry-run                  print the call plan, no call, nothing written
//   --image-retry-failed              also retry UNCHANGED prompts that failed before (default: never)
// --images-only runs ONLY what new images need: the authorship gate (nothing unauthored is paid for), images, cut-outs
// and the asset check — no mastering, plan, audits, metadata or thumbnails. The config must already exist.
const IMAGE_FLAGS = [
  typeof args["image-beats"] === "string" ? ` --beats=${args["image-beats"]}` : "",
  args["image-max-calls"] != null ? ` --max-calls=${args["image-max-calls"]}` : "",
  args["images-dry-run"] ? " --dry-run" : "",
  args["image-retry-failed"] ? " --retry-failed" : "",
].join("");
if (args["images-only"]) {
  if (!fs.existsSync(path.join(ROOT, CFG))) { console.error(`❌ --images-only: ${CFG} yok — önce plan üret.`); process.exit(1); }
  step(1.9, "Authorship Gate (every beat authored before any image is generated)", `node scripts/gate-authorship.js --slug=${SLUG} --engine=vox`);
  step(2, "Görseller (NVIDIA Flux)", `python scripts/gen-vox-images.py ${CFG}${IMAGE_FLAGS}`);
  if (!args["images-dry-run"]) {
    step(3, "Cut-out'lar (rembg)", `python scripts/cutout.py ${CFG}`);
    step(6, "Asset doğrulama", `node scripts/verify-assets.js ${CFG}`);
    step(6.1, "Kayıp görsel denetimi (Flux reddi / hata → vox-image-recovery)", `node scripts/vox-image-recovery.js status --slug=${SLUG} --soft`, { optional: true });
  }
  console.log(`\n✓ --images-only: images${args["images-dry-run"] ? " (dry run)" : ", cut-outs, asset check"} done; nothing else ran (no plan, audits, metadata or thumbnails).`);
  process.exit(0);
}

let PLAN_AUDIO = AUDIO;
if (!args["skip-master"]) {
  // With --skip-plan the config is NOT rewritten below, so master-audio has to
  // re-point meta.audio itself; otherwise plan-vox writes PLAN_AUDIO into it.
  step(
    0.5,
    "Ses mastering (loudnorm → -14 LUFS)",
    `node scripts/master-audio.js --slug=${SLUG}${args["skip-plan"] ? " --update-config" : ""}`,
    { optional: true },
  );
  const mastered = `audio/${SLUG}.mastered.m4a`;
  if (fs.existsSync(path.join(ROOT, "public", mastered))) {
    PLAN_AUDIO = mastered;
    console.log(`   → plan bu sesi kullanacak: public/${mastered}`);
  } else {
    console.warn(`   ⚠ mastering üretilemedi — ham ses kullanılıyor (${AUDIO}).`);
  }
} else {
  console.log(`
── [0.5] Ses mastering atlandı (--skip-master)`);
}

step(0.8, "Art Director (Ön Yapım, Dünya & Varlık Analizi)",
  `node scripts/preproduce.js --slug=${SLUG} --title=${q(TITLE)} --author=${q(AUTHOR)} --genre=${GENRE} --vtt=${VTT}`);

// 1) plan  (--skip-plan keeps an existing hand-directed books/<slug>/config.vox.json;
//    Claude-first flow: pre-run plan-vox with --emit-beats/--designs, then make-book --skip-plan)
// 0.9) READ THE BOOK first — see the note on the Antidote branch above.
if (!args["skip-plan"] && !fs.existsSync(path.join(ROOT, "books", SLUG, "story-bible.json"))) {
  step(0.9, "Kitabı oku (story bible: dönem, kadro, mekânlar, nesneler)",
    `node scripts/plan-bible.js --slug=${SLUG} --vtt=${VTT}`, { optional: true });
}
if (!args["skip-plan"]) {
  const VPLAN = `node scripts/plan-vox.js --vtt=${VTT} --audio=${PLAN_AUDIO} --title=${q(TITLE)} --author=${q(AUTHOR)} --genre=${GENRE} --slug=${SLUG}${args.until ? ` --until=${args.until}` : ""}${args["no-llm"] ? " --no-llm" : ""}${args["use-llm"] ? " --use-llm" : ""}`;
  step(1, "Plan (VTT → beats, arketipler, kelime-senkron, altyazı)", VPLAN);
  // 1.2-1.3) see the Antidote branch: briefs need the plan's own segmentation to
  // fingerprint against, so the plan runs twice. On the Vox side the payoff is the Flux
  // prompt — the second pass replaces `keywords(text,3).join(", ")` with a described shot
  // that reuses the bible's `look`, so a character is the same person in every frame.
  // It runs BEFORE step 2, so images are generated once, from the good prompts.
  step(1.2, "Beat brief'leri (her beat'in KONUSU)", `node scripts/plan-briefs.js --slug=${SLUG}`, { optional: true });
  if (fs.existsSync(path.join(ROOT, "books", SLUG, "beat-briefs.json"))) {
    step(1.3, "Yeniden plan (brief'lerle)", `${VPLAN} --briefs=books/${SLUG}/beat-briefs.json`);
  }
} else {
  if (!fs.existsSync(path.join(ROOT, CFG))) { console.error(`❌ --skip-plan ama ${CFG} yok. Önce plan üret.`); process.exit(1); }
  console.log(`\n── [1] Plan atlandı (--skip-plan) — mevcut ${CFG} kullanılıyor`);
}

// 1.6) does the picture mean what the narration says? Advisory (see the note on
// the Antidote branch above); Vox had no pre-render art-direction audit at all.
step(1.6, "Anlam denetimi (anlatım ↔ görsel uyumu)",
  `node scripts/audit-relevance.js --slug=${SLUG} --soft`, { optional: true });

// Faz 0: BEFORE Flux — an unauthored beat's prompt is a keyword bag, and we
// would pay to generate it. Blocking.
step(1.9, "Authorship Gate (every beat authored before any image is generated)",
  `node scripts/gate-authorship.js --slug=${SLUG} --engine=vox`);

// 2) images + 3) cutouts
if (!args["skip-images"]) {
  step(2, "Görseller (NVIDIA Flux)", `python scripts/gen-vox-images.py ${CFG}${IMAGE_FLAGS}`);
  step(3, "Cut-out'lar (rembg)", `python scripts/cutout.py ${CFG}`);
} else {
  console.log("\n── [2-3] Görseller/cut-out atlandı (--skip-images)");
}

// 4) youtube metadata (max-conversion titles/description/tags/chapters)
step(4, "YouTube metadata (CTR + SEO)", `node scripts/plan-meta.js ${CFG}`);

// 4b) clean CC for YouTube upload (raw VTT keeps inline <c> word-timing for the
//     burned-in karaoke; YouTube's uploader rejects that → emit a clean sibling)
const CLEAN_VTT = `public/captions/${SLUG}.clean.vtt`;
step(4.1, "Temiz altyazı (YouTube CC)", `node scripts/clean-vtt.js ${VTT} ${CLEAN_VTT} --slug=${SLUG}`, { optional: true });

// 5) Governed five-concept thumbnail system. Art direction is deliberately
// separated from image generation, scoring and cut-out so agents can inspect
// the promise at each hand-off instead of shipping one repeated template.
const CONCEPTS = `books/${SLUG}/thumbnail-concepts.json`;
step(5, "Thumbnail art director (5 özgün konsept)", `node scripts/thumbnail-art-director.js --slug=${SLUG}`, { optional: true });
step(5.1, "Thumbnail aday görselleri (Flux)", `python scripts/gen-thumbnail.py ${META} --concepts=${CONCEPTS}`, { optional: true });
step(5.2, "Thumbnail critic (CTR + özgünlük + vaat güvenliği)", `node scripts/thumbnail-critic.js --slug=${SLUG}`, { optional: true });
step(5.3, "Kazanan thumbnail cut-out", `python scripts/gen-thumbnail.py ${META} --concepts=${CONCEPTS} --winner-only`, { optional: true });
// 5.4) channel-aware layout/type/position/grade pick — farthest from the last videos. No LLM.
step(5.4, "Thumbnail grammar (kanal çeşitliliği)", `node scripts/thumbnail-grammar.js --slug=${SLUG} --write`, { optional: true });

// 6) verify
step(6, "Asset doğrulama", `node scripts/verify-assets.js ${CFG}`);
// 6.1) an authored image Flux refused / failed is dropped from the config silently (gen-vox-images exits 0) — say it
// loudly, with the recovery each beat needs (skill vox-image-recovery; operator standing decision 2026-11-13: routine,
// capped). Report only: preview-state.js status routes the agent into the recovery.
step(6.1, "Kayıp görsel denetimi (Flux reddi / hata → vox-image-recovery)", `node scripts/vox-image-recovery.js status --slug=${SLUG} --soft`, { optional: true });

// 7) register composition
step(7, "Kompozisyon kaydı", `node scripts/gen-books-registry.js`);

// 8) composite thumbnail PNG (local still; NO --gl=angle — that flag times out the
//    browser launch on this GPU-less machine). Needs Thumb-<slug> from step 7.
//    --puppeteer-timeout: the default 25s browser launch times out on this GPU-less
//    machine whenever it is under load (a Studio/dev server up, or a render finishing),
//    which silently skipped the thumbnail. 120s + 2 retries makes it survive that.
const THUMB_PNG = `out/thumbnail-${SLUG}.png`;
// A + Test & Compare B/C from one slim bundle; plain `remotion still` is the fallback for A.
if (!step(8, "Thumbnail PNG + Test & Compare varyantları", `node scripts/render-thumbnails.js --slug=${SLUG}`, { optional: true }))
  step(8.1, "Thumbnail PNG (Remotion still, yedek)", `npx remotion still Thumb-${SLUG} ${THUMB_PNG} --frame=0 --puppeteer-timeout=120000`, { optional: true, retries: 2 });

// 9) per-book hub index (books/<slug>/README.md linking every deliverable)
step(9, "Kitap hub index (books/<slug>/README.md)", `node scripts/gen-book-readme.js ${SLUG}`, { optional: true });

// ── summary ───────────────────────────────────────────────────────────────
const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, CFG), "utf8"));
const mins = (cfg.meta.totalFrames / cfg.meta.fps / 60).toFixed(1);
const imgs = cfg.beats.reduce((a, b) => a + b.images.length, 0);
const types = cfg.beats.reduce((a, b) => ((a[b.type] = (a[b.type] || 0) + 1), a), {});
const secs = ((Date.now() - t0) / 1000).toFixed(0);
recordMakeBookDone(CFG);

console.log(`\n═══════════════════════════════════════════`);
console.log(`✅ HAZIR — ${TITLE}  (${secs}s)`);
// in the preview flow this is an intermediate step, not the end (the-magician-s-nephew stopped after it to ask)
console.log(`   (preview: make-book is ONE step — the sealed mute test, fix rounds and preview-ready follow)${require("./lib/next-step").nextStepLine(SLUG, "make-book")}`);
console.log(`   süre     : ${mins} dk · ${cfg.beats.length} sahne · ${cfg.captions.length} altyazı`);
console.log(`   görsel   : ${imgs}`);
console.log(`   arketip  : ${JSON.stringify(types)}`);
console.log(`\n📺 ÖNİZLE (Studio):`);
console.log(`   npm run dev   →   http://localhost:3000/Vox-${SLUG}`);
console.log(`\n🖼️  THUMBNAIL: out/thumbnail-${SLUG}.png ${fs.existsSync(path.join(ROOT, THUMB_PNG)) ? "✓" : "(adım 8 atlandıysa: node scripts/render-thumbnails.js --slug=" + SLUG + ")"}`);
console.log(`\n🎬 RENDER:`);
console.log(`   (operatör kararı — preview akışında çalıştırma)`);
console.log(`   • Üretim (GitHub havuzu): node scripts/render.js --slug=${SLUG} --method=github   (kitap worktree'sinden: launcher + --book-root)`);
console.log(`   • Kısa yerel test klibi : node scripts/render.js --slug=${SLUG} --method=local --frames=0-899`);
console.log(`   • Varsayılan yöntem YOK; tam yerel render yalnız operatörün --operator-local-production onayıyla (docs/AGENT-OPERATING-CONTRACT.md §7b)`);
console.log(`\n📤 YÜKLEME PAKETİ (hazır):`);
console.log(`   out/${SLUG}.mp4            (render sonrası)`);
console.log(`   out/thumbnail-${SLUG}.png  (+ overlay hook: books/${SLUG}/youtube.md)`);
console.log(`   books/${SLUG}/youtube.md   (başlık/açıklama/tag/bölümler)  ← per-book hub`);
console.log(`   books/${SLUG}/README.md    (kitabın tüm dosyalarına index)`);
console.log(`   ${CLEAN_VTT}   ← YouTube'a "Zamanlama ile" CC olarak yükle (ham ${VTT} DEĞİL)`);

// ── MANDATORY orchestration step: Claude hand-refines the YouTube pack ───────
// The deterministic (no-LLM) meta fallback cannot find real topic boundaries or
// write a curiosity hook — it emits ~150s-spaced chapters with narration-snippet
// labels. Whenever that path ran, Claude MUST rewrite the pack from the VTT before
// upload. Surfaced here so the step is never silently skipped.
try {
  const meta = JSON.parse(fs.readFileSync(path.join(ROOT, META), "utf8"));
  if (meta.needsClaudeRefine) {
    console.log(`\n⚠  META ELDE GEÇİRME (ZORUNLU — copy fallback ile üretildi):`);
    console.log(`   Claude, ${CLEAN_VTT} anlatımını oku ve YENİDEN yaz:`);
    console.log(`     • chapters → GERÇEK konu geçişlerine göre (mekanik 150sn DEĞİL), içeriğe dayalı etiketler`);
    console.log(`     • chapters[].teaser → her bölüm için open-loop (merak sorusu, küçük harf, ≤48 char, cevabı VERME) — ekranda bölüm kartında çıkar; sonra: node scripts/apply-chapters.js --slug=${SLUG}`);
    console.log(`     • titleAngles (≥2: myth/book/VTT'den birebir quote) → 5 başlık: kitap adı + yazar + Summary/Explained/Review`);
    console.log(`       + KİTABA ÖZGÜ counter-narrative açı (jenerik "Why Smart People Get It So Wrong" YASAK, ≤100 char)`);
    console.log(`       → node scripts/lint-titles.js --slug=${SLUG} PASS olmalı`);
    console.log(`     • açıklama → kanca = videonun gerçek cold-open cümlesi`);
    console.log(`     • thumbnail.hook → KİTABA ÖZGÜ + özgün (≤4 kelime, başlık DEĞİL, yanıltıcı DEĞİL,`);
    console.log(`       başka kitapta kullanılan jenerik ibare DEĞİL — YPP "inauthentic" riski)`);
    console.log(`   Güncelle: ${rel.youtubeMd(SLUG)} + ${META} (chapters/titles/description/tags/thumbnail.hook),`);
    console.log(`   sonra meta'da "refinedBy":"claude-hand-refined" işaretle.`);
    console.log(`   ⚠ thumbnail.hook değiştiyse PNG'yi YENİDEN render et (json'dan okur):`);
    console.log(`     node scripts/render-thumbnails.js --slug=${SLUG}`);
  } else if (meta.metaSource === "llm") {
    console.log(`\nℹ  Meta LLM ile üretildi; yine de chapters'ı VTT'ye karşı bir gözden geçir.`);
  }
} catch {}
console.log(`═══════════════════════════════════════════\n`);

// ── 10) OPTIONAL: render it, right now, unattended ──────────────────────────
// `--render` makes this the single end-to-end command: audio + VTT in, finished
// out/<slug>.mp4 out. No commit needed — the dispatcher pushes an isolated per-book
// bundle (scripts/lib/render-bundle.js), splits across the whole worker pool, heals
// any segment whose workflow never started, then assembles + verifies.
if (args.render) {
  const segs = args.segments || "pool";
  console.log(`🎬 RENDER BAŞLIYOR (havuza ${segs === "pool" ? "tam paralel" : segs + " segment"}) — commit gerekmez.\n`);
  try {
    execSync(`node scripts/render.js --slug=${SLUG} --method=github --segments=${segs}`, { cwd: ROOT, stdio: "inherit" });
  } catch (e) {
    console.error(`\n❌ Render başarısız. Segment durumunu görmek / kurtarmak için:`);
    console.error(`   node scripts/render-github-redispatch.js --slug=${SLUG}`);
    process.exit(1);
  }
}
