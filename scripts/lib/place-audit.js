/**
 * place-audit.js — the place the narration is in vs the place the film STANDS in (2026-11-30, American Psycho run5).
 *
 * Place continuity (V5S books, 2026-11-23) made "no place" mean "where the film last was". That is right for a cut,
 * and wrong when the narration goes somewhere else: run3 stood 27 scenes in the office through a nightclub, the
 * streets and a deli; run5 stood "We are in a deafeningly noisy upscale nightclub" (169) and "left standing in the
 * club" (179) in Harry's bar, both read WRONG. The old merge check (storyboard.js placeTodo) read only `stage.at` /
 * `place`, ignored `at` events and continue chains, and had no notion of a place the book never drew.
 *
 * This is a pure function over the beats (art.json) and, when one is given, the compiled config:
 *   stagedPlaces*  → per scene: the place it stands in and HOW it got there —
 *                    stage.at | at-event | place | set | home | engine | CARRIED (from scene N)
 *                    (told: the backdrop live at mid-beat; figure: bg.own.id; full-stage 10x devices: skipped)
 *   auditPlaces    → WARN only, never a FAIL:
 *     P2  the narration ESTABLISHES a place ("we are in a nightclub", "standing in the club", "the threshold of Paul
 *         Owen's apartment") the book never drew, while the scene stands CARRIED in a drawn place;
 *     P1  the narration names a different DRAWN place than the one the scene is CARRIED in (only carried scenes — an
 *         authored stage.at / place is the author's decision, invariant 1). `weak` when the narration only MENTIONS
 *         the place (talking about Dorsia while standing elsewhere is common), strong when it establishes it.
 * Nothing is changed: the author decides (draw the place, stage.at / an `at` event, or leave it).
 */
const { isFullStage10x } = require("./antidote-10x-keys");

/** where a scene can be: the nouns an establishing sentence ends on. Only these count (a lexicon keeps "we are in
 *  love" / "he is on the phone" out). A noun one of the book's drawn places reads as is matched to that place first. */
const PLACE_NOUNS = new Set(("nightclub club disco discotheque deli diner cafe café coffeeshop restaurant bistro bar pub saloon tavern lounge " +
  "lobby elevator lift hallway corridor stairwell staircase foyer vestibule taxi cab limo limousine car truck van bus subway train " +
  "plane airport station platform hotel motel hospital clinic ward church chapel cathedral temple school classroom campus dorm " +
  "office boardroom apartment penthouse flat house mansion brownstone townhouse home kitchen bedroom bathroom bath shower " +
  "livingroom basement attic garage cellar porch yard garden backyard street streets alley alleyway avenue sidewalk boulevard road highway " +
  "park forest woods beach shore boat ship yacht prison jail cell courtroom courthouse court store shop boutique mall supermarket gym " +
  "spa salon bank museum gallery theater theatre cinema opera warehouse factory lab laboratory library studio ballroom cabin tent " +
  "island village town city farm barn field desert mountain cave castle palace tower bridge rooftop roof party gala funeral wedding " +
  "dungeon cemetery graveyard morgue precinct battlefield camp").split(/\s+/));
const PLURAL = { streets: "street", woods: "woods" };
const DET = "(?:the |a |an |this |that |his |her |their |our |its |some |another |one )";
// an establishing statement: someone IS somewhere / goes somewhere — the words after it, up to the clause end
const ESTABLISH = [
  new RegExp(`\\b(?:we|you|i|he|she|they|it|bateman|everyone)(?:'re|'s| are| is| am| was| were)(?: now| suddenly| still| finally| left| back| already| right)*(?: (?:standing|sitting|waiting|walking|hiding|trapped|stuck|alone|lying|out))?(?: (?:right|deep|back|somewhere))? (?:in|at|inside|on|into|aboard) ${DET}?([^.;:!?]{2,70})`, "g"),
  new RegExp(`\\b(?:stand|stands|standing|stood|sit|sits|sitting|sat|wait|waits|waiting|waited|wakes up|wake up|woke up|lies|lying)(?: \\w+)? (?:in|at|inside|on|aboard) ${DET}?([^.;:!?]{2,70})`, "g"),
  new RegExp(`\\b(?:walks|walked|walk|walking|steps|stepped|step|stepping|goes|went|go|going|heads|headed|heading|arrives|arrived|arriving|returns|returned|returning|enters|entered|entering|retreats|retreated|retreating|runs|ran|running|drives|drove|driving|rides|rode|riding|flees|fled|fleeing|stumbles|stumbled|bursts|burst|ducks|ducked|escapes|escaped|wanders|wandered|backs|backing|slips|slipped|moves|moved|cuts|shifts|takes us|brings us|drags it out|pushes)(?: \\w+){0,2}? (?:into|in|to|inside|onto|toward|towards|through|back to|up to|down to|over to|out into|across) ${DET}?([^.;:!?]{2,70})`, "g"),
  new RegExp(`\\b(?:back at|back in|inside|the threshold of|the door of|the doorway of|the floor of|the middle of|the scene is|the scene moves to|set in) ${DET}?([^.;:!?]{2,70})`, "g"),
];
// the clause ends at a preposition or conjunction that starts something else ("the apartment ON the upper west side")
const CLAUSE_END = /\s(?:on|in|at|with|where|which|that|who|and|but|while|as|for|from|of|to|so|because|when|after|before|until|by|near|under|over|behind|through)\s/;
const plain = (s) => String(s || "").toLowerCase().replace(/[’`]/g, "'").replace(/[^a-z0-9' ]+/g, " ").replace(/\s+/g, " ").trim();
/** lower case with the sentence marks kept (an establishing phrase ends at the sentence end) */
const prose = (s) => String(s || "").toLowerCase().replace(/[’`]/g, "'").replace(/[^a-z0-9'.;:!?, ]+/g, " ").replace(/\s+/g, " ").trim();
const ownerOf = (phrase) => { const m = /\b([a-z]+)'s\b/.exec(phrase); return m ? m[1] : null; };

/** the book's drawn places with every phrase they read as (generic words included: the office, the street) */
function placeIndex(entities = {}) {
  const ent = (entities && entities.entities) || entities || {};
  const places = [];
  for (const [id, e] of Object.entries(ent || {})) {
    if (!e || e.kind !== "place") continue;
    const drawn = !!((e.backdrop && Array.isArray(e.backdrop.paths) && e.backdrop.paths.length) || (Array.isArray(e.paths) && e.paths.length) || e.backdrop);
    if (!drawn) continue;
    const label = plain(e.label || "");
    const src = [id.replace(/[-_]+/g, " "), label, ...(Array.isArray(e.reads) ? e.reads : []), ...((e.backdrop && Array.isArray(e.backdrop.reads)) ? e.backdrop.reads : [])];
    const phrases = [...new Set(src.map((s) => plain(s).replace(/^(?:the|a|an) /, "").replace(/'s\b/g, "s").replace(/'/g, "")).filter((p) => p.length >= 3))];
    const reading = ((e.backdrop && e.backdrop.reads) || e.reads || [])[0] || e.label || id;
    places.push({ id, label: e.label || id, owner: /'s\b/.test(label) ? label.split("'s")[0].trim().split(" ").pop() : null, phrases, reading });
  }
  const home = Object.keys(ent || {}).find((k) => ent[k] && ent[k].kind === "place" && ent[k].home === true && places.some((p) => p.id === k)) || null;
  const v5s = Object.values(ent || {}).some((e) => e && e.backdrop && e.backdrop.sky != null);
  // shared set name → own place (told-apply ownPlaceBySet: one-word names, generic sets never)
  const NOWHERE = new Set(["none", "abstract", "office", "room"]);
  const bySet = new Map();
  for (const p of places) for (const ph of p.phrases) if (!/\s/.test(ph) && !NOWHERE.has(ph) && !bySet.has(ph)) bySet.set(ph, p.id);
  return { places, byId: new Map(places.map((p) => [p.id, p])), home, v5s, bySet, NOWHERE };
}

/** the places a narration ESTABLISHES (someone is / goes there) → [{ phrase, noun, drawn: id | null, owner }] */
function establishedPlaces(text, idx) {
  const t = prose(text), out = [], seen = new Set();
  for (const re of ESTABLISH) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(t))) {
      let phrase = ` ${m[1].replace(/,/g, " ").replace(/\s+/g, " ").trim()} `;
      const cut = CLAUSE_END.exec(phrase.slice(1));
      if (cut) phrase = phrase.slice(0, cut.index + 1); // "paul owen's apartment" ON the upper west side
      const raw = phrase.trim().split(" ").filter(Boolean).slice(0, 6);
      if (!raw.length) continue;
      const words = raw.map((w) => w.replace(/'s$/, "s").replace(/'/g, ""));
      // a drawn place first (the longest phrase it reads as), then the lexicon; the phrase ends at the place word
      let drawn = null, best = 0, end = -1;
      for (const p of (idx && idx.places) || []) for (const ph of p.phrases) {
        const pw = ph.split(" ");
        for (let k = 0; k + pw.length <= words.length; k++) {
          const ok = pw.every((w, n) => words[k + n] === w || (n === pw.length - 1 && words[k + n] === `${w}s`));
          if (ok && ph.length > best) { drawn = p.id; best = ph.length; end = k + pw.length - 1; }
        }
      }
      const nounAt = raw.findIndex((w) => PLACE_NOUNS.has(w.replace(/'s$/, "")));
      const noun = nounAt >= 0 ? raw[nounAt].replace(/'s$/, "") : null;
      if (!drawn && !noun) continue;
      const owner = ownerOf(raw.join(" "));
      // somebody ELSE's apartment is not the drawn one ("Paul Owen's apartment" vs BATEMAN'S APARTMENT)
      if (drawn && owner) { const p = idx.byId.get(drawn); if (p && p.owner && p.owner !== owner) drawn = null; }
      if (!drawn && !noun) continue;
      phrase = raw.slice(0, (drawn ? end : nounAt) + 1).join(" ");
      const key = `${drawn || ""}|${noun || ""}|${phrase}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ phrase, noun: noun ? PLURAL[noun] || noun : null, drawn, owner });
    }
  }
  return out;
}

const sceneIdOf = (i) => (i === 0 ? "intro" : `scene-${String(i).padStart(2, "0")}`);
const toldAt = (b) => { // an `at` event that names a place (the last one wins: where the beat ends up)
  const ev = ((b && b.told && b.told.events) || []).filter((e) => e && e.do === "at");
  const named = ev.map((e) => (Array.isArray(e.who) ? e.who[0] : e.who)).filter((x) => typeof x === "string" && x);
  return { place: named.length ? named[named.length - 1] : null, bare: ev.length > named.length };
};

/** finish a list of rows: `from` (where a carried place was set) for each carried row */
function linkCarried(rows) {
  let last = null; // { place, scene, i }
  for (const r of rows) {
    if (r.place == null) continue;
    if (r.how === "carried") { if (last && last.place === r.place) { r.from = last.scene; r.fromI = last.i; } else r.from = null; }
    else if (r.how !== "skipped") last = { place: r.place, scene: r.scene, i: r.i };
    else if (!last || last.place !== r.place) last = { place: r.place, scene: r.scene, i: r.i };
  }
  return rows;
}

/** where each beat stands, from the AUTHORING alone (art.json beats) — the same rules told-compile / applyPlaces apply */
function stagedFromBeats(beats, entities) {
  const idx = placeIndex(entities), rows = [];
  let current = null;
  for (const b of [...(beats || [])].sort((x, y) => x.i - y.i)) {
    const row = { i: b.i, scene: sceneIdOf(b.i), kind: b.told ? "told" : isFullStage10x(b) ? "10x" : "figure", place: null, how: null };
    if (b.told) {
      const st = b.told.stage, at = toldAt(b);
      if (at.place && idx.byId.has(at.place)) { row.place = at.place; row.how = "at-event"; }
      else if (st && st.at && idx.byId.has(st.at)) { row.place = st.at; row.how = "stage.at"; }
      else if (st && !idx.v5s) { row.place = idx.home; row.how = "home"; }
      else { row.place = current || idx.home; row.how = current ? "carried" : "home"; }
      if (at.bare) row.bareAt = true;
    } else {
      const set = String(b.set || "none").toLowerCase();
      if (b.place != null && idx.byId.has(b.place)) { row.place = b.place; row.how = "place"; }
      else if (idx.v5s && idx.bySet.has(set)) { row.place = idx.bySet.get(set); row.how = "set"; }
      else if (idx.NOWHERE.has(set)) { row.place = idx.v5s && current ? current : idx.home; row.how = idx.v5s && current ? "carried" : "home"; }
      else { row.place = null; row.how = "shared-set"; row.set = set; }
      if (row.kind === "10x") row.how = row.how === "carried" ? "skipped" : row.how; // a full-stage device draws its own world
    }
    if (idx.v5s && row.place != null) current = row.place;
    rows.push(row);
  }
  return linkCarried(rows);
}

/** where each scene of a COMPILED config stands (told: the backdrop live at mid-beat; figure: bg.own.id). Scenes are
 *  matched to beats by index (scene k = beat i k: plan-antidote's ids), checked on the narration. */
function stagedFromConfig(config, beats, entities) {
  const idx = placeIndex(entities), rows = [];
  const byI = new Map((beats || []).map((b) => [b.i, b]));
  let prev = null;
  (config.scenes || []).forEach((s, k) => {
    const b = byI.get(k) || {};
    const row = { i: k, scene: s.id, kind: s.told ? "told" : (isFullStage10x(s) || isFullStage10x(b)) ? "10x" : "figure", place: null, how: null };
    if (s.told) {
      const bds = s.told.backdrops || [], mid = (s.durationFrames || 0) / 2;
      const live = bds.filter((x) => (!x.enter || x.enter.at <= mid) && (!x.exit || x.exit.at > mid));
      row.place = (live.length ? live[live.length - 1] : bds[bds.length - 1] || {}).id || null;
      const moved = bds.some((x) => x.enter && x.id === row.place);
      const later = bds.filter((x) => x.enter && x.enter.at > mid).map((x) => x.id); // a move after mid-beat: said, not counted
      if (later.length) row.moves = later;
      const at = toldAt(b), st = b.told && b.told.stage;
      if (at.place && at.place === row.place) row.how = "at-event";
      else if (st && st.at && st.at === row.place) row.how = "stage.at";
      else if (moved) row.how = "at-event";
      else if (prev == null && row.place === idx.home) row.how = "home";
      else if (idx.v5s && row.place === prev) row.how = "carried";
      else row.how = row.place === idx.home ? "home" : "engine"; // a wash book never carries (told 1.x: back home)
      if (at.bare) row.bareAt = true;
    } else {
      row.place = (s.bg && s.bg.own && s.bg.own.id) || null;
      const set = String(b.set || "none").toLowerCase();
      if (row.place == null) row.how = "shared-set";
      else if (b.place != null && b.place === row.place) row.how = "place";
      else if (idx.bySet.get(set) === row.place) row.how = "set";
      else if (idx.v5s && row.place === prev) row.how = "carried";
      else if (row.place === idx.home) row.how = "home";
      else row.how = "engine";
      if (row.kind === "10x" && row.how === "carried") row.how = "skipped";
    }
    if (row.place != null) prev = row.place;
    rows.push(row);
  });
  return linkCarried(rows);
}

/** the warnings: P2 (an undrawn place established, scene carried elsewhere), P1 (a different drawn place named) */
function auditPlaces(rows, beats, entities) {
  const idx = placeIndex(entities), warnings = [];
  const byI = new Map((beats || []).map((b) => [b.i, b]));
  const SS = require("./story-share");
  const pw = SS.placeWordsOf((entities && entities.entities) || entities || {});
  const list = rows.filter((r) => r);
  list.forEach((r, k) => {
    if (r.kind === "10x" || r.place == null || r.how !== "carried") return;
    const b = byI.get(r.i);
    if (!b) return;
    const narr = b.narration || "";
    const est = establishedPlaces(narr, idx);
    // how many scenes after it stand carried in the same place (the continue chain the sentence opens)
    let chain = 0;
    for (let n = k + 1; n < list.length && list[n].how === "carried" && list[n].place === r.place; n++) chain++;
    const where = `${r.place}${r.from ? ` (carried from ${r.from})` : " (carried)"}`;
    const undrawn = est.find((e) => !e.drawn && e.noun);
    if (undrawn) {
      warnings.push({ rule: "P2", i: r.i, scene: r.scene, place: r.place, from: r.from || null, phrase: undrawn.phrase, noun: undrawn.noun, chain,
        msg: `${r.i}: P2 the narration is in "${undrawn.phrase}" — the book draws no ${undrawn.noun}${undrawn.owner ? ` of ${undrawn.owner}` : ""}, and the scene stands in ${where}${chain ? `, ${chain} carried scene(s) after it too` : ""}. Draw the place (entities.json kind "place" + backdrop; list it as a place candidate even if said once), or stage the beat with an authored place / a 10x scene device` });
      return;
    }
    const moves = new Set(r.moves || []);
    const other = est.find((e) => e.drawn && e.drawn !== r.place && !moves.has(e.drawn));
    if (other) {
      warnings.push({ rule: "P1", i: r.i, scene: r.scene, place: r.place, from: r.from || null, named: other.drawn, phrase: other.phrase, weak: false, chain,
        msg: `${r.i}: P1 the narration is in "${other.phrase}" (${other.drawn}) but the scene stands in ${where} — "at": "${other.drawn}" on the stage / an at event, "place": "${other.drawn}" on a figure beat, or leave it if the film stays` });
      return;
    }
    const named = SS.placesNamedIn(narr, pw).find((h) => h.id !== r.place && !moves.has(h.id) && idx.byId.has(h.id) && !est.some((e) => e.drawn === r.place));
    if (named) warnings.push({ rule: "P1", i: r.i, scene: r.scene, place: r.place, from: r.from || null, named: named.id, phrase: named.phrase, weak: true, chain,
      msg: `${r.i}: P1 (weak: a mention) the narration names "${named.phrase}" (${named.id}) while the scene stands in ${where} — fine when it only talks about it; set the place when the film is there` });
  });
  return warnings;
}

/** one call: the rows (from the config when given and it lines up with the beats, else from the authoring) + warnings */
function placeAudit({ beats, entities, config = null } = {}) {
  let source = "beats", rows = null;
  if (config && Array.isArray(config.scenes) && configMatches(config, beats)) { rows = stagedFromConfig(config, beats, entities); source = "config"; }
  if (!rows) rows = stagedFromBeats(beats, entities);
  return { source, rows, warnings: auditPlaces(rows, beats, entities) };
}
/** a config whose scenes are these beats (same count, same narration start on a sample) */
function configMatches(config, beats) {
  const sc = config.scenes || [], bs = [...(beats || [])].sort((x, y) => x.i - y.i);
  if (!bs.length || sc.length !== bs.length) return false;
  const head = (t) => plain(t).slice(0, 40);
  for (let k = 0; k < bs.length; k += Math.max(1, Math.floor(bs.length / 12))) if (sc[k]._narration != null && head(sc[k]._narration) !== head(bs[k].narration)) return false;
  return true;
}

/** the line readcheck shows a blind reader for a carried scene: what is drawn, never only a name */
function placeLine(row, entities) {
  if (!row || row.place == null || row.how !== "carried") return null;
  const p = placeIndex(entities).byId.get(row.place);
  return `${row.place}${p ? ` — drawn as ${/^(?:a|an|the) /i.test(p.reading) ? p.reading : `${/^[aeiou]/i.test(p.reading) ? "an" : "a"} ${p.reading}`}` : ""} (carried from ${row.from || "an earlier scene"})`;
}

module.exports = { PLACE_NOUNS, placeIndex, establishedPlaces, stagedFromBeats, stagedFromConfig, auditPlaces, placeAudit, configMatches, placeLine, sceneIdOf };
