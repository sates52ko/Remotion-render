import React from "react";
import { useCurrentFrame } from "remotion";

/**
 * AtmosphereOverlay — Phase 5b (2026-12-01): the AIR of a place — rain, snow, dust in a light shaft, drifting fog, embers.
 * A still Flux image becomes a world that is going on, without a single extra image.
 *
 * Rules (motion doctrine, operator "no heartbeat animations"): every particle moves ONE way at a constant speed (it falls,
 * rises or drifts across and is gone) — nothing bobs, breathes, pulses or flickers. Fully deterministic: the particle
 * field is a function of its index (a hash), its position a function of the frame — the same frame renders the same
 * picture on every runner. Soft: low opacity, no particle larger than a few px (rain streaks thin), never over the
 * captions (the stage that mounts it draws it under its words).
 * `kind` absent / "none" = nothing (every config before Phase 5b).
 */
export type AtmosphereKind = "none" | "rain" | "snow" | "dust" | "fog" | "embers";

const hash = (i: number, salt: number) => { let h = (i * 374761393 + salt * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
const wrap = (v: number, max: number) => ((v % max) + max) % max;

export const AtmosphereOverlay: React.FC<{ kind?: AtmosphereKind | null; localFrame?: number; tint?: string }> = ({ kind, localFrame, tint = "#FFFFFF" }) => {
  const ctxFrame = useCurrentFrame();
  const f = Math.max(0, localFrame ?? ctxFrame);
  if (!kind || kind === "none") return null;

  if (kind === "fog") {
    // two broad soft bands sliding slowly across in opposite directions (linear, never back)
    const x1 = wrap(f * 0.6, 3840) - 1920, x2 = 1920 - wrap(f * 0.35, 3840);
    return (
      <div data-atmosphere="fog" style={{ position: "absolute", inset: 0, pointerEvents: "none", overflow: "hidden" }}>
        <div style={{ position: "absolute", left: x1, top: 520, width: 3840, height: 420, background: `radial-gradient(ellipse 50% 50% at 50% 50%, ${tint}2E 0%, ${tint}00 70%)` }} />
        <div style={{ position: "absolute", left: x2, top: 300, width: 3840, height: 360, background: `radial-gradient(ellipse 50% 50% at 50% 50%, ${tint}1F 0%, ${tint}00 70%)` }} />
      </div>
    );
  }

  const spec = {
    rain: { n: 140, vx: -3.2, vy: 34, len: 26, w: 1.6, op: 0.32 },
    snow: { n: 110, vx: 0.8, vy: 2.2, len: 0, w: 3.2, op: 0.55 },
    dust: { n: 70, vx: 0.45, vy: -0.25, len: 0, w: 2.4, op: 0.38 },
    embers: { n: 46, vx: 0.6, vy: -1.9, len: 0, w: 3, op: 0.55 },
  }[kind];
  if (!spec) return null;
  const col = kind === "embers" ? "#FFB45A" : tint;
  return (
    <svg data-atmosphere={kind} width={1920} height={1080} viewBox="0 0 1920 1080" style={{ position: "absolute", inset: 0, pointerEvents: "none" }}>
      {Array.from({ length: spec.n }, (_, i) => {
        const depth = 0.45 + hash(i, 3) * 0.75; // nearer particles move faster and are larger
        const x = wrap(hash(i, 1) * 1920 + f * spec.vx * depth, 1920);
        const y = wrap(hash(i, 2) * 1080 + f * spec.vy * depth, 1080);
        const op = spec.op * (0.45 + hash(i, 4) * 0.55);
        if (kind === "dust") {
          // dust only inside a diagonal light shaft (it is seen where the light is)
          const inShaft = Math.abs((x - 560) - (y - 0) * 0.55) < 260;
          if (!inShaft) return null;
        }
        return spec.len
          ? <line key={i} x1={x} y1={y} x2={x - spec.vx * 0.8 * depth} y2={y - spec.len * depth} stroke={col} strokeWidth={spec.w * depth} strokeLinecap="round" opacity={op} />
          : <circle key={i} cx={x} cy={y} r={spec.w * depth * 0.5} fill={col} opacity={op} />;
      })}
    </svg>
  );
};
