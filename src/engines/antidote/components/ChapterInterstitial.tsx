import React from "react";
import { AbsoluteFill, Easing, Img, interpolate, staticFile, useCurrentFrame } from "remotion";
import type { ChapterInterstitialSpec } from "../schema";
import { resolveArtFonts, resolveArtPalette, useArtDirection, type StageMoodName } from "./artDirection";
import { GrammarStage } from "./layoutGrammar";
import { fs } from "../legibility";

/**
 * ChapterInterstitial — Style-Pack-Native Part / Chapter Divider.
 *
 * Phase 6D: an IN-WORLD BRIDGE (default for a BookVisualDNA book, or whenever the spec names an image): the part's
 * name rides over the book's own picture for at most BRIDGE_MAX_FRAMES (1.8 s) and leaves; the picture (the next
 * place) stays and the film never cuts to a blank title card. `bridge: false` keeps the old full card.
 */
export const BRIDGE_MAX_FRAMES = 54;
export const ChapterInterstitial: React.FC<{ spec: ChapterInterstitialSpec; localFrame?: number; stageMood?: StageMoodName }> = ({ spec, localFrame, stageMood }) => {
  const ctxFrame = useCurrentFrame();
  const frame = Math.max(0, localFrame ?? ctxFrame);
  const ad = useArtDirection();
  const palette = resolveArtPalette(ad, stageMood);
  const fonts = resolveArtFonts(ad);

  const p = interpolate(frame, [0, 16], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.out(Easing.poly(4)),
  });

  const leftAligned = spec.variant === "broadsheetRule" || spec.variant === "verticalSpine";
  const img = (spec as { image?: string }).image;
  const dna = !!(ad as { dnaMedium?: string } | null)?.dnaMedium;
  if ((spec as { bridge?: boolean }).bridge !== false && (img || dna)) {
    const inP = interpolate(frame, [0, 8], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.out(Easing.poly(3)) });
    const outP = interpolate(frame, [BRIDGE_MAX_FRAMES - 12, BRIDGE_MAX_FRAMES], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
    const push = interpolate(frame, [0, 240], [1.04, 1.12], { extrapolateRight: "clamp", easing: Easing.bezier(0.33, 0, 0.67, 1) });
    return (
      <AbsoluteFill data-chapter-bridge style={{ pointerEvents: "none" }}>
        {img ? <Img src={staticFile(img)} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", transform: `scale(${push})` }} /> : null}
        {frame < BRIDGE_MAX_FRAMES ? (
          <div style={{ position: "absolute", left: 96, top: 120, maxWidth: 1100, opacity: inP * outP, transform: `translateX(${(1 - inP) * -24}px)`,
            background: `${palette.bg}E6`, borderLeft: `8px solid ${palette.accent}`, padding: "18px 30px 20px", boxShadow: "0 14px 30px rgba(0,0,0,0.3)" }}>
            {spec.kicker ? <div style={{ fontFamily: fonts.display, fontWeight: 800, fontSize: fs(20), letterSpacing: "0.16em", color: palette.accent, marginBottom: 8 }}>{spec.kicker}</div> : null}
            <div style={{ fontFamily: fonts.display, fontWeight: 800, fontSize: 56, lineHeight: 1.05, color: palette.ink }}>{spec.title}</div>
          </div>
        ) : null}
      </AbsoluteFill>
    );
  }

  return (
    <GrammarStage stageMood={stageMood} localFrame={frame}>
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          alignItems: leftAligned ? "flex-start" : "center",
          textAlign: leftAligned ? "left" : "center",
        }}
      >
      <div
        style={{
          borderLeft: leftAligned ? `8px solid ${palette.accent}` : undefined,
          paddingLeft: leftAligned ? 32 : 0,
          opacity: p,
          transform: `translateY(${(1 - p) * 24}px)`,
        }}
      >
        {spec.kicker && (
          <div style={{ fontFamily: fonts.display, fontWeight: 800, fontSize: fs(22), letterSpacing: "0.16em", color: palette.accent, marginBottom: 14 }}>
            {spec.kicker}
          </div>
        )}
        <div style={{ fontFamily: fonts.display, fontWeight: 800, fontSize: 78, lineHeight: 1.05, color: palette.ink }}>
          {spec.title}
        </div>
        {spec.subtitle && (
          <div style={{ fontFamily: fonts.body, fontWeight: 500, fontSize: fs(30), color: palette.muted, marginTop: 16 }}>
            {spec.subtitle}
          </div>
        )}
      </div>
      </div>
    </GrammarStage>
  );
};
