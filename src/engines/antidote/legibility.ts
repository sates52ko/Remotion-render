/**
 * legibility.ts — on-screen type a viewer can read on a PHONE (2026-12-05, operator: "cep telefonunda izlersen bazı
 * resimler ve yazılar ufak kalıyor, okunmuyor").
 *
 * A 1920 px frame is ~390 px wide on a phone held upright (scale ≈ 0.2) and ~840 px in landscape (≈ 0.44). Measured on
 * foundation's devices scaled to 390 px (audit/mobile-legibility): mechanism-step labels (13–24 px), callout labels
 * (17–22 px), name chips (15–19 px) and editorial side text could not be read at all; the burned subtitles (40–44 px)
 * and device headings (≥ 52 px) could. So every small literal goes through `fs()`: a tiered floor that keeps the
 * hierarchy (an eyebrow stays smaller than a label, a label smaller than a heading) but lifts every tier to phone size.
 * Text that does not fit at its floor loses words or lines — it is never shrunk below the floor again.
 * Guard: scripts/test-mobile-legibility.js (no bare small fontSize literal in the phone-checked devices).
 */

/** the tiers (px on the 1920×1080 frame) */
export const PHONE_TYPE = { eyebrow: 26, label: 32, body: 36, lead: 40, heading: 44 } as const;

/** a design size → the size a phone can read; identity at 46 px and above */
export function fs(px: number): number {
  if (!Number.isFinite(px)) return px;
  if (px <= 16) return Math.max(px, PHONE_TYPE.eyebrow);
  if (px <= 22) return Math.max(px, PHONE_TYPE.label);
  if (px <= 27) return Math.max(px, PHONE_TYPE.body);
  if (px <= 34) return Math.max(px, PHONE_TYPE.lead);
  if (px <= 45) return Math.max(px, PHONE_TYPE.heading);
  return px;
}

/** the smallest size any fitted text may shrink to */
export const MIN_FIT_PX = PHONE_TYPE.eyebrow;
