import React from "react";
import { Easing, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import type { VisualEquationSpec } from "../schema";
import { resolveArtFonts, resolveArtPalette, toneColor, useArtDirection, type StageMoodName } from "./artDirection";
import { CARD_TYPE, fullFrameSafeBand, InlineVisualSlot } from "./InlineVisualSlot";
import { fs } from "../legibility";

/**
 * VisualEquation — Antidote 2.0 explanatory mental-model flow.
 *
 * Replaces flat puppets standing in grey rooms on abstract/psychological beats with
 * crisp visual equations: [Node A] ──► [Mechanism B] ──► [Outcome C].
 * Supports bespoke Flux editorial cutouts/illustrations (or clean symbolic cards for minorHarm books).
 */
export const VisualEquation: React.FC<{ spec: VisualEquationSpec; localFrame?: number; stageMood?: StageMoodName; sideInsetLeft?: number }> = ({ spec, localFrame, stageMood, sideInsetLeft = 0 }) => {
  const ctxFrame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const frame = Math.max(0, localFrame ?? ctxFrame);
  const ad = useArtDirection();
  const palette = resolveArtPalette(ad, stageMood);
  const fonts = resolveArtFonts(ad);
  const displayFont = fonts.display;
  const bodyFont = fonts.body;
  const nodeShape = spec.nodeShape ?? ad?.nodeShape ?? "circle";

  const nodes = (spec.nodes ?? []).slice(0, 4);
  const n = nodes.length;
  const operator = spec.operator ?? "arrow";
  const layout = spec.layout ?? "cards";
  const isBorderless = layout === "borderless";
  // P4 card legibility: the row lives in [safeReadTop, SAFE_READ_BOTTOM_Y]; the picture box takes the height the text leaves
  const band = fullFrameSafeBand(ad);
  const padTop = band.top + 8;
  const bottomPad = 1080 - band.bottom;

  // Title waterfall entrance (cut-the-curve power4.out feel)
  const titleP = interpolate(frame, [0, 14], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.out(Easing.poly(4)),
  });

  const arrowWidth = n <= 2 ? 150 : n === 3 ? 100 : 64;
  const labelFont = n <= 2 ? 44 : n === 3 ? 40 : 34;
  const subFont = n <= 3 ? 28 : 26;
  const headerH = (spec.title ? 64 : 0) + (spec.subtitle ? 44 : 0) + (spec.title || spec.subtitle ? 32 : 0);
  const footH = spec.footnote ? 32 + 40 + 28 + 4 : 0;
  const rowH = band.bottom - padTop - headerH - footH;
  const anySub = nodes.some((nd) => !!nd.sublabel);
  const textH = 38 + 14 + Math.ceil(labelFont * 1.15) + (anySub ? 8 + Math.ceil(subFont * 1.32 * 2) : 0) + 14 + (isBorderless ? 16 : 64);
  const availW = 1920 - 144 - sideInsetLeft;
  const nodeWMax = (availW - (n - 1) * arrowWidth) / Math.max(1, n);
  const S = Math.max(160, Math.min(n <= 2 ? 420 : n === 3 ? 340 : 270, rowH - textH));
  const isFilm = isBorderless && nodeShape === "filmStrip";
  let nodeW: number;
  let boxW: number;
  let boxH: number;
  if (isBorderless) {
    boxW = Math.min(isFilm ? S * 1.4 : S, nodeWMax - 28);
    boxH = isFilm ? Math.min(S, boxW / 1.4) : boxW;
    nodeW = Math.min(nodeWMax, Math.max(boxW + 28, n <= 2 ? 520 : n === 3 ? 440 : 340));
  } else {
    nodeW = Math.min(nodeWMax, n <= 2 ? 620 : n === 3 ? 500 : 400);
    boxW = nodeW - 62;
    boxH = Math.min(S, boxW * 0.8);
  }
  boxW = Math.round(boxW);
  boxH = Math.round(boxH);
  nodeW = Math.round(nodeW);
  const slotSize = Math.round(Math.min(boxW, boxH) * 0.86);

  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        padding: `${padTop}px 72px ${bottomPad}px ${sideInsetLeft + 72}px`,
        boxSizing: "border-box",
      }}
    >
      {/* Header */}
      {(spec.title || spec.subtitle) && (
        <div
          style={{
            textAlign: "center",
            marginBottom: 32,
            opacity: titleP,
            transform: `translateY(${(1 - titleP) * 24}px)`,
          }}
        >
          {spec.title && (
            <div
              style={{
                fontFamily: displayFont,
                fontWeight: 800,
                fontSize: 58,
                lineHeight: 1.08,
                letterSpacing: "0.02em",
                color: palette.accent,
                textShadow: "0 6px 24px rgba(0,0,0,0.4)",
              }}
            >
              {spec.title}
            </div>
          )}
          {spec.subtitle && (
            <div
              style={{
                fontFamily: bodyFont,
                fontWeight: 500,
                fontSize: fs(28),
                color: palette.muted,
                marginTop: 10,
              }}
            >
              {spec.subtitle}
            </div>
          )}
        </div>
      )}

      {/* Horizontal Visual Equation Row */}
      <div
        style={{
          display: "flex",
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          width: "100%",
        }}
      >
        {nodes.map((node, i) => {
          const delay = 6 + i * 9;
          const nodeP = spring({
            frame: Math.max(0, frame - delay),
            fps,
            config: { damping: 16, stiffness: 140, mass: 0.9 },
          });
          const accent = toneColor(node.tone, palette);
          const hasTone = node.tone && node.tone !== "neutral";
          const arrowP = interpolate(frame, [delay + 6, delay + 18], [0, 1], {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
            easing: Easing.out(Easing.poly(3)),
          });

          return (
            <React.Fragment key={i}>
              <div
                style={{
                  width: nodeW,
                  minHeight: isBorderless ? undefined : boxH + textH,
                  borderRadius: isBorderless ? 0 : 28,
                  background: isBorderless ? "transparent" : palette.surface,
                  border: isBorderless ? "none" : `3px solid ${hasTone ? accent : palette.surfaceBorder}`,
                  boxShadow: isBorderless
                    ? "none"
                    : hasTone
                    ? `0 24px 60px rgba(0,0,0,0.42), 0 0 0 1px ${accent}44`
                    : "0 24px 54px rgba(0,0,0,0.36)",
                  padding: isBorderless ? "8px 14px" : "28px 28px 30px",
                  boxSizing: "border-box",
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: isBorderless ? "flex-start" : "space-between",
                  gap: isBorderless ? 14 : 0,
                  opacity: nodeP,
                  transform: `translateY(${(1 - nodeP) * 34}px) scale(${0.94 + nodeP * 0.06})`,
                }}
              >
                {/* Top step badge */}
                <div style={{ width: "100%", display: "flex", justifyContent: isBorderless ? "center" : "space-between", alignItems: "center" }}>
                  <span
                    style={{
                      fontFamily: displayFont,
                      fontWeight: 800,
                      fontSize: CARD_TYPE.chip,
                      letterSpacing: "0.1em",
                      textTransform: "uppercase",
                      color: hasTone ? accent : palette.muted,
                      padding: "6px 14px",
                      borderRadius: 999,
                      background: hasTone ? `${accent}22` : "rgba(255,255,255,0.06)",
                    }}
                  >
                    {node.badge ?? `0${i + 1}`}
                  </span>
                </div>

                {/* Bespoke Flux illustration / cutout OR crisp symbolic emblem */}
                <div
                  data-visual-box={`${boxW}x${boxH}`}
                  style={{
                    width: boxW,
                    height: boxH,
                    flexShrink: 0,
                    margin: isBorderless ? "6px 0" : "16px 0",
                    borderRadius: isBorderless
                      ? nodeShape === "arch"
                        ? `${Math.round(boxW / 2)}px ${Math.round(boxW / 2)}px 14px 14px`
                        : nodeShape === "tornPaper"
                          ? 4
                          : nodeShape === "filmStrip"
                            ? 6
                            : nodeShape === "hex"
                              ? 0
                              : "50%"
                      : 18,
                    clipPath:
                      isBorderless && nodeShape === "hex"
                        ? "polygon(50% 0%, 96% 25%, 96% 75%, 50% 100%, 4% 75%, 4% 25%)"
                        : undefined,
                    overflow: "hidden",
                    background: node.image ? "rgba(0,0,0,0.22)" : `${accent}14`,
                    border: isBorderless
                      ? nodeShape === "filmStrip"
                        ? `4px solid ${palette.ink}`
                        : `3px solid ${hasTone ? accent : palette.surfaceBorder}`
                      : `1.5px solid ${hasTone ? `${accent}44` : "rgba(255,255,255,0.08)"}`,
                    boxShadow: isBorderless
                      ? nodeShape === "tornPaper"
                        ? `10px 10px 0 ${accent}`
                        : "0 22px 48px rgba(0,0,0,0.28)"
                      : "none",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  {node.image ? (
                    <Img
                      src={staticFile(node.image)}
                      style={{
                        width: "100%",
                        height: "100%",
                        objectFit: node.imageFit ?? "cover",
                      }}
                    />
                  ) : (node.customSvg || node.icon) ? (
                    <InlineVisualSlot customSvg={node.customSvg} icon={node.icon} accent={accent} ink={palette.ink} size={slotSize} />
                  ) : (
                    <div
                      style={{
                        fontFamily: displayFont,
                        fontWeight: 900,
                        fontSize: Math.round(boxH * 0.42),
                        color: accent,
                        letterSpacing: "-0.02em",
                      }}
                    >
                      {node.glyph ?? String(i + 1)}
                    </div>
                  )}
                </div>

                {/* Teaching label & crisp sublabel */}
                <div style={{ textAlign: "center", width: "100%" }}>
                  <div
                    style={{
                      fontFamily: displayFont,
                      fontWeight: 800,
                      fontSize: labelFont,
                      lineHeight: 1.15,
                      color: hasTone ? accent : palette.ink,
                    }}
                  >
                    {node.label}
                  </div>
                  {node.sublabel && (
                    <div
                      style={{
                        fontFamily: bodyFont,
                        fontWeight: 500,
                        fontSize: subFont,
                        lineHeight: 1.32,
                        color: palette.muted,
                        marginTop: 8,
                      }}
                    >
                      {node.sublabel}
                    </div>
                  )}
                </div>
              </div>

              {/* Animated connector arrow / VS symbol */}
              {i < n - 1 && (
                <div
                  style={{
                    width: arrowWidth,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    opacity: arrowP,
                    transform: `translateX(${(1 - arrowP) * -14}px)`,
                  }}
                >
                  {operator === "versus" ? (
                    <div
                      style={{
                        fontFamily: displayFont,
                        fontWeight: 900,
                        fontSize: arrowWidth >= 100 ? 44 : 28,
                        color: palette.danger,
                        background: `${palette.danger}20`,
                        border: `3px solid ${palette.danger}`,
                        borderRadius: "50%",
                        width: Math.min(96, arrowWidth - 8),
                        height: Math.min(96, arrowWidth - 8),
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      VS
                    </div>
                  ) : (
                    <svg width={arrowWidth} height={64} viewBox={`0 0 ${arrowWidth} 64`}>
                      <line
                        x1={8}
                        y1={32}
                        x2={arrowWidth - 22}
                        y2={32}
                        stroke={palette.accent}
                        strokeWidth={6}
                        strokeLinecap="round"
                        strokeDasharray={arrowWidth}
                        strokeDashoffset={(1 - arrowP) * arrowWidth}
                      />
                      <polygon
                        points={`${arrowWidth - 26},18 ${arrowWidth - 4},32 ${arrowWidth - 26},46`}
                        fill={palette.accent}
                        opacity={arrowP > 0.65 ? 1 : 0}
                      />
                    </svg>
                  )}
                </div>
              )}
            </React.Fragment>
          );
        })}
      </div>

      {/* Bottom synthesis callout */}
      {spec.footnote && (
        <div
          style={{
            marginTop: 32,
            padding: "14px 32px",
            borderRadius: 14,
            background: `${palette.accent}1E`,
            border: `2px solid ${palette.accent}77`,
            fontFamily: bodyFont,
            fontWeight: 700,
            fontSize: CARD_TYPE.body,
            color: palette.ink,
            opacity: interpolate(frame, [20, 34], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }),
          }}
        >
          {spec.footnote}
        </div>
      )}
    </div>
  );
};
