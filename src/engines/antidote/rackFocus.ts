import { Easing, interpolate } from "remotion";

/**
 * rackFocus.ts - CPU-safe rack focus (Melies Step 3B).
 *
 * A pulled focus says "look HERE now". The camera way is a Gaussian blur on everything else, animated per frame - on the
 * 2-vCPU runner that is the most expensive filter there is, and it smears the picture. This does it with LIGHT and OPACITY only:
 * the focused thing is lifted (a touch brighter, more contrasty, a hair larger), everything else recedes (dimmer, desaturated,
 * a hair smaller). No blur(), no feGaussianBlur, no backdrop-filter.
 *
 *   mode "rack"  42 f (1.4 s) eased - the considered pull
 *   mode "snap"   8 f             - Melies' focus change: the eye is thrown to the new thing
 *
 * `rackFocus: [{ at, cue -> at, targetId, dur?, mode? }]`. Before the first event nothing is styled (the scene is as it was);
 * the first event blends from that neutral look to focused / receded; every later event moves the weight w (1 = focused,
 * 0 = receded) from where the last one left it. Pure: a function of the frame.
 */
export type RackEvent = { at?: number; cue?: string; targetId: string | number; dur?: number; mode?: "rack" | "snap" };
export const RACK_FRAMES = 42, SNAP_FRAMES = 8;

const FOCUSED = { opacity: 1, brightness: 1.06, contrast: 1.06, saturate: 1.05, scale: 1.03 };
const RECEDED = { opacity: 0.48, brightness: 0.68, contrast: 0.86, saturate: 0.55, scale: 0.975 };
const NEUTRAL = { opacity: 1, brightness: 1, contrast: 1, saturate: 1, scale: 1 };

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = Easing.out(Easing.cubic);

export type RackState = { w: number; n: number }; // w: 1 focused .. 0 receded; n: 1 = fully applied, < 1 = still blending in from neutral

/**
 * The weight of one thing at a frame. `keyOf(targetId)` maps an event's target to the key of a thing (an actor id, a spotlight
 * index ...): `key` is that thing's key. null = no event has started yet (leave the thing alone).
 */
export function rackState(frame: number, events: RackEvent[] | undefined | null, key: string, keyOf: (t: string | number) => string | null): RackState | null {
  const list = (events || []).filter((e) => e && e.targetId != null && Number.isFinite(e.at)).sort((a, b) => (a.at as number) - (b.at as number));
  let idx = -1;
  for (let i = 0; i < list.length; i++) if (frame >= (list[i].at as number)) idx = i;
  if (idx < 0) return null;
  const ev = list[idx];
  const len = Math.max(1, ev.dur ?? (ev.mode === "snap" ? SNAP_FRAMES : RACK_FRAMES));
  const p = ev.mode === "snap" ? interpolate(frame - (ev.at as number), [0, len], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }) : interpolate(frame - (ev.at as number), [0, len], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: ease });
  const target = keyOf(ev.targetId) === key ? 1 : 0;
  if (idx === 0) return { w: target, n: p };
  const prev = keyOf(list[idx - 1].targetId) === key ? 1 : 0;
  return { w: lerp(prev, target, p), n: 1 };
}

/** the look for a state: opacity multiplier, a CSS filter (brightness / contrast / saturate only) and a scale multiplier */
export function rackLook(s: RackState | null): { opacity: number; filter: string | undefined; scale: number } {
  if (!s) return { opacity: 1, filter: undefined, scale: 1 };
  const at = (k: keyof typeof FOCUSED) => lerp(NEUTRAL[k], lerp(RECEDED[k], FOCUSED[k], s.w), s.n);
  return {
    opacity: at("opacity"),
    filter: `brightness(${at("brightness").toFixed(3)}) contrast(${at("contrast").toFixed(3)}) saturate(${at("saturate").toFixed(3)})`,
    scale: at("scale"),
  };
}

/** where the spotlight scrim sits at a frame: glides from the previous target's point to the current one (null before the first) */
export function rackPoint(frame: number, events: RackEvent[] | undefined | null, pointOf: (t: string | number) => { x: number; y: number } | null): { x: number; y: number; n: number } | null {
  const list = (events || []).filter((e) => e && e.targetId != null && Number.isFinite(e.at)).sort((a, b) => (a.at as number) - (b.at as number));
  let idx = -1;
  for (let i = 0; i < list.length; i++) if (frame >= (list[i].at as number)) idx = i;
  if (idx < 0) return null;
  const ev = list[idx], len = Math.max(1, ev.dur ?? (ev.mode === "snap" ? SNAP_FRAMES : RACK_FRAMES));
  const p = interpolate(frame - (ev.at as number), [0, len], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: ev.mode === "snap" ? undefined : ease });
  const to = pointOf(ev.targetId);
  if (!to) return null;
  const from = idx > 0 ? pointOf(list[idx - 1].targetId) || to : to;
  return { x: lerp(from.x, to.x, p), y: lerp(from.y, to.y, p), n: idx === 0 ? p : 1 };
}
