import React from "react";
import { AbsoluteFill, Easing, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import type { Beat, Caption, VoxArtDirection } from "./schema";
import { SKIN_FONT } from "../antidote/components/skin";
import { ensureContrast } from "../shared/captionRecipe";
import { evalFocalPushes, focalTransform } from "../shared/camera";

/**
 * CINEMA MODES (2026-11-24 pilot, opt-in by meta.artDirection + beat.type "cinemaPanel" | "cinemaSplit" | "cinemaStatement").
 * The book's own art-locked Flux scenes fill the frame (no shared paper, no desk, no rail): a slow camera move per beat
 * (one direction, eased, never a loop), an isolated object on its own plane (parallax), a split that compares two
 * times or places, and a sentence set over the scene instead of on a blank card. Every image is multiplied onto the
 * book's paper colour, so the white margins Flux leaves become the same warm paper in every scene (one hand, one sheet).
 */
type Cam = "pushIn" | "pullOut" | "panLeft" | "panRight" | "static";
type Cut = { path: string; x?: number; y?: number; w?: number; at?: number; from?: "below" | "right" | "left" | "fade";
  /** Melies 3A shadow box: how much more than the plate behind it this object moves (default 1.6; mid 1.25, near 1.85) */
  depth?: number;
  /** a crisp dark graphic silhouette (no fill, no blur) - over an optional `backlight` colour glow */
  silhouette?: boolean; backlight?: string };
type Side = { path?: string; cut?: Cut; bg?: string; label?: string; /** Melies 3A match split: where the horizon / eyeline sits on THIS half, [x, y] in % */ focus?: [number, number] };
/** an annotation on a split half: the point (x, y in % of THAT half) and the words the connector leads to */
type Note = { x: number; y: number; text: string };
export type CinemaProps = { camera?: Cam; focus?: [number, number]; cut?: Cut; card?: string; by?: string; side?: "left" | "right"; right?: Side; leftLabel?: string; at?: number; cardTop?: number; cardWidth?: number; cardInset?: number; leftNotes?: Note[]; rightNotes?: Note[];
  /** Melies 3A MATCH SPLIT: the two halves share one horizon / table / eyeline / vertical (same height, same 1.12 scale, a hairline seam) */
  matchAxis?: "horizon" | "table" | "eyeline" | "vertical"; seamPos?: number;
  /** Melies 3A RACK FOCUS: as each note reveals, a zero-blur scrim glides to it (attention transfers; nothing is blurred) */
  rackFocus?: boolean; notes?: Note[];
  /** Melies 3A SHADOW BOX: a second object on its own plane (cut + cuts: at most 2 in all) */
  cuts?: Cut[] };

export const ArtContext = React.createContext<VoxArtDirection>({ paper: "#EDE6D8", ink: "#1C1814", accent: "#B5653F" });
const ease = Easing.bezier(0.33, 0, 0.67, 1);

function camera(cam: Cam | undefined, t: number) {
  const k = ease(Math.min(1, Math.max(0, t)));
  switch (cam) {
    case "pullOut": return { s: interpolate(k, [0, 1], [1.2, 1.09]), x: 0 };
    case "panLeft": return { s: 1.14, x: interpolate(k, [0, 1], [3, -3]) };
    case "panRight": return { s: 1.14, x: interpolate(k, [0, 1], [-3, 3]) };
    case "static": return { s: 1.12, x: 0 }; // locked off: the tableau / hero stillness (no move at all)
    default: return { s: interpolate(k, [0, 1], [1.09, 1.2]), x: 0 };
  }
}

const Plate: React.FC<{ path: string; cam?: Cam; focus?: [number, number]; dur: number; start?: number; focal?: string; matchY?: number }> = ({ path, cam, focus = [50, 45], dur, start = 0, focal, matchY }) => {
  const frame = useCurrentFrame();
  const art = React.useContext(ArtContext);
  const c = camera(cam, (frame - start) / Math.max(1, dur - start));
  return (
    <AbsoluteFill style={{ background: art.paper, overflow: "hidden" }}>
      <Img src={staticFile(path)} alt="" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", ...(matchY != null ? { objectPosition: `50% ${matchY}%` } : {}),
        transformOrigin: `${focus[0]}% ${focus[1]}%`, transform: `${focal ? focal + " " : ""}translateX(${c.x}%) scale(${c.s})`, mixBlendMode: "multiply" }} />
    </AbsoluteFill>
  );
};

const CutLayer: React.FC<{ cut: Cut; dur: number; cam?: Cam }> = ({ cut, dur, cam }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const at = Math.round((cut.at ?? 0.25) * dur);
  const s = spring({ frame: frame - at, fps, config: { damping: 22, stiffness: 80, mass: 1 } });
  const c = camera(cam, frame / dur);
  // its own plane: it moves 60 % more than the scene behind it, so the depth reads without a 3D engine
  const depth = Number.isFinite(cut.depth) ? Math.max(1.05, Math.min(2.2, cut.depth as number)) : 1.6; // default unchanged; mid 1.25, near 1.85
  const px = c.x * depth, ps = 1 + (c.s - 1) * depth;
  const from = cut.from || "below";
  const dx = from === "right" ? (1 - s) * 30 : from === "left" ? -(1 - s) * 30 : 0, dy = from === "below" ? (1 - s) * 22 : 0;
  return (
    <AbsoluteFill style={{ pointerEvents: "none" }}>
      {cut.silhouette && cut.backlight ? (
        <div style={{ position: "absolute", left: `${cut.x ?? 66}%`, top: `${cut.y ?? 52}%`, width: (cut.w ?? 520) * 1.5, height: (cut.w ?? 520) * 1.5,
          transform: `translate(-50%,-50%) translate(${px + dx}%, ${dy}%) scale(${ps})`, opacity: from === "fade" ? s : Math.min(1, s * 1.4),
          background: `radial-gradient(circle at 50% 50%, ${cut.backlight} 0%, ${cut.backlight}00 62%)` }} />
      ) : null}
      <Img src={staticFile(cut.path)} alt="" style={{ position: "absolute", left: `${cut.x ?? 66}%`, top: `${cut.y ?? 52}%`, width: cut.w ?? 520,
        transform: `translate(-50%,-50%) translate(${px + dx}%, ${dy}%) scale(${ps})`, opacity: from === "fade" ? s : Math.min(1, s * 1.4),
        filter: cut.silhouette ? "brightness(0)" : "drop-shadow(0 26px 30px rgba(0,0,0,0.45))" }} />
    </AbsoluteFill>
  );
};

const FadeIn: React.FC<{ children: React.ReactNode; dip?: boolean }> = ({ children, dip = true }) => {
  const frame = useCurrentFrame();
  const art = React.useContext(ArtContext);
  return (
    <AbsoluteFill style={{ background: art.ink }}>
      {/* a soft dip, never black: 0.6 → 1 over 6 frames (a full fade from black blinked at every cut, 2026-11-24) */}
      <AbsoluteFill style={{ opacity: dip ? interpolate(frame, [0, 6], [0.6, 1], { extrapolateRight: "clamp" }) : 1 }}>{children}</AbsoluteFill>
    </AbsoluteFill>
  );
};

const cin = (beat: Beat) => ((beat.props as { cinema?: CinemaProps }).cinema || {}) as CinemaProps;
const img = (beat: Beat, i = 0) => beat.images[i]?.path;

/**
 * Melies 3A CPU-SAFE RACK FOCUS. A pulled focus says "look HERE now" by blurring what is not; a per-frame Gaussian blur costs
 * the 2-vCPU runner and smears the plate. This does the same thing with LIGHT: a darkening scrim with a clear hole over the
 * active note's point (a radial-gradient, no filter, no blur) that glides from one note's point to the next as each reveals.
 * Notes reveal at t_i = 16 + i * step (step = max(10, 18 % of what is left), as NoteLayer times them), or at their own `at`.
 */
const RackSpot: React.FC<{ notes: (Note & { at?: number })[]; dur: number }> = ({ notes, dur }) => {
  const frame = useCurrentFrame();
  const pts = notes.slice(0, 3);
  const step = Math.max(10, Math.round((dur - 16) * 0.18));
  const times = pts.map((n, i) => (Number.isFinite(n.at) ? (n.at as number) : 16 + i * step));
  let i = -1;
  for (let k = 0; k < pts.length; k++) if (frame >= times[k]) i = k;
  if (i < 0) return null;
  const GLIDE = 14;
  const prev = i > 0 ? pts[i - 1] : pts[0];
  const g = i > 0 ? interpolate(frame - times[i], [0, GLIDE], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: ease }) : 1;
  const x = prev.x + (pts[i].x - prev.x) * g, y = prev.y + (pts[i].y - prev.y) * g;
  const o = i === 0 ? interpolate(frame - times[0], [0, 10], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }) : 1;
  return <AbsoluteFill data-rack-focus="" style={{ pointerEvents: "none", opacity: o, background: `radial-gradient(circle 380px at ${x.toFixed(2)}% ${y.toFixed(2)}%, rgba(12,10,8,0) 0%, rgba(12,10,8,0) 42%, rgba(12,10,8,0.58) 100%)` }} />;
};

/** notes on a FULL-frame plate: the left half's points label into the left column, the right half's into the right (the split layout's own geometry) */
export const NoteGroups: React.FC<{ notes: (Note & { at?: number })[]; dur: number; from?: number }> = ({ notes, dur, from = 0 }) => {
  // one clock for all of them (the same t_i the rack-focus scrim uses), whichever column a note labels into
  const step = Math.max(10, Math.round((dur - from) * 0.18));
  const list = notes.slice(0, 3).map((n, i) => ({ ...n, at: Number.isFinite(n.at) ? (n.at as number) : from + i * step }));
  const leftHalf = list.filter((n) => n.x < 50), rightHalf = list.filter((n) => n.x >= 50);
  return (
    <AbsoluteFill style={{ pointerEvents: "none" }}>
      {/* a point on the right half labels in the LEFT column and the reverse, so the connector crosses the plate rather than the label covering it */}
      <NoteLayer notes={rightHalf} side="left" from={from} dur={dur} full />
      <NoteLayer notes={leftHalf} side="right" from={from} dur={dur} full />
    </AbsoluteFill>
  );
};

export const CinemaPanel: React.FC<{ beat: Beat }> = ({ beat }) => {
  const frame = useCurrentFrame();
  const c = cin(beat), p = img(beat);
  if (!p) return null;
  // Melies 2A: authored focal pushes ride on the plate's own slow move; heroMoment / staticHold = locked off
  const focal = focalTransform(evalFocalPushes(frame, beat.durationFrames, beat.camera?.focalPushes, { heroMoment: beat.heroMoment, staticHold: beat.staticHold }));
  return (
    <FadeIn dip={beat.transition == null}>
      <Plate path={p} cam={c.camera} focus={c.focus} dur={beat.durationFrames} focal={focal} />
      {[c.cut, ...(Array.isArray(c.cuts) ? c.cuts : [])].filter((x): x is Cut => !!x).slice(0, 2).map((cut, k) => <CutLayer key={k} cut={cut} dur={beat.durationFrames} cam={c.camera} />)}
      {c.rackFocus && Array.isArray(c.notes) && c.notes.length ? <RackSpot notes={c.notes} dur={beat.durationFrames} /> : null}
      {c.notes && c.notes.length ? <NoteGroups notes={c.notes} dur={beat.durationFrames} from={c.rackFocus ? 16 : 0} /> : null}
    </FadeIn>
  );
};

const Label: React.FC<{ text?: string; side: "left" | "right" }> = ({ text, side }) => {
  const art = React.useContext(ArtContext);
  if (!text) return null;
  return <div style={{ position: "absolute", top: 70, [side]: 70, fontFamily: SKIN_FONT.serif, fontSize: 32, letterSpacing: 6, color: art.paper,
    textTransform: "uppercase", background: `${art.ink}D9`, padding: "10px 20px 8px", borderBottom: `3px solid ${art.accent}` }}>{text}</div>;
};

export const CinemaSplit: React.FC<{ beat: Beat }> = ({ beat }) => {
  const frame = useCurrentFrame();
  const art = React.useContext(ArtContext);
  const c = cin(beat), p = img(beat), r = c.right || {};
  const dur = beat.durationFrames, at = Math.round((c.at ?? 0.3) * dur);
  const wipe = interpolate(frame, [at, at + 18], [100, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: ease });
  if (!p) return null;
  // Melies 3A MATCH SPLIT: with matchAxis the two halves are locked to ONE height (focus[1]) and one scale (1.12) and the seam is
  // a 4 px hairline, so a horizon / table edge / eyeline runs across it unbroken (no morph, no per-half drift). Without: as before.
  const match = !!c.matchAxis;
  const seam = Number.isFinite(c.seamPos) ? Math.max(20, Math.min(80, c.seamPos as number)) : 50;
  const axisY = match ? (r.focus ? r.focus[1] : c.focus ? c.focus[1] : 50) : undefined;
  const leftFocus: [number, number] | undefined = match ? [c.focus ? c.focus[0] : 50, axisY as number] : c.focus;
  const rightFocus: [number, number] | undefined = match ? [r.focus ? r.focus[0] : 50, axisY as number] : undefined;
  const seamX = seam + (wipe * (100 - seam)) / 100; // seam = 50: exactly the old 50 + wipe / 2
  return (
    <FadeIn dip={beat.transition == null}>
      <AbsoluteFill style={{ clipPath: `inset(0 ${100 - seam}% 0 0)` }}>
        <Plate path={p} cam={match ? "static" : "panRight"} focus={leftFocus} dur={dur} matchY={axisY} />
        <Label text={c.leftLabel} side="left" />
      </AbsoluteFill>
      <AbsoluteFill style={{ clipPath: `inset(0 0 0 ${seamX}%)` }}>
        {r.path ? <Plate path={r.path} cam={match ? "static" : "panLeft"} focus={rightFocus} dur={dur} start={at} matchY={axisY} /> : <AbsoluteFill style={{ background: r.bg || art.ink }} />}
        {r.cut ? <CutLayer cut={{ x: 75, y: 54, w: 560, ...r.cut, at: (at + 8) / dur }} dur={dur} cam="pushIn" /> : null}
        <Label text={r.label} side="right" />
      </AbsoluteFill>
      {match
        ? <div data-match-seam={c.matchAxis} style={{ position: "absolute", top: 0, bottom: 0, left: `calc(${seamX}% - 2px)`, width: 4, background: art.accent, opacity: wipe < 100 ? 1 : 0 }} />
        : <div style={{ position: "absolute", top: 0, bottom: 0, left: `calc(${50 + wipe / 2}% - 4px)`, width: 8, background: art.ink, boxShadow: `0 0 0 2px ${art.accent}`, opacity: wipe < 100 ? 1 : 0 }} />}
    </FadeIn>
  );
};

export const CinemaStatement: React.FC<{ beat: Beat }> = ({ beat }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const art = React.useContext(ArtContext);
  const c = cin(beat), p = img(beat), side = c.side || "left";
  const words = (c.card || beat.props.onScreenText || beat.props.text || "").split(/\s+/).filter(Boolean);
  const dur = beat.durationFrames, start = Math.round(0.12 * dur), span = Math.max(12, Math.round(0.35 * dur));
  const rule = spring({ frame: frame - start + 6, fps, config: { damping: 24 } });
  return (
    <FadeIn dip={beat.transition == null}>
      {p ? <Plate path={p} cam={c.camera || "pushIn"} focus={c.focus || [side === "left" ? 70 : 30, 45]} dur={dur} /> : null}
      <AbsoluteFill style={{ background: `linear-gradient(${side === "left" ? 90 : 270}deg, ${art.ink}F2 0%, ${art.ink}CC 34%, ${art.ink}00 62%)` }} />
      <div style={{ position: "absolute", top: `${c.cardTop ?? 50}%`, [side]: c.cardInset ?? 130, width: c.cardWidth ?? 760, transform: "translateY(-50%)" }}>
        <div style={{ width: 120 * rule, height: 5, background: art.accent, marginBottom: 34 }} />
        <div style={{ fontFamily: SKIN_FONT.serif, fontSize: 76, lineHeight: 1.14, color: art.paper, fontStyle: "italic" }}>
          {words.map((w, i) => {
            const t = start + (i / Math.max(1, words.length)) * span;
            return <span key={i} style={{ opacity: interpolate(frame, [t, t + 8], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }) }}>{w} </span>;
          })}
        </div>
        {c.by ? <div style={{ marginTop: 30, fontFamily: SKIN_FONT.serif, fontSize: 32, letterSpacing: 4, color: art.accent, textTransform: "uppercase",
          opacity: interpolate(frame, [start + span, start + span + 10], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }) }}>— {c.by}</div> : null}
      </div>
    </FadeIn>
  );
};

/**
 * subtitles for a cinema film: no box over the picture — a soft band of the book's ink at the foot, the book's serif.
 * Phase 6B (shared with the Antidote caption rules): the band is <= 220 px tall and the words never rise above y 860
 * (at most three lines of 44 px, clipped) — the picture above stays the picture; every colour WCAG-adaptive on the ink.
 */
export const CINEMA_CAPTION = { band: 220, top: 860, size: 44, lineHeight: 1.2, maxLines: 3, bottom: 40 } as const;
export const CinemaCaptions: React.FC<{ captions: Caption[] }> = ({ captions }) => {
  const frame = useCurrentFrame();
  const art = React.useContext(ArtContext);
  const active = captions.find((c) => frame >= c.startFrame && frame < c.endFrame);
  const C = CINEMA_CAPTION;
  const said = ensureContrast("#FFFDF7", art.ink, 7), ahead = ensureContrast(art.paper, art.ink, 4.5), cur = ensureContrast(art.accent, art.ink, 4.5);
  return (
    <AbsoluteFill style={{ zIndex: 55, pointerEvents: "none", justifyContent: "flex-end", alignItems: "center" }}>
      <AbsoluteFill style={{ top: "auto", height: C.band, background: `linear-gradient(180deg, ${art.ink}00 0%, ${art.ink}D0 40%, ${art.ink}F5 100%)` }} />
      {active ? (
        <div data-cinema-caption style={{ position: "relative", maxWidth: 1440, maxHeight: C.maxLines * C.size * C.lineHeight, overflow: "hidden", marginBottom: C.bottom, lineHeight: C.lineHeight, textAlign: "center", display: "flex", flexWrap: "wrap", justifyContent: "center", gap: "0 13px" }}>
          {active.words.map((w, i) => {
            const on = frame >= w.s && frame < w.e, done = frame >= w.s;
            return <span key={i} style={{ fontFamily: SKIN_FONT.serif, fontSize: C.size, fontWeight: 600, color: on ? cur : done ? said : ahead,
              textShadow: "0 2px 3px rgba(0,0,0,0.9), 0 0 18px rgba(0,0,0,0.6)" }}>{w.w}</span>;
          })}
        </div>
      ) : null}
    </AbsoluteFill>
  );
};

/**
 * Phase 6B CinemaAnnotatedSplit: the split, and on each half up to three notes — a point on the picture, a drawn
 * connector, the words at the margin — revealed one by one after the wipe. The picture is the evidence; the note says
 * what to look at (the mute viewer reads WHAT differs, not only THAT two pictures differ). Notes stay above y 800.
 */
export const NoteLayer: React.FC<{ notes?: (Note & { at?: number })[]; side: "left" | "right"; from: number; dur: number; full?: boolean }> = ({ notes, side, from, dur, full = false }) => {
  const frame = useCurrentFrame();
  const art = React.useContext(ArtContext);
  if (!notes || !notes.length) return null;
  const list = notes.slice(0, 3), step = Math.max(10, Math.round((dur - from) * 0.18));
  // full: the points are in % of the WHOLE frame (an imagefocus / panel plate); else of one half of a split
  const x0 = full ? 0 : side === "left" ? 0 : 960, span = full ? 1920 : 960, labelX = side === "left" ? 60 : 1500;
  const ink = ensureContrast(art.paper, art.ink, 7), line = ensureContrast(art.accent, art.ink, 3);
  return (
    <AbsoluteFill style={{ pointerEvents: "none" }}>
      <svg width={1920} height={1080} style={{ position: "absolute", inset: 0 }}>
        {list.map((n, i) => {
          const t = Number.isFinite(n.at) ? (n.at as number) : from + i * step, k = interpolate(frame, [t, t + 12], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: ease });
          const px = x0 + (n.x / 100) * span, py = Math.min(800, (n.y / 100) * 1080), ly = Math.min(760, 180 + i * 190);
          const ex = side === "left" ? labelX + 360 : labelX;
          const cx = px + (ex - px) * k, cy = py + (ly + 22 - py) * k;
          return (
            <g key={i} opacity={k > 0 ? 1 : 0}>
              <circle cx={px} cy={py} r={10 + 4 * k} fill="none" stroke={line} strokeWidth={4} />
              <line x1={px} y1={py} x2={cx} y2={cy} stroke={line} strokeWidth={3} />
            </g>
          );
        })}
      </svg>
      {list.map((n, i) => {
        const t = (Number.isFinite(n.at) ? (n.at as number) : from + i * step) + 8;
        const o = interpolate(frame, [t, t + 10], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
        return <div key={i} style={{ position: "absolute", top: Math.min(760, 180 + i * 190), left: labelX, width: 360, opacity: o, fontFamily: SKIN_FONT.serif, fontSize: 30, lineHeight: 1.2,
          color: ink, background: `${art.ink}E6`, padding: "10px 16px", borderLeft: side === "left" ? `4px solid ${line}` : undefined, borderRight: side === "right" ? `4px solid ${line}` : undefined }}>{n.text}</div>;
      })}
    </AbsoluteFill>
  );
};

export const CinemaAnnotatedSplit: React.FC<{ beat: Beat }> = ({ beat }) => {
  const c = cin(beat), dur = beat.durationFrames, at = Math.round((c.at ?? 0.3) * dur);
  return (
    <AbsoluteFill>
      <CinemaSplit beat={beat} />
      <NoteLayer notes={c.leftNotes} side="left" from={Math.round(at * 0.4)} dur={dur} />
      <NoteLayer notes={c.rightNotes} side="right" from={at + 22} dur={dur} />
    </AbsoluteFill>
  );
};

export const CINEMA_SCENES: Record<string, React.FC<{ beat: Beat }>> = { cinemaPanel: CinemaPanel, cinemaSplit: CinemaSplit, cinemaStatement: CinemaStatement, cinemaAnnotatedSplit: CinemaAnnotatedSplit };
