import React from "react";
import { Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import type { ExplodedViewSpec } from "../schema";
import { isLightPalette, resolveArtFonts, resolveArtPalette, toneColor, useArtDirection, type StageMoodName } from "./artDirection";
import { CARD_TYPE, grammarSafeBand } from "./InlineVisualSlot";
import { GrammarStage } from "./layoutGrammar";
import { FitText } from "./textFit";

import { fs } from "../legibility";
/**
 * ExplodedView — Pure SVG/CSS 2.5D isometric stacked layers that expand along
 * a vertical axis with dashed leader lines to numbered callouts.
 *
 * P4 card legibility (american-psycho scene-73, 2026-11-30): plates and labels are sized from the readable band
 * (under the cinemaWide band, above the v1 mute-test crop) instead of a fixed 1200×640 box that left a dark void
 * around 30 px labels and pushed the callout below the crop.
 */
export const ExplodedView: React.FC<{ spec: ExplodedViewSpec; localFrame?: number; stageMood?: StageMoodName }> = ({
  spec,
  localFrame,
  stageMood,
}) => {
  const ctxFrame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const frame = Math.max(0, localFrame ?? ctxFrame);
  const ad = useArtDirection();
  const palette = resolveArtPalette(ad, stageMood);
  const fonts = resolveArtFonts(ad);
  const light = isLightPalette(palette);

  const layers = (spec.layers ?? []).slice(0, 6);
  const n = Math.max(1, layers.length);
  const expandAt = spec.expandAt ?? 24;
  const expandP = interpolate(frame - expandAt, [0, 26], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.out(Easing.poly(4)),
  });

  // Geometry from the readable band (the callout's room is reserved so nothing jumps when it appears)
  const band = grammarSafeBand(ad, !!(spec.title || spec.subtitle));
  const calloutH = spec.callout ? 18 + 66 : 0;
  const H = Math.round(Math.max(360, Math.min(620, band.height - calloutH)));
  const W = Math.round(Math.min(1560, band.width - 32));
  const isoHalfW = n <= 3 ? 280 : n === 4 ? 240 : 210;
  const isoHalfH = Math.round(isoHalfW * 0.21);
  const cx = isoHalfW + 30;
  const leaderEnd = cx + isoHalfW + 90;
  const labelLeft = leaderEnd + 12;
  const badgeSize = 60;
  const labelW = Math.max(320, W - labelLeft - badgeSize - 20);
  const labelFont = n <= 4 ? CARD_TYPE.heading : 40;
  const anyDetail = layers.some((l) => !!l.detail);
  const labelHalf = Math.ceil((labelFont * 1.15 + (anyDetail ? 4 + CARD_TYPE.bodyMin * 1.3 : 0)) / 2);

  const baseGap = Math.round(isoHalfH * 0.6);
  const expandedGap = Math.max(
    baseGap,
    Math.min(n <= 3 ? 170 : n === 4 ? 130 : 100, (H - 2 * Math.max(isoHalfH, labelHalf) - 8) / Math.max(1, n - 1)),
  );
  const gap = baseGap + (expandedGap - baseGap) * expandP;
  const totalH = (n - 1) * gap;
  const startY = H / 2 - totalH / 2;

  return (
    <GrammarStage title={spec.title} subtitle={spec.subtitle} stageMood={stageMood} localFrame={frame}>
      <div
        data-safe-band={`${band.top}-${band.bottom}`}
        style={{ display: "flex", flexDirection: "column", alignItems: "center", transform: `translateY(${band.dy}px)` }}
      >
        <div data-visual-box={`${W}x${H}`} style={{ position: "relative", width: W, height: H }}>
          <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} style={{ position: "absolute", inset: 0, overflow: "visible" }}>
            <line
              x1={cx}
              y1={startY - isoHalfH - 12}
              x2={cx}
              y2={startY + totalH + isoHalfH + 12}
              stroke={palette.surfaceBorder}
              strokeWidth={3}
              strokeDasharray="10 10"
            />

            {layers.map((layer, i) => {
              const cy = startY + i * gap;
              const col = toneColor(layer.tone ?? (i === 0 ? "accent" : "neutral"), palette);
              const ep = spring({ frame: Math.max(0, frame - (layer.at ?? i * 6)), fps, config: { damping: 16, stiffness: 150 } });
              const isoPts = `${cx},${cy - isoHalfH} ${cx + isoHalfW},${cy} ${cx},${cy + isoHalfH} ${cx - isoHalfW},${cy}`;
              return (
                <g key={i} opacity={ep}>
                  <polygon
                    points={isoPts}
                    fill={palette.surface}
                    stroke={col}
                    strokeWidth={5}
                    style={{ filter: light ? "drop-shadow(0 6px 12px rgba(0,0,0,0.08))" : "drop-shadow(0 8px 18px rgba(0,0,0,0.45))" }}
                  />
                  {expandP > 0.15 && (
                    <line
                      x1={cx + isoHalfW}
                      y1={cy}
                      x2={leaderEnd}
                      y2={cy}
                      stroke={col}
                      strokeWidth={3}
                      strokeDasharray="7 7"
                      opacity={expandP}
                    />
                  )}
                </g>
              );
            })}
          </svg>

          {layers.map((layer, i) => {
            const cy = startY + i * gap;
            const col = toneColor(layer.tone ?? (i === 0 ? "accent" : "neutral"), palette);
            const ep = spring({ frame: Math.max(0, frame - (layer.at ?? i * 6)), fps, config: { damping: 16, stiffness: 150 } });
            return (
              <div
                key={i}
                style={{
                  position: "absolute",
                  left: labelLeft,
                  top: cy,
                  transform: `translateY(-50%) translateX(${(1 - expandP) * -18}px)`,
                  opacity: ep * (0.35 + expandP * 0.65),
                  display: "flex",
                  alignItems: "center",
                  gap: 18,
                  width: labelW + badgeSize + 18,
                }}
              >
                <div
                  style={{
                    minWidth: badgeSize,
                    height: badgeSize,
                    borderRadius: 999,
                    background: col,
                    color: light ? "#FFFFFF" : palette.bg,
                    fontFamily: fonts.display,
                    fontWeight: 900,
                    fontSize: fs(28),
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  {layer.badge ?? i + 1}
                </div>
                <div style={{ flex: 1 }}>
                  <FitText
                    text={layer.label}
                    maxWidth={labelW}
                    maxLines={1}
                    baseSize={labelFont}
                    minSize={CARD_TYPE.body}
                    fontFamily={fonts.display}
                    fontWeight={800}
                    color={palette.ink}
                  />
                  {layer.detail && (
                    <div style={{ fontFamily: fonts.body, fontSize: CARD_TYPE.bodyMin, fontWeight: 500, color: palette.muted, marginTop: 4, lineHeight: 1.3 }}>
                      {layer.detail}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {spec.callout && (
          <div
            style={{
              marginTop: 18,
              padding: "12px 32px",
              borderRadius: 999,
              background: palette.surface,
              border: `2.5px solid ${palette.accent}`,
              fontFamily: fonts.body,
              fontWeight: 700,
              fontSize: CARD_TYPE.body,
              color: palette.ink,
              opacity: expandP > 0.5 ? 1 : 0,
            }}
          >
            {spec.callout}
          </div>
        )}
      </div>
    </GrammarStage>
  );
};
