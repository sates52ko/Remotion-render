import React from "react";
import { Easing, interpolate, useCurrentFrame } from "remotion";

/**
 * RatioSwitch - the film changes aspect on purpose (Melies Step 2A; Antidote and Vox).
 *
 * 16:9 <-> 2.39:1 is a matte: two opaque #060607 bars (138 px each on the 1920x1080 frame) grow in from the top and the
 * bottom edge with a pure CSS `transform: scaleY(...)`. The picture underneath is never scaled, cropped or stretched.
 * A scene / beat asks for it explicitly (`ratioSwitch`), usually on a heroMoment; nothing is ever injected for it.
 *
 *   ratioSwitch: "2.39:1"                                      the scene is letterboxed from its first frame
 *   ratioSwitch: { to: "2.39:1", at?, cue?, dur? }              `at` frames into the scene (default 0), `dur` frames (default 20)
 *
 * Active ONLY on a fullBleed16x9 film: a matBoard frame already has its mat, an anamorphic239 frame already has the bars.
 * It lives at film level (index.tsx), never inside FrameAndSurface.tsx (that file must stay free of useCurrentFrame).
 * Scenes without a ratioSwitch ease back to 16:9 over the same duration at their first frame.
 */
export type Ratio = "16:9" | "2.39:1";
export type RatioSwitchSpec = Ratio | { to: Ratio; at?: number; cue?: string; dur?: number };

export const RATIO_MATTE_PX = Math.round((1080 - 1920 / 2.39) / 2); // 138
export const RATIO_DEFAULT_FRAMES = 20;
export const MATTE_COLOR = "#060607";

/** the ratio a spec asks for, or null for none / garbage */
export function ratioTarget(spec: unknown): Ratio | null {
  const to = typeof spec === "string" ? spec : spec && typeof spec === "object" ? (spec as { to?: unknown }).to : null;
  return to === "2.39:1" || to === "16:9" ? to : null;
}

export type RatioEvent = { frame: number; to: Ratio; dur: number };

/** every scene / beat -> the ratio changes of the film, in order (only a CHANGE of target is an event) */
export function ratioEvents(items: { fromFrame: number; ratioSwitch?: unknown }[]): RatioEvent[] {
  const events: RatioEvent[] = [];
  let cur: Ratio = "16:9";
  for (const it of [...items].sort((a, b) => a.fromFrame - b.fromFrame)) {
    const to = ratioTarget(it.ratioSwitch) ?? "16:9";
    if (to === cur) continue;
    const o = it.ratioSwitch && typeof it.ratioSwitch === "object" ? (it.ratioSwitch as { at?: number; dur?: number }) : {};
    events.push({ frame: it.fromFrame + Math.max(0, Number.isFinite(o.at) ? (o.at as number) : 0), to, dur: Math.max(1, Number.isFinite(o.dur) ? (o.dur as number) : RATIO_DEFAULT_FRAMES) });
    cur = to;
  }
  return events;
}

/** how far the matte is closed on a frame: 0 = plain 16:9, 1 = full 2.39:1 (pure, exported for tests) */
export function ratioMatte(frame: number, events: RatioEvent[]): number {
  let from = 0;
  for (const ev of events) {
    const target = ev.to === "2.39:1" ? 1 : 0;
    if (frame < ev.frame) break;
    if (frame >= ev.frame + ev.dur) { from = target; continue; }
    return interpolate(frame - ev.frame, [0, ev.dur], [from, target], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.inOut(Easing.cubic) });
  }
  return from;
}

/** the film frame a ratio-switched scene lays itself out in: 2.39:1 -> the anamorphic readable zone (156 px top inset) */
export function frameForRatio(frame: string | null | undefined, ratioSwitch: unknown): string | null | undefined {
  if (ratioTarget(ratioSwitch) === "2.39:1" && (!frame || frame === "fullBleed16x9")) return "anamorphic239";
  return frame;
}

export const RatioSwitch: React.FC<{ frame?: string | null; items: { fromFrame: number; ratioSwitch?: unknown }[]; zIndex?: number }> = ({ frame: filmFrame, items, zIndex = 15 }) => {
  const now = useCurrentFrame();
  // only a plain full-bleed film (no mat, no standing anamorphic frame)
  if (filmFrame && filmFrame !== "fullBleed16x9") return null;
  const events = ratioEvents(items);
  if (!events.length) return null;
  const m = ratioMatte(now, events);
  if (m <= 0) return null;
  const bar: React.CSSProperties = { position: "absolute", left: 0, right: 0, height: RATIO_MATTE_PX, background: MATTE_COLOR, pointerEvents: "none" };
  return (
    <div data-ratio-switch={m >= 1 ? "2.39:1" : "moving"} style={{ position: "absolute", inset: 0, pointerEvents: "none", zIndex }}>
      <div style={{ ...bar, top: 0, transform: `scaleY(${m})`, transformOrigin: "top" }} />
      <div style={{ ...bar, bottom: 0, transform: `scaleY(${m})`, transformOrigin: "bottom" }} />
    </div>
  );
};
