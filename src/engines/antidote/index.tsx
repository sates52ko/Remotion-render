import React from "react";
import { AbsoluteFill, Audio, Sequence, staticFile } from "remotion";
import { Scene } from "./components/Scene";
import { RelationshipHold, HOLD_FRAMES } from "./components/RelationshipStage";
import { CaptionLayer } from "./components/CaptionLayer";
import { FramedPicture, SurfaceTexture } from "./components/FrameAndSurface";
import { ensureDnaFonts } from "./components/dnaFonts";
import { AudioEngine } from "./components/AudioEngine";
import { MusicBed } from "./components/MusicBed";
import { RatioSwitch, frameForRatio } from "../shared/RatioSwitch";
import { RetentionHUD } from "./components/RetentionHUD";
import { FormTrack, hasFormTrack } from "./components/FormTrack";
import { FormBoard } from "./components/FormBoard";
import { SkinContext, skinOf, SKIN_FONT } from "./components/skin";
import { ArtDirectionContext, resolveArtPalette, type ArtDirectionConfig } from "./components/artDirection";
import { ProducerNote, variantOf } from "../../components/ProducerNote";
import { antidoteBookSchema, DEFAULT_TRANSITION, type AntidoteConfig, type BeatShot } from "./schema";
import { planContinuity, sceneTransIn, isAuthoredContinuation, keptAccents, type CarryDeps } from "./continuity";
import { shotPreset, stageChar } from "./shots";
import { endStateOf, keepsRest } from "./endState";
import { liftEnd, reframeGroup, reframeOne } from "./liftLayout";
import { FlowContext, flowLevel, type Flow } from "./flow";
import { buildSpeech } from "./speech";
import type { CharacterSpec, ShotName } from "./schema";

// CARRIED STATE (10x P1): the state rules + lift geometry + the shot slots, handed to the pure continuity plan
const CARRY: CarryDeps = {
  slotOf: (shot, spec, k) => stageChar(shot as ShotName, spec as CharacterSpec, k),
  endStateOf, keepsRest, liftEnd, reframeGroup, reframeOne,
  fullBody: (shot) => !!shotPreset(shot as ShotName).charsFull,
};

export { antidoteBookSchema };
export type { AntidoteConfig };
export { AntidoteThumbnail, AntidoteThumbLab, antidoteThumbPropsSchema } from "./Thumbnail";
export type { AntidoteThumbProps } from "./Thumbnail";

/**
 * AntidoteBook — the Antidote engine's renderer. Data-driven: it takes a scene
 * JSON (books/<slug>/config.antidote.json) and lays every scene onto the
 * timeline as a <Sequence>, with the narration audio playing across the whole
 * composition. No per-video code — a new book is a new JSON.
 */
export const AntidoteBook: React.FC<{ config: AntidoteConfig }> = ({ config }) => {
  // AUTHORED CONTINUATION (art.json `continue` → scene.continueFromPrev): which elements
  // a scene keeps from the previous one. Pure; inactive for every scene without the flag.
  const continuity = React.useMemo(() => planContinuity(config.scenes, (shot) => !shotPreset(shot as Parameters<typeof shotPreset>[0]).dropsCast, CARRY), [config.scenes]);
  // A kept stage keeps its ACCENT (2026-10-24): Scene colours held objects, callouts and icons with
  // `transition.color || bg.accent`, which changes from beat to beat — skin-in-the-game 228-229: the shield the mother
  // keeps holding turned from yellow to green at the cut. A continued scene takes the accent of the scene it continues.
  const keptAccent = React.useMemo(() => keptAccents(config.scenes), [config.scenes]);
  // FILM FLOW (flow.ts): only a film planned with meta.flow gets it — every older config renders as it always did.
  const level = flowLevel(config.meta);
  const speech = React.useMemo(() => (level >= 1 ? buildSpeech(config.captions as Parameters<typeof buildSpeech>[0], config.meta.fps || 30) : null), [level, config.captions, config.meta.fps]);
  const flowAt = (base: number): Flow => ({ level, speech, base });
  const rawArtDir = (config.meta as { artDirection?: ArtDirectionConfig }).artDirection ?? null;
  const artDir = rawArtDir && rawArtDir.typography && !rawArtDir.fontDisplay
    ? { ...rawArtDir, fontDisplay: SKIN_FONT[rawArtDir.typography] }
    : rawArtDir;
  const hideHud = artDir?.hud === "off";
  // Phase 5a BookVisualDNA: the medium's type families (only a family a DNA names is loaded)
  ensureDnaFonts(artDir?.fontDisplay, artDir?.fontBody);
  const stageBg = artDir ? resolveArtPalette(artDir).bg : "#0b0b0b";
  return (
    <ArtDirectionContext.Provider value={artDir}>
    <SkinContext.Provider value={{ skin: skinOf(config.meta as { skin?: Record<string, string> }), accent: artDir?.palette?.accent ?? config.meta.hud?.accent ?? "#F5C544" }}>
    <AbsoluteFill style={{ backgroundColor: stageBg }}>
      {config.meta.audio ? <Audio src={staticFile(config.meta.audio)} /> : null}
      {/* Phase 5a: the book's FRAME (matBoard = the picture at 90 % on its mat; otherwise unchanged) */}
      <FramedPicture ad={artDir}>
      {config.scenes.map((scene, i) => {
        // NOTE: Remotion hands `defaultProps` to the renderer as-is — it does NOT
        // run them through the zod schema — so fields added after a config was
        // written are genuinely undefined here. Every read of a post-shot-grammar
        // field must therefore carry its own runtime default.
        const transition = scene.transition ?? DEFAULT_TRANSITION;
        // Mount each scene `transition.frames` EARLY so the outgoing scene is
        // still on screen while the incoming one wipes/whips/irises in. The
        // scene compensates internally (transIn) so callouts stay on narration.
        // EXPERIMENT: a scene that follows a relationship-staged scene enters on a hard cut, so its
        // transition never draws over the staged scene's narration-locked ending (only when staging exists).
        const afterStaged = i > 0 && !!(config.scenes[i - 1] as { relationshipStaging?: unknown }).relationshipStaging;
        // an authored continuation is the same stage: always a 0-frame cut (continuity.ts)
        const continues = isAuthoredContinuation(scene, i);
        const transIn = sceneTransIn(config.scenes, i);
        // PHASE 5b TWO-SIDED SEAMS: this scene LEAVES with the next scene's transition (Transition.tsx transitionExit),
        // over exactly the frames the next scene's entry plays. sceneTransIn(next) is already 0 for every seam that is not a
        // real transition (cut, 0 frames, an authored continuation, a scene after a relationship-staged one).
        // STILLNESS BEFORE CLIMAX: a next scene that is a hero moment, or that enters on a matchCut, gets a still frame
        // before it — the outgoing scene holds (no exit motion).
        const next = config.scenes[i + 1];
        const nextTransIn = next ? sceneTransIn(config.scenes, i + 1) : 0;
        const nextTransition = next ? next.transition ?? DEFAULT_TRANSITION : null;
        const nextHero = !!next && ((next as { heroMoment?: boolean }).heroMoment === true || nextTransition?.type === "matchCut" || (nextTransition as { cutKind?: string } | undefined)?.cutKind === "smash");
        const exitTransition = next && nextTransIn > 0 && !nextHero ? nextTransition : null;
        // frame of THIS scene's sequence at which the next scene's sequence (and so its entry) starts
        const exitStartSeq = next ? next.fromFrame - nextTransIn - (scene.fromFrame - transIn) : 0;
        return (
          <Sequence
            key={scene.id}
            from={scene.fromFrame - transIn}
            durationInFrames={scene.durationFrames + transIn}
            name={scene.id}
          >
            {(() => {
              // Melies 2A: a scene letterboxed to 2.39:1 lays its devices out in the anamorphic readable zone (156 px top
              // inset) for its whole length; the film's own frame (and FrameAndSurface) is untouched
              const sceneFrame = frameForRatio(artDir?.frame, (scene as { ratioSwitch?: unknown }).ratioSwitch);
              const sceneAd = artDir && sceneFrame !== artDir.frame ? { ...artDir, frame: sceneFrame as typeof artDir.frame } : artDir;
              const wrapAd = (el: React.ReactNode) => (sceneAd !== artDir ? <ArtDirectionContext.Provider value={sceneAd}>{el}</ArtDirectionContext.Provider> : el);
              const beat = continues ? { ...scene, transition: { ...transition, type: "cut" as const, frames: 0, color: keptAccent[i] } } : afterStaged ? { ...scene, transition: { ...transition, type: "cut" as const, frames: 0 } } : scene;
              const prevBg = i > 0 && beat.depthCarry ? config.scenes[i - 1].bg : undefined;
              const shots = (scene as { shots?: BeatShot[] }).shots;
              if (!shots || !shots.length) return wrapAd(<FlowContext.Provider value={flowAt(scene.fromFrame - transIn)}><Scene scene={beat} transIn={transIn} cast={config.meta.cast} multiplane={config.meta.multiplane} continuity={continues ? continuity[i] : undefined} singleRelation={(config.meta as { singleRelation?: boolean }).singleRelation === true} prevBg={prevBg} exitTransition={exitTransition} exitFrames={nextTransIn} exitStart={exitStartSeq} /></FlowContext.Provider>);
              // C19 BEAT SHOTS: the beat keeps its id, order, start, length and transition; its shots are cut INSIDE it
              // on the narrator's words (from/to are beat-relative). The beat transition enters the first shot only;
              // every later shot is a hard cut. A shot carries its own staging and inherits only the beat's records.
              return wrapAd(<>{shots.map((sh, k) => {
                const len = sh.to - sh.from;
                // only the LAST shot is on screen when the beat ends, so only it leaves with the next beat's exit
                const last = k === shots.length - 1;
                const shotSeqFrom = k === 0 ? 0 : transIn + sh.from;
                const sub = { ...beat, shot: sh.shot ?? beat.shot, bg: { ...(beat.bg || {}), ...(sh.bg || {}) }, camera: sh.camera ?? { zoom: [1, 1], panX: [0, 0], panY: [0, 0] },
                  characters: sh.characters ?? [], props: sh.props ?? [], texts: sh.texts ?? [], id: `${scene.id}#${k + 1}`, fromFrame: scene.fromFrame + sh.from, durationFrames: len,
                  transition: k === 0 ? beat.transition : { type: "cut" as const, frames: 0 },
                  // the FIRST shot is the beat's own start: it keeps the beat's continuity with the previous beat (Unwind #4: a
                  // continued icon popped in again); only the inner cuts start fresh
                  continueFromPrev: k === 0 ? beat.continueFromPrev : undefined, carryState: k === 0 ? beat.carryState : undefined } as typeof scene;
                return (
                  <Sequence key={`${scene.id}-shot${k}`} from={shotSeqFrom} durationInFrames={k === 0 ? transIn + len : len} name={`${scene.id}#${k + 1}`} layout="none">
                    <FlowContext.Provider value={flowAt(k === 0 ? scene.fromFrame - transIn : scene.fromFrame + sh.from)}>
                    <Scene scene={sub} transIn={k === 0 ? transIn : 0} cast={config.meta.cast} multiplane={config.meta.multiplane}
                      continuity={k === 0 && continues ? continuity[i] : undefined}
                      singleRelation={(sh as { kept?: boolean }).kept === true && (config.meta as { singleRelation?: boolean }).singleRelation === true}
                      exitTransition={last ? exitTransition : null} exitFrames={last ? nextTransIn : 0} exitStart={exitStartSeq - shotSeqFrom} />
                    </FlowContext.Provider>
                  </Sequence>
                );
              })}</>);
            })()}
          </Sequence>
        );
      })}
      {/* EXPERIMENT: hold the staged announcement panel and LIE mark briefly into the next scene (no timing or audio change). */}
      {config.scenes.map((scene) => {
        const st = (scene as { relationshipStaging?: Parameters<typeof RelationshipHold>[0]["spec"] }).relationshipStaging;
        if (!st) return null;
        return (
          <Sequence key={`hold-${scene.id}`} from={scene.fromFrame + scene.durationFrames} durationInFrames={HOLD_FRAMES} name={`hold-${scene.id}`}>
            <RelationshipHold spec={st} />
          </Sequence>
        );
      })}
      </FramedPicture>
      {/* Phase 5a: the medium's SURFACE (paper, canvas, riso, engraving …) over the picture, under the words */}
      <SurfaceTexture />
      {/* Melies 2A/2B: an authored ratioSwitch's matte bars - over the picture, UNDER the captions (CaptionLayer is z 20, so the bars are z 15) */}
      <RatioSwitch frame={artDir?.frame} items={config.scenes as { fromFrame: number; ratioSwitch?: unknown }[]} zIndex={15} />
      {/* when a part of the book's narrative form is announced, its board comes up over the scene for three seconds */}
      {!hideHud && config.meta.hud?.enabled !== false && hasFormTrack(config) && <FormBoard config={config} />}
      {/* Subtitles sit above every scene, on the absolute timeline, in the reserved bottom band. */}
      <ProducerNote note={(config.meta as { take?: { note?: string } }).take?.note} accent={artDir ? resolveArtPalette(artDir).accent : config.meta.hud?.accent ?? "#F5C544"} font={artDir?.fontDisplay ?? SKIN_FONT[skinOf(config.meta as { skin?: Record<string, string> }).font]} variant={variantOf(skinOf(config.meta as { skin?: Record<string, string> }))} surface={artDir ? resolveArtPalette(artDir).surface : undefined} ink={artDir ? resolveArtPalette(artDir).ink : undefined} border={artDir ? resolveArtPalette(artDir).surfaceBorder : undefined} />
      <CaptionLayer captions={config.captions} />
      {/* Top safe-zone retention HUD: timeline progress & insight trackers */}
      {/* a book told in a narrative form draws its PARTS in that form's shape instead (components/FormTrack.tsx) */}
      {!hideHud && config.meta.hud?.enabled !== false && (hasFormTrack(config) ? <FormTrack config={config} /> : <RetentionHUD config={config} />)}
      {/* Frame-accurate sound design (transitions, ticks, chapter hits) */}
      <AudioEngine config={config} />
      {/* Phase 5c: the book's very soft room tone, ducked under the narration (meta.musicBed; absent = none) */}
      <MusicBed bed={(config.meta as { musicBed?: unknown }).musicBed} captions={config.captions as { startFrame: number; endFrame: number }[]} />
    </AbsoluteFill>
    </SkinContext.Provider>
    </ArtDirectionContext.Provider>
  );
};
