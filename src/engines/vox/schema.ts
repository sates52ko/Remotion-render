import { z } from "zod";

export const voxBookSchema = z.object({ config: z.any() });

export type VoxArchetype =
  | "title"
  | "statement"
  | "list"
  | "quote"
  | "stat"
  | "imagefocus"
  | "compare"
  | "punchline"
  | "question"
  | "timeline"
  | "place"
  | "duo"
  | "reveal"
  | "document"
  | "map"
  | "dataviz"
  | "network"
  | "trendline"
  | "flow"
  | "checklist"
  | "polaroid"
  | "chart";

export type VImage = { path: string; prompt: string; style: "cutout" | "card"; cut?: string };
/** Melies 2A: how a beat ARRIVES (the same shape and renders as Antidote's transitionSchema - shared/Transition.tsx). A hard cut is
 *  {type: "cut", frames: 0}, optionally cutKind "axial" | "smash" (never a new type). ABSENT = the legacy seam: the beat's own 8f /
 *  6f opacity dip, byte-identical. PRESENT (even a hard cut) = a planned seam: the dip is off and the transition is the seam. */
export type VoxTransition = { type: string; frames: number; color?: string; cutKind?: "axial" | "smash" };
export type VoxFocalPush = { at: number; cue?: string; dur?: number; zoom: number; panX?: number; panY?: number; ease?: "measured" | "crash" | "axial" };
export type VoxRatioSwitch = "16:9" | "2.39:1" | { to: "16:9" | "2.39:1"; at?: number; cue?: string; dur?: number };
export type Beat = {
  id: string;
  type: VoxArchetype | string;
  fromFrame: number;
  durationFrames: number;
  images: VImage[];
  /** 2026-11-23: the book's place this beat stands in (a key of meta.places); absent = where the film was */
  place?: string;
  /** Melies 2A (see VoxTransition) */
  transition?: VoxTransition;
  /** a hero moment: the beat before it holds still, and its own camera is locked off */
  heroMoment?: boolean;
  /** a locked-off frame (Ken Burns drift 1.0, no focal push, exempt from the dead-stretch audit) */
  staticHold?: boolean;
  /** authored letterbox to 2.39:1 (shared/RatioSwitch.tsx) - never injected */
  ratioSwitch?: VoxRatioSwitch;
  /** focal pushes (shared/camera.ts evalFocalPushes) */
  camera?: { focalPushes?: VoxFocalPush[] };
  props: {
    text: string;
    kicker?: string;
    /**
     * P9-A V5: the storyboard author's onScreenText, passed through by the
     * planner UNCHANGED. The renderer leads with it when the single screen-text
     * checker (scripts/lib/screen-text.js, via screenTextBridge) passes it;
     * on rejection the code is recorded here and the renderer falls back.
     */
    onScreenText?: string;
    /** Set by screenTextBridge when the authored onScreenText fails a check. */
    _onScreenTextRejected?: string;
    emphasis: string[];
    items?: string[];
    keywords: string[];
    title?: string;
    author?: string;
    compareLabels?: string[];
    sourceRef?: string;
    docType?: "newspaper" | "declassified" | "parchment" | "telegram" | "lab" | "financial";
    trendPoints?: { label: string; year?: string; value: number; isHighlight?: boolean }[];
    flowNodes?: { label: string; sub?: string }[];
    /**
     * A relation graph is the strongest claim the engine makes, so it is drawn
     * ONLY from relations that are stated here — never inferred from emphasis
     * words. `from`/`to` are 1-based indices into `networkNodes`.
     */
    networkNodes?: { label: string; sub?: string }[];
    networkLinks?: { from: number; to: number; label: string }[];
    /** Drawn only when the narration describes an actual journey. */
    mapRoute?: { from: [number, number]; to: [number, number]; label?: string };
    mapRegion?: "europe" | "northAmerica" | "asia" | "middleEast" | "world";
    checklistItems?: (string | { text: string; checked?: boolean })[];
    chartData?: number[];
    chartLabels?: string[];
    chartTitle?: string;
    chartSubtitle?: string;
    polaroidCaption?: string;
    /** Melies 3A: a layout for an `imagefocus` beat, assigned by the planner so consecutive imagefocus beats never repeat one
     *  (an authored value is kept). Absent = the engine's own hash-chosen layout, as before. */
    layoutVariant?: "splitLeft" | "splitRight" | "fullBleed" | "centered";
    /** Melies 3A: how close this beat's plate is framed (authored; report / rules only for now) */
    shotScale?: "establishing" | "medium" | "close" | "insert";
    /** Melies 3A: spatial callouts on an imagefocus plate: a point (x, y in % of the frame), the words (<= 5) and the word frame
     *  (beat-relative) they land on. Drawn by cinema.tsx NoteLayer: above y 800, >= 26 px. */
    annotations?: { x: number; y: number; text: string; at?: number }[];
    /**
     * SUB-BEAT EVENT CLOCK (see AGENT_LOG 2026-09-03 "visual event rate").
     * Frames — RELATIVE to the beat's start — at which this beat's on-screen
     * words are actually SPOKEN, one per emphasis/item entry. The planner
     * derives them from the word-level VTT. Archetypes reveal word `i` at
     * `anchors[i]` instead of a fixed cadence, so an 8s beat gets 2-4 spread
     * events rather than everything inside the first second. Optional: a
     * config written before this lands simply falls back to the old cadence.
     */
    anchors?: number[];
  };
};
export type Caption = { text: string; startFrame: number; endFrame: number; words: { w: string; s: number; e: number }[] };
export type Chapter = { index: number; fromFrame: number; label: string; teaser?: string };
/** The book's graphic hand (scripts/lib/book-skin.js; drawn by the Antidote engine too): absent = the channel's look. */
/** 2026-11-24 cinema pilot: the book's art direction (paper / ink / accent of its own illustrations). Set = the film is drawn
 *  in cinema modes: no shared paper, desk, specks or rail; subtitles in a soft ink band. Absent = exactly as before. */
export type VoxArtDirection = { paper: string; ink: string; accent: string };
export type VoxSkin = { caption?: string; plate?: string; font?: string };
/** The narrative form and the parts the hosts announced (scripts/lib/narrative-form.js filmForm): the chapter cards follow them. */
export type VoxForm = { key: string; part: string; name: string; parts: { n: number; from: number; title?: string }[] };
export type VoxConfig = { meta: { audio: string; slug?: string; progress?: boolean; /** Opt-in transition sound layer — see sfx.tsx for why it is not on by default. */ sfx?: boolean; skin?: VoxSkin; form?: VoxForm; /** the producer's note (src/components/ProducerNote.tsx) */ take?: { note: string };
  /** 2026-11-23, the book's OWN places (one image each, scenes/<slug>/place-<id>.png) drawn behind the beats instead of
   *  the shared paper every Vox film stood on; `home` is where the film starts. Absent = the shared paper, as before. */
  places?: Record<string, string>; home?: string; artDirection?: VoxArtDirection;
  /** Melies 2A: "softFoley" = paper swishes / page turns on planned transitions and chapter cards only (no ticks), gain <= 0.096;
   *  needs meta.sfx === true like every sfx pack. */
  sfxPack?: "foley" | "synthetic" | "softFoley";
  /** the room tone under the narration: "<bed id>" | { bed, gain?, mode?: "full" | "hookOnly", hookEndSec?, fadeOutSec? } - opt-in, absent = none */
  musicBed?: string | { bed: string; gain?: number; mode?: "full" | "hookOnly"; hookEndSec?: number; fadeOutSec?: number };
  /** the book's six-axis caption recipe (shared/captionRecipe.ts) - present = WCAG-adaptive recipe captions in the bottom band */
  captionRecipe?: { face?: string; size?: number; block?: string; align?: string; mark?: string; edge?: string };
  /** the BookVisualDNA type families as CSS values ('"Bebas Neue", sans-serif') - used by the recipe captions */
  fonts?: { display?: string; body?: string };
  /** the cinematography contract (editing style / camera tempo / colour), read by the edit director (2B) */
  cinematography?: { editingStyle?: string; cameraTempo?: string; colorContract?: string } }; captions: Caption[]; beats: Beat[]; chapters?: Chapter[] };
