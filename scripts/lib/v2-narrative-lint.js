/**
 * v2-narrative-lint.js — Semantic, Safe-Zone, Contrast, Grounding & Blind-Mute Pre-Flight Linter for Antidote 10x.
 *
 * Checks:
 *   1. Safe-zone bounds & bbox collisions (AnnotatedScene, CutoutStage, UpClose).
 *   2. WCAG 2.1 contrast ratio on resolved mood + palette overrides.
 *   3. Text-overflow & item-capacity across all 26 devices.
 *   4. Claim & numeric grounding (numbers/percentages/currencies on data devices vs narration) + edition guard.
 *   5. Copy hygiene (TODO/TBD/FIXME), verbatim subtitle duplicates, Phase/Step contradictions, >240f motion droughts.
 *   6. Optional asset & RGBA cutout integrity (when `assetRoot` is provided) via `png-lite.js`.
 */
const fs = require("fs");
const path = require("path");

function normTokens(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2);
}

function tokenOverlap(a, b) {
  const ta = normTokens(a);
  const tb = new Set(normTokens(b));
  if (!ta.length || !tb.size) return 0;
  let hit = 0;
  for (const w of ta) if (tb.has(w)) hit++;
  return hit / ta.length;
}

function hexToRgb(hex) {
  if (!hex || typeof hex !== "string") return null;
  const m = hex.trim().replace("#", "");
  const full = m.length === 3 ? m.split("").map((c) => c + c).join("") : m;
  if (!/^[0-9a-f]{6}$/i.test(full)) return null;
  const n = parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function relLuminance(rgb) {
  const [r, g, b] = rgb.map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(hexA, hexB) {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  if (!a || !b) return null;
  const la = relLuminance(a);
  const lb = relLuminance(b);
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

function extractNumbers(text) {
  const matches = String(text || "").match(/\d+(?:[.,]\d+)?/g) || [];
  return matches.map((m) => m.replace(/,/g, ""));
}

/**
 * Every image file a CONFIG scene references (public/-relative): build-10x-prompts' collectReferencedImages (the
 * merge-time list of 10x image fields, written for art beats) plus the config's own bg.image.path (beats say bgImage).
 * One list for the lint's asset check and preview-ready's "every referenced image exists" row (2026-11-30).
 */
function referencedImages(scene) {
  if (!scene || typeof scene !== "object") return [];
  const refs = new Set(require("./build-10x-prompts").collectReferencedImages([scene]));
  const bg = scene.bg?.image?.path;
  if (typeof bg === "string" && bg.trim()) refs.add(bg.trim());
  return [...refs];
}

/** {scene, rel}[] for every referenced image missing under assetRoot (public/) */
function missingImages(config, assetRoot) {
  const out = [];
  for (const s of Array.isArray(config?.scenes) ? config.scenes : []) {
    for (const rel of referencedImages(s)) if (!fs.existsSync(path.join(assetRoot, rel))) out.push({ scene: s.id, rel });
  }
  return out;
}

function analyzeNarrative(config, opts = {}) {
  const scenes = Array.isArray(config?.scenes) ? config.scenes : [];
  const captions = Array.isArray(config?.captions) ? config.captions : [];
  const errors = [];
  const warnings = [];
  const phaseTitles = new Map();
  const checks = { safeZone: 0, contrast: 0, overflow: 0, grounding: 0, hygiene: 0, assets: 0, localMotion: 0, geometry: 0 };
  const localMotionSummary = { maxColdOpenGap: 0, maxBodyGap: 0, cameraOnlyScenes: 0 };

  const ad = config?.meta?.artDirection || {};
  const minimalCap = ad.captions === "minimal";
  const maxSafeY = minimalCap ? 910 : 1020;

  // 2. WCAG 2.1 Contrast check on palette overrides (when bg & ink/accent are hex)
  if (ad.palette?.bg && ad.palette?.ink) {
    const cr = contrastRatio(ad.palette.bg, ad.palette.ink);
    if (cr !== null && cr < 4.5) {
      checks.contrast++;
      errors.push(`WCAG contrast: artDirection.palette ink (${ad.palette.ink}) on bg (${ad.palette.bg}) is ${cr.toFixed(2)}:1 (< 4.5:1)`);
    }
  }
  if (ad.palette?.bg && ad.palette?.accent) {
    const cr = contrastRatio(ad.palette.bg, ad.palette.accent);
    if (cr !== null && cr < 3.0) {
      checks.contrast++;
      warnings.push(`WCAG contrast: artDirection.palette accent (${ad.palette.accent}) on bg (${ad.palette.bg}) is ${cr.toFixed(2)}:1 (< 3.0:1)`);
    }
  }

  for (let si = 0; si < scenes.length; si++) {
    const s = scenes[si];

    // 1. Safe-zone & bbox collisions
    if (s.annotatedScene) {
      for (const st of s.annotatedScene.stickers ?? []) {
        if (st.y > maxSafeY || st.y < 48 || st.x < 48 || st.x > 1872) {
          checks.safeZone++;
          errors.push(`${s.id}: annotatedScene sticker "${st.title}" (${st.x}, ${st.y}) outside safe zone`);
        }
      }
      for (const sp of s.annotatedScene.spotlights ?? []) {
        if (sp.cy > maxSafeY || sp.cy < 48 || sp.cx < 48 || sp.cx > 1872) {
          checks.safeZone++;
          warnings.push(`${s.id}: annotatedScene spotlight (${sp.cx}, ${sp.cy}) near/outside safe zone`);
        }
      }
    }

    if (s.upClose?.zoomTarget) {
      const { x, y } = s.upClose.zoomTarget;
      if (x < 0.08 || x > 0.92 || y < 0.08 || y > 0.92) {
        checks.safeZone++;
        warnings.push(`${s.id}: upClose zoomTarget (${x}, ${y}) is very close to frame edge`);
      }
    }

    // CutoutStage face-bubble geometry & safe-zone check
    for (const act of s.cutoutStage?.actors ?? []) {
      if (act.says?.text) {
        const h = act.height ?? 560;
        const ay = Math.min(820, act.y);
        const by = Math.max(96, ay - h * 0.5 - 48);
        if (by > ay - h * 0.45) {
          checks.safeZone++;
          errors.push(`${s.id}: actor "${act.id}" speech bubble y=${by} overlaps head box`);
        }
      }
    }

    // 3. Text overflow & item capacity across 26 devices
    const checkLen = (lbl, val, max) => {
      if (typeof val === "string" && val.length > max) {
        checks.overflow++;
        warnings.push(`${s.id}: ${lbl} length ${val.length} > ${max} chars ("${val.slice(0, 32)}...")`);
      }
    };
    if (s.statSlam) checkLen("statSlam.value", s.statSlam.value, 18);
    if (s.analyticsFunnel?.stages?.length > 6) {
      checks.overflow++;
      errors.push(`${s.id}: analyticsFunnel has ${s.analyticsFunnel.stages.length} stages (max 6)`);
    }
    if (s.gravityPile?.items?.length > 14) {
      checks.overflow++;
      errors.push(`${s.id}: gravityPile has ${s.gravityPile.items.length} items (max 14)`);
    }
    if (s.explodedView?.layers?.length > 6) {
      checks.overflow++;
      errors.push(`${s.id}: explodedView has ${s.explodedView.layers.length} layers (max 6)`);
    }
    if (s.bookBlueprint?.pillars?.length > 5) {
      checks.overflow++;
      errors.push(`${s.id}: bookBlueprint has ${s.bookBlueprint.pillars.length} pillars (max 5)`);
    }
    if (s.mechanismChain?.steps?.length > 5) {
      checks.overflow++;
      errors.push(`${s.id}: mechanismChain has ${s.mechanismChain.steps.length} steps (max 5)`);
    }
    if (s.quoteDialogue?.lines?.length > 4) {
      checks.overflow++;
      errors.push(`${s.id}: quoteDialogue has ${s.quoteDialogue.lines.length} lines (max 4)`);
    }
    if (s.hookPoster) {
      checkLen("hookPoster.setup", s.hookPoster.setup, 64);
      checkLen("hookPoster.payoff", s.hookPoster.payoff, 56);
      const sdur = s.durationFrames ?? 0;
      if (sdur > 36 && typeof s.hookPoster.payoffAt === "number" && s.hookPoster.payoffAt >= sdur - 18) {
        checks.overflow++;
        warnings.push(`${s.id}: hookPoster.payoffAt (${s.hookPoster.payoffAt}) is too close to scene end (${sdur})`);
      }
      if (sdur > 36 && typeof s.hookPoster.changeAt === "number" && s.hookPoster.changeAt >= sdur - 18) {
        checks.overflow++;
        warnings.push(`${s.id}: hookPoster.changeAt (${s.hookPoster.changeAt}) is too close to scene end (${sdur})`);
      }
    }

    // 3b. Connector & Trace geometry alignment
    if (s.cutoutStage?.connectors?.length) {
      const entityIds = new Set([
        ...(s.cutoutStage.actors ?? []).map((a) => a.id).filter(Boolean),
        ...(s.cutoutStage.props ?? []).map((p) => p.id).filter(Boolean),
      ]);
      if (entityIds.size > 0) {
        for (const conn of s.cutoutStage.connectors) {
          const badFrom = typeof conn.from === "string" && !entityIds.has(conn.from);
          const badTo = typeof conn.to === "string" && !entityIds.has(conn.to);
          if (badFrom || badTo) {
            checks.geometry++;
            errors.push(`${s.id}: cutoutStage connector references unknown target (${conn.from} -> ${conn.to})`);
          }
        }
      }
    }
    if (s.annotatedScene?.traces?.length) {
      for (let ti = 0; ti < s.annotatedScene.traces.length; ti++) {
        const pts = s.annotatedScene.traces[ti]?.points;
        if (!Array.isArray(pts) || pts.length < 2) {
          checks.geometry++;
          warnings.push(`${s.id}: annotatedScene.traces[${ti}] has fewer than 2 points`);
          continue;
        }
        let len = 0;
        let outOfBounds = false;
        for (let pi = 0; pi < pts.length; pi++) {
          const [px, py] = Array.isArray(pts[pi]) ? pts[pi] : [NaN, NaN];
          if (!Number.isFinite(px) || !Number.isFinite(py) || px < 0 || px > 1920 || py < 0 || py > 1080) {
            outOfBounds = true;
          }
          if (pi > 0 && Array.isArray(pts[pi - 1])) {
            len += Math.hypot(px - pts[pi - 1][0], py - pts[pi - 1][1]);
          }
        }
        if (outOfBounds || len < 20) {
          checks.geometry++;
          warnings.push(`${s.id}: annotatedScene.traces[${ti}] is out-of-bounds or degenerate (len=${len.toFixed(1)}px)`);
        }
      }
    }

    // 4. Claim & numeric grounding on data devices
    const dataTexts = [];
    if (s.statSlam?.value) dataTexts.push(s.statSlam.value);
    for (const st of s.analyticsFunnel?.stages ?? []) dataTexts.push(st.value);
    for (const ep of s.barRace?.epochs ?? []) {
      for (const b of ep.bars ?? []) if (b.displayValue) dataTexts.push(b.displayValue);
    }
    if (dataTexts.length && captions.length) {
      const sStart = s.fromFrame ?? 0;
      const sEnd = sStart + (s.durationFrames ?? 0);
      const nearbyText = captions
        .filter((c) => c.endFrame >= sStart - 90 && c.startFrame <= sEnd + 90)
        .map((c) => c.text)
        .join(" ");
      const capNums = new Set(extractNumbers(nearbyText));
      for (const dt of dataTexts) {
        for (const num of extractNumbers(dt)) {
          if (num.length >= 2 && !capNums.has(num)) {
            checks.grounding++;
            warnings.push(`${s.id}: numeric claim "${dt}" not found in adjacent narration`);
          }
        }
      }
    }

    // 5. Copy hygiene (TODO / TBD / FIXME / PLACEHOLDER)
    const allStrings = JSON.stringify(s);
    if (/\b(TODO|TBD|FIXME|PLACEHOLDER)\b/.test(allStrings)) {
      checks.hygiene++;
      errors.push(`${s.id}: contains placeholder token (TODO/TBD/FIXME/PLACEHOLDER)`);
    }

    // Verbatim subtitle duplicate check
    const textsToCheck = [];
    if (s.cutoutStage?.callout) textsToCheck.push({ label: "cutoutStage.callout", text: s.cutoutStage.callout, at: s.cutoutStage.calloutAt ?? 20 });
    for (const act of s.cutoutStage?.actors ?? []) {
      if (act.says?.text) textsToCheck.push({ label: `actor(${act.id}).says`, text: act.says.text, at: act.says.at ?? 0 });
    }
    for (const item of textsToCheck) {
      const absFrame = (s.fromFrame ?? 0) + item.at;
      const cap = captions.find((c) => absFrame >= c.startFrame - 15 && absFrame <= c.endFrame + 15);
      if (cap && tokenOverlap(item.text, cap.text) >= 0.85) {
        checks.hygiene++;
        warnings.push(`${s.id}: ${item.label} ("${item.text}") duplicates active caption ("${cap.text}")`);
      }
    }

    // Phase N / Step N contradiction check
    const allLabels = [
      s.annotatedScene?.banner?.text,
      s.cutoutStage?.banner?.text,
      s.decisionTree?.title,
      s.comicStrip?.title,
      ...(s.comicStrip?.panels ?? []).map((p) => `${p.step || ""} ${p.title || ""}`),
    ].filter(Boolean);
    for (const lbl of allLabels) {
      const m = /\b(phase|step)\s+(\d+)\b[:\s·\-]+([a-z0-9\s]{4,})/i.exec(lbl);
      if (m) {
        const key = `${m[1].toLowerCase()}-${m[2]}`;
        const val = m[3].trim().toLowerCase();
        if (phaseTitles.has(key) && !phaseTitles.get(key).includes(val) && !val.includes(phaseTitles.get(key))) {
          checks.hygiene++;
          warnings.push(`${s.id}: ${key} title "${val}" conflicts with earlier "${phaseTitles.get(key)}"`);
        } else {
          phaseTitles.set(key, val);
        }
      }
    }

    // ComparisonGrid bullets <-> highlight verbatim-repeat check
    if (s.comparisonGrid && Array.isArray(s.comparisonGrid.columns)) {
      for (const col of s.comparisonGrid.columns) {
        if (!col || !col.highlight || !Array.isArray(col.bullets) || !col.bullets.length) continue;
        const hlNorm = String(col.highlight).trim().toLowerCase();
        for (const b of col.bullets) {
          const bNorm = String(b || "").trim().toLowerCase();
          if (bNorm && (bNorm === hlNorm || tokenOverlap(col.highlight, b) >= 0.85)) {
            checks.hygiene++;
            warnings.push(`${s.id}: comparisonGrid column "${col.heading}" highlight ("${col.highlight}") repeats bullet verbatim`);
            break;
          }
        }
      }
    }

    // Motion-density & local-action drought check across all 31 devices, told, CAST & diagrams
    const dur = s.durationFrames ?? 0;
    if (dur > 150) {
      const times = [0, dur];
      const pushAt = (v) => { if (typeof v === "number" && v >= 0 && v <= dur) times.push(v); };
      for (const p of s.cutoutStage?.props ?? []) pushAt(p.at);
      for (const c of s.cutoutStage?.connectors ?? []) pushAt(c.at);
      for (const a of s.cutoutStage?.actors ?? []) { pushAt(a.at); pushAt(a.actionAt); pushAt(a.says?.at); }
      for (const l of s.kineticManifesto?.lines ?? []) { pushAt(l.at); pushAt(l.strikeAt); }
      for (const p of s.comicStrip?.panels ?? []) { pushAt(p.at); pushAt(p.strikeAt); }
      for (const b of s.liveInterface?.blocks ?? []) pushAt(b.at);
      for (const c of s.liveInterface?.channels ?? []) pushAt(c.at);
      for (const c of s.vennMerge?.circles ?? []) pushAt(c.at);
      pushAt(s.vennMerge?.intersection?.at);
      pushAt(s.explodedView?.expandAt);
      for (const it of s.gravityPile?.items ?? []) pushAt(it.at);
      pushAt(s.crumpleToss?.tossAt);
      for (const st of s.analyticsFunnel?.stages ?? []) pushAt(st.at);
      for (const ep of s.barRace?.epochs ?? []) pushAt(ep.at);
      pushAt(s.upClose?.zoomAt);
      pushAt(s.beforeAfterWipe?.wipeAt);
      for (const st of s.spatialJourney?.stations ?? []) pushAt(st.at);
      for (const lw of s.balanceScale?.leftWeights ?? []) pushAt(lw.at);
      for (const rw of s.balanceScale?.rightWeights ?? []) pushAt(rw.at);
      pushAt(s.balanceScale?.verdictAt);
      for (const sp of s.annotatedScene?.spotlights ?? []) pushAt(sp.at);
      for (const sk of s.annotatedScene?.stickers ?? []) pushAt(sk.at);
      for (const tr of s.annotatedScene?.traces ?? []) pushAt(tr.at);
      pushAt(s.annotatedScene?.banner?.at);
      for (const pt of s.editorialSpread?.points ?? []) pushAt(pt.at);
      for (const hp of s.editorialSpread?.highlightPhrases ?? []) pushAt(hp.at);
      for (const ly of s.explodedView?.layers ?? []) pushAt(ly.at);
      for (const ev of s.timelineScrub?.events ?? []) pushAt(ev.at);
      pushAt(s.timelineScrub?.loopAt);
      pushAt(s.timelineScrub?.calloutAt);
      for (const br of s.decisionTree?.branches ?? []) { pushAt(br.at); pushAt(br.pruneAt); }
      pushAt(s.decisionTree?.calloutAt);
      for (const it of s.stackReveal?.items ?? []) pushAt(it.changeAt);
      pushAt(s.stackReveal?.calloutAt);
      pushAt(s.cohortGrid?.splitAt);
      pushAt(s.cohortGrid?.insetImage?.at);
      pushAt(s.cohortGrid?.calloutAt);
      for (const pl of s.bookBlueprint?.pillars ?? []) pushAt(pl.at);
      pushAt(s.bookBlueprint?.synthesisAt);
      for (const st of s.mechanismChain?.steps ?? []) pushAt(st.at);
      pushAt(s.mechanismChain?.breakAt);
      pushAt(s.mechanismChain?.calloutAt);
      pushAt(s.evidenceBoard?.revealLessonAt);
      for (const ln of s.quoteDialogue?.lines ?? []) pushAt(ln.at);
      pushAt(s.quoteDialogue?.subtext?.at);
      pushAt(s.hookPoster?.payoffAt);
      pushAt(s.hookPoster?.changeAt);
      pushAt(s.kineticManifesto?.footnoteAt);
      pushAt(s.gravityPile?.calloutAt);
      // RealAnchor, StatSlam bars, DataMatrix, ComparisonGrid, VisualEquation
      for (const hp of s.realAnchor?.highlightPhrases ?? []) pushAt(hp.at);
      pushAt(s.realAnchor?.marginNote?.at);
      if (Array.isArray(s.statSlam?.bars)) {
        s.statSlam.bars.forEach((b, bi) => pushAt(b?.at ?? 18 + bi * 14));
      }
      pushAt(s.dataMatrix?.drawAt);
      if (s.comparisonGrid && Array.isArray(s.comparisonGrid.columns) && s.comparisonGrid.columns.length >= 2) {
        s.comparisonGrid.columns.forEach((col, ci) => {
          pushAt(4 + ci * 8);
          (col.bullets ?? []).slice(0, 5).forEach((_, bi) => pushAt(14 + ci * 8 + bi * 5));
        });
      }
      if (s.visualEquation && Array.isArray(s.visualEquation.nodes) && s.visualEquation.nodes.length >= 2) {
        s.visualEquation.nodes.forEach((_, ni) => pushAt(6 + ni * 9));
      }
      // ToldStage keyframes & events
      if (s.told && typeof s.told === "object") {
        for (const it of s.told.items ?? []) {
          pushAt(it?.enter?.at);
          pushAt(it?.act?.at);
          pushAt(it?.drawFrom);
          pushAt(it?.drawTo);
          for (const k of it?.keys ?? []) pushAt(k?.at);
        }
        for (const ev of s.told.events ?? []) pushAt(ev?.at);
      }
      // CAST characters, props & callout texts
      for (const ch of s.characters ?? []) {
        pushAt(ch?.actionAt);
        pushAt(ch?.emotionAt);
        pushAt(ch?.says?.at);
      }
      for (const pr of s.props ?? []) {
        pushAt(pr?.at);
        pushAt(pr?.motionAt);
      }
      for (const tx of s.texts ?? []) pushAt(tx?.at);
      // Legacy diagrams (refute, mechanism, causal, scorecard, flow)
      if (s.diagram && typeof s.diagram === "object") {
        pushAt(s.diagram.at);
        for (const sub of [s.diagram.refute?.at, s.diagram.mechanism?.at, s.diagram.causal?.at]) {
          if (sub && typeof sub === "object") {
            for (const v of Object.values(sub)) {
              if (typeof v === "number") pushAt(v);
              else if (Array.isArray(v)) v.forEach(pushAt);
            }
          }
        }
      }
      const localSorted = [...new Set(times)].sort((a, b) => a - b);
      let maxLocalGap = 0;
      for (let i = 1; i < localSorted.length; i++) maxLocalGap = Math.max(maxLocalGap, localSorted[i] - localSorted[i - 1]);
      const isColdOpen = (s.fromFrame ?? 0) < 1500;
      const localLimit = isColdOpen ? 120 : 180;
      if (isColdOpen) localMotionSummary.maxColdOpenGap = Math.max(localMotionSummary.maxColdOpenGap, maxLocalGap);
      else localMotionSummary.maxBodyGap = Math.max(localMotionSummary.maxBodyGap, maxLocalGap);
      if ((isColdOpen && dur > 150 && maxLocalGap > 120) || (!isColdOpen && dur > 210 && maxLocalGap > 180)) {
        checks.localMotion++;
        warnings.push(`${s.id}: ${maxLocalGap}-frame (${(maxLocalGap / 30).toFixed(1)}s) local-action drought (camera/caption excluded; limit ${(localLimit / 30).toFixed(0)}s)`);
        if (localSorted.length <= 2 && (s.camera?.pulses?.length || 0) > 0) {
          localMotionSummary.cameraOnlyScenes++;
        }
      }
      pushAt(s.camera?.punch?.at);
      for (const p of s.camera?.pulses ?? []) pushAt(p);
      const sorted = [...new Set(times)].sort((a, b) => a - b);
      let maxGap = 0;
      for (let i = 1; i < sorted.length; i++) maxGap = Math.max(maxGap, sorted[i] - sorted[i - 1]);
      if (dur > 260 && maxGap > 240) {
        checks.hygiene++;
        warnings.push(`${s.id}: ${maxGap}-frame (${(maxGap / 30).toFixed(1)}s) motion gap exceeds 8s`);
      }
    }

    // 6. Optional Asset & RGBA integrity check
    if (opts.assetRoot) {
      // the ONE list of image-bearing fields (referencedImages): the old hand list missed beforeAfterWipe,
      // comparisonGrid, evidenceBoard, comicStrip, visualEquation, realAnchor, cohortGrid and cutoutStage.props
      // (american-psycho scene-114: ap-clones-booth.png in beforeAfterWipe.before was never checked)
      const imgs = referencedImages(s);
      for (const rel of imgs) {
        const full = path.join(opts.assetRoot, rel);
        if (!fs.existsSync(full)) {
          checks.assets++;
          errors.push(`${s.id}: missing asset ${rel}`);
        }
      }
    }
  }

  // 7. Phase 4 text hygiene (lib/text-hygiene.js, 2026-11-30 american-psycho): a headline that repeats the narration
  // (> 5 words, >= 70 % said) is a warning; the narration's structure on screen ("STATION ONE") is an error for a
  // cinema book (meta.cinema >= 4) and a warning for every older config
  const textHygiene = require("./text-hygiene").textHygieneOf(config);
  const cinema4 = Number(config?.meta?.cinema) >= 4;
  for (const f of textHygiene.findings) {
    if (f.code === "STRUCTURE_LEAK" && cinema4) errors.push(`[text] ${f.message}`);
    else warnings.push(`[text] ${f.message}`);
  }
  if (cinema4 && textHygiene.plates.shown >= 10 && textHygiene.plates.share > 0.5) warnings.push(`[text] name plates: ${Math.round(textHygiene.plates.share * 100)}% of the plates shown repeat a person seen in the last 8 scenes — a plate on the first appearance only`);

  return { ok: errors.length === 0, errors, warnings, checks, localMotion: localMotionSummary, textHygiene };
}

function assertNarrativeQuality(config, opts = {}) {
  const res = analyzeNarrative(config, opts);
  if (!res.ok) {
    throw new Error(`Narrative quality check failed:\n  - ${res.errors.join("\n  - ")}`);
  }
  return res;
}

module.exports = { analyzeNarrative, assertNarrativeQuality, contrastRatio, referencedImages, missingImages };
