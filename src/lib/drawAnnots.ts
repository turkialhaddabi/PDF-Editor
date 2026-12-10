// Writes annotations into a pdf-lib page.
//
// Everything is drawn inside one transform that maps "base display" space
// (points, origin bottom-left of the page as the file shows it, y up) into
// the page's own PDF space, whatever its /Rotate and crop box are.

import {
  BlendMode,
  LineCapStyle,
  LineJoinStyle,
  PDFDocument,
  PDFFont,
  PDFHexString,
  PDFImage,
  PDFPage,
  StandardFonts,
  concatTransformationMatrix,
  popGraphicsState,
  pushGraphicsState,
  rgb,
  setLineJoin,
} from 'pdf-lib';
import {
  BASELINE,
  LINE_HEIGHT,
  contentSize,
  hexToRgb,
  strokePath,
  type Annot,
  type FontName,
  type TextAnnot,
} from './annots';

export type Matrix = [number, number, number, number, number, number];

export type CropBox = { x: number; y: number; width: number; height: number };

/**
 * Matrix from base-display space (y up, origin at the displayed bottom-left)
 * to PDF user space, for a page with the given /Rotate and crop box.
 */
export function baseToUser(rotation: number, box: CropBox): Matrix {
  const x0 = box.x;
  const y0 = box.y;
  const x1 = box.x + box.width;
  const y1 = box.y + box.height;
  switch (((rotation % 360) + 360) % 360) {
    case 90:
      return [0, 1, -1, 0, x1, y0];
    case 180:
      return [-1, 0, 0, -1, x1, y1];
    case 270:
      return [0, -1, 1, 0, x0, y1];
    default:
      return [1, 0, 0, 1, x0, y0];
  }
}

/** Base-display size (points) of a page: its crop box, turned by /Rotate. */
export function baseSizeOf(rotation: number, box: CropBox) {
  return rotation % 180 ? { w: box.height, h: box.width } : { w: box.width, h: box.height };
}

export const apply = (m: Matrix, x: number, y: number) => ({ x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] });

export type Asset = { bytes: Uint8Array; type: 'png' | 'jpg' };

export type DrawContext = {
  doc: PDFDocument;
  getAsset: (id: string) => Asset;
  /** Renders text the standard PDF fonts can't write (e.g. Arabic) as a PNG. */
  rasterizeText?: (a: TextAnnot) => Promise<Uint8Array>;
  fonts: Map<string, PDFFont>;
  images: Map<string, PDFImage>;
};

export function newDrawContext(doc: PDFDocument, getAsset: DrawContext['getAsset'], rasterizeText?: DrawContext['rasterizeText']): DrawContext {
  return { doc, getAsset, rasterizeText, fonts: new Map(), images: new Map() };
}

const FONT_FILES: Record<FontName, [StandardFonts, StandardFonts]> = {
  sans: [StandardFonts.Helvetica, StandardFonts.HelveticaBold],
  serif: [StandardFonts.TimesRoman, StandardFonts.TimesRomanBold],
  mono: [StandardFonts.Courier, StandardFonts.CourierBold],
};

async function font(ctx: DrawContext, name: FontName, bold: boolean) {
  const key = `${name}${bold}`;
  let f = ctx.fonts.get(key);
  if (!f) {
    f = await ctx.doc.embedFont(FONT_FILES[name][bold ? 1 : 0]);
    ctx.fonts.set(key, f);
  }
  return f;
}

async function image(ctx: DrawContext, id: string, bytes?: Uint8Array, type?: 'png' | 'jpg') {
  let img = ctx.images.get(id);
  if (!img) {
    const a = bytes ? { bytes, type: type! } : ctx.getAsset(id);
    img = a.type === 'jpg' ? await ctx.doc.embedJpg(a.bytes) : await ctx.doc.embedPng(a.bytes);
    ctx.images.set(id, img);
  }
  return img;
}

const color = (hex: string) => rgb(...hexToRgb(hex));

/**
 * Draws annotations on a page. `rotation` and `box` describe the page as it
 * is in the file (before the user's extra rotation, which is applied later
 * through /Rotate and so turns the annotations with the page).
 */
export async function drawAnnots(page: PDFPage, annots: Annot[], ctx: DrawContext, rotation: number, box: CropBox) {
  if (!annots.length) return;
  const m = baseToUser(rotation, box);
  const H = baseSizeOf(rotation, box).h;
  // Converts a base-display point with y down into the y-up drawing space.
  const up = (y: number) => H - y;

  page.pushOperators(pushGraphicsState(), concatTransformationMatrix(...m), setLineJoin(LineJoinStyle.Round));

  for (const a of annots) {
    if (a.kind === 'note') continue; // real PDF comments, added below
    // Each item is drawn in its own upright frame: origin at the content's
    // bottom-left, turned by the item's angle around the box centre.
    const c = contentSize(a);
    const cx = a.x + a.w / 2;
    const cy = up(a.y + a.h / 2);
    const rad = (-a.angle * Math.PI) / 180;
    const cos = Math.round(Math.cos(rad));
    const sin = Math.round(Math.sin(rad));
    // translate(cx,cy) · rotate(-angle) · translate(-cw/2,-ch/2)
    const ex = cx - (cos * c.w) / 2 + (sin * c.h) / 2;
    const ey = cy - (sin * c.w) / 2 - (cos * c.h) / 2;
    page.pushOperators(pushGraphicsState(), concatTransformationMatrix(cos, sin, -sin, cos, ex, ey));
    await drawOne(page, a, c, ctx);
    page.pushOperators(popGraphicsState());
  }

  page.pushOperators(popGraphicsState());

  for (const a of annots) {
    if (a.kind !== 'note') continue;
    const p1 = apply(m, a.x, up(a.y + a.h));
    const p2 = apply(m, a.x + a.w, up(a.y));
    const dict = ctx.doc.context.obj({
      Type: 'Annot',
      Subtype: 'Text',
      Rect: [Math.min(p1.x, p2.x), Math.min(p1.y, p2.y), Math.max(p1.x, p2.x), Math.max(p1.y, p2.y)],
      Contents: PDFHexString.fromText(a.text),
      T: PDFHexString.fromText('Note'),
      Name: 'Comment',
      C: hexToRgb(a.color),
      F: 4,
      Open: false,
    });
    page.node.addAnnot(ctx.doc.context.register(dict));
  }
}

/** Draws one item in its upright frame of size c (origin bottom-left, y up). */
async function drawOne(page: PDFPage, a: Annot, c: { w: number; h: number }, ctx: DrawContext) {
  switch (a.kind) {
    case 'whiteout':
      page.drawRectangle({ x: 0, y: 0, width: c.w, height: c.h, color: color(a.color) });
      return;
    case 'highlight':
    case 'underline':
    case 'strike':
      for (const r of a.rects) {
        const y = c.h - r.y - r.h;
        if (a.kind === 'highlight') {
          page.drawRectangle({ x: r.x, y, width: r.w, height: r.h, color: color(a.color), opacity: 0.4, blendMode: BlendMode.Multiply });
        } else {
          const t = Math.max(0.8, r.h * 0.07);
          const ly = a.kind === 'underline' ? y + t / 2 + r.h * 0.04 : y + r.h * 0.45;
          page.drawLine({ start: { x: r.x, y: ly }, end: { x: r.x + r.w, y: ly }, thickness: t, color: color(a.color) });
        }
      }
      return;
    case 'ink': {
      const sx = c.w / (a.vw || 1);
      const sy = c.h / (a.vh || 1);
      for (const s of a.strokes) {
        page.drawSvgPath(strokePath(s, sx, sy), {
          x: 0,
          y: c.h,
          borderColor: color(a.color),
          borderWidth: a.width * Math.sqrt(sx * sy),
          borderLineCap: LineCapStyle.Round,
        });
      }
      return;
    }
    case 'image': {
      const img = await image(ctx, a.asset);
      page.drawImage(img, { x: 0, y: 0, width: c.w, height: c.h });
      return;
    }
    case 'text':
      await drawText(page, a, c, ctx);
      return;
  }
}

async function drawText(page: PDFPage, a: TextAnnot, c: { w: number; h: number }, ctx: DrawContext) {
  const f = await font(ctx, a.font, a.bold);
  let encodable = true;
  try {
    f.encodeText(a.text.replace(/\n/g, ''));
  } catch {
    encodable = false;
  }
  if (!encodable) {
    // Characters outside the standard PDF fonts (Arabic, Chinese, emoji...):
    // place a sharp picture of the text instead.
    if (!ctx.rasterizeText) return;
    const png = await ctx.rasterizeText(a);
    const img = await image(ctx, `text:${a.id}:${Math.random()}`, png, 'png');
    page.drawImage(img, { x: 0, y: 0, width: c.w, height: c.h });
    return;
  }
  const lines = a.text.split('\n');
  lines.forEach((line, i) => {
    if (!line) return;
    const baseline = (i * LINE_HEIGHT + BASELINE[a.font]) * a.size;
    page.drawText(line, { x: 0, y: c.h - baseline, size: a.size, font: f, color: color(a.color) });
  });
}

