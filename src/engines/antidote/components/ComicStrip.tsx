import React from "react";
import { Easing, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import type { ComicStripSpec } from "../schema";
import { isLightPalette, resolveArtFonts, resolveArtPalette, toneColor, useArtDirection, type StageMoodName } from "./artDirection";
import { InlineVisualSlot } from "./InlineVisualSlot";
import { GrammarStage } from "./layoutGrammar";
import { fs } from "../legibility";

const PanelGlyph: React.FC<{ kind: string; color: string; muted: string }> = ({ kind, color, muted }) => {
  if (kind === "focusBeam") {
    return (
      <svg width={180} height={96} viewBox="0 0 180 96">
        <line x1={18} y1={48} x2={156} y2={48} stroke={color} strokeWidth={8} strokeLinecap="round" />
        <polygon points="146,34 170,48 146,62" fill={color} />
      </svg>
    );
  }
  if (kind === "floodArrows") {
    return (
      <svg width={180} height={96} viewBox="0 0 180 96">
        {[18, 38, 58, 78].map((y, i) => (
          <line key={i} x1={20} y1={48} x2={152} y2={y} stroke={i === 1 ? color : muted} strokeWidth={4.5} strokeLinecap="round" />
        ))}
      </svg>
    );
  }
  if (kind === "thinSpread") {
    return (
      <svg width={180} height={96} viewBox="0 0 180 96">
        {[14, 34, 54, 74].map((y, i) => (
          <rect key={i} x={20} y={y} width={140} height={10} rx={4} fill={color} opacity={0.35 + i * 0.12} />
        ))}
      </svg>
    );
  }
  return (
    <svg width={180} height={96} viewBox="0 0 180 96">
      <rect x={68} y={28} width={44} height={44} rx={6} fill={color} />
      <line x1={24} y1={20} x2={156} y2={76} stroke={muted} strokeWidth={5} strokeLinecap="round" />
      <line x1={156} y1={20} x2={24} y2={76} stroke={muted} strokeWidth={5} strokeLinecap="round" />
    </svg>
  );
};

/**
 * ComicStrip — Multi-Panel Sequential Storyboard Grid (2–4 panels).
 *
 * Breaks single-center pHash geometry by laying out sequential phases/events
 * in progressive graphic-novel panels synced to narration words.
 */
export const ComicStrip: React.FC<{ spec: ComicStripSpec; localFrame?: number; stageMood?: StageMoodName }> = ({ spec, localFrame, stageMood }) => {
  const ctxFrame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const frame = Math.max(0, localFrame ?? ctxFrame);
  const ad = useArtDirection();
  const palette = resolveArtPalette(ad, stageMood);
  const light = isLightPalette(palette);
  const fonts = resolveArtFonts(ad);

  const headP = interpolate(frame, [0, 14], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.out(Easing.poly(4)),
  });

  const panels = spec.panels.slice(0, 4);
  // 2026-12-05 phone: never more columns than panels (2 panels in a 3-col triptych left a third of the frame empty)
  const cols = `repeat(${Math.max(1, Math.min(panels.length, spec.layout === "triptych" ? 3 : panels.length === 3 ? 3 : 2))}, 1fr)`;

  // MELIES 3B "fragments": 3-4 angled full-height shards in CAUSE ORDER (cause -> pivot -> effect), each cut in on its cue, chevrons between
  // them and the verb stamped on the pivot shard. clip-path polygons + opacity only (no blur). A shard is a Flux still OR a customSvg / icon /
  // glyph, so it works for minorHarm books (no photo of the harm - the shard shows the object / the consequence as an icon).
  if (spec.layout === "fragments" && panels.length >= 2) {
    const n = Math.min(4, panels.length), slant = 7, rtl = spec.direction === "rtl";
    const order = panels.slice(0, n).map((pn, i) => ({ pn, i }));
    if (rtl) order.reverse();
    const pivotIdx = Math.min(n - 1, Math.max(0, Math.floor((n - 1) / 2) + (n === 4 ? 0 : 0)));
    return (
      <GrammarStage title={spec.title} subtitle={spec.subtitle} stageMood={stageMood} localFrame={frame}>
        <div data-comic-fragments={n} style={{ position: "relative", width: "100%", height: "100%", overflow: "hidden", paddingBottom: 40, boxSizing: "border-box" }}>
          {order.map(({ pn, i }, pos) => {
            const dt = frame - (pn.at ?? i * 16);
            if (dt < 0) return <div key={i} />;
            const pop = spring({ frame: dt, fps, config: { damping: 17, stiffness: 140 } });
            const col = toneColor(pn.tone ?? "accent", palette);
            const w = 100 / n, x0 = pos * w, x1 = (pos + 1) * w;
            const tl = pos === 0 ? 0 : x0 + slant / 2, bl = pos === 0 ? 0 : x0 - slant / 2;
            const tr = pos === n - 1 ? 100 : x1 + slant / 2, br = pos === n - 1 ? 100 : x1 - slant / 2;
            const clip = `polygon(${tl.toFixed(2)}% 0%, ${tr.toFixed(2)}% 0%, ${br.toFixed(2)}% 100%, ${bl.toFixed(2)}% 100%)`;
            const cxm = (x0 + x1) / 2, isPivot = pos === pivotIdx;
            const struck = pn.strikeAt != null && frame >= pn.strikeAt;
            return (
              <div key={i} data-shard={pos} style={{ position: "absolute", inset: 0, clipPath: clip, opacity: Math.min(1, pop * 1.5) * (struck ? 0.65 : 1), transform: `translateX(${((1 - pop) * (rtl ? -1 : 1) * -40).toFixed(1)}px)`, background: palette.surface }}>
                {pn.image ? (
                  <Img src={staticFile(pn.image)} style={{ position: "absolute", left: `${x0 - slant}%`, width: `${w + 2 * slant}%`, top: 0, height: "100%", objectFit: "cover" }} />
                ) : (
                  <div style={{ position: "absolute", left: `${x0}%`, width: `${w}%`, top: 0, height: "62%", display: "flex", alignItems: "center", justifyContent: "center", background: `${col}14` }}>
                    {(pn.customSvg || pn.icon) ? <InlineVisualSlot customSvg={pn.customSvg} icon={pn.icon} accent={col} ink={palette.ink} size={Math.round(Math.min(300, 1840 / n - 80))} /> : <PanelGlyph kind={pn.visual ?? "focusBeam"} color={col} muted={palette.muted} />}
                  </div>
                )}
                <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: "46%", background: pn.image ? "linear-gradient(180deg, rgba(8,10,15,0) 0%, rgba(8,10,15,0.82) 100%)" : "transparent" }} />
                <div style={{ position: "absolute", left: `${x0 + slant}%`, width: `${w - 2 * slant}%`, bottom: 36, textAlign: "center" }}>
                  {pn.step && <div style={{ display: "inline-block", fontFamily: fonts.display, fontWeight: 800, fontSize: fs(16), letterSpacing: "0.1em", color: col, background: palette.surface, padding: "3px 12px", borderRadius: 4, marginBottom: 8 }}>{pn.step}</div>}
                  <div style={{ fontFamily: fonts.display, fontWeight: 900, fontSize: fs(n >= 4 ? 26 : 30), color: pn.image ? "#FFFFFF" : palette.ink, textShadow: pn.image ? "0 3px 14px rgba(0,0,0,0.7)" : "none", lineHeight: 1.15, textDecoration: struck ? "line-through" : "none" }}>{pn.title}</div>
                </div>
                {isPivot && spec.verbStamp && frame >= (pn.at ?? i * 16) + 6 ? (
                  <div data-verb-stamp="on" style={{ position: "absolute", left: `${cxm}%`, top: "30%", transform: `translate(-50%, -50%) rotate(-6deg) scale(${(0.7 + pop * 0.3).toFixed(3)})`, padding: "8px 22px", border: `4px solid ${col}`, borderRadius: 8, background: palette.surface, fontFamily: fonts.display, fontWeight: 900, fontSize: fs(34), letterSpacing: "0.06em", color: col, textTransform: "uppercase", whiteSpace: "nowrap" }}>{spec.verbStamp}</div>
                ) : null}
              </div>
            );
          })}
          {/* direction chevrons on the seams: the causal arrow (drawn after both neighbours exist) */}
          <svg width={1920} height={1080} viewBox="0 0 1920 1080" preserveAspectRatio="none" style={{ position: "absolute", inset: 0, pointerEvents: "none" }}>
            {order.slice(1).map(({ pn, i }, k) => {
              const pos = k + 1, dt = frame - (pn.at ?? i * 16);
              if (dt < 0) return null;
              const sx = (pos / n) * 1920, sy = 420, d = rtl ? -1 : 1, o = Math.min(1, dt / 8);
              return <polyline key={`ch-${pos}`} points={`${sx - 14 * d},${sy - 24} ${sx + 14 * d},${sy} ${sx - 14 * d},${sy + 24}`} fill="none" stroke={palette.ink} strokeWidth={7} strokeLinecap="round" strokeLinejoin="round" opacity={o} />;
            })}
          </svg>
        </div>
      </GrammarStage>
    );
  }

  return (
    <GrammarStage title={spec.title} subtitle={spec.subtitle} stageMood={stageMood} localFrame={frame}>
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", gap: 14, paddingBottom: 40, boxSizing: "border-box" }}>

      <div
        style={{
          flex: 1,
          display: "grid",
          gridTemplateColumns: cols,
          gap: 16,
          minHeight: 0,
        }}
      >
        {panels.map((pn, i) => {
          const dt = frame - (pn.at ?? i * 16);
          if (dt < 0) return <div key={i} />;
          const pop = spring({ frame: dt, fps, config: { damping: 15, stiffness: 150 } });
          const col = toneColor(pn.tone ?? "accent", palette);
          const struck = pn.strikeAt != null && frame >= pn.strikeAt;
          return (
            <div
              key={i}
              style={{
                borderRadius: 10,
                background: palette.surface,
                border: `2.5px solid ${col}`,
                borderTop: `8px solid ${col}`,
                padding: "14px 20px",
                boxSizing: "border-box",
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between",
                opacity: Math.min(1, pop * 1.4) * (struck ? 0.65 : 1),
                transform: `translateY(${(1 - pop) * 24}px)`,
                boxShadow: light ? "0 12px 28px rgba(24,24,27,0.08)" : "0 16px 36px rgba(0,0,0,0.42)",
                overflow: "hidden",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                {pn.step && (
                  <span
                    style={{
                      fontFamily: fonts.display,
                      fontWeight: 800,
                      fontSize: fs(16),
                      letterSpacing: "0.1em",
                      color: col,
                      background: `${col}1A`,
                      padding: "4px 12px",
                      borderRadius: 4,
                    }}
                  >
                    {pn.step}
                  </span>
                )}
              </div>

              <div style={{ flex: 1, minHeight: 0, overflow: "hidden", display: "flex", alignItems: "center", justifyContent: "center", margin: "10px 0" }}>
                {pn.image ? (
                  <Img src={staticFile(pn.image)} style={{ width: "100%", height: "100%", objectFit: "cover", borderRadius: 6 }} />
                ) : (pn.customSvg || pn.icon) ? (
                  <InlineVisualSlot customSvg={pn.customSvg} icon={pn.icon} accent={col} ink={palette.ink} size={220} />
                ) : (
                  <PanelGlyph kind={pn.visual ?? "focusBeam"} color={col} muted={palette.muted} />
                )}
              </div>

              <div>
                <div
                  style={{
                    fontFamily: fonts.display,
                    fontWeight: 800,
                    fontSize: fs(28),
                    color: palette.ink,
                    textDecoration: struck ? "line-through" : "none",
                    lineHeight: 1.15,
                  }}
                >
                  {pn.title}
                </div>
                {pn.caption && (
                  <div style={{ fontFamily: fonts.body, fontWeight: 500, fontSize: fs(20), color: palette.muted, marginTop: 6, lineHeight: 1.3 }}>
                    {pn.caption}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
      </div>
    </GrammarStage>
  );
};
