import React from "react";
import { AbsoluteFill, Easing, interpolate } from "remotion";
/** structural, so the module has no dependency on either engine's schema (antidote/schema.ts transitionSchema satisfies it) */
export type TransitionSpec = { type: string; frames: number; color?: string; cutKind?: "axial" | "smash" };

/**
 * Transition — how a scene arrives.
 *
 * Scenes are mounted `transition.frames` EARLY (see index.tsx), so during that
 * window the outgoing scene is still on screen underneath. Everything here is
 * therefore a self-reveal of the incoming scene — clip, slide, blur or flash —
 * which reads as a real transition without any cross-scene wiring.
 *
 * Phase 5b (2026-12-01): the OUTGOING scene can now take part too — transitionExit()
 * (below) is applied by Scene.tsx over the outgoing scene's last frames while the next
 * scene's entry plays; index.tsx wires the next scene's transition to it.
 */

export type TransitionRender = {
  /** Applied to the incoming scene's outermost wrapper. */
  style: React.CSSProperties;
  /** Full-frame flash / streak drawn above the scene, if any. */
  overlay: React.ReactNode;
};

const ease = (p: number) => interpolate(p, [0, 1], [0, 1], { easing: Easing.out(Easing.cubic) });
const easeP4 = (p: number) => interpolate(p, [0, 1], [0, 1], { easing: Easing.out(Easing.poly(4)) });

export function transitionRender(spec: TransitionSpec, localFrame: number): TransitionRender {
  const frames = Math.max(1, spec.frames);
  const raw = interpolate(localFrame, [0, frames], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const p = ease(raw);
  const p4 = easeP4(raw);
  const color = spec.color || "#FFFFFF";
  const done = raw >= 1;
  const none: TransitionRender = { style: {}, overlay: null };
  if (spec.type === "cut" || done) return none;

  switch (spec.type) {
    case "dissolve":
      return { style: { opacity: p }, overlay: null };
    case "wipeRight":
      return { style: { clipPath: `inset(0 ${(1 - p) * 100}% 0 0)` }, overlay: null };
    case "wipeLeft":
      return { style: { clipPath: `inset(0 0 0 ${(1 - p) * 100}%)` }, overlay: null };
    case "wipeUp":
      return { style: { clipPath: `inset(${(1 - p) * 100}% 0 0 0)` }, overlay: null };
    case "slideUp":
      return { style: { transform: `translateY(${(1 - p) * 100}%)` }, overlay: null };
    // ── Antidote 2.0 (motion-doctrine / cut-the-curve partial-travel seams) ──
    // ~12% partial-travel velocity-matched entry with power4.out & size-scaled blur.
    case "slideCarryLeft": {
      const blur = (1 - p4) * 12;
      return {
        style: {
          opacity: Math.min(1, raw * 2.4),
          transform: `translateX(${(1 - p4) * 12}%)`,
          filter: blur > 0.3 ? `blur(${blur.toFixed(1)}px)` : undefined,
        },
        overlay: null,
      };
    }
    case "slideCarryUp": {
      const blur = (1 - p4) * 10;
      return {
        style: {
          opacity: Math.min(1, raw * 2.4),
          transform: `translateY(${(1 - p4) * 10}%)`,
          filter: blur > 0.3 ? `blur(${blur.toFixed(1)}px)` : undefined,
        },
        overlay: null,
      };
    }
    case "zoomPush": {
      // Scale-sign rule (Z forward): incoming grows cleanly from 0.90 → 1.00
      const blur = (1 - p4) * 14;
      return {
        style: {
          opacity: Math.min(1, raw * 2.2),
          transform: `scale(${(0.9 + p4 * 0.1).toFixed(4)})`,
          filter: blur > 0.3 ? `blur(${blur.toFixed(1)}px)` : undefined,
        },
        overlay: null,
      };
    }
    case "zoomPull": {
      // Scale-sign rule (Z backward / inverse zoom): incoming pulls back 1.12 → 1.00
      const blur = (1 - p4) * 14;
      return {
        style: {
          opacity: Math.min(1, raw * 2.2),
          transform: `scale(${(1.12 - p4 * 0.12).toFixed(4)})`,
          filter: blur > 0.3 ? `blur(${blur.toFixed(1)}px)` : undefined,
        },
        overlay: null,
      };
    }
    case "blurCut": {
      // Rack-focus blur-cut (18px peak full-frame blur)
      const blur = (1 - p4) * 18;
      return {
        style: {
          opacity: p4,
          filter: blur > 0.3 ? `blur(${blur.toFixed(1)}px)` : undefined,
        },
        overlay: null,
      };
    }
    case "whipLeft":
    case "whipRight": {
      const dir = spec.type === "whipLeft" ? -1 : 1;
      const blur = (1 - p) * 22;
      return {
        style: {
          transform: `translateX(${dir * (1 - p) * 52}%) scale(${1 + (1 - p) * 0.05})`,
          filter: blur > 0.4 ? `blur(${blur}px)` : undefined,
        },
        overlay: (
          <AbsoluteFill
            style={{
              background: `linear-gradient(${dir > 0 ? 90 : 270}deg, ${color}00, ${color}66, ${color}00)`,
              opacity: Math.max(0, 1 - p * 1.6),
            }}
          />
        ),
      };
    }
    case "irisIn":
      return {
        style: { clipPath: `circle(${8 + p * 78}% at 50% 50%)` },
        overlay: (
          <AbsoluteFill
            style={{
              border: `${Math.max(0, (1 - p) * 26)}px solid ${color}`,
              borderRadius: "50%",
              margin: `${(1 - p) * 12}%`,
              opacity: Math.max(0, 1 - p * 1.3),
            }}
          />
        ),
      };
    case "flash":
      return {
        style: {},
        overlay: <AbsoluteFill style={{ background: color, opacity: Math.max(0, 1 - p * 1.25) }} />,
      };
    // ── Antidote 10x Phase 2 (Book-Skin-Bound CPU-Safe Transitions, zero WebGL) ──
    case "pageTurn": {
      const deg = (1 - p4) * 86;
      return {
        style: {
          transformOrigin: "left center",
          transform: `perspective(1800px) rotateY(-${deg.toFixed(2)}deg)`,
          opacity: Math.min(1, raw * 3.0),
        },
        overlay: (
          <AbsoluteFill
            style={{
              background: `linear-gradient(90deg, rgba(0,0,0,${((1 - p4) * 0.35).toFixed(2)}) 0%, rgba(255,255,255,${((1 - p4) * 0.18).toFixed(2)}) 22%, rgba(0,0,0,0) 55%)`,
              pointerEvents: "none",
            }}
          />
        ),
      };
    }
    case "paperTear": {
      const edge = p4 * 104;
      const e1 = Math.max(0, edge - 4).toFixed(1);
      const e2 = Math.min(100, edge + 2).toFixed(1);
      const e3 = Math.max(0, edge - 3).toFixed(1);
      const e4 = Math.min(100, edge + 3).toFixed(1);
      return {
        style: {
          clipPath: `polygon(0% 0%, ${e1}% 0%, ${e2}% 22%, ${e3}% 46%, ${e4}% 72%, ${e1}% 100%, 0% 100%)`,
        },
        overlay: (
          <svg width={1920} height={1080} viewBox="0 0 100 100" preserveAspectRatio="none" style={{ position: "absolute", inset: 0, pointerEvents: "none" }}>
            <polyline
              points={`${e1},0 ${e2},22 ${e3},46 ${e4},72 ${e1},100`}
              fill="none"
              stroke={color}
              strokeWidth={0.6}
              opacity={Math.max(0, 1 - p4)}
            />
          </svg>
        ),
      };
    }
    case "pushThrough": {
      const sc = 0.86 + p4 * 0.14;
      const tx = (1 - p4) * 6;
      return {
        style: {
          opacity: Math.min(1, raw * 2.5),
          transform: `translateX(${tx.toFixed(2)}%) scale(${sc.toFixed(4)})`,
        },
        overlay: null,
      };
    }
    case "focusPull": {
      const blur = (1 - p4) * 20;
      const sc = 1.06 - p4 * 0.06;
      return {
        style: {
          opacity: Math.min(1, raw * 2.0),
          transform: `scale(${sc.toFixed(4)})`,
          filter: blur > 0.3 ? `blur(${blur.toFixed(1)}px) brightness(${(1 + (1 - p4) * 0.12).toFixed(2)})` : undefined,
        },
        overlay: null,
      };
    }
    case "halftoneCut": {
      const r = p4 * 85;
      const cols = 12;
      const rows = 7;
      return {
        style: {
          opacity: Math.min(1, raw * 2.2),
        },
        overlay: r < 84 ? (
          <svg width={1920} height={1080} viewBox="0 0 1920 1080" style={{ position: "absolute", inset: 0, pointerEvents: "none", opacity: Math.max(0, 1 - p4 * 1.15) }}>
            {Array.from({ length: cols * rows }).map((_, idx) => {
              const cx = ((idx % cols) + 0.5) * (1920 / cols);
              const cy = (Math.floor(idx / cols) + 0.5) * (1080 / rows);
              return <circle key={idx} cx={cx} cy={cy} r={Math.max(0, (1 - p4) * 72)} fill={color} />;
            })}
          </svg>
        ) : null,
      };
    }
    case "whipPan": {
      const blur = (1 - p4) * 18;
      return {
        style: {
          transform: `translateX(${((1 - p4) * 34).toFixed(2)}%) scaleX(${(1 + (1 - p4) * 0.12).toFixed(4)})`,
          filter: blur > 0.3 ? `blur(${blur.toFixed(1)}px)` : undefined,
          opacity: Math.min(1, raw * 3.0),
        },
        overlay: (
          <AbsoluteFill
            style={{
              background: `linear-gradient(90deg, ${color}00 0%, ${color}44 50%, ${color}00 100%)`,
              opacity: Math.max(0, 1 - p4 * 1.4),
              pointerEvents: "none",
            }}
          />
        ),
      };
    }
    // ── Phase 5b (2026-12-01): two-sided cinema seams (the outgoing half is transitionExit below) ──
    case "matchCut": {
      // a continuity cut: no wipe — the incoming settles 1.04 → 1.00 and the frame edge flashes the accent for 2 frames
      return {
        style: { transform: `scale(${(1.04 - p4 * 0.04).toFixed(4)})` },
        overlay: localFrame < 2 ? (
          <AbsoluteFill style={{ boxShadow: `inset 0 0 0 14px ${color}`, opacity: localFrame < 1 ? 0.9 : 0.45, pointerEvents: "none" }} />
        ) : null,
      };
    }
    case "inkBleed": {
      // revealed through a growing soft-edged ink blot (one main blot + two satellite lobes, all growing monotonically)
      const r = p4 * 124;
      const blot = (x: number, y: number, rad: number) =>
        `radial-gradient(circle farthest-corner at ${x}% ${y}%, #000 ${Math.max(0, rad - 20).toFixed(1)}%, rgba(0,0,0,0) ${Math.max(0.1, rad).toFixed(1)}%)`;
      const mask = [blot(48, 52, r), blot(31, 38, r * 0.62), blot(68, 66, r * 0.55)].join(", ");
      return {
        style: { WebkitMaskImage: mask, maskImage: mask },
        overlay: null,
      };
    }
    case "filmSplice": {
      // the strip is pulled up one full frame: incoming rises 100% → 0 in lockstep with the outgoing (transitionExit);
      // a thin dark splice bar rides the join; the 2 px register offset settles monotonically (no jitter)
      const e = spliceEase(raw);
      return {
        style: { transform: `translateY(calc(${((1 - e) * 100).toFixed(3)}% + ${((1 - e) * 2).toFixed(2)}px))` },
        overlay: (
          <AbsoluteFill style={{ pointerEvents: "none" }}>
            <div style={{ position: "absolute", left: 0, right: 0, top: -5, height: 10, background: "#0b0b0b", opacity: 0.85 }} />
            <div style={{ position: "absolute", left: 0, right: 0, top: 5, height: 1, background: color, opacity: 0.35 }} />
          </AbsoluteFill>
        ),
      };
    }
    case "irisShutter": {
      // 8-blade polygon iris opening from the centre (fixed orientation: no rotation wobble)
      const R = p4 * 1240; // the octagon's inradius (0.924·R) must exceed the half-diagonal (1101 px) at the end
      const corners = Array.from({ length: 8 }, (_, k) => {
        const a = ((k * 45 + 22.5) * Math.PI) / 180;
        return [(960 + R * Math.cos(a)).toFixed(1), (540 + R * Math.sin(a)).toFixed(1)];
      });
      return {
        style: { clipPath: `polygon(${corners.map(([x, y]) => `${x}px ${y}px`).join(", ")})` },
        overlay: (
          <svg width={1920} height={1080} viewBox="0 0 1920 1080" style={{ position: "absolute", inset: 0, pointerEvents: "none" }}>
            <polygon points={corners.map(([x, y]) => `${x},${y}`).join(" ")} fill="none" stroke={color} strokeWidth={Math.max(0, (1 - p4) * 10)} opacity={Math.max(0, 1 - p4 * 1.2)} />
          </svg>
        ),
      };
    }
    case "venetianWipe": {
      // 6 horizontal slats open from their own centre lines (a slight top-to-bottom cascade), each edge lit
      const N = 6;
      const band = 100 / N;
      const pts: string[] = [];
      const edges: number[] = [];
      for (let k = 0; k < N; k++) {
        const pk = easeP4(Math.max(0, Math.min(1, (raw - k * 0.035) / (1 - (N - 1) * 0.035))));
        const c = (k + 0.5) * band;
        const h = pk * (band / 2 + 0.06);
        const a = Math.max(0, c - h);
        const b = Math.min(100, c + h);
        pts.push(`0% ${a.toFixed(3)}%`, `100% ${a.toFixed(3)}%`, `100% ${b.toFixed(3)}%`, `0% ${b.toFixed(3)}%`);
        edges.push(a, b);
      }
      return {
        style: { clipPath: `polygon(${pts.join(", ")})` },
        overlay: (
          <AbsoluteFill style={{ pointerEvents: "none", opacity: Math.max(0, 1 - p4 * 1.3) }}>
            {edges.map((y, k) => (
              <div key={k} style={{ position: "absolute", left: 0, right: 0, top: `${y.toFixed(3)}%`, height: 2, background: color, opacity: 0.55 }} />
            ))}
          </AbsoluteFill>
        ),
      };
    }
    default:
      return none;
  }
}

/** filmSplice: one curve for both halves of the pull (entry and exit move in lockstep, so no gap opens at the join). */
function spliceEase(p: number): number {
  return interpolate(p, [0, 1], [0, 1], { easing: Easing.inOut(Easing.cubic) });
}
/** power4.in — the exit accelerates into the seam (mirror of the entry's power4.out: equal speed at the join). */
const easeInP4 = (p: number) => interpolate(p, [0, 1], [0, 1], { easing: Easing.in(Easing.poly(4)) });

export type TransitionExit = {
  /** Applied to a wrapper around the OUTGOING scene. */
  style?: React.CSSProperties;
  /** Drawn inside that wrapper (the directional-blur filter definition). */
  overlay?: React.ReactNode;
};

/** A directional (motion) blur: an SVG Gaussian blur along one axis, referenced from CSS `filter: url(#id)`. CPU-only. */
function motionBlur(axis: "x" | "y", px: number): TransitionExit {
  if (px < 0.3) return {};
  const tenth = Math.round(px * 10);
  const id = `ax-exit-mb-${axis}-${tenth}`; // the id IS its value: two scenes defining it at once define the same filter
  const dev = (tenth / 10).toFixed(1);
  return {
    style: { filter: `url(#${id})` },
    overlay: (
      <svg width={0} height={0} style={{ position: "absolute", width: 0, height: 0 }} aria-hidden>
        <filter id={id} x="-10%" y="-10%" width="120%" height="120%">
          <feGaussianBlur stdDeviation={axis === "x" ? `${dev} 0` : `0 ${dev}`} />
        </filter>
      </svg>
    ),
  };
}

/**
 * transitionExit — the OUTGOING half of a seam (Phase 5b, motion doctrine: one camera move, not cards stacked on cards).
 *
 * `spec` is the NEXT scene's transition; the outgoing scene plays this over its last `exitFrames` frames, exactly while
 * the next scene's entry plays (index.tsx computes where that window starts). Velocity matching: the exit accelerates
 * (power4.in) and travels ~12 % of the frame in the SAME direction the entry is still moving (power4.out), so both halves
 * have the same speed at the join. Z scale-sign rule: a forward dive scales BOTH halves up; an inverse zoom both down.
 * Types with no motion of their own (cut, dissolve, flash, iris, wipes, page / tear / halftone, matchCut and the new
 * masks) return {} — the outgoing scene behaves exactly as before.
 */
export function transitionExit(spec: TransitionSpec, framesIntoExit: number, exitFrames: number): TransitionExit {
  const frames = Math.max(1, exitFrames);
  if (!(framesIntoExit >= 0)) return {};
  const raw = Math.min(1, framesIntoExit / frames);
  const q = easeInP4(raw);
  const withMove = (transform: string, blur: TransitionExit): TransitionExit => ({
    style: { transform, ...(blur.style || {}) },
    ...(blur.overlay ? { overlay: blur.overlay } : {}),
  });
  switch (spec.type) {
    // horizontal carries whose entry content moves toward -X (it arrives from the right) → the exit leaves toward -X
    case "slideCarryLeft":
    case "whipPan":
    case "whipRight":
      return withMove(`translateX(${(-q * 12).toFixed(3)}%)`, motionBlur("x", q * (spec.type === "slideCarryLeft" ? 12 : 18)));
    // whipLeft arrives from the LEFT (-52% → 0, moving +X) → the exit continues toward +X
    case "whipLeft":
      return withMove(`translateX(${(q * 12).toFixed(3)}%)`, motionBlur("x", q * 18));
    // vertical carries: the entry rises → the exit rises out
    case "slideCarryUp":
      return withMove(`translateY(${(-q * 10).toFixed(3)}%)`, motionBlur("y", q * 10));
    case "slideUp":
      return withMove(`translateY(${(-q * 12).toFixed(3)}%)`, motionBlur("y", q * 12));
    // Z forward (scale-sign rule): incoming grows 0.90 → 1, outgoing grows 1 → 1.12 — the camera dives through
    case "zoomPush": {
      const b = q * 14;
      return { style: { transform: `scale(${(1 + q * 0.12).toFixed(4)})`, filter: b > 0.3 ? `blur(${b.toFixed(1)}px)` : undefined } };
    }
    // Z backward (inverse zoom): incoming shrinks 1.12 → 1, outgoing shrinks 1 → 0.90
    case "zoomPull": {
      const b = q * 14;
      return { style: { transform: `scale(${(1 - q * 0.1).toFixed(4)})`, filter: b > 0.3 ? `blur(${b.toFixed(1)}px)` : undefined } };
    }
    // a push-through carries both: the -X drift and the forward dive
    case "pushThrough":
      return withMove(`translateX(${(-q * 12).toFixed(3)}%) scale(${(1 + q * 0.12).toFixed(4)})`, motionBlur("x", q * 10));
    // rack focus: the outgoing plane defocuses (incoming focusPull settles 1.06 → 1, i.e. shrinks → outgoing shrinks too)
    case "focusPull": {
      const b = q * 20;
      return { style: { transform: `scale(${(1 - q * 0.05).toFixed(4)})`, filter: b > 0.3 ? `blur(${b.toFixed(1)}px)` : undefined } };
    }
    case "blurCut": {
      const b = q * 18;
      return b > 0.3 ? { style: { filter: `blur(${b.toFixed(1)}px)` } } : {};
    }
    // the film strip is pulled up as one piece: the outgoing frame leaves upward in lockstep with the incoming
    case "filmSplice":
      return { style: { transform: `translateY(${(-spliceEase(raw) * 100).toFixed(3)}%)` } };
    default:
      return {};
  }
}
