import React from "react";
import { Motif } from "../motifs";
import type { PropSpec } from "../schema";
import { resolveArtPalette, useArtDirection, type ArtDirectionConfig } from "./artDirection";
import { resolveStageLayout, safeReadTop, SAFE_READ_BOTTOM_Y } from "./layoutGrammar";

/**
 * Card legibility (Phase 4, american-psycho 2026-11-30): 10x cards rendered 100–140 px icons and 18–27 px text in a
 * dark void (1.4–10 % active pixels) — on a phone they read as empty slides. Minimum type at 1920×1080:
 * body ≥ 28, secondary ≥ 24, headings ≥ 46; 1–3-word chips (tags, badges, kickers) ≥ 20.
 */
// 2026-12-05 phone floor (legibility.ts) — was { heading: 46, body: 30, bodyMin: 28, secondary: 26, chip: 22 }
export const CARD_TYPE = { heading: 56, body: 40, bodyMin: 36, secondary: 34, chip: 28 } as const;

/** The readable band of a full-frame 10x device: under the cinemaWide top band, above the v1 mute-test crop. */
export function fullFrameSafeBand(ad?: ArtDirectionConfig | null): { top: number; bottom: number } {
  return { top: safeReadTop(ad?.layoutGrammar, (ad as { frame?: string } | null | undefined)?.frame), bottom: SAFE_READ_BOTTOM_Y };
}

/**
 * The readable band of a device rendered inside <GrammarStage>, plus `dy`: the translateY that moves a block GrammarStage
 * centres in its content box to the centre of the band (GrammarStage's cinemaWide box reaches y 884, below the v1 crop).
 * Mirrors GrammarStage's own content-box rule (centered grammar + header → box starts 96 px lower).
 */
export function grammarSafeBand(
  ad: ArtDirectionConfig | null | undefined,
  hasHeader: boolean,
): { top: number; bottom: number; height: number; width: number; dy: number } {
  const L = resolveStageLayout(ad);
  const shift = hasHeader && L.grammar === "centered" ? 96 : 0;
  const boxTop = L.contentBox.top + shift;
  const boxH = L.contentBox.height - shift;
  const top = Math.max(boxTop, safeReadTop(L.grammar, L.frame));
  const bottom = Math.min(SAFE_READ_BOTTOM_Y, boxTop + boxH);
  const dy = Math.floor((top + bottom) / 2 - (boxTop + boxH / 2));
  return { top, bottom, height: bottom - top, width: L.contentBox.width, dy };
}

export type InlineCustomSvg =
  | string
  | {
      viewBox?: string;
      paths: Array<{
        d: string;
        fill?: string;
        stroke?: string;
        strokeWidth?: number;
        opacity?: number;
      }>;
      title?: string;
    };

/**
 * InlineVisualSlot — Renders a book-own `customSvg` drawing (from motifs.json / entities.json)
 * or stock Antidote `icon` motif inside text-heavy 10x devices when no raster `image` is set.
 * Keeps CPU-safe vector rendering with zero drop-shadow/filter overhead.
 */
export const InlineVisualSlot: React.FC<{
  customSvg?: InlineCustomSvg;
  icon?: string;
  accent: string;
  ink: string;
  size?: number;
  style?: React.CSSProperties;
}> = ({ customSvg, icon, accent, ink, size = 128, style }) => {
  size = Math.max(1, Math.round(size));
  const ad = useArtDirection();
  const pal = ad ? resolveArtPalette(ad) : null;
  const resolveToken = (v: string | undefined, fallback: string) => {
    if (!v) return fallback;
    if (v === "none") return "none";
    if (v === "accent" || v === "red") return accent;
    if (v === "ink") return ink;
    if (v === "paper" || v === "bg") return pal?.bg ?? "#FAF7F2";
    if (v === "surface") return pal?.surface ?? "#FFFFFF";
    if (v === "muted") return pal?.muted ?? "#8A8A8E";
    if (v === "gold" || v === "accent2") return pal?.accent2 ?? accent;
    return v;
  };
  if (customSvg && typeof customSvg === "object" && Array.isArray(customSvg.paths) && customSvg.paths.length > 0) {
    const viewBox = customSvg.viewBox || "0 0 520 520";
    return (
      <div
        data-slot-size={size}
        style={{
          width: size,
          height: size,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          flexShrink: 0,
          ...style,
        }}
      >
        <svg viewBox={viewBox} width={size} height={size} style={{ overflow: "visible", display: "block" }}>
          {customSvg.paths.map((p, idx) => {
            const fill = resolveToken(p.fill, "none");
            const stroke = resolveToken(p.stroke, fill === "none" ? ink : "none");
            const strokeWidth = p.strokeWidth ?? (fill === "none" ? 7 : 0);
            return (
              <path
                key={idx}
                d={p.d}
                fill={fill}
                stroke={stroke}
                strokeWidth={strokeWidth}
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity={p.opacity ?? 1}
              />
            );
          })}
        </svg>
      </div>
    );
  }

  if (typeof customSvg === "string" && customSvg.trim()) {
    const trimmed = customSvg.trim();
    const isPathData = /^[MmLlHhVvCcSsQqTtAaZz0-9.,\s+-]+$/.test(trimmed);
    if (isPathData) {
      return (
        <div
          data-slot-size={size}
          style={{
            width: size,
            height: size,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            flexShrink: 0,
            ...style,
          }}
        >
          <svg viewBox="0 0 520 520" width={size} height={size} style={{ overflow: "visible", display: "block" }}>
            <path d={trimmed} fill="none" stroke={accent} strokeWidth={10} strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>
      );
    }
  }

  if (icon && icon.trim()) {
    // Stock Antidote Motif renders inside a 520×520 stage centered at (x, y).
    const motifScale = size / 520;
    const spec = {
      type: icon.trim(),
      x: 260,
      y: 260,
      scale: 1,
      enter: "none",
      at: 0,
      color: accent,
      color2: ink,
    } as unknown as PropSpec;
    return (
      <div
        data-slot-size={size}
        style={{
          position: "relative",
          width: size,
          height: size,
          overflow: "hidden",
          flexShrink: 0,
          ...style,
        }}
      >
        <div
          style={{
            position: "absolute",
            left: 0,
            top: 0,
            width: 520,
            height: 520,
            transform: `scale(${motifScale.toFixed(4)})`,
            transformOrigin: "top left",
          }}
        >
          <Motif spec={spec} accent={accent} ink={ink} />
        </div>
      </div>
    );
  }

  return null;
};
