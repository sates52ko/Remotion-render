import React from "react";
import { Easing, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import type { CutoutStageSpec } from "../schema";
import { isLightPalette, resolveArtFonts, resolveArtPalette, toneColor, useArtDirection, type StageMoodName } from "./artDirection";
import { CinemaLight, lightingWorldFilter, shotCamera, useSceneLight } from "./CinemaLight";
import { frameTopInset } from "./layoutGrammar";
import { fs } from "../legibility";
import { rackState, rackLook } from "../rackFocus";

/**
 * CutoutStage — Book-Specific Illustrated Character & Prop Theatre.
 *
 * Renders transparent RGBA character/prop cutouts (generated in the book's exact Flux artLock)
 * over an `emptyStage: true` painted backdrop in the exact same art world.
 * Zero cartoon-vs-painting style collision.
 */
export const CutoutStage: React.FC<{ spec: CutoutStageSpec; localFrame?: number; stageMood?: StageMoodName }> = ({ spec, localFrame, stageMood }) => {
  const ctxFrame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const frame = Math.max(0, localFrame ?? ctxFrame);
  const ad = useArtDirection();
  const palette = resolveArtPalette(ad, stageMood);
  const light = isLightPalette(palette);
  const fonts = resolveArtFonts(ad);

  const kb = spec.backdrop.kenBurns ?? "pushIn";
  const bp = interpolate(frame, [0, 480], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const bgScale = kb === "dollyZoom" ? 1.0 + bp * 0.18 : kb === "pushIn" ? 1.01 + bp * 0.04 : kb === "pullOut" ? 1.05 - bp * 0.04 : 1.0;
  const bgTx = kb === "panLeft" ? (0.5 - bp) * 32 : kb === "panRight" ? (bp - 0.5) * 32 : 0;

  // PHASE 4 SINGLE-WORLD CINEMA (2026-11-30): the stage is FILMED. shotScale frames the focus actor (medium / closeUp /
  // twoShot / overShoulder) with a slow push; the scene light (CinemaLight) sits between the world and its words.
  // wide / absent + no lighting = the stage exactly as before (no wrapper transform, no filter, no overlay).
  const sl = useSceneLight();
  // PHASE 5b IN-SCENE CUTS: cameraBeats switch the shot scale / focus at their frame — a hard cut (shot / reverse shot,
  // the object close-up) inside one scene, each new shot with its own slow push. No beats = the Phase 4 single shot.
  const beat = [...(spec.cameraBeats ?? [])].sort((a, b) => a.at - b.at).filter((b) => frame >= b.at).pop() ?? null;
  const beatStart = beat ? beat.at : 0;
  const shot = (beat && beat.shot) ?? spec.shotScale ?? sl.shotScale ?? null;
  const actors = spec.actors ?? [];
  const focusId = (beat && beat.focus) ?? spec.focus;
  const focusA = (focusId ? actors.find((a) => a.id === focusId) : null) ?? actors[0] ?? null;
  const pairA = actors.find((a) => a !== focusA) ?? null;
  const box = (a: (typeof actors)[number] | null) => (a ? { x: a.x, y: Math.min(820, a.y), h: a.height ?? 560 } : null);
  const cam0 = shotCamera(shot, box(focusA), box(pairA), { minTop: spec.banner ? 110 : 84, blocking: spec.blocking });
  const filmed = cam0.k !== 1;
  const push = filmed ? interpolate(frame - beatStart, [0, 300], [0.955, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.out(Easing.quad) }) : 1;
  const k = cam0.k * push;
  const cx = Math.max(960 / k, Math.min(1920 - 960 / k, cam0.cx)), cy = Math.max(540 / k, Math.min(1080 - 540 / k, cam0.cy));
  const toScreen = (x: number, y: number) => (filmed ? { x: (x - cx) * k + 960, y: (y - cy) * k + 540 } : { x, y });
  // MELIES 3B MULTI-PLANE PARALLAX: the world transform above is the MID plane (the people). When the camera really moves
  // (filmed) the backdrop, far props and near / over-the-shoulder things scale at their own rate, so a push shears the planes
  // apart instead of scaling one flat sheet: backdrop 0.72, far 0.78, mid 1, near 1.35 (x the camera's zoom above 1). Each plane is
  // clamped to cover the frame. `parallax: false` = the single flat world, as before.
  type Plane = "backdrop" | "far" | "mid" | "near";
  const parOpt = spec.parallax;
  const FACTOR: Record<Plane, number> = {
    backdrop: typeof parOpt === "object" && parOpt && parOpt.bgFactor != null ? parOpt.bgFactor : 0.72,
    far: 0.78, mid: 1,
    near: typeof parOpt === "object" && parOpt && parOpt.fgFactor != null ? parOpt.fgFactor : 1.35,
  };
  const planeGeo = (plane: Plane) => {
    const kf = 1 + (k - 1) * FACTOR[plane];
    return { kf, cxf: Math.max(960 / kf, Math.min(1920 - 960 / kf, cx)), cyf: Math.max(540 / kf, Math.min(1080 - 540 / kf, cy)) };
  };
  const planeStyle = (plane: Plane): React.CSSProperties | null => {
    if (!filmed || parOpt === false || FACTOR[plane] === 1) return null;
    const { kf, cxf, cyf } = planeGeo(plane), sc = kf / k; // relative to the world transform it sits inside
    return { position: "absolute", inset: 0, transform: `translate(${(cx - cxf * sc).toFixed(1)}px, ${(cy - cyf * sc).toFixed(1)}px) scale(${sc.toFixed(4)})`, transformOrigin: "0 0" };
  };
  const inPlane = (plane: Plane, node: React.ReactNode, key: string) => { const st = planeStyle(plane); return st ? <div key={key} data-plane={plane} style={st}>{node}</div> : <React.Fragment key={key}>{node}</React.Fragment>; };
  const planeOfActor = (a: (typeof actors)[number]): Plane => a.plane ?? (shot === "overShoulder" && a !== focusA ? "near" : "mid");
  // MELIES 3B RACK FOCUS (CPU-safe: opacity / brightness / saturation / a hair of scale - never a blur)
  const keyOfTarget = (t: string | number) => (typeof t === "number" ? (actors[t] ? actors[t].id : null) : String(t));
  const lookOf = (key: string) => rackLook(rackState(frame, spec.rackFocus, key, keyOfTarget));
  // MELIES 3B CONNECTORS: from / to are points OR actor / prop ids (fromActor / toActor) - an actor-to-actor connector is a curved arc
  // between their torsos with the verb pill at the arc MIDPOINT, so the deed reads between the two people, not on one of them.
  const anchorOf = (id: string | undefined): { x: number; y: number } | null => {
    if (!id) return null;
    const ai = actors.findIndex((a) => a.id === id);
    if (ai >= 0) { const L = layoutOf(actors[ai], ai); return L ? { x: L.ax, y: L.ay - L.h * 0.12 } : { x: actors[ai].x, y: actors[ai].y ?? 700 }; }
    const pr = (spec.props ?? []).find((p) => p.id === id);
    return pr ? { x: pr.x, y: pr.y } : null;
  };
  const resolveCn = (cn: NonNullable<typeof spec.connectors>[number]) => {
    const a = anchorOf(cn.fromActor) ?? cn.from ?? null, b = anchorOf(cn.toActor) ?? cn.to ?? null;
    if (!a || !b) return null;
    const arc = !!(cn.fromActor && cn.toActor);
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2 - (arc ? Math.min(150, Math.hypot(b.x - a.x, b.y - a.y) * 0.22) : 0);
    return { a, b, arc, mx, my };
  };
  const worldFilter = lightingWorldFilter(sl.lighting);
  const worldStyle: React.CSSProperties = { position: "absolute", inset: 0, ...(filmed ? { transform: `translate(${(960 - cx * k).toFixed(1)}px, ${(540 - cy * k).toFixed(1)}px) scale(${k.toFixed(4)})`, transformOrigin: "0 0" } : {}), ...(worldFilter ? { filter: worldFilter } : {}) };
  // depth: the other person of an overShoulder is the large soft shoulder in the foreground; of a twoShot a step back
  const depthOf = (a: (typeof actors)[number]) => (!filmed || a === focusA ? null : shot === "overShoulder" ? { s: 1.55, blur: 4 / cam0.k, x: (focusA && focusA.x < 960 ? 1 : -1) * 260 } : shot === "twoShot" ? { s: 0.94, blur: 1.2 / cam0.k, x: 0 } : null);

  // one actor's place on the stage at this frame (world coordinates) — shared by the figure and its speech bubble
  const layoutOf = (actor: (typeof actors)[number], ai: number) => {
    const dt = frame - (actor.at ?? 0);
    if (dt < 0) return null;
    const ep = spring({ frame: dt, fps, config: { damping: 16, stiffness: 130 } });
    const enterDir = actor.enter ?? "fade";
    const enterTx = enterDir === "left" ? (1 - ep) * -140 : enterDir === "right" ? (1 - ep) * 140 : 0;
    const enterTy = enterDir === "up" ? (1 - ep) * 90 : 0;
    const enterScale = enterDir === "pop" ? 0.8 + ep * 0.2 : 1;
    const actAt = actor.actionAt ?? 36;
    const actP = frame >= actAt
      ? interpolate(frame - actAt, [0, 22], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.out(Easing.poly(3)) })
      : 0;
    const action = actor.action ?? "stand";
    // Phase 6C: no idle breathing (a perpetual sin() scale on every cut-out read as wobble — motion must perform, not
    // breathe); `ai` kept for the call signature
    void ai;
    const breath = 1;
    const actRot = action === "leanIn" ? actP * (actor.flip ? -4.5 : 4.5) : action === "overwhelmed" ? actP * -4 : 0;
    const actTx = action === "stepIn" ? actP * (actor.x < 960 ? 75 : -75) : action === "leanIn" ? actP * (actor.flip ? -18 : 18) : 0;
    const actTy = action === "nod" ? (frame - actAt < 40 ? Math.sin(Math.max(0, frame - actAt) * 0.16) * 5 * (1 - Math.max(0, frame - actAt) / 40) : 0) : action === "overwhelmed" ? actP * 14 : 0;
    const depth = depthOf(actor);
    const w = actor.width ?? 340;
    const h = actor.height ?? 560;
    const safeY = Math.min(820, actor.y);
    const ax = actor.x + enterTx + actTx + (depth ? depth.x : 0);
    const ay = safeY + enterTy + actTy + (depth && depth.s > 1 ? h * (depth.s - 1) * 0.35 : 0);
    const activePose = (actor.poses ?? []).filter((ps) => frame >= ps.at).sort((a, b) => b.at - a.at)[0];
    const actorImg = activePose ? activePose.image : actor.image;
    return { ep, ax, ay, w, h, scale: enterScale * breath * (depth ? depth.s : 1), actRot, actorImg, depth };
  };

  const renderBanner = () => {
    if (!(spec.banner && frame >= (spec.banner.at ?? 0))) return null;
    const banner = spec.banner;
        const p = interpolate(frame - (banner.at ?? 0), [0, 14], [0, 1], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
          easing: Easing.out(Easing.poly(4)),
        });
        return (
          <div
            style={{
              position: "absolute",
              top: Math.max(30, frameTopInset((ad as { frame?: string } | null)?.frame) - 6),
              left: "50%",
              transform: `translateX(-50%) translateY(${(1 - p) * -14}px)`,
              opacity: p,
              padding: "9px 26px",
              borderRadius: light ? 4 : 999,
              background: light ? palette.surface : "rgba(10,13,20,0.84)",
              border: `1.5px solid ${palette.accent}`,
              fontFamily: fonts.display,
              fontWeight: 800,
              fontSize: fs(22),
              letterSpacing: "0.08em",
              color: palette.accent,
              whiteSpace: "nowrap",
              boxShadow: light ? "0 8px 24px rgba(24,24,27,0.12)" : "0 10px 28px rgba(0,0,0,0.45)",
            }}
          >
            {banner.text}
          </div>
        );
  };

  return (
    <div style={{ position: "absolute", inset: 0, overflow: "hidden" }}>
      <div data-cinema-world={shot || "wide"} style={worldStyle}>
      {/* 1. Empty Painted Stage Backdrop (its own plane when the camera moves) */}
      {inPlane("backdrop", (
      <div
        style={{
          position: "absolute",
          inset: 0,
          transform: `translate(${bgTx.toFixed(1)}px, 0) scale(${bgScale.toFixed(4)})`,
          transformOrigin: "center",
          ...(filmed && cam0.blur ? { filter: `blur(${(cam0.blur / cam0.k).toFixed(2)}px)` } : {}),
        }}
      >
        <Img src={staticFile(spec.backdrop.image)} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
        {(spec.backdrop.dim ?? 0) > 0 && (
          <div
            style={{
              position: "absolute",
              inset: 0,
              backgroundColor: light ? `rgba(250,247,240,${spec.backdrop.dim})` : `rgba(8,10,15,${spec.backdrop.dim})`,
            }}
          />
        )}
      </div>
      ), "plane-backdrop")}

      {/* 2. Top Editorial Banner (in the words layer when the stage is filmed) */}
      {!filmed && renderBanner()}

      {/* 3. Animated Cutout Props / Clutter */}
      {(spec.props ?? []).map((pr, pi) => {
        const dt = frame - (pr.at ?? 0);
        if (dt < 0) return null;
        const enterP = spring({ frame: dt, fps, config: { damping: 14, stiffness: 150 } });
        const fadeOut = pr.fadeAt != null && frame >= pr.fadeAt
          ? interpolate(frame - pr.fadeAt, [0, 16], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })
          : 1;
        if (fadeOut <= 0.01) return null;
        const x = pr.fromX != null ? interpolate(enterP, [0, 1], [pr.fromX, pr.x]) : pr.x;
        const y = pr.fromY != null ? interpolate(enterP, [0, 1], [pr.fromY, pr.y]) : pr.y;
        const col = toneColor(pr.tone ?? "accent", palette);
        const w = pr.width ?? 280; // 2026-12-05 phone: was 210
        const rk = lookOf(pr.id ?? `prop-${pi}`);
        return inPlane(pr.plane ?? "mid", (
          <div
            key={`prop-${pi}`}
            style={{
              position: "absolute",
              left: x,
              top: y,
              transform: `translate(-50%, -50%) rotate(${pr.rot ?? 0}deg) scale(${((0.86 + enterP * 0.14) * rk.scale).toFixed(4)})`,
              opacity: Math.min(1, enterP * 1.4) * fadeOut * rk.opacity,
              pointerEvents: "none",
              ...(rk.filter ? { filter: rk.filter } : {}),
            }}
          >
            {pr.image ? (
              <Img
                src={staticFile(pr.image)}
                style={{
                  width: w,
                  height: "auto",
                  filter: "drop-shadow(0 16px 26px rgba(0,0,0,0.22))",
                }}
              />
            ) : (
              <div
                style={{
                  minWidth: w,
                  padding: "12px 18px",
                  borderRadius: 6,
                  background: palette.surface,
                  border: `2px solid ${col}`,
                  borderLeft: `6px solid ${col}`,
                  boxShadow: light ? "0 12px 26px rgba(24,24,27,0.14)" : "0 14px 30px rgba(0,0,0,0.45)",
                }}
              >
                {pr.label && (
                  <div style={{ fontFamily: fonts.display, fontWeight: 800, fontSize: fs(19), color: palette.ink, lineHeight: 1.15 }}>
                    {pr.label}
                  </div>
                )}
                {pr.sublabel && (
                  <div style={{ fontFamily: fonts.body, fontWeight: 500, fontSize: fs(15), color: palette.muted, marginTop: 3 }}>
                    {pr.sublabel}
                  </div>
                )}
              </div>
            )}
          </div>
        ), `prop-plane-${pi}`);
      })}

      {/* 3b. Action / Pressure Connectors (turning dialogue into visual drama) */}
      <svg width={1920} height={1080} viewBox="0 0 1920 1080" style={{ position: "absolute", inset: 0, pointerEvents: "none" }}>
        {(spec.connectors ?? []).map((cn, ci) => {
          const dt = frame - (cn.at ?? 0);
          const rc = resolveCn(cn);
          if (dt < 0 || !rc) return null;
          const tp = interpolate(dt, [0, 18], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.out(Easing.poly(3)) });
          const col = toneColor(cn.tone ?? "danger", palette);
          const F = rc.a, T = rc.b;
          const dx = T.x - F.x;
          const dy = T.y - F.y;
          const len = Math.max(1, Math.hypot(dx, dy)) * (rc.arc ? 1.12 : 1);
          // arc: quadratic through a control point so that the curve passes ~ (mx, my); head position + tangent from the curve
          const qx = 2 * rc.mx - (F.x + T.x) / 2, qy = 2 * rc.my - (F.y + T.y) / 2;
          const bez = (t: number) => ({ x: (1 - t) * (1 - t) * F.x + 2 * (1 - t) * t * qx + t * t * T.x, y: (1 - t) * (1 - t) * F.y + 2 * (1 - t) * t * qy + t * t * T.y });
          const cur = rc.arc ? bez(tp) : { x: F.x + dx * tp, y: F.y + dy * tp };
          const prev = rc.arc ? bez(Math.max(0, tp - 0.04)) : { x: F.x, y: F.y };
          const cx = cur.x;
          const cy = cur.y;
          const ang = rc.arc ? Math.atan2(cur.y - prev.y, cur.x - prev.x) : Math.atan2(dy, dx);
          const hs = 14;
          return (
            <g key={`cn-${ci}`}>
              {rc.arc
                ? <path d={`M ${F.x} ${F.y} Q ${qx} ${qy} ${T.x} ${T.y}`} fill="none" stroke={col} strokeWidth={5} strokeDasharray={len} strokeDashoffset={(1 - tp) * len} strokeLinecap="round" />
                : <line x1={F.x} y1={F.y} x2={T.x} y2={T.y} stroke={col} strokeWidth={5} strokeDasharray={len} strokeDashoffset={(1 - tp) * len} strokeLinecap="round" />}
              {tp > 0.2 && (
                <polygon points={`${cx},${cy} ${cx - hs * Math.cos(ang - 0.5)},${cy - hs * Math.sin(ang - 0.5)} ${cx - hs * Math.cos(ang + 0.5)},${cy - hs * Math.sin(ang + 0.5)}`} fill={col} />
              )}
            </g>
          );
        })}
      </svg>
      {/* 4. Book-Specific Illustrated Cutout Actors (the overShoulder foreground person is drawn last: in front) */}
      {[...actors].sort((a, b) => (shot === "overShoulder" ? (a === focusA ? -1 : b === focusA ? 1 : 0) : 0)).map((actor) => {
        const ai = actors.indexOf(actor);
        const L = layoutOf(actor, ai);
        if (!L) return null;
        const { ep, ax, ay, w, h, scale, actRot, actorImg, depth } = L;
        const rk = lookOf(actor.id);
        return inPlane(planeOfActor(actor), (
          <React.Fragment key={actor.id}>
            {/* Grounded floor contact shadow */}
            <div
              style={{
                position: "absolute",
                left: ax,
                top: ay + h * 0.46,
                width: w * 0.68,
                height: 28,
                transform: "translate(-50%, -50%)",
                borderRadius: "50%",
                background: "radial-gradient(ellipse, rgba(16,18,22,0.34) 0%, rgba(16,18,22,0) 72%)",
                opacity: ep,
                pointerEvents: "none",
              }}
            />
            <div
              style={{
                position: "absolute",
                left: ax,
                top: ay,
                width: w,
                height: h,
                transform: `translate(-50%, -50%) scale(${(scale * rk.scale).toFixed(4)}) scaleX(${actor.flip ? -1 : 1}) rotate(${actRot.toFixed(2)}deg)`,
                transformOrigin: "center bottom",
                opacity: Math.min(1, ep * 1.4) * rk.opacity,
                pointerEvents: "none",
                ...(rk.filter ? { filter: rk.filter } : {}),
              }}
            >
              <Img
                src={staticFile(actorImg)}
                style={{
                  width: "100%",
                  height: "100%",
                  objectFit: "contain",
                  filter: `drop-shadow(0 18px 28px rgba(0,0,0,0.20))${depth && depth.blur ? ` blur(${depth.blur.toFixed(2)}px)` : ""}`,
                }}
              />
            </div>
          </React.Fragment>
        ), `actor-plane-${actor.id}`);
      })}
      </div>

      {/* THE LIGHT (Phase 4): between the world and its words — nothing without a scene lighting */}
      <CinemaLight stageMood={stageMood} />

      {/* WORDS: drawn on the screen, never scaled by the camera */}
      {filmed && renderBanner()}
      {(spec.connectors ?? []).map((cn, ci) => {
        const dt = frame - (cn.at ?? 0);
        const rc = resolveCn(cn);
        const text = cn.verb ?? cn.label;
        if (dt < 0 || !text || !rc) return null;
        const lp = spring({ frame: dt, fps, config: { damping: 15, stiffness: 160 } });
        const col = toneColor(cn.tone ?? "danger", palette);
        // the pill sits at the MIDPOINT of the connector (it used to sit on its start point)
        const at = toScreen(rc.arc ? rc.mx : (rc.a.x + rc.b.x) / 2, rc.arc ? rc.my : (rc.a.y + rc.b.y) / 2);
        return (
          <div
            key={`cnl-${ci}`}
            style={{
              position: "absolute",
              left: Math.max(120, Math.min(1800, at.x)),
              top: Math.max(96, frameTopInset((ad as { frame?: string } | null)?.frame) + 24, Math.min(780, at.y)),
              transform: `translate(-50%, -50%) scale(${0.86 + lp * 0.14})`,
              opacity: lp,
              padding: "6px 14px",
              borderRadius: 6,
              background: palette.surface,
              border: `2px solid ${col}`,
              fontFamily: fonts.display,
              fontWeight: 800,
              fontSize: fs(16),
              color: col,
              whiteSpace: "nowrap",
              boxShadow: light ? "0 8px 18px rgba(24,24,27,0.12)" : "0 10px 24px rgba(0,0,0,0.45)",
              pointerEvents: "none",
            }}
          >
            {text}
          </div>
        );
      })}
      {actors.map((actor, ai) => {
        const L = layoutOf(actor, ai);
        if (!L || !actor.says || frame < (actor.says.at ?? 0)) return null;
        const { ax, ay, w, h } = L;
        // Guaranteed Face-Safe Speech Callout Bubble + Tail — placed from the actor's SCREEN position
        const sp = spring({ frame: Math.max(0, frame - (actor.says.at ?? 0)), fps, config: { damping: 14, stiffness: 165 } });
        const side = actor.says.side ?? (actor.x < 960 ? "right" : "left");
        const head = toScreen(side === "right" ? ax + w * 0.34 : ax - w * 0.34, ay - h * 0.5 - 48);
        const bx = Math.max(250, Math.min(1670, head.x));
        const by = Math.max(96, frameTopInset((ad as { frame?: string } | null)?.frame) + 44, head.y); // Phase 5b: under an anamorphic matte too
        const col = toneColor(actor.says.tone ?? "accent", palette);
        return (
          <div
            key={`says-${actor.id}`}
            style={{
              position: "absolute",
              left: bx,
              top: by,
              transform: `translate(-50%, -50%) scale(${0.86 + sp * 0.14})`,
              opacity: sp,
              maxWidth: 380,
              padding: "14px 22px",
              borderRadius: 12,
              background: palette.surface,
              border: `2.5px solid ${col}`,
              boxShadow: light ? "0 14px 32px rgba(24,24,27,0.16)" : "0 18px 40px rgba(0,0,0,0.52)",
              pointerEvents: "none",
            }}
          >
            <div
              style={{
                fontFamily: fonts.body,
                fontWeight: 700,
                fontSize: fs(24),
                lineHeight: 1.26,
                color: palette.ink,
              }}
            >
              {actor.says.text}
            </div>
            <div
              style={{
                position: "absolute",
                bottom: -11,
                left: side === "right" ? 36 : undefined,
                right: side === "left" ? 36 : undefined,
                width: 16,
                height: 16,
                background: palette.surface,
                borderRight: `2.5px solid ${col}`,
                borderBottom: `2.5px solid ${col}`,
                transform: "rotate(45deg)",
              }}
            />
          </div>
        );
      })}

      {/* 5. Bottom-Safe Callout */}
      {spec.callout && frame >= (spec.calloutAt ?? 20) && (() => {
        const cp = interpolate(frame - (spec.calloutAt ?? 20), [0, 14], [0, 1], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
          easing: Easing.out(Easing.poly(4)),
        });
        return (
          <div
            style={{
              position: "absolute",
              bottom: 144,
              left: "50%",
              transform: `translateX(-50%) translateY(${(1 - cp) * 16}px)`,
              opacity: cp,
              padding: "12px 28px",
              borderRadius: 8,
              background: palette.surface,
              border: `2px solid ${palette.accent}`,
              fontFamily: fonts.body,
              fontWeight: 700,
              fontSize: fs(24),
              color: palette.ink,
              boxShadow: light ? "0 12px 28px rgba(24,24,27,0.14)" : "0 14px 36px rgba(0,0,0,0.48)",
              whiteSpace: "nowrap",
            }}
          >
            {spec.callout}
          </div>
        );
      })()}
    </div>
  );
};
