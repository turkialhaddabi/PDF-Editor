// Applies a page's crop, margins and paper size to a pdf-lib page.
//
// The page's content is wrapped in a transform that moves and scales it onto
// the new sheet, clipped to the crop, so text stays text and links keep
// working (their areas are moved too).

import { PDFArray, PDFDict, PDFName, PDFNumber, PDFPage, PDFDocument, clip, concatTransformationMatrix, endPath, popGraphicsState, pushGraphicsState, rectangle } from 'pdf-lib';
import { apply, baseSizeOf, baseToUser, type CropBox, type Matrix } from './drawAnnots';
import { frameOf, isPlain, type PageLayout } from './layout';

/** m1 after m2. */
export const compose = (A: Matrix, B: Matrix): Matrix => [
  A[0] * B[0] + A[2] * B[1],
  A[1] * B[0] + A[3] * B[1],
  A[0] * B[2] + A[2] * B[3],
  A[1] * B[2] + A[3] * B[3],
  A[0] * B[4] + A[2] * B[5] + A[4],
  A[1] * B[4] + A[3] * B[5] + A[5],
];

export function invert(m: Matrix): Matrix {
  const [a, b, c, d, e, f] = m;
  const det = a * d - b * c;
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
}

function bounds(m: Matrix, x0: number, y0: number, x1: number, y1: number) {
  const pts = [apply(m, x0, y0), apply(m, x1, y0), apply(m, x0, y1), apply(m, x1, y1)];
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  return { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
}

/**
 * Reframes the page. `rotation` and `box` are the page's own /Rotate and crop
 * box. Returns the new crop box (the whole new sheet).
 */
export function applyLayout(doc: PDFDocument, page: PDFPage, rotation: number, box: CropBox, layout?: PageLayout): CropBox {
  if (isPlain(layout)) return box;
  const B = baseSizeOf(rotation, box);
  const f = frameOf(B, layout);
  const m = baseToUser(rotation, box);
  const nb: CropBox = rotation % 180 ? { x: 0, y: 0, width: f.H, height: f.W } : { x: 0, y: 0, width: f.W, height: f.H };
  const m2 = baseToUser(rotation, nb);
  // Base display space (y up) of the old page to that of the new sheet.
  const D: Matrix = [f.s, 0, 0, f.s, f.ox - f.C.x * f.s, f.H - f.oy - (B.h - f.C.y) * f.s];
  const T = compose(m2, compose(D, invert(m)));
  const clipBox = bounds(m2, f.ox, f.H - f.oy - f.C.h * f.s, f.ox + f.C.w * f.s, f.H - f.oy);

  page.node.normalize();
  const start = doc.context.register(
    doc.context.contentStream([
      pushGraphicsState(),
      rectangle(clipBox.x, clipBox.y, clipBox.width, clipBox.height),
      clip(),
      endPath(),
      concatTransformationMatrix(...T),
    ]),
  );
  const end = doc.context.register(doc.context.contentStream([popGraphicsState()]));
  page.node.wrapContentStreams(start, end);
  // Whatever is drawn next (stamps) goes on top, outside the transform.
  const p = page as unknown as { contentStream?: unknown; contentStreamRef?: unknown };
  p.contentStream = undefined;
  p.contentStreamRef = undefined;

  // Move links and comments with the content.
  const annots = page.node.Annots();
  if (annots) {
    for (let i = 0; i < annots.size(); i++) {
      const a = annots.lookup(i);
      if (!(a instanceof PDFDict)) continue;
      const r = a.lookup(PDFName.of('Rect'));
      if (!(r instanceof PDFArray) || r.size() < 4) continue;
      const v = [0, 1, 2, 3].map((k) => (r.lookup(k) as PDFNumber).asNumber());
      const q = bounds(T, v[0], v[1], v[2], v[3]);
      a.set(PDFName.of('Rect'), doc.context.obj([q.x, q.y, q.x + q.width, q.y + q.height]));
    }
  }

  page.setMediaBox(nb.x, nb.y, nb.width, nb.height);
  page.setCropBox(nb.x, nb.y, nb.width, nb.height);
  for (const k of ['TrimBox', 'BleedBox', 'ArtBox']) page.node.delete(PDFName.of(k));
  return nb;
}
