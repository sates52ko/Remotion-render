import React from "react";
import { Easing, Img, interpolate, staticFile, useCurrentFrame } from "remotion";
import type { BeforeAfterWipeSpec } from "../schema";
import { contrastInkOn, resolveArtFonts, resolveArtPalette, toneColor, useArtDirection, type StageMoodName } from "./artDirection";
import { CARD_TYPE, fullFrameSafeBand, InlineVisualSlot } from "./InlineVisualSlot";
import { SAFE_READ_BOTTOM_Y, StageGrammarOverlay } from "./layoutGrammar";
import { fs } from "../legibility";
import { RoughMarks } from "./RoughMarks";

/**
 * BeforeAfterWipe — Full-Bleed Animated Curtain Contrast Between Two Worlds.
 *
 * Starts 100% on `before`, then wipes `after` in cleanly at `wipeAt` (ending at
 * `endSplit` from the left edge). When `image` is absent, supports optional
 * `customSvg`/`icon` visual slots alongside animated RoughMarks strikethrough/underline.
 */
export const BeforeAfterWipe: React.FC<{ spec: BeforeAfterWipeSpec; localFrame?: number; stageMood?: StageMoodName }> = ({ spec, localFrame, stageMood }) => {
  const ctxFrame = useCurrentFrame();
  const frame = Math.max(0, localFrame ?? ctxFrame);
  const ad = useArtDirection();
  const palette = resolveArtPalette(ad, stageMood);
  const fonts = resolveArtFonts(ad);

  // P4 card legibility: the card sits in the readable band (cinemaWide top band / v1 mute-test crop)
  const band = fullFrameSafeBand(ad);
  const wipeAt = spec.wipeAt ?? 36;
  const endSplit = spec.endSplit ?? 0.5;
  const wp = interpolate(frame - wipeAt, [0, 26], [1, endSplit], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.out(Easing.poly(4)),
  });
  const markP = interpolate(frame - (wipeAt + 14), [0, 18], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  const diag = spec.direction === "diagonal";
  // Taper diagonal slant to 0 at full-before (wp=1) and full-after (wp=0) so no corner triangle peeks out pre-wipe.
  const slant = diag ? 6 * Math.min(1, (1 - wp) * 10, wp * 10) : 0;
  const pctTop = Math.min(100, wp * 100 + slant).toFixed(2);
  const pctBot = Math.max(0, wp * 100 - slant).toFixed(2);
  const clipAfter = `polygon(${pctTop}% 0%, 100% 0%, 100% 100%, ${pctBot}% 100%)`;

  const renderHalf = (side: BeforeAfterWipeSpec["before"], align: "left" | "right", isAfter: boolean) => {
    const col = toneColor(side.tone ?? "accent", palette);
    const hasImg = Boolean(side.image);
    const points = side.points ?? [];
    const panelH = points.length >= 3 ? 190 : points.length === 2 ? 230 : 270;
    return (
      <div style={{ position: "absolute", inset: 0, background: hasImg ? undefined : (align === "left" ? palette.bg : palette.bgAlt) }}>
        {hasImg ? (
          <>
            <Img src={staticFile(side.image!)} style={{ width: "100%", height: "100%", objectFit: "cover", ...(side.focalY != null ? { objectPosition: `50% ${(Math.max(0, Math.min(1, side.focalY)) * 100).toFixed(1)}%` } : {}) }} />
            <div
              style={{
                position: "absolute",
                inset: 0,
                background: "linear-gradient(180deg, rgba(16,18,22,0.58) 0%, rgba(16,18,22,0.18) 45%, rgba(16,18,22,0.72) 100%)",
              }}
            />
          </>
        ) : (
          <>
            <div style={{ position: "absolute", inset: 0, background: `radial-gradient(circle at ${isAfter ? "76%" : "24%"} 48%, ${col}24 0%, transparent 62%)` }} />
            <div style={{ position: "absolute", top: 0, left: 0, right: 0, height: 8, background: col }} />
          </>
        )}
        <div
          style={{
            position: "absolute",
            top: hasImg ? band.top + 8 : Math.round((band.top + band.bottom) / 2),
            transform: hasImg ? undefined : "translateY(-50%)",
            [align]: hasImg ? 64 : 110,
            width: hasImg ? 740 : 680,
            padding: hasImg ? 0 : "38px 42px",
            borderRadius: hasImg ? 0 : 18,
            background: hasImg ? "transparent" : `${palette.surface}EE`,
            border: hasImg ? "none" : `2.5px solid ${col}66`,
            boxShadow: hasImg ? "none" : "0 18px 44px rgba(0,0,0,0.28)",
            textAlign: align,
          }}
        >
          <div style={{ marginBottom: 16 }}>
            <span
              style={{
                display: "inline-block",
                fontFamily: fonts.display,
                fontWeight: 900,
                fontSize: CARD_TYPE.chip,
                letterSpacing: "0.14em",
                color: contrastInkOn(col),
                background: col,
                padding: "7px 18px",
                borderRadius: 6,
              }}
            >
              {side.label}
            </span>
          </div>
          {!hasImg && (side.customSvg || side.icon) && (
            <div
              data-visual-box={`596x${panelH}`}
              style={{
                height: panelH,
                marginBottom: 16,
                borderRadius: 14,
                background: `${col}14`,
                border: `1.5px solid ${col}55`,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <InlineVisualSlot customSvg={side.customSvg} icon={side.icon} accent={col} ink={palette.ink} size={panelH - 20} />
            </div>
          )}
          <div>
            <div style={{ position: "relative", display: "inline-block" }}>
              <div
                style={{
                  fontFamily: fonts.display,
                  fontWeight: 900,
                  fontSize: hasImg ? 52 : 56,
                  color: hasImg ? "#FFFFFF" : palette.ink,
                  lineHeight: 1.08,
                  textShadow: hasImg ? "0 4px 18px rgba(0,0,0,0.55)" : "none",
                }}
              >
                {side.headline}
              </div>
              {!hasImg && (
                isAfter ? (
                  <div style={{ marginTop: 4 }}>
                    <RoughMarks
                      kind="underline"
                      width={380}
                      height={16}
                      color={col}
                      progress={markP}
                      seed={side.headline}
                      style={{ width: "100%", display: "block" }}
                    />
                  </div>
                ) : (
                  <div style={{ position: "absolute", left: 0, right: 0, top: "50%", transform: "translateY(-50%)", pointerEvents: "none" }}>
                    <RoughMarks
                      kind="strike"
                      width={420}
                      height={18}
                      color={palette.danger}
                      progress={markP}
                      seed={side.headline}
                      style={{ width: "100%", display: "block" }}
                    />
                  </div>
                )
              )}
            </div>
          </div>
          {points.length > 0 && (
            <div style={{ marginTop: 18, display: "flex", flexDirection: "column", gap: 10 }}>
              {points.map((pt, pi) => (
                <div
                  key={pi}
                  style={{
                    fontFamily: fonts.body,
                    fontWeight: 600,
                    fontSize: hasImg ? CARD_TYPE.bodyMin : CARD_TYPE.body,
                    color: hasImg ? "#F4F4F5" : palette.ink,
                    padding: hasImg ? 0 : "10px 16px",
                    borderRadius: 10,
                    background: hasImg ? "transparent" : `${col}18`,
                    borderLeft: hasImg ? "none" : `4px solid ${col}`,
                    textShadow: hasImg ? "0 2px 10px rgba(0,0,0,0.65)" : "none",
                  }}
                >
                  {pt}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div style={{ position: "absolute", inset: 0, overflow: "hidden" }}>
      {renderHalf(spec.before, "left", false)}
      <div style={{ position: "absolute", inset: 0, clipPath: clipAfter }}>
        {renderHalf(spec.after, "right", true)}
      </div>
      {wp > 0.005 && wp < 0.995 && (
        <svg width={1920} height={1080} viewBox="0 0 1920 1080" style={{ position: "absolute", inset: 0, pointerEvents: "none" }}>
          <line
            x1={(Number(pctTop) / 100) * 1920}
            y1={0}
            x2={(Number(pctBot) / 100) * 1920}
            y2={1080}
            stroke={palette.accent}
            strokeWidth={6}
          />
        </svg>
      )}
      {/* MELIES 3B MATCH SPLIT: the two worlds share ONE line (a horizon / axis / eyeline) - each image is positioned by its focalY so the line
          lands on the seam height, and a seam arrow + verb pill sits ON the line. Pure geometry, no blur. */}
      {spec.matchLine && wp > 0.02 && wp < 0.98 && (() => {
        const ml = spec.matchLine!, sy = Math.min(SAFE_READ_BOTTOM_Y - 24, (ml.y ?? 0.52) * 1080), sx = (Number(pctTop) + Number(pctBot)) / 200 * 1920;
        const col = palette.accent, tw = ml.label ? Math.max(120, ml.label.length * 14 + 44) : 0;
        return (
          <svg data-match-split={ml.style ?? "horizon"} width={1920} height={1080} viewBox="0 0 1920 1080" style={{ position: "absolute", inset: 0, pointerEvents: "none" }}>
            {ml.style !== "vector" && <line x1={0} y1={sy} x2={1920} y2={sy} stroke={col} strokeWidth={3} strokeDasharray={ml.style === "eyeline" ? "4 12" : undefined} opacity={0.55} />}
            <polygon points={`${sx - 22},${sy - 16} ${sx + 14},${sy} ${sx - 22},${sy + 16}`} fill={col} />
            {ml.label ? (
              <g>
                <rect x={sx - tw / 2} y={sy + 26} width={tw} height={42} rx={21} fill={palette.surface} stroke={col} strokeWidth={2.5} />
                <text x={sx} y={sy + 55} textAnchor="middle" fontFamily={fonts.body} fontWeight={800} fontSize={fs(22)} fill={palette.ink}>{ml.label}</text>
              </g>
            ) : null}
          </svg>
        );
      })()}
      <StageGrammarOverlay stageMood={stageMood} />
    </div>
  );
};
