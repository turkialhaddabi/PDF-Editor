// Small geometry helpers for annotations in the base frame (points, y down).

import { LINE_HEIGHT, contentSize, unionRect, type Angle, type Annot, type FontName, type Rect } from './annots';
import { cssFont } from './fonts';

/** Turns a vector clockwise by a multiple of 90° (screen coordinates, y down). */
export function turn(x: number, y: number, deg: number) {
  switch (((deg % 360) + 360) % 360) {
    case 90:
      return { x: -y, y: x };
    case 180:
      return { x: -x, y: -y };
    case 270:
      return { x: y, y: -x };
    default:
      return { x, y };
  }
}

/** The angle that makes content read upright on a page shown turned by `rot`. */
export const uprightAngle = (rot: number) => ((360 - (((rot % 360) + 360) % 360)) % 360) as Angle;

/** Base-frame position of a point given in the item's own upright frame. */
export function contentToBase(a: Annot, lx: number, ly: number) {
  const c = contentSize(a);
  const v = turn(lx - c.w / 2, ly - c.h / 2, a.angle);
  return { x: a.x + a.w / 2 + v.x, y: a.y + a.h / 2 + v.y };
}

/**
 * Gives an item a new content size while keeping its content's top-left
 * corner (as seen on screen) where it was, so text grows to the right and
 * down as you type, whatever the page's rotation.
 */
export function resizeContent<T extends Annot>(a: T, cw: number, ch: number): T {
  const anchor = contentToBase(a, 0, 0);
  return placeContent(a, anchor, cw, ch);
}

/** Positions an item so its content's top-left is at `anchor` (base frame). */
export function placeContent<T extends Annot>(a: T, anchor: { x: number; y: number }, cw: number, ch: number): T {
  const v = turn(-cw / 2, -ch / 2, a.angle);
  const cx = anchor.x - v.x;
  const cy = anchor.y - v.y;
  const w = a.angle % 180 ? ch : cw;
  const h = a.angle % 180 ? cw : ch;
  return { ...a, x: cx - w / 2, y: cy - h / 2, w, h };
}

let measureCtx: CanvasRenderingContext2D | null = null;

/** Size of a block of text in points, laid out like the editor shows it. */
export function measureText(text: string, size: number, font: FontName, bold: boolean, italic = false) {
  measureCtx ??= document.createElement('canvas').getContext('2d')!;
  measureCtx.font = cssFont(font, { bold, italic }, size);
  const lines = text.split('\n');
  const widest = Math.max(...lines.map((l) => measureCtx!.measureText(l).width));
  return { w: Math.max(widest, size * 0.6) + size * 0.15, h: lines.length * LINE_HEIGHT * size };
}

export const normRect = (x1: number, y1: number, x2: number, y2: number): Rect => ({
  x: Math.min(x1, x2),
  y: Math.min(y1, y2),
  w: Math.abs(x2 - x1),
  h: Math.abs(y2 - y1),
});

const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/**
 * Turns a dragged box into one rectangle per line of text it covers, snapped
 * to the lines' height and trimmed to the dragged width. Pages without text
 * (scans) just get the dragged box.
 */
export function markRects(drag: Rect, text: Rect[]): Rect[] {
  const hits = text.filter((t) => overlaps(t, drag));
  if (!hits.length) return [drag];
  hits.sort((a, b) => a.y - b.y);
  const lines: Rect[][] = [];
  for (const h of hits) {
    const line = lines.find((l) => Math.abs(l[0].y + l[0].h / 2 - (h.y + h.h / 2)) < Math.min(l[0].h, h.h) * 0.5);
    if (line) line.push(h);
    else lines.push([h]);
  }
  const out: Rect[] = [];
  for (const l of lines) {
    const u = unionRect(l);
    const x1 = Math.max(u.x, drag.x);
    const x2 = Math.min(u.x + u.w, drag.x + drag.w);
    if (x2 - x1 > 0.5) out.push({ x: x1, y: u.y, w: x2 - x1, h: u.h });
  }
  return out.length ? out : [drag];
}
