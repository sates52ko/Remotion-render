import React from "react";
import { resolveArtPalette, useArtDirection, type ArtDirectionConfig } from "./artDirection";

/**
 * FrameAndSurface — Phase 5a BookVisualDNA (2026-12-01): the book's FRAME and the SURFACE its world is printed on,
 * applied once over every scene (index.tsx), never per device.
 *
 *  - frame "matBoard": the picture (all scenes) is scaled to 90 % inside a mat in the book's palette with a hairline in
 *    its accent — a museum print, not a TV slide; nothing of the picture is covered. "fullBleed16x9" = unchanged.
 *  - texture (from the medium: paper fibre, canvas weave, riso speckle, halftone, engraving lines …): a STATIC
 *    (frame-independent) pattern at low strength over the picture, under the captions — the Flux images and the drawn
 *    stages share one physical surface.
 * A config without DNA (no `frame` / `dnaTexture`) renders exactly as before: <FramedPicture> passes children through.
 */

type Tex = { svg: string; size: number; opacity: number; blend: React.CSSProperties["mixBlendMode"] };
const turb = (freq: string, oct: number, seed: number, alpha = 0.55, stretch = "") =>
  `<filter id="t"><feTurbulence type="fractalNoise" baseFrequency="${freq}" numOctaves="${oct}" seed="${seed}" stitchTiles="stitch"/>${stretch}<feColorMatrix values="0 0 0 0 0.5  0 0 0 0 0.5  0 0 0 0 0.5  0 0 0 ${alpha} 0"/></filter><rect width="100%" height="100%" filter="url(#t)"/>`;
const svg = (w: number, body: string) => `url("data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${w}">${body}</svg>`)}")`;

export const TEXTURES: Record<string, Tex> = {
  paperFiber: { svg: svg(320, turb("0.035 0.6", 3, 3)), size: 320, opacity: 0.16, blend: "multiply" },
  charcoalTooth: { svg: svg(240, turb("0.9", 2, 11, 0.7)), size: 240, opacity: 0.12, blend: "multiply" },
  risoSpeckle: { svg: svg(200, turb("1.4", 1, 5, 0.9)), size: 200, opacity: 0.1, blend: "multiply" },
  canvasWeave: { svg: svg(12, `<path d="M0 3H12M0 9H12" stroke="#7a6a55" stroke-width="1.2" opacity="0.5"/><path d="M3 0V12M9 0V12" stroke="#7a6a55" stroke-width="1" opacity="0.35"/>`), size: 12, opacity: 0.18, blend: "multiply" },
  woodGrainPrint: { svg: svg(400, turb("0.006 0.18", 3, 21, 0.6)), size: 400, opacity: 0.14, blend: "multiply" },
  blueprintGrid: { svg: svg(48, `<path d="M0 0H48M0 0V48" stroke="#FFFFFF" stroke-width="1" opacity="0.35"/><path d="M0 24H48M24 0V48" stroke="#FFFFFF" stroke-width="0.6" opacity="0.18"/>`), size: 48, opacity: 0.14, blend: "screen" },
  collageTorn: { svg: svg(360, turb("0.02 0.05", 4, 8, 0.6)), size: 360, opacity: 0.15, blend: "multiply" },
  gildedCrackle: { svg: svg(300, turb("0.05", 5, 17, 0.7)), size: 300, opacity: 0.13, blend: "overlay" },
  filmGrain: { svg: svg(240, turb("0.95", 2, 7)), size: 240, opacity: 0.1, blend: "overlay" },
  copperEngraving: { svg: svg(10, `<path d="M-2 12L12 -2M3 13L13 3" stroke="#5a3a1a" stroke-width="0.9" opacity="0.55"/>`), size: 10, opacity: 0.12, blend: "multiply" },
  gouacheMatte: { svg: svg(300, turb("0.012", 2, 2, 0.5)), size: 300, opacity: 0.14, blend: "soft-light" },
  graphiteSheen: { svg: svg(16, `<path d="M0 16L16 0" stroke="#606060" stroke-width="0.8" opacity="0.5"/>`), size: 16, opacity: 0.1, blend: "multiply" },
  silkscreenDots: { svg: svg(14, `<circle cx="7" cy="7" r="2.1" fill="#000" opacity="0.6"/>`), size: 14, opacity: 0.09, blend: "multiply" },
  pencilTooth: { svg: svg(220, turb("1.1", 2, 13, 0.8)), size: 220, opacity: 0.12, blend: "multiply" },
};

export const MAT_SCALE = 0.9;
export const ANAMORPHIC_BAR = Math.round((1080 - 1920 / 2.39) / 2); // 138 (= layoutGrammar ANAMORPHIC_MATTE)

/** the picture inside the book's frame: matBoard scales every scene to 90 % on the mat; anything else passes through */
export const FramedPicture: React.FC<{ ad: ArtDirectionConfig | null; children: React.ReactNode }> = ({ ad, children }) => {
  const frame = (ad as { frame?: string } | null)?.frame;
  // Phase 5b: a true 2.39:1 frame — 138 px matte top and bottom over the picture (every device's readable zone moves
  // under it: layoutGrammar resolveStageLayout / safeReadTop / frameTopInset); the captions sit in the bottom matte
  if (frame === "anamorphic239") {
    return (
      <>
        {children}
        <div data-dna-frame="anamorphic239" style={{ position: "absolute", left: 0, right: 0, top: 0, height: ANAMORPHIC_BAR, background: "#060607", pointerEvents: "none" }} />
        <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: ANAMORPHIC_BAR, background: "#060607", pointerEvents: "none" }} />
      </>
    );
  }
  if (frame !== "matBoard") return <>{children}</>;
  const pal = resolveArtPalette(ad);
  const w = 1920 * MAT_SCALE, h = 1080 * MAT_SCALE, l = (1920 - w) / 2, t = (1080 - h) / 2;
  return (
    <>
      <div data-dna-frame="matBoard" style={{ position: "absolute", inset: 0, background: pal.bgAlt }} />
      <div style={{ position: "absolute", left: l, top: t, width: 1920, height: 1080, transform: `scale(${MAT_SCALE})`, transformOrigin: "0 0", overflow: "hidden", boxShadow: "0 18px 40px rgba(0,0,0,0.35)" }}>
        {children}
      </div>
      <div style={{ position: "absolute", left: l - 10, top: t - 10, width: w + 20, height: h + 20, border: `2px solid ${pal.accent}`, opacity: 0.55, pointerEvents: "none" }} />
    </>
  );
};

/** the medium's surface over the picture (static; under the captions). zIndex: optional stacking order (the thumbnail
 *  lays it over its own z-indexed layers, Phase 6a); omitted = exactly the old element. */
export const SurfaceTexture: React.FC<{ zIndex?: number }> = ({ zIndex }) => {
  const ad = useArtDirection();
  const id = (ad as { dnaTexture?: string } | null)?.dnaTexture;
  const tex = id ? TEXTURES[id] : null;
  if (!tex) return null;
  return <div data-dna-texture={id} style={{ position: "absolute", inset: 0, backgroundImage: tex.svg, backgroundSize: `${tex.size}px ${tex.size}px`, opacity: tex.opacity, mixBlendMode: tex.blend, pointerEvents: "none", ...(zIndex != null ? { zIndex } : {}) }} />;
};
