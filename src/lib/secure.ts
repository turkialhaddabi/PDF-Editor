// Things done with MuPDF (compiled to WebAssembly, loaded only when needed):
// secure redaction, finding text to redact, flattening and compression.

import type { Rect } from './annots';

type Mu = typeof import('mupdf');
let mu: Promise<Mu> | null = null;
/** Loads MuPDF the first time it's needed (a few MB, cached by the browser after). */
export const loadMupdf = () => (mu ??= import('mupdf'));

type MuDoc = InstanceType<Mu['PDFDocument']>;

function open(m: Mu, bytes: Uint8Array): MuDoc {
  // MuPDF keeps a reference to the buffer, so it gets its own copy.
  return m.Document.openDocument(bytes.slice(), 'application/pdf').asPDF()!;
}

const save = (doc: MuDoc, opts = 'garbage=4,compress') => doc.saveToBuffer(opts).asUint8Array().slice();

/**
 * Removes for good whatever lies under the given areas (text, the covered
 * part of images, and drawings), page by page. Areas are in base coordinates
 * (points, y down, as the file shows the page).
 */
export async function redactPdf(bytes: Uint8Array, areas: Map<number, Rect[]>): Promise<Uint8Array> {
  const m = await loadMupdf();
  const doc = open(m, bytes);
  for (const [i, rects] of areas) {
    if (!rects.length || i >= doc.countPages()) continue;
    const page = doc.loadPage(i) as InstanceType<Mu['PDFPage']>;
    for (const r of rects) {
      const a = page.createAnnotation('Redact');
      a.setRect([r.x, r.y, r.x + r.w, r.y + r.h]);
    }
    page.applyRedactions(false, m.PDFPage.REDACT_IMAGE_PIXELS, m.PDFPage.REDACT_LINE_ART_REMOVE_IF_COVERED, m.PDFPage.REDACT_TEXT_REMOVE);
  }
  // Collecting garbage drops anything the removed content left behind.
  return save(doc);
}

/** Every place a piece of text appears, per page index (base coordinates). Ignores case. */
export async function findText(bytes: Uint8Array, needle: string): Promise<Map<number, Rect[]>> {
  const out = new Map<number, Rect[]>();
  if (!needle.trim()) return out;
  const m = await loadMupdf();
  const doc = open(m, bytes);
  for (let i = 0; i < doc.countPages(); i++) {
    const hits = doc.loadPage(i).search(needle, 'ignore-case');
    const rects = hits.flat().map((q) => {
      const xs = [q[0], q[2], q[4], q[6]];
      const ys = [q[1], q[3], q[5], q[7]];
      const x = Math.min(...xs);
      const y = Math.min(...ys);
      // A little extra so no edge of a letter survives.
      return { x: x - 1, y: y - 1, w: Math.max(...xs) - x + 2, h: Math.max(...ys) - y + 2 };
    });
    if (rects.length) out.set(i, rects);
  }
  return out;
}

export type Quality = 'original' | 'smaller' | 'smallest';

export const QUALITY: Record<Quality, { label: string; hint: string; maxSide: number; jpeg: number }> = {
  original: { label: 'Original quality', hint: 'Pictures are left as they are', maxSide: 0, jpeg: 0 },
  smaller: { label: 'Smaller file', hint: 'Large pictures are shrunk a little; still sharp on screen and in print', maxSide: 2200, jpeg: 80 },
  smallest: { label: 'Smallest file', hint: 'Pictures are shrunk more; good for email and screens', maxSide: 1300, jpeg: 62 },
};

export type FinishOptions = { quality: Quality; flatten: boolean };

export const needsFinish = (o: FinishOptions) => o.quality !== 'original' || o.flatten;

/**
 * The last step when saving: makes forms and comments part of the page
 * (flatten), shrinks pictures and packs the file tightly.
 */
export async function finishPdf(bytes: Uint8Array, o: FinishOptions): Promise<Uint8Array> {
  if (!needsFinish(o)) return bytes;
  const m = await loadMupdf();
  const doc = open(m, bytes);
  if (o.flatten) doc.bake(true, true);
  if (o.quality !== 'original') shrinkImages(m, doc, QUALITY[o.quality]);
  const out = save(doc, 'garbage=4,compress,compress-fonts,compress-images,objstms=yes');
  // Packing can't always beat what was there; keep the smaller file unless flattening changed it.
  return !o.flatten && out.length >= bytes.length ? bytes : out;
}

/** Re-encodes pictures as JPEG, shrunk to at most `maxSide` pixels, where that makes them smaller. */
function shrinkImages(m: Mu, doc: MuDoc, q: { maxSide: number; jpeg: number }) {
  const n = doc.countObjects();
  // Soft masks (transparency) must stay exact, so they are left alone.
  const masks = new Set<number>();
  const images: number[] = [];
  for (let i = 1; i < n; i++) {
    // Streams are only seen as such through their reference.
    const obj = doc.newIndirect(i);
    if (!obj.isStream() || obj.get('Subtype').toString() !== '/Image') continue;
    const sm = obj.get('SMask');
    if (sm.isIndirect()) masks.add(sm.asIndirect());
    images.push(i);
  }
  for (const i of images) {
    if (masks.has(i)) continue;
    const ref = doc.newIndirect(i);
    const obj = ref;
    if (obj.get('ImageMask').toString() === 'true' || obj.get('Mask').isArray()) continue;
    const bpc = obj.get('BitsPerComponent');
    if (!bpc.isNull() && bpc.asNumber() < 8) continue; // black-and-white scans are already small
    try {
      const img = doc.loadImage(ref);
      const w = img.getWidth();
      const h = img.getHeight();
      if (w * h < 64 * 64) continue;
      const raw = obj.readRawStream().getLength();
      const scale = Math.min(1, q.maxSide / Math.max(w, h));
      let pix = img.toPixmap();
      const cs = pix.getColorSpace();
      const gray = !!cs && cs.isGray();
      if (!gray && !(cs && cs.isRGB())) pix = pix.convertToColorSpace(m.ColorSpace.DeviceRGB);
      const nw = Math.max(1, Math.round(w * scale));
      const nh = Math.max(1, Math.round(h * scale));
      if (scale < 1) pix = pix.warp([[0, 0], [w, 0], [w, h], [0, h]], nw, nh); // corners clockwise from top-left
      const jpg = pix.asJPEG(q.jpeg);
      if (jpg.length >= raw * 0.9) continue;
      obj.writeRawStream(jpg);
      obj.put('Filter', doc.newName('DCTDecode'));
      obj.delete('DecodeParms');
      obj.delete('Decode');
      obj.put('Width', nw);
      obj.put('Height', nh);
      obj.put('BitsPerComponent', 8);
      obj.put('ColorSpace', doc.newName(gray ? 'DeviceGray' : 'DeviceRGB'));
    } catch {
      // An unusual picture MuPDF can't redo is simply kept.
    }
  }
}
