import React from "react";
import { Audio, Sequence, staticFile } from "remotion";
import type { AntidoteConfig } from "../schema";

/**
 * AudioEngine — deterministic sound design layer for the Antidote engine (God Mode Phase 7).
 *
 * Places micro-transient SFX frame-locked to visual actions:
 * - POP: on kinetic text entrances and motif reveals
 * - WHOOSH: on transitions, camera wipes, and pans
 * - DING: on promise payoffs, lightbulb reveals, and climactic insights
 * - THUD: on chapter cards, contradictions, and tension slams
 * - TICK: on secondary callouts / subtle progression cues
 *
 * Strict gain-staging rules apply:
 * - Master dialogue: 1.0 (0 dB / master)
 * - Chapter/Monumental hit (THUD): 0.22 (-13 dB)
 * - Payoff/Revelation (DING): 0.16 (-16 dB)
 * - Transitions (WHOOSH): 0.14 (-17 dB)
 * - Text/Motif entry (POP): 0.12 (-18 dB)
 * - Micro-ticks (TICK): 0.09 (-21 dB)
 */
function resolveSfxFile(type: string, idx: number, useFoley: boolean): string {
  if (type === "pageTurn") return `sfx/foley/book_flip_${(idx % 3) + 1}.wav`;
  if (type === "bookPlace") return `sfx/foley/book_place_${(idx % 2) + 1}.wav`;
  if (type === "paperShift") return `sfx/foley/paper_shift_${(idx % 4) + 1}.wav`;
  if (type === "softSwish") return `sfx/foley/soft_swish_${(idx % 4) + 1}.wav`;
  if (type === "clothAccent") return "sfx/foley/cloth_accent.wav";
  if (useFoley) {
    if (type === "whoosh") return `sfx/foley/soft_swish_${(idx % 4) + 1}.wav`;
    if (type === "pop") return `sfx/foley/paper_shift_${(idx % 4) + 1}.wav`;
    if (type === "thud") return idx % 2 === 0 ? "sfx/foley/book_place_1.wav" : "sfx/foley/leather_drop.wav";
    if (type === "ding") return "sfx/foley/book_open.wav";
    if (type === "tick") return "sfx/foley/paper_shift_4.wav";
  }
  return type === "ding"
    ? "sfx/ding.wav"
    : type === "thud"
    ? "sfx/thud.wav"
    : type === "pop"
    ? "sfx/pop.wav"
    : type === "tick"
    ? "sfx/tick.wav"
    : "sfx/whoosh.wav";
}

type SfxEvt = { type: string; frame: number; volume: number; durationFrames?: number; name: string };
const defaultDuration = (type: string, d?: number) => d ?? (type === "ding" ? 36 : type === "thud" ? 24 : 15);

export const AudioEngine: React.FC<{ config: AntidoteConfig }> = ({ config }) => {
  const globalEvents = config.audioEvents ?? [];
  // OPT-IN (operator, 2026-11-23, from viewers' feedback): the dings and ticks land ON the narration — the narration is
  // ~98.5 % speech with no gaps — and were heard as "beeps" that break the viewer's focus. Like the Vox layer
  // (vox/sfx.tsx), this one renders only when the config asks for it: `meta.sfx: true`. A film without it has one
  // continuous narration track and nothing else.
  if (!(config.meta as { sfx?: boolean }).sfx) return null;
  const pack = (config.meta as { sfxPack?: string }).sfxPack;
  const useFoley = pack !== "synthetic";
  // Phase 6B softFoley: paper / cloth only, at 0.6 gain, and never on a word (no pops / ticks / dings — the events the
  // viewers heard as beeps): transitions and chapter cards only
  const soft = pack === "softFoley";
  const SOFT_SKIP = new Set(["pop", "tick", "ding", "thud", "paperShift"]);
  const gainOf = (v: number) => Math.min(0.16, v) * (soft ? 0.6 : 1);
  const skipped = (type: string) => type === "silence" || (soft && SOFT_SKIP.has(type));

  // The Audio Director mirrors every scene event into the top-level list (tagged source: "scene"). Mounting both
  // doubled each sound (+6 dB, phasing). Scene events are the authority; a global event survives only when it is
  // not a scene mirror and no scene event of the same type sits on the same frame (±1).
  const sceneEvents: SfxEvt[] = [];
  config.scenes.forEach((scene) => {
    (scene.audioEvents ?? []).forEach((evt, evtIdx) => {
      sceneEvents.push({
        type: evt.type, volume: evt.volume, durationFrames: evt.durationFrames,
        frame: Math.max(0, scene.fromFrame + (evt.frameOffset ?? 0)), name: `sfx-${evt.type}-${scene.id}-${evtIdx}`,
      });
    });
  });
  const near = new Set<string>();
  sceneEvents.forEach((e) => { for (const d of [-1, 0, 1]) near.add(`${e.frame + d}:${e.type}`); });
  const globals: SfxEvt[] = [];
  globalEvents.forEach((evt, idx) => {
    if ((evt as { source?: string }).source === "scene") return;
    const frame = Math.max(0, evt.frame);
    if (near.has(`${frame}:${evt.type}`)) return;
    globals.push({ type: evt.type, volume: evt.volume, durationFrames: evt.durationFrames, frame, name: `sfx-${evt.type}-global-${idx}` });
  });

  // Procedural fallback: ONLY when the director wrote nothing at all (both arrays empty).
  const fallback: SfxEvt[] = [];
  if (globalEvents.length === 0 && sceneEvents.length === 0) {
    config.scenes.forEach((scene, i) => {
      const isChapter = scene.shot === "chapterCard" || Boolean(scene.chapterCard);
      const trans = scene.transition;
      const hasTransition = trans && trans.type !== "cut" && trans.frames > 0 && i > 0;
      const isPayoff = scene.narrative?.function === "PAYOFF" || scene.visualJob === "reveal";
      const isContradiction = scene.narrative?.function === "CONTRADICTION" || scene.visualJob === "contrast";
      if (hasTransition) fallback.push({ type: "whoosh", frame: Math.max(0, scene.fromFrame - Math.floor(trans.frames / 2)), volume: 0.14, durationFrames: Math.max(15, trans.frames + 5), name: `sfx-trans-${scene.id}` });
      if (isChapter) fallback.push({ type: "thud", frame: Math.max(0, scene.fromFrame), volume: 0.22, durationFrames: 25, name: `sfx-chapter-${scene.id}` });
      if (isPayoff && !isChapter) fallback.push({ type: "ding", frame: Math.max(0, scene.fromFrame + 6), volume: 0.16, durationFrames: 36, name: `sfx-payoff-${scene.id}` });
      if (isContradiction && !isChapter) fallback.push({ type: "thud", frame: Math.max(0, scene.fromFrame + 4), volume: 0.18, durationFrames: 20, name: `sfx-contradiction-${scene.id}` });
      (scene.texts ?? []).slice(0, 1).forEach((tx) => {
        fallback.push({ type: "pop", frame: Math.max(0, scene.fromFrame + (tx.at ?? 0)), volume: 0.11, durationFrames: 12, name: `sfx-pop-${scene.id}` });
      });
    });
  }

  const all = [...sceneEvents, ...globals, ...fallback];
  return (
    <>
      {all.map((evt, idx) => {
        if (skipped(evt.type)) return null;
        const sfxFile = resolveSfxFile(evt.type, idx, useFoley);
        return (
          <Sequence key={`${evt.name}-${idx}`} from={evt.frame} durationInFrames={defaultDuration(evt.type, evt.durationFrames)} name={evt.name}>
            <Audio src={staticFile(sfxFile)} volume={gainOf(evt.volume)} />
          </Sequence>
        );
      })}
    </>
  );
};
