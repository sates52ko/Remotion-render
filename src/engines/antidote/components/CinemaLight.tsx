import React from "react";
import { useCurrentFrame } from "remotion";
import type { LightingName, ShotScale } from "../schema";
import { resolveArtPalette, useArtDirection, type StageMoodName } from "./artDirection";

/**
 * CinemaLight — Phase 4 "Single-World Cinema" (2026-11-30). The scene's LIGHT: a key light, a colour grade, a vignette
 * and a fixed film grain, drawn between a stage's world (backdrop, people, things) and its words (plates, titles,
 * callouts), so the words stay legible and the picture gets an atmosphere.
 *
 * american-psycho (published 2026-11-30): every frame was the same flat grey-beige daylight — a horror satire of 1980s
 * Manhattan looked like a corporate explainer. Light is chosen per scene from the place and the moment.
 *
 * Absent `lighting` = nothing is drawn (every config written before Phase 4 renders exactly as before). `auto` = only
 * the palette grade + grain (the Flux images and the drawn stage share one film stock).
 * No animation: the light is still (no idle oscillation — operator rule "no heartbeat animations").
 */

export type SceneLightValue = { lighting: LightingName | null; shotScale: ShotScale | null };
export const SceneLightContext = React.createContext<SceneLightValue>({ lighting: null, shotScale: null });
const NO_LIGHT: SceneLightValue = { lighting: null, shotScale: null };
// a renderer / test harness without the provider (or a stubbed useContext) reads "no light, no shot": unchanged stage
export const useSceneLight = (): SceneLightValue => (React.useContext(SceneLightContext) as SceneLightValue | null | undefined) ?? NO_LIGHT;

type Preset = {
  /** CSS filter for the WORLD layer (backdrop + people), applied by the stage that owns it */
  world: string;
  /** additive key / rim lights (mix-blend screen) */
  keys: { at: string; size: string; color: string }[];
  /** darkening of the frame edge 0..1 */
  vignette: number;
  /** a multiply tint over the world (colour of the night, of the candle) */
  tint: string | null;
};

export const LIGHT_PRESETS: Record<Exclude<LightingName, "auto">, Preset> = {
  noirSpotlight: { world: "saturate(0.72) contrast(1.18) brightness(0.92)", keys: [{ at: "32% 28%", size: "46% 52%", color: "rgba(255,196,120,0.42)" }], vignette: 0.78, tint: "rgba(18,16,24,0.30)" },
  neonNight: { world: "saturate(1.15) contrast(1.22) brightness(0.86)", keys: [{ at: "8% 40%", size: "38% 70%", color: "rgba(255,46,160,0.40)" }, { at: "94% 35%", size: "34% 66%", color: "rgba(40,210,255,0.32)" }], vignette: 0.70, tint: "rgba(20,14,58,0.38)" },
  candlelight: { world: "saturate(0.95) contrast(1.10) brightness(0.88) sepia(0.18)", keys: [{ at: "50% 62%", size: "42% 44%", color: "rgba(255,170,64,0.46)" }], vignette: 0.82, tint: "rgba(48,24,8,0.30)" },
  coldFluorescent: { world: "saturate(0.78) contrast(1.08) brightness(1.02) hue-rotate(-8deg)", keys: [{ at: "50% 0%", size: "80% 46%", color: "rgba(196,236,255,0.30)" }], vignette: 0.42, tint: "rgba(120,170,168,0.22)" },
  warmDaylight: { world: "saturate(1.06) contrast(1.04) brightness(1.03)", keys: [{ at: "70% 18%", size: "70% 60%", color: "rgba(255,226,170,0.26)" }], vignette: 0.24, tint: null },
  starkContrast: { world: "saturate(0.58) contrast(1.38) brightness(0.94)", keys: [{ at: "50% 30%", size: "56% 60%", color: "rgba(255,255,255,0.18)" }], vignette: 0.64, tint: "rgba(8,8,12,0.22)" },
};

/** the CSS filter a stage puts on its world layer for this light ("" = none) */
export function lightingWorldFilter(lighting: LightingName | null | undefined): string {
  if (!lighting || lighting === "auto") return "";
  return LIGHT_PRESETS[lighting]?.world ?? "";
}

// a fixed (frame-independent) grain tile: SVG turbulence as a data URI
const GRAIN = `url("data:image/svg+xml;utf8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240"><filter id="n"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="7" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 0.5  0 0 0 0 0.5  0 0 0 0 0.5  0 0 0 0.55 0"/></filter><rect width="100%" height="100%" filter="url(#n)"/></svg>')}")`;

/**
 * The light overlay. `soft` = vignette + grade + grain only (for stages that cannot separate their words from their
 * picture: the light must not wash the text). Renders nothing without a lighting value.
 */
/**
 * Phase 6A: a BookVisualDNA book's own film stock — a soft-light wash of its palette (accent at the key side, ground at
 * the far side) at 0.08–0.12. Only books with a DNA (artDirection.dnaMedium) get it; every older config is unchanged.
 */
export const DNA_GRADE = { opacity: 0.11, softOpacity: 0.08 } as const;
export function dnaGradeOf(ad: unknown, palette: { bg: string; accent: string }, soft = false): { background: string; opacity: number } | null {
  const a = ad as { dnaMedium?: string; paletteGrade?: boolean } | null;
  if (!a || !a.dnaMedium || a.paletteGrade === false) return null;
  return { background: `linear-gradient(115deg, ${palette.accent} 0%, ${palette.bg} 78%)`, opacity: soft ? DNA_GRADE.softOpacity : DNA_GRADE.opacity };
}

export const CinemaLight: React.FC<{ lighting?: LightingName | null; stageMood?: StageMoodName; soft?: boolean }> = ({ lighting, stageMood, soft = false }) => {
  const ctx = useSceneLight();
  const ad = useArtDirection();
  const name = lighting === undefined ? ctx.lighting : lighting;
  if (!name) return null;
  const palette = resolveArtPalette(ad, stageMood);
  const preset = name === "auto" ? null : LIGHT_PRESETS[name];
  const grade = (ad as { paletteGrade?: boolean } | null)?.paletteGrade !== false;
  const vig = preset ? preset.vignette * (soft ? 0.6 : 1) : 0.28;
  // a BookVisualDNA film already carries its own texture layer (FrameAndSurface): a second noise layer on top is both
  // a double grain and an extra turbulence raster per frame on a 2-vCPU runner
  const ownTexture = !!(ad as { dnaTexture?: string } | null)?.dnaTexture;
  return (
    <div data-cinema-light={name} style={{ position: "absolute", inset: 0, pointerEvents: "none" }}>
      {/* one film stock: the book palette's ground colour laid over everything at low strength */}
      {grade && <div style={{ position: "absolute", inset: 0, background: palette.bg, mixBlendMode: "color", opacity: soft ? 0.08 : 0.14 }} />}
      {(() => { const g = dnaGradeOf(ad, palette, soft); return g ? <div data-dna-grade="" style={{ position: "absolute", inset: 0, background: g.background, mixBlendMode: "soft-light", opacity: g.opacity }} /> : null; })()}
      {preset && preset.tint && !soft && <div style={{ position: "absolute", inset: 0, background: preset.tint, mixBlendMode: "multiply" }} />}
      {preset && !soft && preset.keys.map((k, i) => (
        <div key={i} style={{ position: "absolute", inset: 0, background: `radial-gradient(ellipse ${k.size} at ${k.at}, ${k.color} 0%, rgba(0,0,0,0) 72%)`, mixBlendMode: "screen" }} />
      ))}
      <div style={{ position: "absolute", inset: 0, background: `radial-gradient(ellipse 78% 72% at 50% 46%, rgba(0,0,0,0) 52%, rgba(0,0,0,${vig.toFixed(2)}) 100%)` }} />
      {!ownTexture && <div data-cinema-grain="" style={{ position: "absolute", inset: 0, backgroundImage: GRAIN, backgroundSize: "240px 240px", opacity: soft ? 0.05 : 0.09, mixBlendMode: "overlay" }} />}
    </div>
  );
};

/**
 * Shot scale → camera for a stage whose people stand in a 1920×1080 world. Returns the zoom `k` and the world point
 * the camera centres on, clamped so the world still covers the frame (no empty border).
 *   wide: k 1 · medium: the focus fills ~50 % of the height · closeUp: head-to-chest fills ~70 % · twoShot: the pair
 *   framed tighter · overShoulder: the focus framed, the other person large in the foreground (the stage draws that).
 */
export type Blocking = "standard" | "shortSide" | "tightHeadroom" | "openHeadroom";
/** where the crown of the focus head lands on screen (y px of 1080) per blocking; the anti-crop guard still wins */
export const BLOCKING_CROWN = { tightHeadroom: 92, openHeadroom: 236 } as const;
export function shotCamera(shot: ShotScale | null | undefined, focus: { x: number; y: number; h: number } | null, pair?: { x: number; y: number; h: number } | null, opts: { minTop?: number; blocking?: Blocking } = {}): { k: number; cx: number; cy: number; blur: number } {
  if (!shot || shot === "wide" || !focus) return { k: 1, cx: 960, cy: 540, blur: 0 };
  const top = focus.y - focus.h / 2; // the figure's top (head)
  let k = 1, cx = focus.x, cy = focus.y, blur = 0;
  if (shot === "medium") { k = Math.max(1, Math.min(2.2, (0.52 * 1080) / (focus.h * 0.8))); cy = top + focus.h * 0.42; }
  else if (shot === "closeUp") { k = Math.max(1.4, Math.min(3.2, (0.72 * 1080) / (focus.h * 0.5))); cy = top + focus.h * 0.27; blur = 5; }
  else if (shot === "twoShot") { const p = pair || focus; cx = (focus.x + p.x) / 2; k = Math.max(1, Math.min(1.9, Math.min((0.62 * 1080) / (Math.max(focus.h, p.h) * 0.9), 1700 / (Math.abs(focus.x - p.x) + Math.max(focus.h, p.h) * 0.7)))); cy = top + focus.h * 0.36; }
  else if (shot === "overShoulder") { k = Math.max(1.2, Math.min(2.4, (0.6 * 1080) / (focus.h * 0.7))); cy = top + focus.h * 0.36; blur = 3; }
  // Melies 3B BLOCKING (a close shot only; wide never reaches here): where the focus person stands in the frame
  const blocking = opts.blocking || "standard";
  if (blocking === "shortSide" && shot !== "twoShot") {
    // short siding: the person sits on the side of the frame they are NEAREST (a third in), looking into the long side's room
    const screenX = (focus.x < 960 ? 0.36 : 0.64) * 1920;
    cx = focus.x - (screenX - 960) / k;
  }
  if (blocking === "tightHeadroom") cy = top - (BLOCKING_CROWN.tightHeadroom - 540) / k;
  if (blocking === "openHeadroom") cy = top - (BLOCKING_CROWN.openHeadroom - 540) / k;
  // the head never rises into the title / banner band: its top lands at or below opts.minTop on screen
  if (opts.minTop != null) cy = Math.min(cy, top + (540 - opts.minTop) / k);
  const half = (n: number, kk: number) => n / 2 / kk;
  const clampC = () => { cx = Math.max(half(1920, k), Math.min(1920 - half(1920, k), cx)); cy = Math.max(half(1080, k), Math.min(1080 - half(1080, k), cy)); };
  clampC();
  // HARD ANTI-CROP GUARD (Melies 3B): the crown of the head is at least minTop + 8 on screen. The world clamp above can push the
  // camera up to the world's top edge and cut the head; when it does, zoom in (the crown then sits at top * k) until it clears.
  if (opts.minTop != null && top > 0) {
    const need = opts.minTop + 8, crown = () => (top - cy) * k + 540;
    if (crown() < need) {
      k = Math.min(3.4, Math.max(k, need / top));
      cy = Math.min(cy, top + (540 - need) / k);
      clampC();
    }
  }
  return { k, cx, cy, blur };
}

/**
 * The same light INSIDE an SVG (ToldStage is ONE svg by rule — HTML layers over it composited as stale tiles,
 * 2026-11-13): gradients and rects with mix-blend-mode, a static turbulence grain. Nothing without a lighting value.
 */
export const CinemaLightSvg: React.FC<{ stageMood?: StageMoodName; idPrefix?: string }> = ({ stageMood, idPrefix = "cl" }) => {
  const ctx = useSceneLight();
  const ad = useArtDirection();
  const name = ctx.lighting;
  if (!name) return null;
  const palette = resolveArtPalette(ad, stageMood);
  const preset = name === "auto" ? null : LIGHT_PRESETS[name];
  const grade = (ad as { paletteGrade?: boolean } | null)?.paletteGrade !== false;
  const ownTexture = !!(ad as { dnaTexture?: string } | null)?.dnaTexture; // the DNA texture is the grain: no second feTurbulence
  const vig = preset ? preset.vignette : 0.28;
  const pct = (s: string) => s.split(" ").map((v) => parseFloat(v) / 100);
  return (
    <g data-cinema-light={name} pointerEvents="none">
      <defs>
        <radialGradient id={`${idPrefix}-vig`} cx="0.5" cy="0.46" r="0.62">
          <stop offset="0.62" stopColor="#000" stopOpacity={0} />
          <stop offset="1" stopColor="#000" stopOpacity={vig} />
        </radialGradient>
        {preset && preset.keys.map((k, i) => {
          const [cx, cy] = pct(k.at), [rx] = pct(k.size);
          return (
            <radialGradient key={i} id={`${idPrefix}-key${i}`} cx={cx} cy={cy} r={rx}>
              <stop offset="0" stopColor={k.color} />
              <stop offset="0.72" stopColor="rgba(0,0,0,0)" />
            </radialGradient>
          );
        })}
        {!ownTexture && (
          <filter id={`${idPrefix}-grain`} x="0" y="0" width="100%" height="100%">
            <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves={2} seed={7} stitchTiles="stitch" />
            <feColorMatrix values="0 0 0 0 0.5  0 0 0 0 0.5  0 0 0 0 0.5  0 0 0 0.55 0" />
          </filter>
        )}
      </defs>
      {grade && <rect x={0} y={0} width={1920} height={1080} fill={palette.bg} opacity={0.14} style={{ mixBlendMode: "color" }} />}
      {dnaGradeOf(ad, palette) && (
        <>
          <linearGradient id={`${idPrefix}-dna`} x1="0" y1="0" x2="1" y2="0.6"><stop offset="0" stopColor={palette.accent} /><stop offset="0.78" stopColor={palette.bg} /></linearGradient>
          <rect data-dna-grade="" x={0} y={0} width={1920} height={1080} fill={`url(#${idPrefix}-dna)`} opacity={DNA_GRADE.opacity} style={{ mixBlendMode: "soft-light" }} />
        </>
      )}
      {preset && preset.tint && <rect x={0} y={0} width={1920} height={1080} fill={preset.tint} style={{ mixBlendMode: "multiply" }} />}
      {preset && preset.keys.map((_, i) => <rect key={i} x={0} y={0} width={1920} height={1080} fill={`url(#${idPrefix}-key${i})`} style={{ mixBlendMode: "screen" }} />)}
      <rect x={0} y={0} width={1920} height={1080} fill={`url(#${idPrefix}-vig)`} />
      {!ownTexture && <rect x={0} y={0} width={1920} height={1080} filter={`url(#${idPrefix}-grain)`} opacity={0.09} style={{ mixBlendMode: "overlay" }} />}
    </g>
  );
};

/**
 * Melies 3B EPIPHANY: the light of the moment a thing is understood. Before `at` the frame is DIMMED (multiply, preDim) - the room is
 * dull; from `at` the dimming lifts over `dur` frames while a warm radial key rises at (x%, y%). Pure opacity + gradients, a function of
 * the frame: no blur, no filter, no animated shadow. Defaults: preDim 0.32, dur 24, at = 40 % of the scene, x 50 %, y 42 %.
 */
export type EpiphanySpec = { at?: number; dur?: number; x?: number; y?: number; color?: string; preDim?: number };
export function epiphanyState(spec: EpiphanySpec, frame: number, durationFrames: number): { dim: number; key: number; x: number; y: number; color: string } {
  const at = spec.at ?? Math.round(durationFrames * 0.4), dur = Math.max(1, spec.dur ?? 24), pre = Math.max(0, Math.min(0.7, spec.preDim ?? 0.32));
  const p = Math.max(0, Math.min(1, (frame - at) / dur)), e = 1 - Math.pow(1 - p, 3);
  return { dim: pre * (1 - e), key: e * (frame >= at + dur ? 1 - Math.min(1, (frame - at - dur) / 90) * 0.35 : 1), x: spec.x ?? 50, y: spec.y ?? 42, color: spec.color ?? "#FFE2A8" };
}
export const Epiphany: React.FC<{ spec: EpiphanySpec; durationFrames: number; localFrame?: number }> = ({ spec, durationFrames, localFrame }) => {
  const ctxFrame = useCurrentFrame();
  const frame = Math.max(0, localFrame ?? ctxFrame);
  const s = epiphanyState(spec, frame, durationFrames);
  return (
    <div data-epiphany="on" style={{ position: "absolute", inset: 0, pointerEvents: "none" }}>
      {s.dim > 0.004 && <div style={{ position: "absolute", inset: 0, background: "#0A0C12", opacity: s.dim, mixBlendMode: "multiply" }} />}
      {s.key > 0.004 && <div style={{ position: "absolute", inset: 0, opacity: s.key * 0.62, mixBlendMode: "screen", background: `radial-gradient(ellipse 46% 52% at ${s.x}% ${s.y}%, ${s.color} 0%, rgba(0,0,0,0) 74%)` }} />}
    </div>
  );
};
