import React from "react";
import { Audio, staticFile, useVideoConfig } from "remotion";

// (moved to src/engines/shared in Melies 2A: Antidote and Vox mount the same bed; antidote/components/MusicBed.tsx re-exports it)

/**
 * MusicBed — Phase 5c (2026-12-01): a very soft room tone under the narration. Operator: "tamam ama çok soft, hafif ve
 * rahatsız etmemeli". The beds are the channel's own (scripts/gen-ambient-beds.js: synthesised, no third-party audio,
 * nothing Content ID could claim): noirLow, warmPad, coldAir, nightRain — no melody, rhythm or hit.
 *
 * Opt-in by data: `meta.musicBed` = "<bed id>" or { bed, gain? } (a BookVisualDNA book gets one at plan time; book.json
 * `musicBed: false` turns it off). Absent = no bed, exactly as before (separate from meta.sfx, which stays off).
 * Level: the file is about -24..-28 LUFS; played at BED_GAIN (-10.5 dB) → about -35..-38 LUFS, and DUCKED a further
 * -5 dB while a caption (the narration) is on screen → about -40..-43 LUFS under a -14 LUFS voice. Fades in over 2 s
 * and out over the last 3 s; the duck ramps over 12 frames (no pumping).
 */
export const BED_IDS = ["noirLow", "warmPad", "coldAir", "nightRain"] as const;
export const BED_GAIN = 0.3;
export const DUCK = 0.56;
const RAMP = 12;

type Cap = { startFrame: number; endFrame: number };

/**
 * Melies 2A, "hookOnly": the bed plays under the HOOK only - full for the opening, a linear fade to silence ending AT
 * `hookEndSec` (default 75 s; the fade is `fadeOutSec` = 6 s long, so 69 s -> 75 s), and nothing after. Opt-in per book
 * (meta.musicBed = { bed, mode: "hookOnly" }); "full" (the default) is the whole-film bed, exactly as before.
 */
export type BedOpts = { mode?: "full" | "hookOnly"; hookEndSec?: number; fadeOutSec?: number; fps?: number };
export const HOOK_END_SEC = 75;
export const HOOK_FADE_SEC = 6;

/** the bed's gain on a frame (pure, exported for tests). The 5th argument is optional: 4-arg calls are unchanged. */
export function bedVolume(frame: number, total: number, caps: Cap[], gain = BED_GAIN, opts?: BedOpts): number {
  // distance (frames) into / out of the nearest speech span → a 0..1 duck amount with a RAMP-frame slope
  let duck = 0;
  for (const c of caps) {
    if (frame < c.startFrame - RAMP) continue;
    if (frame > c.endFrame + RAMP) continue;
    const inside = frame >= c.startFrame && frame <= c.endFrame ? 1 : frame < c.startFrame ? 1 - (c.startFrame - frame) / RAMP : 1 - (frame - c.endFrame) / RAMP;
    duck = Math.max(duck, Math.max(0, Math.min(1, inside)));
    if (duck >= 1) break;
  }
  const fadeIn = Math.min(1, frame / 60), fadeOut = Math.min(1, Math.max(0, (total - frame) / 90));
  const base = gain * (1 - (1 - DUCK) * duck) * fadeIn * fadeOut;
  if (!opts || opts.mode !== "hookOnly") return base;
  const fps = opts.fps && opts.fps > 0 ? opts.fps : 30;
  const end = (opts.hookEndSec ?? HOOK_END_SEC) * fps, fade = Math.max(1, (opts.fadeOutSec ?? HOOK_FADE_SEC) * fps);
  if (frame >= end) return 0;
  return frame <= end - fade ? base : base * ((end - frame) / fade);
}

/** meta.musicBed in either shape -> { id, gain, opts } (or null when there is no known bed) */
export function parseBed(bed: unknown): { id: string; gain: number; opts: BedOpts } | null {
  const spec = typeof bed === "string" ? { bed } : bed && typeof bed === "object" ? (bed as { bed?: string; gain?: number; mode?: "full" | "hookOnly"; hookEndSec?: number; fadeOutSec?: number }) : null;
  const id = spec && spec.bed && (BED_IDS as readonly string[]).includes(spec.bed) ? spec.bed : null;
  if (!spec || !id) return null;
  const gain = Number.isFinite(spec.gain) ? Math.max(0, Math.min(0.5, Number(spec.gain))) : BED_GAIN;
  return { id, gain, opts: { mode: spec.mode === "hookOnly" ? "hookOnly" : "full", hookEndSec: spec.hookEndSec, fadeOutSec: spec.fadeOutSec } };
}

export const MusicBed: React.FC<{ bed?: unknown; captions?: Cap[] }> = ({ bed, captions = [] }) => {
  const { durationInFrames, fps } = useVideoConfig();
  const p = parseBed(bed);
  if (!p) return null;
  const caps = [...captions].sort((a, b) => a.startFrame - b.startFrame);
  const opts: BedOpts = { ...p.opts, fps };
  return <Audio data-music-bed={p.id} src={staticFile(`sfx/beds/${p.id}.wav`)} loop volume={(f) => bedVolume(f, durationInFrames, caps, p.gain, opts)} />;
};
