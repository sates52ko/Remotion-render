import React from "react";
import { Easing, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { isLightPalette, resolveArtFonts, resolveArtPalette, toneColor, useArtDirection, type StageMoodName } from "./artDirection";
import { CARD_TYPE, grammarSafeBand, InlineVisualSlot, type InlineCustomSvg } from "./InlineVisualSlot";
import { GrammarStage } from "./layoutGrammar";
import { RoughMarks } from "./RoughMarks";
import { FitText } from "./textFit";

export type EvidenceBoardSpec = {
  title?: string;
  subtitle?: string;
  caseBadge?: string;
  image?: string;
  icon?: string;
  customSvg?: InlineCustomSvg;
  subject: string;
  setup: string;
  finding: string;
  findingHighlight?: string;
  lessonHeadline: string;
  lessonDetail?: string;
  revealLessonAt?: number;
  tone?: "neutral" | "accent" | "danger" | "positive";
  at?: number;
};

/**
 * EvidenceBoard — Book Experiment / Case-File Breakdown.
 * Left: concrete book case/experiment + highlighted finding.
 * Right: the extracted principle/lesson revealed on cue.
 */
export const EvidenceBoard: React.FC<{
  spec: EvidenceBoardSpec;
  localFrame?: number;
  stageMood?: StageMoodName;
  chapterLabel?: string;
}> = ({ spec, localFrame, stageMood, chapterLabel }) => {
  const ctxFrame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const frame = Math.max(0, localFrame ?? ctxFrame);
  const ad = useArtDirection();
  const palette = resolveArtPalette(ad, stageMood);
  const light = isLightPalette(palette);
  const fonts = resolveArtFonts(ad);

  const col = toneColor(spec.tone ?? "accent", palette);
  // P4 card legibility: sized from the readable band; the picture takes the height the text leaves
  const band = grammarSafeBand(ad, !!(spec.title || spec.subtitle));
  const contentW = Math.round(Math.min(1560, band.width - 16));
  const cardsW = contentW - 28 * 2 - 64;
  const leftInner = Math.round((cardsW * 1.15) / 2.1 - 61);
  const rightInner = Math.round((cardsW * 0.95) / 2.1 - 62);
  const setupLines = Math.max(1, Math.ceil(((spec.setup ?? "").length * CARD_TYPE.bodyMin * 0.5) / Math.max(1, leftInner)));
  const leftTextH = 60 + 30 + 106 + 16 + setupLines * 40 + 16 + 24 + 36 + (spec.findingHighlight ? 34 : 0);
  const visualH = Math.round(Math.max(160, Math.min(300, band.height - leftTextH - 16)));
  const leftP = spring({ frame, fps, config: { damping: 16, stiffness: 150 } });
  const lessonAt = spec.revealLessonAt ?? 42;
  const rightP = frame >= lessonAt
    ? interpolate(frame - lessonAt, [0, 16], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.out(Easing.poly(4)) })
    : 0;

  return (
    <GrammarStage title={spec.title} subtitle={spec.subtitle} stageMood={stageMood} localFrame={frame} chapterLabel={chapterLabel}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 28, width: "100%", maxWidth: contentW, transform: `translateY(${band.dy}px)` }}>
        {/* Left: Case / Experiment Card */}
        <div
          style={{
            flex: 1.15,
            padding: "26px 28px",
            minWidth: 0,
            borderRadius: 16,
            background: palette.surface,
            border: `2.5px solid ${palette.surfaceBorder}`,
            borderTop: `7px solid ${col}`,
            opacity: leftP,
            transform: `translateX(${(1 - leftP) * -20}px)`,
            boxShadow: light ? "0 14px 32px rgba(0,0,0,0.08)" : "0 18px 40px rgba(0,0,0,0.45)",
          }}
        >
          <span style={{ fontFamily: fonts.display, fontWeight: 900, fontSize: CARD_TYPE.chip, letterSpacing: "0.14em", color: col }}>
            {spec.caseBadge ?? "CASE EVIDENCE"}
          </span>
          <FitText text={spec.subject} maxWidth={leftInner} maxLines={2} baseSize={CARD_TYPE.heading} minSize={32} fontFamily={fonts.display} fontWeight={900} color={palette.ink} style={{ marginTop: 6 }} />

          {spec.image ? (
            <div data-visual-box={`${leftInner}x${visualH}`} style={{ marginTop: 14, height: visualH, borderRadius: 10, overflow: "hidden", border: `2px solid ${palette.surfaceBorder}` }}>
              <Img src={staticFile(spec.image)} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
            </div>
          ) : (spec.customSvg || spec.icon) ? (
            <div data-visual-box={`${leftInner}x${visualH}`} style={{ marginTop: 14, height: visualH, borderRadius: 10, border: `2px solid ${palette.surfaceBorder}`, background: `${col}10`, display: "flex", alignItems: "center", justifyContent: "center" }}>
              <InlineVisualSlot customSvg={spec.customSvg} icon={spec.icon} accent={col} ink={palette.ink} size={visualH - 24} />
            </div>
          ) : null}

          <div style={{ fontFamily: fonts.body, fontSize: CARD_TYPE.bodyMin, fontWeight: 500, color: palette.muted, marginTop: 14, lineHeight: 1.4 }}>
            {spec.setup}
          </div>

          <div style={{ marginTop: 16, padding: "12px 16px", borderRadius: 10, background: `${col}18`, borderLeft: `5px solid ${col}` }}>
            <div style={{ fontFamily: fonts.display, fontWeight: 800, fontSize: CARD_TYPE.body, color: palette.ink }}>{spec.finding}</div>
            {spec.findingHighlight && (
              <div style={{ fontFamily: fonts.body, fontWeight: 700, fontSize: CARD_TYPE.secondary, color: col, marginTop: 4 }}>
                {spec.findingHighlight}
              </div>
            )}
          </div>
        </div>

        {/* Connector Arrow */}
        <svg width={64} height={64} viewBox="0 0 56 56" style={{ flexShrink: 0, opacity: rightP }}>
          <line x1={6} y1={28} x2={42} y2={28} stroke={palette.accent} strokeWidth={4} strokeLinecap="round" />
          <polygon points="38,18 52,28 38,38" fill={palette.accent} />
        </svg>

        {/* Right: Extracted Principle / Lesson */}
        <div
          style={{
            flex: 0.95,
            minWidth: 0,
            padding: "32px 28px",
            borderRadius: 16,
            background: `${palette.positive}16`,
            border: `3px solid ${palette.positive}`,
            opacity: rightP,
            transform: `translateX(${(1 - rightP) * 24}px)`,
            boxShadow: light ? "0 14px 32px rgba(0,0,0,0.08)" : "0 18px 40px rgba(0,0,0,0.45)",
          }}
        >
          <span style={{ fontFamily: fonts.display, fontWeight: 900, fontSize: CARD_TYPE.chip, letterSpacing: "0.14em", color: palette.positive }}>
            THE PRINCIPLE
          </span>
          <div style={{ marginTop: 10 }}>
            <FitText text={spec.lessonHeadline} maxWidth={rightInner} maxLines={3} baseSize={CARD_TYPE.heading} minSize={32} fontFamily={fonts.display} fontWeight={900} color={palette.ink} />
            <div style={{ marginTop: 6 }}>
              <RoughMarks kind="underline" width={300} height={14} color={palette.positive} progress={rightP} seed={spec.lessonHeadline} />
            </div>
          </div>
          {spec.lessonDetail && (
            <div style={{ fontFamily: fonts.body, fontSize: CARD_TYPE.bodyMin, fontWeight: 500, color: palette.muted, marginTop: 14, lineHeight: 1.4 }}>
              {spec.lessonDetail}
            </div>
          )}
        </div>
      </div>
    </GrammarStage>
  );
};
