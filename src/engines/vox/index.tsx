import React from "react";
import { AbsoluteFill, Audio, Sequence, staticFile, useCurrentFrame } from "remotion";
import { BOOK_BG_TINT } from "../../books.generated";
import type { Beat, VoxConfig, VoxTransition } from "./schema";
import { PAPER, resolvePalette, resolveCaptionHighlight } from "./palette";
import { PaperBackground, FloatingSpecks, Grain, Vignette, PlaceImage, placeRuns } from "./backgrounds";
import { SCENES, StatementScene } from "./scenes";
import { CaptionLayer, VoxRecipeCaptions } from "./captions";
import { ChapterOverlay, ProgressRail, formChapters } from "./overlays";
import { SfxLayer } from "./sfx";
import { ForegroundOcclusion } from "./desk";
import { CardHandContext, cardHandOf } from "./cardHand";
import { ProducerNote, variantOf } from "../../components/ProducerNote";
import { ArtContext, CINEMA_SCENES, CinemaCaptions } from "./cinema";
import { transitionRender, transitionExit } from "../shared/Transition";
import { MusicBed } from "../shared/MusicBed";
import { RatioSwitch } from "../shared/RatioSwitch";
import { normalizeRecipe } from "../shared/captionRecipe";

/** frames a beat's PLANNED transition overlaps the previous beat (0 for a cut, a legacy beat, and the first beat) */
export function seamIn(beats: Beat[], i: number): number {
  const b = beats[i], t = b && b.transition;
  if (i === 0 || !t || t.type === "cut" || !(t.frames > 0)) return 0;
  return Math.min(Math.round(t.frames), beats[i - 1].durationFrames);
}

/**
 * The seam of a beat that has a planned transition: the beat is mounted `transIn` frames EARLY (the previous beat is still on
 * screen), its entry plays over those frames (transitionRender), and when the NEXT beat's own entry begins this beat leaves
 * with it (transitionExit - velocity-matched, as in Antidote). Inside, the beat itself sits in a Sequence that starts at its
 * real fromFrame, so every anchor / emphasis time is still relative to the beat's own start.
 */
const VoxSeam: React.FC<{ enter: VoxTransition | null; exit: { spec: VoxTransition; frames: number; start: number } | null; transIn: number; duration: number; children: React.ReactNode }> = ({ enter, exit, transIn, duration, children }) => {
  const frame = useCurrentFrame();
  const t = enter ? transitionRender(enter, frame) : { style: {}, overlay: null };
  const ex = exit ? transitionExit(exit.spec, frame - exit.start, exit.frames) : {};
  return (
    <AbsoluteFill style={{ ...t.style, ...(ex.style ?? {}) }}>
      <Sequence from={transIn} durationInFrames={duration} layout="none">{children}</Sequence>
      {t.overlay}
      {ex.overlay ?? null}
    </AbsoluteFill>
  );
};

export { voxBookSchema } from "./schema";
export { VoxThumbnail, thumbnailSchema } from "./thumbnail";
export * from "./documents";
export * from "./desk";
export * from "./cartography";
export * from "./infographics";
export * from "./scenes-journalism";

export const VoxBook: React.FC<{ config: VoxConfig }> = ({ config }) => {
  const pal = resolvePalette(config.meta.slug);
  const captionHighlight = resolveCaptionHighlight(pal);
  // the film follows what the hosts announced (meta.form, ≥ 3 parts); otherwise the planner's chapters, as before
  // the book's art direction (cinema pilot 2026-11-24): its own pictures fill the frame, none of the channel's furniture
  const art = config.meta.artDirection;
  const parts = formChapters(config.meta.form), chapters = parts || config.chapters;
  const paletteVars = {
    "--vox-paper": pal.paper,
    "--vox-ink": pal.ink,
    "--vox-red": pal.red,
    "--vox-gold": pal.gold,
    "--vox-caption-highlight": captionHighlight,
  } as React.CSSProperties;
  // Melies 2A: the book's caption recipe (meta.captionRecipe) and its DNA fonts; absent = the legacy caption layers
  const recipe = normalizeRecipe(config.meta.captionRecipe);
  const planned = config.beats.some((b) => b.transition != null);
  const recipePal = { bg: art ? art.ink : "#121418", bgAlt: art ? art.ink : "#121418", surface: art ? art.paper : pal.paper, surfaceBorder: art ? art.accent : pal.red, ink: art ? art.ink : pal.ink, muted: art ? art.paper : pal.paper, accent: art ? art.accent : pal.red };
  const recipeFonts = { display: config.meta.fonts?.display ?? "'Arial Black', Arial, sans-serif", body: config.meta.fonts?.body ?? "'Playfair Display', Georgia, serif" };
  return (
  <CardHandContext.Provider value={cardHandOf(config.meta.skin)}>
  <ArtContext.Provider value={art || { paper: pal.paper, ink: pal.ink, accent: pal.red }}>
  <AbsoluteFill style={{ ...paletteVars, backgroundColor: art ? art.ink : PAPER }}>
    {/* 2026-12-05: a still / silent study has no narration (render-stills sets meta.audio null) — never staticFile(null) */}
    {config.meta.audio ? <Audio src={staticFile(config.meta.audio)} /> : null}
    <SfxLayer beats={config.beats} enabled={config.meta.sfx === true} pack={config.meta.sfxPack} chapters={chapters} />
    {art ? null : <PaperBackground tint={BOOK_BG_TINT[config.meta.slug ?? ""] ?? false} />}
    {/* the book's own places (meta.places): the film stands where the book is, not on the channel's paper */}
    {config.meta.places && Object.keys(config.meta.places).length
      ? placeRuns(config.beats, config.meta.places, config.meta.home).map((r, idx) => {
          // Melies 2A: in a film with planned seams a place that follows another is mounted 12 f early and fades in over
          // them (a crossfade between places); the run keeps its own end. Legacy films (no beat.transition): as before.
          const early = planned && idx > 0 ? Math.min(12, r.from) : 0;
          return (
            <Sequence key={`place-${r.from}`} from={r.from - early} durationInFrames={r.frames + early} name={`place · ${r.id}`}>
              <PlaceImage asset={r.asset} paper={pal.paper} fadeIn={early} drift={planned} runFrames={r.frames + early} />
            </Sequence>
          );
        })
      : null}
    {art ? null : <FloatingSpecks />}
    {config.beats.map((beat, i) => {
      // 2026-12-05: an authored cinema beat draws as cinema in any film (it fills the frame with its own plate); a film
      // without meta.artDirection keeps the paper look for every other beat (measured: regular beats on the ink ground
      // lost contrast — compare labels ink on ink, dark cut-outs on dark grey).
      const S = CINEMA_SCENES[beat.type] || SCENES[beat.type] || StatementScene;
      // Melies 2A: a legacy beat (no transition anywhere near it) is the plain Sequence below - the DOM is unchanged
      const transIn = seamIn(config.beats, i);
      const next = config.beats[i + 1];
      const nextIn = next ? seamIn(config.beats, i + 1) : 0;
      // STILLNESS BEFORE CLIMAX: the beat before a hero moment, a matchCut or a smash cut holds (no exit motion)
      const nextHolds = !!next && (next.heroMoment === true || next.transition?.type === "matchCut" || next.transition?.cutKind === "smash");
      const exit = next && next.transition && nextIn > 0 && !nextHolds ? { spec: next.transition, frames: nextIn, start: beat.durationFrames - nextIn + transIn } : null;
      if (!transIn && !exit) {
        return (
          <Sequence key={beat.id} from={beat.fromFrame} durationInFrames={beat.durationFrames} name={`${beat.id} · ${beat.type}`}>
            <S beat={beat} />
          </Sequence>
        );
      }
      return (
        <Sequence key={beat.id} from={beat.fromFrame - transIn} durationInFrames={beat.durationFrames + transIn} name={`${beat.id} · ${beat.type}`}>
          <VoxSeam enter={transIn ? beat.transition ?? null : null} exit={exit} transIn={transIn} duration={beat.durationFrames}>
            <S beat={beat} />
          </VoxSeam>
        </Sequence>
      );
    })}
    <ProducerNote note={config.meta.take?.note} accent={pal.red} variant={variantOf(config.meta.skin)} />
    {recipe ? <VoxRecipeCaptions captions={config.captions} recipe={recipe} pal={recipePal} fonts={recipeFonts} />
      : art ? <CinemaCaptions captions={config.captions} /> : <CaptionLayer captions={config.captions} skin={config.meta.skin} />}
    {/* Melies 2A: an authored ratioSwitch's matte bars - over the picture (z 40), under the captions (z 55) */}
    <RatioSwitch frame="fullBleed16x9" items={config.beats} zIndex={40} />
    {/* Melies 2A: the book's room tone (meta.musicBed; absent = none), ducked under the narration */}
    <MusicBed bed={config.meta.musicBed} captions={config.captions} />
    <ChapterOverlay chapters={chapters} word={parts && config.meta.form ? config.meta.form.part : undefined} />
    {config.meta.progress === false || art ? null : (
      <ProgressRail chapters={chapters} total={config.beats.reduce((m, b) => Math.max(m, b.fromFrame + b.durationFrames), 0)} />
    )}
    {art ? null : <ForegroundOcclusion showLampGlow={true} />}
    <Vignette />
    <Grain />
  </AbsoluteFill>
  </ArtContext.Provider>
  </CardHandContext.Provider>
  );
};
