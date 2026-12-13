// Things added on top of a page: text, drawings, highlights, notes, images.
//
// Coordinates are in PDF points in the page's *base* orientation: the page as
// the file itself shows it, before any rotation the user adds in this app,
// with the origin at the top-left and y going down. Keeping them there means
// annotations stay attached to the page content when the page is rotated.

export type Angle = 0 | 90 | 180 | 270;
export type Rect = { x: number; y: number; w: number; h: number };

type Base = Rect & {
  id: string;
  /**
   * Clockwise turn of the content inside its box, so that something added
   * while the page is shown rotated reads upright on screen. For 90 and 270
   * the content's own width and height are the box's height and width.
   */
  angle: Angle;
};

/** A font id from fonts.ts ('sans', 'serif', 'carlito', ...). */
export type FontName = string;

export type TextAnnot = Base & {
  kind: 'text';
  text: string;
  size: number;
  color: string;
  font: FontName;
  bold: boolean;
  italic?: boolean;
  /**
   * For text that replaces text already in the PDF: a patch in the page's
   * background colour hiding the original, in absolute base coordinates. It
   * stays put when the new text is moved, and goes when the text is deleted.
   */
  cover?: Rect & { color: string };
};

export type InkAnnot = Base & {
  kind: 'ink';
  /** Strokes as flat [x0, y0, x1, y1, ...] lists, relative to the box at size vw × vh. */
  strokes: number[][];
  vw: number;
  vh: number;
  color: string;
  width: number;
};

export type MarkKind = 'highlight' | 'underline' | 'strike';
export type MarkAnnot = Base & {
  kind: MarkKind;
  /** One rectangle per text line, relative to the box. */
  rects: Rect[];
  color: string;
};

/** A white-out covers; a redaction also removes what is underneath when saving. */
export type ShapeAnnot = Base & { kind: 'whiteout' | 'redact'; color: string };

export type NoteAnnot = Base & { kind: 'note'; text: string; color: string };

export type ImageAnnot = Base & { kind: 'image'; asset: string };

export type Annot = TextAnnot | InkAnnot | MarkAnnot | ShapeAnnot | NoteAnnot | ImageAnnot;

export const NOTE_SIZE = 22;

export const LINE_HEIGHT = 1.2;

/**
 * Where the first baseline sits below the top of a line box, as a fraction of
 * the font size, for CSS line-height 1.2, from a font's ascent and descent
 * (as fractions of the size). The browser lays text out the same way.
 */
export const baselineFrom = (ascent: number, descent: number) => (LINE_HEIGHT - (ascent + Math.abs(descent))) / 2 + ascent;

/** Measured baselines of the built-in fonts' usual stand-ins, for when nothing better is known. */
export const BASELINE: Record<string, number> = { sans: 0.947, serif: 0.938, mono: 0.867 };

export const isRtl = (s: string) => /[֐-ࣿיִ-﷿ﹰ-ﻼ]/.test(s);

/** The content's own width and height (box size with the turn undone). */
export function contentSize(a: Base) {
  return a.angle % 180 ? { w: a.h, h: a.w } : { w: a.w, h: a.h };
}

export const unionRect = (rs: Rect[]): Rect => {
  const x = Math.min(...rs.map((r) => r.x));
  const y = Math.min(...rs.map((r) => r.y));
  const r = Math.max(...rs.map((r) => r.x + r.w));
  const b = Math.max(...rs.map((r) => r.y + r.h));
  return { x, y, w: r - x, h: b - y };
};

/** Turns a list of points into a smooth SVG path (quadratic curves through midpoints). */
export function strokePath(pts: number[], sx = 1, sy = 1): string {
  if (pts.length < 2) return '';
  const X = (i: number) => +(pts[i] * sx).toFixed(2);
  const Y = (i: number) => +(pts[i + 1] * sy).toFixed(2);
  if (pts.length <= 2) return `M${X(0)} ${Y(0)}l0.01 0`;
  let d = `M${X(0)} ${Y(0)}`;
  for (let i = 2; i < pts.length - 2; i += 2) {
    const mx = (X(i) + X(i + 2)) / 2;
    const my = (Y(i) + Y(i + 2)) / 2;
    d += `Q${X(i)} ${Y(i)} ${mx.toFixed(2)} ${my.toFixed(2)}`;
  }
  const n = pts.length - 2;
  d += `L${X(n)} ${Y(n)}`;
  return d;
}

export function hexToRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  const n = m ? parseInt(m[1], 16) : 0;
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/** Moves a box by dx, dy (base coordinates). */
export const moved = <T extends Annot>(a: T, dx: number, dy: number): T => ({ ...a, x: a.x + dx, y: a.y + dy });

export const canResize = (a: Annot) => a.kind === 'text' || a.kind === 'ink' || a.kind === 'image' || a.kind === 'whiteout' || a.kind === 'redact';
