import React from "react";
import { AbsoluteFill, useCurrentFrame } from "remotion";
import type { Caption } from "./schema";
import { CAPTION_HIGHLIGHT, HEADLINE, RED } from "./palette";
import { skinOf, SKIN_FONT } from "../antidote/components/skin";
import { CAPTION_LINE_HEIGHT, CAPTION_MAX_LINES, fitSize, resolveRecipe, type CaptionRecipe, type RecipePalette } from "../shared/captionRecipe";
import { ensureDnaFonts } from "../shared/dnaFonts";

/**
 * THE BOOK'S SKIN (2026-11-20; Antidote has had it since 11-18): how the subtitles are SET - on screen for every second
 * of every film, and until now one design for every Vox film. Same band, same size, same words; a config without
 * meta.skin is drawn exactly as before (box + the engine's headline face).
 */
export function captionLook(skin?: { caption?: string; plate?: string; font?: string }) {
  const s = skinOf({ skin: skin || {} });
  const face = s.font === "poppins" ? HEADLINE : SKIN_FONT[s.font];
  if (!skin || s.caption === "box") return { face, def: !skin || s.font === "poppins", box: null as null | React.CSSProperties, spoken: "#FFFFFF", unspoken: "rgba(255, 255, 255, 0.42)", light: false };
  if (s.caption === "paper") return { face, def: false, box: { background: "#F4EFE6", borderRadius: 6, border: "2px solid #1A1412", boxShadow: "0 7px 0 rgba(26,20,18,0.85)" }, spoken: "#1A1412", unspoken: "rgba(26, 20, 18, 0.45)", light: true };
  if (s.caption === "bar") return { face, def: false, box: { background: "rgba(18, 20, 24, 0.92)", borderRadius: 0, border: "none", borderBottom: `8px solid ${RED}`, boxShadow: "none" }, spoken: "#FFFFFF", unspoken: "rgba(255, 255, 255, 0.42)", light: false };
  return { face, def: false, box: { background: "#121418", borderRadius: 0, border: "none", borderLeft: `14px solid ${RED}`, boxShadow: "0 10px 28px rgba(0,0,0,0.4)" }, spoken: "#FFFFFF", unspoken: "rgba(255, 255, 255, 0.42)", light: false };
}

export const CaptionLayer: React.FC<{ captions: Caption[]; highlightColor?: string; skin?: { caption?: string; plate?: string; font?: string } }> = ({
  captions,
  highlightColor,
  skin,
}) => {
  const frame = useCurrentFrame();
  const active = captions.find((c) => frame >= c.startFrame && frame < c.endFrame);
  if (!active) return null;

  const look = captionLook(skin);
  // on a paper card the luminous highlight is unreadable: the book's red marks the word that is being said
  const activeColor = look.light ? RED : highlightColor || CAPTION_HIGHLIGHT;

  return (
    <AbsoluteFill
      style={{
        justifyContent: "flex-end",
        alignItems: "center",
        paddingBottom: 58,
        zIndex: 55,
        pointerEvents: "none",
      }}
    >
      <div
        style={{
          maxWidth: 1480,
          textAlign: "center",
          background: "rgba(18, 20, 24, 0.90)",
          borderRadius: 16,
          padding: "16px 32px",
          display: "flex",
          flexWrap: "wrap",
          gap: "4px 14px",
          justifyContent: "center",
          border: "1px solid rgba(255, 255, 255, 0.12)",
          boxShadow: "0 12px 36px rgba(0, 0, 0, 0.45)",
          ...(look.box || {}),
        }}
      >
        {active.words.map((w, i) => {
          const spoken = frame >= w.s;
          const current = frame >= w.s && frame < w.e;
          return (
            <span
              key={i}
              style={{
                fontFamily: look.face,
                fontWeight: 800,
                fontSize: 40,
                letterSpacing: 0.5,
                color: current
                  ? activeColor
                  : spoken
                  ? look.spoken
                  : look.unspoken,
                textTransform: "uppercase",
                textShadow: look.light
                  ? "none"
                  : current
                  ? `0 0 16px ${activeColor}`
                  : spoken
                  ? "0 2px 4px rgba(0,0,0,0.3)"
                  : "none",
                transform: current ? "scale(1.04)" : "scale(1)",
                display: "inline-block",
              }}
            >
              {w.w}
            </span>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

/**
 * Melies 2A: the book's own six-axis caption recipe (shared/captionRecipe.ts + shared/dnaFonts.ts, the same hand the Antidote
 * engine draws). Present only when config.meta.captionRecipe is: bottom band (block top >= y 832), <= 3 lines, every colour
 * WCAG-adaptive on what it sits on, no backdrop-filter, no CSS transition. Absent: CaptionLayer / CinemaCaptions, unchanged.
 */
export type VoxRecipePalette = RecipePalette;
export const VoxRecipeCaptions: React.FC<{ captions: Caption[]; recipe: CaptionRecipe; pal: RecipePalette; fonts: { display: string; body: string }; light?: boolean }> = ({ captions, recipe, pal, fonts, light = false }) => {
  const frame = useCurrentFrame();
  ensureDnaFonts(fonts.display, fonts.body);
  const cap = captions.find((c) => frame >= c.startFrame && frame < c.endFrame);
  if (!cap) return null;
  const words = cap.words && cap.words.length ? cap.words : cap.text.split(/\s+/).map((w) => ({ w, s: -1, e: -1 }));
  const R = resolveRecipe(recipe, pal, fonts, light);
  const g = R.geometry;
  const size = fitSize(recipe, words.map((w) => w.w).join(" ").length);
  const justify = recipe.align === "center" ? "center" : "flex-start";
  const edge: React.CSSProperties = recipe.edge === "leftBar" ? { borderLeft: `6px solid ${R.edgeColor}`, paddingLeft: 20 }
    : recipe.edge === "topRule" ? { borderTop: `4px solid ${R.edgeColor}`, marginTop: 8 }
    : recipe.edge === "bottomRule" ? { borderBottom: `4px solid ${R.edgeColor}`, marginBottom: 8 }
    : {};
  const padLeft = recipe.align === "center" ? 0 : recipe.align === "lowerThird" ? 140 : 96;
  return (
    <div data-vox-caption="recipe" data-caption-recipe={`${recipe.face}.${recipe.size}.${recipe.block}.${recipe.align}.${recipe.mark}.${recipe.edge}`}
      style={{ position: "absolute", left: padLeft, right: recipe.align === "center" ? 0 : undefined, bottom: g.bottom, display: "flex", justifyContent: justify, pointerEvents: "none", zIndex: 55,
        ...(recipe.block === "gradient" ? { left: 0, right: 0, paddingLeft: padLeft, background: `linear-gradient(180deg, rgba(0,0,0,0) 0%, ${R.blockBg}D9 55%)` } : {}) }}>
      <div style={{ position: "relative", maxWidth: g.maxWidth, maxHeight: CAPTION_MAX_LINES * size * CAPTION_LINE_HEIGHT + g.padTop + g.padBottom + g.border, overflow: "hidden", display: "flex", flexWrap: "wrap", alignItems: "baseline", justifyContent: justify,
        gap: `0 ${Math.round(size * 0.28)}px`, fontFamily: R.font, fontSize: size, fontWeight: R.weight, fontStyle: R.italic ? "italic" : "normal", lineHeight: CAPTION_LINE_HEIGHT,
        letterSpacing: R.upper ? "0.04em" : undefined, textTransform: R.upper ? "uppercase" : undefined, color: R.text, textShadow: R.shadow, textAlign: recipe.align === "center" ? "center" : "left", ...R.box, ...edge }}>
        {words.map((w, i) => {
          const on = w.s >= 0 && frame >= w.s && frame <= w.e;
          return <span key={i} style={on ? R.markOn : R.markOff}>{w.w}</span>;
        })}
      </div>
    </div>
  );
};
