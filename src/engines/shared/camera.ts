import { Easing, interpolate } from "remotion";

/**
 * camera.ts - the shared focal-push evaluator (Melies Step 2A; Antidote and Vox).
 *
 * A focal push is a camera move that earns its keep: the END frame shows a fact the START frame could not. A beat/scene
 * carries `camera.focalPushes`, a list of absolute targets in time order; each push eases from where the previous one
 * left the camera to its own target:
 *
 *   measured  Easing.out(poly 3) over `dur` (default 24 f)   - the considered move
 *   crash     Easing.inOut(poly 4) over `dur` (default 10 f) - a hard snap, then DEAD-LOCKED: after it arrives nothing
 *                                                              moves again (no drift, no jitter, no breathing)
 *   axial     0 frames: the frame at `at` is already the new framing (an axial cut: same axis, new scale)
 *
 * zoom is the absolute scale (1 = the whole frame); panX / panY are the absolute pixel offset of the framing centre in
 * the 1920x1080 frame. Pan is clamped to +-(zoom - 1) x half the frame, so the artwork always covers the frame: no blank
 * edge, ever. `heroMoment` and `staticHold` beats are locked off (1, 0, 0): a held frame is a decision, not a gap.
 *
 * Pure: a function of the frame only (no Math.random, no state).
 */
export type FocalPush = { at: number; cue?: string; dur?: number; zoom: number; panX?: number; panY?: number; ease?: "measured" | "crash" | "axial" };
export type FocalState = { zoom: number; panX: number; panY: number };

export const FOCAL_DEFAULT_FRAMES = { measured: 24, crash: 10, axial: 0 } as const;
const REST: FocalState = { zoom: 1, panX: 0, panY: 0 };
const W = 1920, H = 1080;

const easeFor = (kind: "measured" | "crash" | "axial") => (kind === "crash" ? Easing.inOut(Easing.poly(4)) : Easing.out(Easing.poly(3)));

/** a target made legal: zoom >= 1, pan inside the room the zoom leaves (zero blank edges) */
export function clampFocal(s: FocalState): FocalState {
  const zoom = Number.isFinite(s.zoom) ? Math.max(1, s.zoom) : 1;
  const mx = ((zoom - 1) * W) / 2, my = ((zoom - 1) * H) / 2;
  const cl = (v: number, m: number) => Math.max(-m, Math.min(m, Number.isFinite(v) ? v : 0));
  return { zoom, panX: cl(s.panX, mx), panY: cl(s.panY, my) };
}

export function evalFocalPushes(frame: number, dur: number, focalPushes?: FocalPush[] | null, opts: { heroMoment?: boolean; staticHold?: boolean } = {}): FocalState {
  if (opts.heroMoment === true || opts.staticHold === true) return { ...REST };
  if (!focalPushes || !focalPushes.length) return { ...REST };
  const list = [...focalPushes].filter((p) => p && Number.isFinite(p.at) && Number.isFinite(p.zoom)).sort((a, b) => a.at - b.at);
  const end = Number.isFinite(dur) && dur > 0 ? dur : Infinity;
  let prev: FocalState = { ...REST };
  for (const p of list) {
    const at = Math.max(0, Math.min(p.at, end));
    if (frame < at) break;
    const kind = p.ease ?? "measured";
    const len = kind === "axial" ? 0 : Math.max(0, p.dur ?? FOCAL_DEFAULT_FRAMES[kind]);
    const target = clampFocal({ zoom: p.zoom, panX: p.panX ?? 0, panY: p.panY ?? 0 });
    if (len <= 0 || frame - at >= len) { prev = target; continue; }
    const t = interpolate(frame - at, [0, len], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: easeFor(kind) });
    return clampFocal({ zoom: prev.zoom + (target.zoom - prev.zoom) * t, panX: prev.panX + (target.panX - prev.panX) * t, panY: prev.panY + (target.panY - prev.panY) * t });
  }
  return prev;
}

/** CSS for a focal state on a 1920x1080 layer (identity when there is nothing to do) */
export function focalTransform(s: FocalState): string | undefined {
  if (s.zoom === 1 && s.panX === 0 && s.panY === 0) return undefined;
  return `translate(${(-s.panX).toFixed(2)}px, ${(-s.panY).toFixed(2)}px) scale(${s.zoom.toFixed(4)})`;
}
