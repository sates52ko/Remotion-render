import React from "react";
import { AbsoluteFill, Img, staticFile } from "remotion";
import { z } from "zod";
import { INK, HEADLINE, SERIF, resolvePaletteOr, Palette } from "./palette";
import { ensureDnaFonts } from "../shared/dnaFonts";
import { BG } from "./backgrounds";
import {
  thumbLayoutSchema,
  pickTextColor,
  thumbGround,
  isDark,
  emphasisIndex,
  CHANNEL_MONOGRAM,
  SPINE_HEIGHT,
  SPINE_FONT,
  CTR_WHITE,
  resolveGrammar,
  legibleAccent,
  thumbGrammarSchema,
  type ThumbGrammar,
} from "../thumbnail-shared";
import { GrammarHook, HookRule, Scrim, TreatedPhoto, hookBoxStyle, hookFontSize, alignFor, BookAnchor } from "../thumbnail-overlay";

export const thumbnailSchema = z.object({
  title: z.string(),
  author: z.string(),
  hook: z.string(),
  heroCut: z.string(),
  heroImg: z.string().optional(),
  slug: z.string().optional(),
  layout: thumbLayoutSchema.optional(),
  grammar: thumbGrammarSchema.optional(),
  /** Melies 1D: the BookVisualDNA palette (mapped by render-thumbnails.js) for a book whose book.json has no palette */
  palette: z.object({ paper: z.string(), ink: z.string(), red: z.string(), gold: z.string() }).partial().optional(),
  /** Melies 1D: the BookVisualDNA display face ("Bebas Neue"); absent = the channel headline stack */
  fontDisplay: z.string().optional(),
});
export type ThumbnailProps = z.infer<typeof thumbnailSchema>;

// ── SHARED SUB-COMPONENTS ───────────────────────────────────────────────────

const Grain: React.FC = () => (
  <AbsoluteFill
    style={{
      zIndex: 90,
      pointerEvents: "none",
      opacity: 0.07,
      backgroundImage: `radial-gradient(${INK} 0.5px, transparent 0.6px)`,
      backgroundSize: "3px 3px",
      mixBlendMode: "multiply",
    }}
  />
);

const Vignette: React.FC<{ intensity?: number }> = ({ intensity = 0.35 }) => (
  <AbsoluteFill
    style={{
      zIndex: 89,
      pointerEvents: "none",
      boxShadow: `inset 0 0 300px rgba(20,15,10,${intensity})`,
    }}
  />
);

/** Brand spine — bottom-left channel monogram. Small, consistent, recognizable. */
const Spine: React.FC<{ color: string; bg: string }> = ({ color, bg }) => (
  <div
    style={{
      position: "absolute",
      left: 24,
      bottom: 18,
      zIndex: 80,
      display: "flex",
      alignItems: "center",
      gap: 8,
    }}
  >
    <div
      style={{
        width: 4,
        height: SPINE_HEIGHT,
        background: color,
        borderRadius: 2,
      }}
    />
    <span
      style={{
        fontFamily: SPINE_FONT,
        fontSize: 16,
        fontWeight: 900,
        color,
        letterSpacing: 2,
        textTransform: "uppercase",
        opacity: 0.7,
      }}
    >
      {CHANNEL_MONOGRAM}
    </span>
  </div>
);

/** Cutout subject with ink stroke outline for pop + mask cleanup. */
const HeroCutout: React.FC<{
  src: string;
  height: number;
  strokeColor: string;
  style?: React.CSSProperties;
}> = ({ src, height, strokeColor, style }) => (
  <div style={{ position: "relative", ...style }}>
    {/* Shadow silhouette for the stroke effect */}
    <Img
      src={staticFile(src)}
      alt=""
      style={{
        position: "absolute",
        bottom: 0,
        left: "50%",
        transform: "translateX(-50%)",
        height,
        width: "auto",
        objectFit: "contain",
        filter: `
          drop-shadow(0 0 4px ${strokeColor})
          drop-shadow(0 0 4px ${strokeColor})
          drop-shadow(0 0 2px ${strokeColor})
          drop-shadow(0 18px 28px rgba(20,15,10,0.45))
        `,
      }}
    />
    {/* Clean image on top */}
    <Img
      src={staticFile(src)}
      alt=""
      style={{
        position: "relative",
        bottom: 0,
        left: "50%",
        transform: "translateX(-50%)",
        height,
        width: "auto",
        objectFit: "contain",
      }}
    />
  </div>
);

/** Hook text with smart single-word emphasis. */
const HookText: React.FC<{
  hook: string;
  fontSize: number;
  baseColor: string;
  accentColor: string;
  align?: "left" | "center";
  shadow?: boolean;
}> = ({ hook, fontSize, baseColor, accentColor, align = "left", shadow = false }) => {
  const words = hook.split(" ");
  const ei = emphasisIndex(hook);
  return (
    <div
      style={{
        fontFamily: HEADLINE,
        fontWeight: 900,
        fontSize,
        lineHeight: 0.92,
        color: baseColor,
        textTransform: "uppercase",
        textAlign: align,
        textShadow: shadow
          ? "0 4px 24px rgba(0,0,0,0.95), 0 2px 6px rgba(0,0,0,0.95), 2px 2px 0 rgba(0,0,0,0.9)"
          : "none",
      }}
    >
      {words.map((w, i) => (
        <span
          key={i}
          style={{
            color: i === ei ? accentColor : baseColor,
            marginRight: 14,
            display: "inline-block",
          }}
        >
          {w}
        </span>
      ))}
    </div>
  );
};

// ── LAYOUT RENDERERS ────────────────────────────────────────────────────────

/**
 * CinematicBleed — full-bleed Flux hero + scrim + hook, driven by the grammar:
 * text side (left/right/bottom), type voice, photo grade, and the book's own
 * accent (was: always left, always white + a fixed channel yellow, always full colour).
 */
export const CinematicBleed: React.FC<ThumbnailProps & { pal?: Palette; grammar?: ThumbGrammar }> = ({
  title,
  author,
  hook,
  heroImg,
  heroCut,
  pal,
  slug,
  grammar,
  fontDisplay,
}) => {
  const hero = heroImg || heroCut;
  const g = grammar ?? resolveGrammar(slug ?? "default", "vox");
  const p = pal ?? resolvePaletteOr(slug);
  const SCRIM = "#07090C";
  const accent = legibleAccent(g.accent === "gold" ? p.gold : p.red, g.accent === "gold" ? p.red : p.gold, SCRIM, 4.5);
  const align = alignFor(g.textPos);
  const fontSize = hookFontSize(hook, g.type, g.textPos === "bottom");

  return (
    <>
      {hero ? (
        <TreatedPhoto src={hero} treatment={g.treatment} tint={p.red} mirror={g.textPos === "right"} objectPosition={g.textPos === "bottom" ? "center 22%" : "center 20%"} />
      ) : (
        <AbsoluteFill style={{ background: SCRIM, zIndex: 0 }} />
      )}
      <Scrim pos={g.textPos} />
      <div style={{ position: "absolute", inset: 0, background: "radial-gradient(circle at 70% 42%, transparent 38%, rgba(0,0,0,0.5) 100%)", zIndex: 3 }} />
      <div style={hookBoxStyle(g.textPos)}>
        <GrammarHook hook={hook} type={g.type} fontSize={fontSize} base={CTR_WHITE} accent={accent} ink={p.ink} align={align} overPhoto fontFamily={fontDisplay} />
        <HookRule type={g.type} accent={accent} align={align} />
      </div>
      <BookAnchor title={title} author={author} side={g.textPos === "right" ? "right" : "left"} accent={accent} />
    </>
  );
};

/** the accent a grammar picks, made legible on `bg` (book palette only, never a channel-wide colour) */
const pickAccent = (g: ThumbGrammar, p: Palette, bg: string) =>
  legibleAccent(g.accent === "gold" ? p.gold : p.red, g.accent === "gold" ? p.red : p.gold, bg, 4.5);

type LayoutProps = ThumbnailProps & { pal: Palette; grammar?: ThumbGrammar };

const PortraitRight: React.FC<LayoutProps> = ({ title, author, hook, heroCut, heroImg, pal, slug, grammar, fontDisplay }) => {
  const hero = heroCut || heroImg;
  const g = grammar ?? resolveGrammar(slug ?? "default", "vox");
  // book ground: paper / ink, whichever reads; and a backing disc in the OPPOSITE tone behind the figure (figure-ground)
  const ground = thumbGround(pal.paper, pal.ink, pal.red);
  const accent = pickAccent(g, pal, ground.bg);
  const flip = g.textPos === "right"; // text right, figure left
  const side = flip ? "left" : "right";
  const fontSize = Math.min(hookFontSize(hook, g.type), 118);
  return (
    <>
      <AbsoluteFill style={{ background: ground.bg, zIndex: 0 }} />
      <div style={{ position: "absolute", [side]: 30, top: "50%", width: 700, height: 700, transform: "translateY(-50%)", borderRadius: "50%", background: ground.text, opacity: 0.94, border: `14px solid ${accent}`, zIndex: 1 }} />
      {hero && (
        <div style={{ position: "absolute", [side]: 40, bottom: 0, height: 720, width: 620, zIndex: 3 }}>
          <HeroCutout src={hero} height={700} strokeColor={ground.bg} style={{ position: "absolute", bottom: 0, left: "50%", transform: "translateX(-50%)", ...(g.treatment === "mono" ? { filter: "grayscale(1) contrast(1.15)" } : {}) }} />
        </div>
      )}
      <div style={{ position: "absolute", [flip ? "right" : "left"]: 64, top: 0, bottom: 0, width: 640, display: "flex", flexDirection: "column", justifyContent: "center", alignItems: flip ? "flex-end" : "flex-start", gap: 20, zIndex: 5 }}>
        <GrammarHook hook={hook} type={g.type} fontSize={fontSize} base={ground.text} accent={accent} ink={pal.ink} align={flip ? "right" : "left"} fontFamily={fontDisplay} />
        <HookRule type={g.type} accent={accent} align={flip ? "right" : "left"} />
      </div>
      <BookAnchor title={title} author={author} side={flip ? "right" : "left"} accent={accent} />
    </>
  );
};

const SplitFace: React.FC<LayoutProps> = ({ title, author, hook, heroCut, heroImg, pal, slug, grammar, fontDisplay }) => {
  const hero = heroImg || heroCut;
  const g = grammar ?? resolveGrammar(slug ?? "default", "vox");
  const ground = thumbGround(pal.paper, pal.ink, pal.red);
  const accent = pickAccent(g, pal, ground.bg);
  const pos = g.textPos;
  const bottom = pos === "bottom";
  const fontSize = bottom ? Math.min(hookFontSize(hook, g.type, true), 88) : Math.round(hookFontSize(hook, g.type) * 0.88);
  // where the photo sits: opposite the text. left: photo right; right: photo left; bottom: photo on top
  const photoBox: React.CSSProperties = bottom
    ? { left: 0, right: 0, top: 0, height: "60%" }
    : { [pos === "left" ? "right" : "left"]: 0, top: 0, width: "48%", height: "100%" };
  const panelBox: React.CSSProperties = bottom
    ? { left: 0, right: 0, bottom: 0, height: "40%" }
    : { [pos === "left" ? "left" : "right"]: 0, top: 0, width: hero ? "52%" : "100%", height: "100%" };
  const fade: React.CSSProperties = bottom
    ? { left: 0, right: 0, bottom: 0, height: 110, background: `linear-gradient(to top, ${ground.bg}, transparent)` }
    : { [pos === "left" ? "left" : "right"]: 0, top: 0, width: 120, height: "100%", background: `linear-gradient(to ${pos === "left" ? "right" : "left"}, ${ground.bg}, transparent)` };
  const seam: React.CSSProperties = bottom
    ? { left: 0, right: 0, top: "60%", height: 8, marginTop: -4 }
    : { [pos === "left" ? "left" : "right"]: "52%", top: 0, width: 8, height: "100%" };
  const align = pos === "right" ? "right" : "left";
  return (
    <>
      <AbsoluteFill style={{ background: ground.bg, zIndex: 0 }} />
      {hero ? (
        <div style={{ position: "absolute", overflow: "hidden", zIndex: 1, ...photoBox }}>
          {/* zero letterbox: the photo covers its whole half (width / height 100%, object-fit cover) */}
          <TreatedPhoto src={hero} treatment={g.treatment} tint={pal.red} objectPosition={bottom ? "center 22%" : "center 18%"} />
          <div style={{ position: "absolute", zIndex: 2, ...fade }} />
        </div>
      ) : null}
      <div style={{ position: "absolute", display: "flex", flexDirection: "column", justifyContent: "center", alignItems: align === "right" ? "flex-end" : "flex-start", padding: bottom ? "0 72px" : "0 56px", gap: 16, zIndex: 3, ...panelBox }}>
        <GrammarHook hook={hook} type={g.type} fontSize={fontSize} base={ground.text} accent={accent} ink={pal.ink} align={align} fontFamily={fontDisplay} />
        <HookRule type={g.type} accent={accent} align={align} />
      </div>
      {hero ? <div style={{ position: "absolute", background: accent, zIndex: 4, ...seam }} /> : null}
      <BookAnchor title={title} author={author} side={pos === "right" ? "right" : "left"} accent={accent} />
    </>
  );
};

/**
 * FullBleed: the photo fills the frame at its own exposure (the old 35%-brightness crush failed the 168 px browse check:
 * no subject highlight survived). Legibility comes from a DIRECTIONAL scrim on the text side only, and an accent bar above
 * the hook marks it; the far side of the picture is left alone (squint test: figure vs ground).
 */
const FullBleed: React.FC<LayoutProps> = ({ title, author, hook, heroCut, heroImg, pal, slug, grammar, fontDisplay }) => {
  const hero = heroImg || heroCut; // prefer un-cut for full bleed
  const g = grammar ?? resolveGrammar(slug ?? "default", "vox");
  const SCRIM = "#07090C";
  const accent = pickAccent(g, pal, SCRIM);
  const align = alignFor(g.textPos);
  const fontSize = hookFontSize(hook, g.type, g.textPos === "bottom");
  return (
    <>
      {hero ? (
        <TreatedPhoto src={hero} treatment={g.treatment} tint={pal.red} dim={0.92} mirror={g.textPos === "right"} objectPosition={g.textPos === "bottom" ? "center 22%" : "center 20%"} />
      ) : (
        <AbsoluteFill style={{ background: SCRIM, zIndex: 0 }} />
      )}
      <Scrim pos={g.textPos} />
      <div style={hookBoxStyle(g.textPos)}>
        <div style={{ alignSelf: align === "right" ? "flex-end" : "flex-start", width: 96, height: 10, background: accent, borderRadius: 2 }} />
        <GrammarHook hook={hook} type={g.type} fontSize={fontSize} base={CTR_WHITE} accent={accent} ink={pal.ink} align={align} overPhoto fontFamily={fontDisplay} />
        <HookRule type={g.type} accent={accent} align={align} />
      </div>
      <BookAnchor title={title} author={author} side={g.textPos === "right" ? "right" : "left"} accent={accent} />
    </>
  );
};

/** the masthead band's height, as a share of the 720 px frame (Melies Magazine pattern) */
const MASTHEAD = 0.28; // = "28%" below (spelled out: 0.28 * 100 is 28.000000000000004 in floating point)

/**
 * MagazineCover: a clean masthead band across the top (book ink / paper ground, the hook in it, a crisp accent rule) over
 * a full-width hero that fills the lower 72 % uncrushed. The hook never sits on the picture, so it reads at any size.
 */
const MagazineCover: React.FC<LayoutProps> = ({ title, author, hook, heroCut, heroImg, pal, slug, grammar, fontDisplay }) => {
  const hero = heroImg || heroCut;
  const g = grammar ?? resolveGrammar(slug ?? "default", "vox");
  const ground = thumbGround(pal.paper, pal.ink, pal.red);
  const accent = pickAccent(g, pal, ground.bg);
  const align: "left" | "right" | "center" = g.textPos === "bottom" ? "center" : alignFor(g.textPos);
  const fontSize = Math.min(hookFontSize(hook, g.type), hook.length > 16 ? 78 : hook.length > 10 ? 94 : 110);
  return (
    <>
      <AbsoluteFill style={{ background: ground.bg, zIndex: 0 }} />
      <div data-masthead="" style={{ position: "absolute", left: 0, right: 0, top: 0, height: "28%", background: ground.bg, zIndex: 6, display: "flex", flexDirection: "column", justifyContent: "center", alignItems: align === "center" ? "center" : align === "right" ? "flex-end" : "flex-start", padding: "0 64px 8px", overflow: "hidden" }}>
        <GrammarHook hook={hook} type={g.type} fontSize={fontSize} base={ground.text} accent={accent} ink={pal.ink} align={align} fontFamily={fontDisplay} />
        <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 8, background: accent }} />
      </div>
      <div style={{ position: "absolute", left: 0, right: 0, top: "28%", bottom: 0, overflow: "hidden", zIndex: 1 }}>
        {hero ? <TreatedPhoto src={hero} treatment={g.treatment} tint={pal.red} mirror={g.textPos === "right"} objectPosition="center 24%" /> : <AbsoluteFill style={{ background: pal.ink }} />}
      </div>
      <BookAnchor title={title} author={author} side={g.textPos === "right" ? "right" : "left"} accent={accent} top={Math.round(720 * MASTHEAD) + 22} />
    </>
  );
};

const ObjectHero: React.FC<ThumbnailProps & { pal: Palette }> = ({
  author,
  hook,
  heroCut,
  heroImg,
  pal,
}) => {
  const hero = heroCut || heroImg;
  const hookSize = hook.length > 14 ? 88 : 110;
  // Saturated ground from accent color
  return (
    <>
      <AbsoluteFill style={{ background: pal.red, zIndex: 0 }} />
      {/* Subtle radial highlight */}
      <AbsoluteFill
        style={{
          background: `radial-gradient(circle at 65% 50%, rgba(255,255,255,0.15), transparent 60%)`,
          zIndex: 1,
        }}
      />
      {hero && (
        <div style={{ position: "absolute", right: 40, top: "50%", transform: "translateY(-50%)", zIndex: 3 }}>
          <HeroCutout src={hero} height={520} strokeColor="rgba(255,255,255,0.4)" />
        </div>
      )}
      <div
        style={{
          position: "absolute",
          left: 64,
          top: 0,
          bottom: 0,
          width: 680,
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          gap: 18,
          zIndex: 5,
        }}
      >
        <HookText
          hook={hook}
          fontSize={hookSize}
          baseColor={pickTextColor(pal.red, pal.ink, pal.paper)}
          accentColor={pal.gold}
        />
        <div
          style={{
            fontFamily: SERIF,
            fontStyle: "italic",
            fontSize: 30,
            color: pickTextColor(pal.red, pal.ink, pal.paper),
            opacity: 0.8,
          }}
        >
          {author}
        </div>
      </div>
    </>
  );
};

const TwoSubjectVs: React.FC<ThumbnailProps & { pal: Palette }> = ({
  author,
  hook,
  heroCut,
  heroImg,
  pal,
}) => {
  const hero = heroCut || heroImg;
  const hookSize = hook.length > 14 ? 76 : 96;
  return (
    <>
      <Img src={staticFile(BG)} alt="" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", zIndex: 0 }} />
      {/* Left subject */}
      {hero && (
        <div style={{ position: "absolute", left: 0, bottom: 0, height: 680, width: 400, zIndex: 3, transform: "scaleX(-1)" }}>
          <HeroCutout src={hero} height={660} strokeColor={pal.ink} />
        </div>
      )}
      {/* Right subject (same image, different treatment) */}
      {hero && (
        <div style={{ position: "absolute", right: 0, bottom: 0, height: 680, width: 400, zIndex: 3 }}>
          <HeroCutout src={hero} height={660} strokeColor={pal.red} />
        </div>
      )}
      {/* Center divider + hook */}
      <div
        style={{
          position: "absolute",
          left: "50%",
          transform: "translateX(-50%)",
          top: 0,
          bottom: 0,
          width: 480,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: 14,
          zIndex: 6,
        }}
      >
        {/* VS stripe */}
        <div style={{ width: 6, height: 80, background: pal.red, borderRadius: 3, marginBottom: 8 }} />
        <HookText hook={hook} fontSize={hookSize} baseColor={pal.ink} accentColor={pal.red} align="center" />
        <div style={{ width: 6, height: 80, background: pal.red, borderRadius: 3, marginTop: 8 }} />
        <div style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 28, color: pal.ink, opacity: 0.7 }}>
          {author}
        </div>
      </div>
    </>
  );
};

const TextPoster: React.FC<ThumbnailProps & { pal: Palette }> = ({
  author,
  hook,
  pal,
}) => {
  const ground = thumbGround(pal.paper, pal.ink, pal.red);
  const hookSize = hook.length > 12 ? 130 : 170;
  return (
    <>
      <AbsoluteFill style={{ background: ground.bg, zIndex: 0 }} />
      {/* Torn paper texture simulation */}
      <AbsoluteFill
        style={{
          opacity: 0.04,
          backgroundImage: `radial-gradient(${ground.text} 1px, transparent 1.6px)`,
          backgroundSize: "22px 22px",
          zIndex: 1,
        }}
      />
      {/* Diagonal accent strip */}
      <div
        style={{
          position: "absolute",
          right: -60,
          top: -60,
          width: 300,
          height: 840,
          background: pal.red,
          transform: "rotate(12deg)",
          opacity: 0.15,
          zIndex: 2,
        }}
      />
      <div
        style={{
          position: "absolute",
          inset: 0,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: 18,
          padding: "0 80px",
          zIndex: 5,
        }}
      >
        <HookText hook={hook} fontSize={hookSize} baseColor={ground.text} accentColor={pal.red} align="center" />
        {/* Accent underline */}
        <div style={{ width: 240, height: 8, background: pal.red, borderRadius: 4 }} />
        <div style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 36, color: ground.text, opacity: 0.7, marginTop: 8 }}>
          {author}
        </div>
      </div>
    </>
  );
};

// ── MAIN COMPONENT ──────────────────────────────────────────────────────────

const LEGACY_SPINE_LAYOUTS = new Set<string>(["text-poster", "two-subject-vs", "object-hero"]);

export const VoxThumbnail: React.FC<ThumbnailProps> = (props) => {
  const { slug, layout: layoutOverride } = props;
  // book.json palette, else the DNA palette the render script passes, else the engine default
  const pal = resolvePaletteOr(slug, props.palette);
  ensureDnaFonts(props.fontDisplay);
  const grammar = resolveGrammar(slug ?? "default", "vox", props.grammar, layoutOverride);
  // scene-still is Antidote-only; a Vox book that gets it falls back to the bleed.
  const layout = grammar.layout === "scene-still" ? "cinematic-bleed" : grammar.layout;

  const paletteVars = {
    "--vox-paper": pal.paper,
    "--vox-ink": pal.ink,
    "--vox-red": pal.red,
    "--vox-gold": pal.gold,
  } as React.CSSProperties;

  const layoutProps = { ...props, pal, grammar };

  return (
    <AbsoluteFill style={{ ...paletteVars, backgroundColor: pal.paper, overflow: "hidden" }}>
      {layout === "cinematic-bleed" && <CinematicBleed {...layoutProps} />}
      {layout === "portrait-right" && <PortraitRight {...layoutProps} />}
      {layout === "split-face" && <SplitFace {...layoutProps} />}
      {layout === "full-bleed" && <FullBleed {...layoutProps} />}
      {layout === "magazine-cover" && <MagazineCover {...layoutProps} />}
      {layout === "object-hero" && <ObjectHero {...layoutProps} />}
      {layout === "two-subject-vs" && <TwoSubjectVs {...layoutProps} />}
      {layout === "text-poster" && <TextPoster {...layoutProps} />}

      {/* Brand lock: subtle texture. The channel spine is retired on every grammar-wired layout (BookAnchor carries the
          book); it stays only on the legacy opt-in layouts, which have no grammar and no anchor. */}
      {LEGACY_SPINE_LAYOUTS.has(layout) && (
        <Spine color={isDark(pal.paper) ? pal.paper : pal.ink} bg={pal.paper} />
      )}
      <Vignette />
      <Grain />
    </AbsoluteFill>
  );
};
