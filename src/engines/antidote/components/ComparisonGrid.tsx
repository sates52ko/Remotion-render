import React from "react";
import { Easing, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import type { ComparisonGridSpec } from "../schema";
import { resolveArtFonts, resolveArtPalette, toneColor, useArtDirection, type StageMoodName } from "./artDirection";
import { CARD_TYPE, fullFrameSafeBand, InlineVisualSlot } from "./InlineVisualSlot";
import { FitText } from "./textFit";
import { fs } from "../legibility";
import { SAFE_READ_BOTTOM_Y } from "./layoutGrammar";

const focalPos = (fy?: number) => (fy != null ? { objectPosition: `50% ${(Math.max(0, Math.min(1, fy)) * 100).toFixed(1)}%` } : {});

/** rough line count of a heading/bullet at a size in a width (condensed display ≈ 0.5 em per char) */
const lineCount = (text: string | undefined, size: number, width: number, em = 0.52) =>
  text ? Math.max(1, Math.ceil((text.length * size * em) / Math.max(1, width))) : 0;

/**
 * ComparisonGrid — Side-by-side framed mental-model contrast cards
 * (e.g. Anchoring $10,000 vs $3,000; Local Coffee Shop vs Starbucks; System 1 vs System 2).
 * Pairs bespoke Flux editorial illustrations with concise scannable takeaways.
 */
export const ComparisonGrid: React.FC<{ spec: ComparisonGridSpec; localFrame?: number; stageMood?: StageMoodName }> = ({ spec, localFrame, stageMood }) => {
  const ctxFrame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const frame = Math.max(0, localFrame ?? ctxFrame);
  const ad = useArtDirection();
  const palette = resolveArtPalette(ad, stageMood);
  const fonts = resolveArtFonts(ad);
  const displayFont = fonts.display;
  const bodyFont = fonts.body;

  const cols = (spec.columns ?? []).slice(0, 3);
  const n = cols.length;
  const layout = spec.layout ?? "cards";
  // P4 card legibility: every readable box stays in [safeReadTop, SAFE_READ_BOTTOM_Y] (cinemaWide band / v1 crop)
  const band = fullFrameSafeBand(ad);
  const bottomPad = 1080 - band.bottom;
  const titleP = interpolate(frame, [0, 12], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.out(Easing.poly(4)),
  });

  if (layout === "fullBleedSplit" && cols.length >= 2) {
    const left = cols[0];
    const right = cols[1];
    const wipeP = interpolate(frame, [10, 26], [0, 1], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
      easing: Easing.out(Easing.poly(4)),
    });
    const kbLeft = interpolate(frame, [0, 420], [1.02, 1.07], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
    const kbRight = interpolate(frame, [10, 420], [1.03, 1.08], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });

    const titleH = spec.title ? 96 : 24;
    const halfTop = band.top + titleH;
    const halfAvail = band.bottom - halfTop;
    const halfInnerW = 960 - 128;
    // the picture panel takes the height the text leaves (≥ 35–45 % of the half's readable area); both halves share
    // the smaller one so the two pictures read as a matched pair
    const halfTextH = (col: typeof left) =>
      (col.tag ? 44 + 14 : 0) +
      lineCount(col.heading, 60, halfInnerW) * 65 + 14 +
      (col.bullets ?? []).slice(0, 3).reduce((h, b) => h + lineCount(b, CARD_TYPE.body, halfInnerW, 0.5) * 39 + 14, 0) +
      (col.highlight ? 70 : 0);
    const panelH = Math.round(Math.max(160, Math.min(400, halfAvail - Math.max(halfTextH(left), halfTextH(right)) - 14)));
    const slot = panelH - 24;
    const renderHalf = (col: typeof left, align: "left" | "right", kb: number) => {
      const accent = toneColor(col.tone, palette);
      const hasTone = col.tone && col.tone !== "neutral";
      const hasImg = Boolean(col.image);
      const colAccent = hasTone ? accent : palette.accent;
      const bullets = (col.bullets ?? []).slice(0, hasImg ? 2 : 3);
      return (
        <div style={{ position: "relative", width: "100%", height: "100%", overflow: "hidden", background: hasImg ? palette.bg : (align === "left" ? palette.bg : palette.bgAlt) }}>
          {hasImg ? (
            <>
              <Img
                src={staticFile(col.image!)}
                style={{
                  width: "100%",
                  height: "100%",
                  objectFit: "cover",
                  ...focalPos(col.focalY),
                  transform: `scale(${kb})`,
                  transformOrigin: "center",
                }}
              />
              <div
                style={{
                  position: "absolute",
                  inset: 0,
                  background:
                    "linear-gradient(180deg, rgba(8,10,15,0.68) 0%, rgba(8,10,15,0.12) 38%, rgba(8,10,15,0.18) 58%, rgba(8,10,15,0.90) 100%)",
                }}
              />
            </>
          ) : (
            <div style={{ position: "absolute", top: 0, left: 0, right: 0, height: 6, background: colAccent }} />
          )}
          <div
            style={{
              position: "absolute",
              left: 64,
              right: 64,
              ...(hasImg ? { bottom: bottomPad } : { top: halfTop, bottom: bottomPad, justifyContent: "center" }),
              textAlign: align,
              display: "flex",
              flexDirection: "column",
              alignItems: align === "left" ? "flex-start" : "flex-end",
              gap: 14,
            }}
          >
            {!hasImg && (col.customSvg || col.icon) && (
              <div
                data-visual-box={`${halfInnerW}x${panelH}`}
                style={{
                  width: "100%",
                  height: panelH,
                  borderRadius: 18,
                  background: `${colAccent}14`,
                  border: `1.5px solid ${colAccent}55`,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0,
                }}
              >
                <InlineVisualSlot customSvg={col.customSvg} icon={col.icon} accent={colAccent} ink={palette.ink} size={slot} />
              </div>
            )}
            {col.tag && (
              <span
                style={{
                  fontFamily: displayFont,
                  fontWeight: 900,
                  fontSize: CARD_TYPE.chip,
                  letterSpacing: "0.12em",
                  textTransform: "uppercase",
                  padding: "7px 18px",
                  borderRadius: 6,
                  background: colAccent,
                  color: "#FFFFFF",
                }}
              >
                {col.tag}
              </span>
            )}
            <div
              style={{
                fontFamily: displayFont,
                fontWeight: 900,
                fontSize: hasImg ? 56 : 60,
                lineHeight: 1.08,
                color: hasImg ? "#F8F5EE" : palette.ink,
                textShadow: hasImg ? "0 4px 18px rgba(0,0,0,0.72)" : "none",
              }}
            >
              {col.heading}
            </div>
            {bullets.map((b, bi) => (
              <div
                key={bi}
                style={{
                  fontFamily: bodyFont,
                  fontWeight: 600,
                  fontSize: CARD_TYPE.body,
                  lineHeight: 1.28,
                  color: hasImg ? "rgba(248,245,238,0.88)" : palette.muted,
                  textShadow: hasImg ? "0 2px 10px rgba(0,0,0,0.8)" : "none",
                }}
              >
                {hasImg ? b : `• ${b}`}
              </div>
            ))}
            {!hasImg && col.highlight && (
              <div
                style={{
                  marginTop: 4,
                  padding: "10px 20px",
                  borderRadius: 10,
                  background: `${colAccent}18`,
                  border: `2px solid ${colAccent}`,
                  fontFamily: displayFont,
                  fontWeight: 800,
                  fontSize: fs(28),
                  color: colAccent,
                }}
              >
                {col.highlight}
              </div>
            )}
          </div>
        </div>
      );
    };

    return (
      <div style={{ position: "absolute", inset: 0, overflow: "hidden" }}>
        <div style={{ position: "absolute", left: 0, top: 0, width: "50%", height: "100%" }}>
          {renderHalf(left, "left", kbLeft)}
        </div>
        <div
          style={{
            position: "absolute",
            left: "50%",
            top: 0,
            width: "50%",
            height: "100%",
            clipPath: `inset(0 ${(1 - wipeP) * 100}% 0 0)`,
          }}
        >
          {renderHalf(right, "right", kbRight)}
        </div>
        <div
          style={{
            position: "absolute",
            left: "50%",
            top: 0,
            bottom: 0,
            width: 4,
            marginLeft: -2,
            background: palette.accent,
            boxShadow: `0 0 22px ${palette.accent}`,
            transform: `scaleY(${wipeP})`,
            transformOrigin: "top center",
          }}
        />
        {/* MELIES 3B MATCH SPLIT: both halves are positioned by their focalY so ONE line (horizon / axis / eyeline) crosses the seam level;
            a seam arrow + verb pill sits ON that line. Geometry only, no blur. */}
        {spec.matchLine && wipeP > 0.6 && (() => {
          const ml = spec.matchLine!, sy = Math.min(SAFE_READ_BOTTOM_Y - 24, (ml.y ?? 0.52) * 1080), col = palette.accent, tw = ml.label ? Math.max(120, ml.label.length * 14 + 44) : 0;
          return (
            <svg data-match-split={ml.style ?? "horizon"} width={1920} height={1080} viewBox="0 0 1920 1080" style={{ position: "absolute", inset: 0, pointerEvents: "none" }}>
              {ml.style !== "vector" && <line x1={0} y1={sy} x2={1920} y2={sy} stroke={col} strokeWidth={3} strokeDasharray={ml.style === "eyeline" ? "4 12" : undefined} opacity={0.55} />}
              <polygon points={`${960 - 22},${sy - 16} ${960 + 14},${sy} ${960 - 22},${sy + 16}`} fill={col} />
              {ml.label ? (
                <g>
                  <rect x={960 - tw / 2} y={sy + 26} width={tw} height={42} rx={21} fill={palette.surface} stroke={col} strokeWidth={2.5} />
                  <text x={960} y={sy + 55} textAnchor="middle" fontFamily={bodyFont} fontWeight={800} fontSize={fs(22)} fill={palette.ink}>{ml.label}</text>
                </g>
              ) : null}
            </svg>
          );
        })()}
        {spec.title && (
          <div
            style={{
              position: "absolute",
              top: band.top,
              left: "50%",
              transform: `translateX(-50%) translateY(${(1 - titleP) * -16}px)`,
              opacity: titleP,
              padding: "6px 32px",
              borderRadius: 999,
              background: "rgba(8,10,15,0.78)",
              border: `1px solid ${palette.surfaceBorder}`,
              whiteSpace: "nowrap",
              textShadow: "0 2px 12px rgba(0,0,0,0.7)",
            }}
          >
            <FitText text={spec.title} maxWidth={1640} maxLines={1} baseSize={CARD_TYPE.heading} minSize={34} fontFamily={displayFont} fontWeight={900} lineHeight={1.2} color={palette.accent} />
          </div>
        )}
      </div>
    );
  }

  // cards / borderless: the picture slot takes the height the text leaves, the same for every column
  const isBorderless = layout === "borderless";
  const padTop = band.top + 8;
  const headerH = (spec.title ? 62 : 0) + (spec.subtitle ? 42 : 0) + (spec.title || spec.subtitle ? 28 : 0);
  const gridW = 1680;
  const colW = (gridW - 36 * Math.max(0, n - 1)) / Math.max(1, n);
  const colInnerW = colW - (isBorderless ? 72 : 70);
  const colChromeH = isBorderless ? 24 : 68;
  const bulletFont = n <= 2 ? CARD_TYPE.body : CARD_TYPE.bodyMin;
  const colAvail = band.bottom - padTop - headerH - colChromeH;
  const colTextH = Math.max(
    0,
    ...cols.map((col) => {
      const bl = (col.bullets ?? []).slice(0, 5);
      return (
        lineCount(col.heading, CARD_TYPE.heading, colInnerW - (col.tag ? 160 : 0)) * 52 + 18 +
        (bl.length ? 24 + bl.reduce((h, b) => h + lineCount(b, bulletFont, colInnerW - 48, 0.5) * bulletFont * 1.32, 0) + 14 * (bl.length - 1) : 0) +
        (col.highlight ? 26 + 64 : 0)
      );
    }),
  );
  const visualH = Math.round(Math.max(170, Math.min(n <= 2 ? 400 : 340, colAvail - colTextH)));
  const slotSize = Math.round(Math.min(visualH - 28, colInnerW - 40));

  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        padding: `${padTop}px 96px ${bottomPad}px`,
        boxSizing: "border-box",
      }}
    >
      {(spec.title || spec.subtitle) && (
        <div
          style={{
            textAlign: "center",
            marginBottom: 28,
            opacity: titleP,
            transform: `translateY(${(1 - titleP) * 20}px)`,
          }}
        >
          {spec.title && (
            <div
              style={{
                fontFamily: displayFont,
                fontWeight: 900,
                fontSize: 58,
                lineHeight: 1.06,
                color: palette.accent,
                letterSpacing: "0.02em",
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

      <div
        style={{
          display: "grid",
          gridTemplateColumns: `repeat(${Math.max(1, n)}, minmax(0, 1fr))`,
          gap: 36,
          width: "100%",
          maxWidth: gridW,
          alignItems: "stretch",
        }}
      >
        {cols.map((col, i) => {
          const colP = spring({
            frame: Math.max(0, frame - (4 + i * 8)),
            fps,
            config: { damping: 16, stiffness: 135 },
          });
          const accent = toneColor(col.tone, palette);
          const hasTone = col.tone && col.tone !== "neutral";

          return (
            <div
              key={i}
              style={{
                background: isBorderless ? "transparent" : palette.surface,
                border: isBorderless ? "none" : `3px solid ${hasTone ? accent : palette.surfaceBorder}`,
                borderLeft: isBorderless && i > 0 ? `1px solid ${palette.surfaceBorder}` : undefined,
                borderRadius: isBorderless ? 0 : 28,
                padding: isBorderless ? "12px 36px" : "30px 32px 32px",
                boxShadow: isBorderless ? "none" : "0 24px 54px rgba(0,0,0,0.38)",
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between",
                opacity: colP,
                transform: `translateY(${(1 - colP) * 30}px)`,
              }}
            >
              <div>
                {/* Top tag + Heading */}
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                  <div
                    style={{
                      fontFamily: displayFont,
                      fontWeight: 800,
                      fontSize: CARD_TYPE.heading,
                      lineHeight: 1.12,
                      color: hasTone ? accent : palette.ink,
                    }}
                  >
                    {col.heading}
                  </div>
                  {col.tag && (
                    <span
                      style={{
                        fontFamily: displayFont,
                        fontWeight: 800,
                        fontSize: CARD_TYPE.chip,
                        letterSpacing: "0.08em",
                        textTransform: "uppercase",
                        padding: "7px 16px",
                        borderRadius: 10,
                        background: `${accent}24`,
                        color: accent,
                        whiteSpace: "nowrap",
                      }}
                    >
                      {col.tag}
                    </span>
                  )}
                </div>

                {/* Optional Flux visual OR book-own customSvg/icon drawing */}
                {col.image ? (
                  <div
                    data-visual-box={`${Math.round(colInnerW)}x${visualH}`}
                    style={{
                      width: "100%",
                      height: visualH,
                      marginTop: 18,
                      borderRadius: 18,
                      overflow: "hidden",
                      border: `1.5px solid ${palette.surfaceBorder}`,
                      background: "rgba(0,0,0,0.25)",
                    }}
                  >
                    <Img
                      src={staticFile(col.image)}
                      style={{ width: "100%", height: "100%", objectFit: "cover", ...focalPos(col.focalY) }}
                    />
                  </div>
                ) : (col.customSvg || col.icon) ? (
                  <div
                    data-visual-box={`${Math.round(colInnerW)}x${visualH}`}
                    style={{
                      width: "100%",
                      height: visualH,
                      marginTop: 18,
                      borderRadius: 16,
                      background: `${accent}12`,
                      border: `1.5px solid ${palette.surfaceBorder}`,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <InlineVisualSlot customSvg={col.customSvg} icon={col.icon} accent={accent} ink={palette.ink} size={slotSize} />
                  </div>
                ) : null}

                {/* Staggered bullet takeaways */}
                <div style={{ marginTop: 24, display: "flex", flexDirection: "column", gap: 14 }}>
                  {(col.bullets ?? []).slice(0, 5).map((b, bi) => {
                    const bp = interpolate(frame, [14 + i * 8 + bi * 5, 22 + i * 8 + bi * 5], [0, 1], {
                      extrapolateLeft: "clamp",
                      extrapolateRight: "clamp",
                      easing: Easing.out(Easing.cubic),
                    });
                    return (
                      <div
                        key={bi}
                        style={{
                          display: "flex",
                          alignItems: "flex-start",
                          gap: 14,
                          opacity: bp,
                          transform: `translateX(${(1 - bp) * 16}px)`,
                        }}
                      >
                        <span
                          style={{
                            width: 34,
                            height: 34,
                            minWidth: 34,
                            borderRadius: "50%",
                            marginTop: 4,
                            background: `${accent}28`,
                            border: `2px solid ${accent}`,
                            color: accent,
                            fontFamily: displayFont,
                            fontWeight: 900,
                            fontSize: fs(20),
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                          }}
                        >
                          {col.tone === "danger" ? "×" : col.tone === "positive" ? "✓" : "•"}
                        </span>
                        <span
                          style={{
                            fontFamily: bodyFont,
                            fontWeight: 600,
                            fontSize: bulletFont,
                            lineHeight: 1.32,
                            color: palette.ink,
                          }}
                        >
                          {b}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Bottom highlight bar */}
              {col.highlight && (
                <div
                  style={{
                    marginTop: 22,
                    padding: "14px 22px",
                    borderRadius: 14,
                    background: `${accent}22`,
                    borderLeft: `6px solid ${accent}`,
                    fontFamily: displayFont,
                    fontWeight: 800,
                    fontSize: n <= 2 ? CARD_TYPE.body : CARD_TYPE.bodyMin,
                    color: hasTone ? accent : palette.ink,
                  }}
                >
                  {col.highlight}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
