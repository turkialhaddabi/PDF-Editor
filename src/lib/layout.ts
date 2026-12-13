// Crop, margins and paper size of a page.
//
// A page's layout keeps the original page and describes how it is framed:
// which part of it shows (the crop, in base coordinates), and the size of the
// sheet it sits on. Nothing is cut away, so a crop can always be undone.

import type { Rect } from './annots';

export type Size = { w: number; h: number };

export type PageLayout = {
  /** The part of the page that shows, base frame (points, y down). */
  crop?: Rect;
  /** Sheet size (portrait); the page is scaled to fit inside the margins and centred. */
  paper?: Size;
  /** White space around the page, in points. */
  margin?: number;
};

/**
 * How the page sits on its sheet: the sheet is W × H (base orientation), and
 * the crop C of the original page is drawn at (ox, oy) scaled by s.
 */
export type Frame = { W: number; H: number; s: number; ox: number; oy: number; C: Rect };

export const MM = 72 / 25.4;

export const PAPERS: { id: string; label: string; size: Size }[] = [
  { id: 'a4', label: 'A4', size: { w: 595.28, h: 841.89 } },
  { id: 'letter', label: 'Letter', size: { w: 612, h: 792 } },
  { id: 'legal', label: 'Legal', size: { w: 612, h: 1008 } },
  { id: 'a3', label: 'A3', size: { w: 841.89, h: 1190.55 } },
  { id: 'a5', label: 'A5', size: { w: 419.53, h: 595.28 } },
];

export function clampRect(r: Rect, base: Size): Rect {
  const x = Math.max(0, Math.min(base.w - 1, r.x));
  const y = Math.max(0, Math.min(base.h - 1, r.y));
  return { x, y, w: Math.max(1, Math.min(base.w - x, r.w)), h: Math.max(1, Math.min(base.h - y, r.h)) };
}

export const isPlain = (l?: PageLayout) => !l || (!l.crop && !l.paper && !l.margin);

export function frameOf(base: Size, l?: PageLayout): Frame {
  const C = l?.crop ? clampRect(l.crop, base) : { x: 0, y: 0, w: base.w, h: base.h };
  const m = Math.max(0, l?.margin ?? 0);
  if (l?.paper) {
    let { w: W, h: H } = l.paper;
    // Turn the sheet to match the page: landscape pages go on landscape sheets.
    if (base.w > base.h !== W > H) [W, H] = [H, W];
    const s = Math.max(0.01, Math.min((W - 2 * m) / C.w, (H - 2 * m) / C.h));
    return { W, H, s, ox: (W - C.w * s) / 2, oy: (H - C.h * s) / 2, C };
  }
  return { W: C.w + 2 * m, H: C.h + 2 * m, s: 1, ox: m, oy: m, C };
}
