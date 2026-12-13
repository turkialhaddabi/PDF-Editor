import { describe, expect, it } from 'vitest';
import * as mupdf from 'mupdf';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { buildPdf } from './exportPdf';
import { finishPdf } from './secure';
import type { Annot } from './annots';
import type { PageItem } from './model';

async function source() {
  const d = await PDFDocument.create();
  const f = await d.embedFont(StandardFonts.Helvetica);
  const p = d.addPage([400, 600]);
  p.drawText('Account 12345678', { x: 50, y: 500, size: 14, font: f });
  p.drawText('Keep this line', { x: 50, y: 400, size: 14, font: f });
  return d.save();
}

/** All text a reader could copy out of each page. */
function textOf(bytes: Uint8Array) {
  const doc = mupdf.Document.openDocument(bytes.slice(), 'application/pdf');
  return Array.from({ length: doc.countPages() }, (_, i) => doc.loadPage(i).toStructuredText("").asText());
}

// "Account 12345678" sits at y = 600 - 500 = 100 from the top (baseline), so about 88..104.
const over = (kind: 'redact' | 'whiteout', id = 'r'): Annot => ({ id, kind, x: 40, y: 84, w: 200, h: 24, angle: 0, color: '#000000' });

const build = (bytes: Uint8Array, pages: PageItem[], opts = {}) => buildPdf(pages, () => ({ bytes, name: 'a' }), opts);

describe('redaction', () => {
  it('removes the text under a redaction for good, and nothing else', async () => {
    const bytes = await source();
    const out = await build(bytes, [{ id: 'p', src: 'a', index: 0, rot: 0, annots: [over('redact')] }]);
    const [t] = textOf(out);
    expect(t).not.toContain('12345678');
    expect(t).not.toContain('Account');
    expect(t).toContain('Keep this line');
  });

  it('leaves text under a white-out unless asked to remove hidden text', async () => {
    const bytes = await source();
    const page: PageItem = { id: 'p', src: 'a', index: 0, rot: 0, annots: [over('whiteout')] };
    expect(textOf(await build(bytes, [page]))[0]).toContain('12345678');
    expect(textOf(await build(bytes, [page], { removeHidden: true }))[0]).not.toContain('12345678');
  });

  it('redacts each copy of a duplicated page on its own', async () => {
    const bytes = await source();
    const out = await build(bytes, [
      { id: 'p1', src: 'a', index: 0, rot: 0, annots: [over('redact')] },
      { id: 'p2', src: 'a', index: 0, rot: 0 },
      { id: 'p3', src: 'a', index: 0, rot: 90, annots: [{ ...over("redact"), y: 184 }] },
    ]);
    const t = textOf(out);
    expect(t[0]).not.toContain('12345678');
    expect(t[1]).toContain('12345678');
    expect(t[2]).toContain('12345678');
    expect(t[2]).not.toContain('Keep this line');
  });
});

describe('finishing', () => {
  it('shrinks large pictures', async () => {
    const w = 3000;
    const h = 2000;
    const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, w, h], false);
    const px = pix.getPixels();
    for (let i = 0; i < w * h; i++) {
      const x = i % w;
      const y = (i / w) | 0;
      const red = x < w / 3 && y < h / 3; // a red block in the top-left corner
      if (red) {
        px[i * 3] = 220;
        px[i * 3 + 1] = 30;
        px[i * 3 + 2] = 30;
        continue;
      }
      px[i * 3] = (x * 255) / w;
      px[i * 3 + 1] = (y * 255) / h;
      px[i * 3 + 2] = (Math.sin(x / 7) * Math.cos(y / 5) * 60 + 128 + ((i * 2654435761) % 23)) | 0;
    }
    const d = await PDFDocument.create();
    const img = await d.embedPng(pix.asPNG());
    d.addPage([600, 400]).drawImage(img, { x: 0, y: 0, width: 600, height: 400 });
    const bytes = await d.save();
    const smaller = await finishPdf(bytes, { quality: 'smaller', flatten: false });
    const smallest = await finishPdf(bytes, { quality: 'smallest', flatten: false });
    expect(smaller.length).toBeLessThan(bytes.length * 0.5);
    expect(smallest.length).toBeLessThan(smaller.length);
    // Still a valid PDF with a picture on its page.
    const page = mupdf.Document.openDocument(smallest.slice(), 'application/pdf').loadPage(0);
    expect(page.getBounds()).toEqual([0, 0, 600, 400]);
    // The picture is still the right way round: red block top-left, the rest not red.
    const shot = page.toPixmap([0.1, 0, 0, 0.1, 0, 0], mupdf.ColorSpace.DeviceRGB, false);
    const at = (x: number, y: number) => {
      const p = shot.getPixels();
      const i = (y * shot.getWidth() + x) * 3;
      return [p[i], p[i + 1], p[i + 2]];
    };
    const sw = shot.getWidth();
    const sh = shot.getHeight();
    const isRed = (c: number[]) => c[0] > 180 && c[1] < 80 && c[2] < 80;
    expect(isRed(at(Math.round(sw * 0.3), Math.round(sh * 0.3)))).toBe(true);
    expect(isRed(at(Math.round(sw * 0.3), Math.round(sh * 0.36)))).toBe(false);
    expect(isRed(at(Math.round(sw * 0.36), Math.round(sh * 0.3)))).toBe(false);
    expect(isRed(at(Math.round(sw * 0.9), Math.round(sh * 0.9)))).toBe(false);
  }, 30000);

  it('flattens comments into the page', async () => {
    const bytes = await source();
    const note: Annot = { id: 'n', kind: 'note', x: 10, y: 10, w: 22, h: 22, angle: 0, text: 'Hi', color: '#ffd400' };
    const out = await build(bytes, [{ id: 'p', src: 'a', index: 0, rot: 0, annots: [note] }], { finish: { quality: 'original', flatten: true } });
    const doc = await PDFDocument.load(out);
    expect(doc.getPage(0).node.Annots()?.size() ?? 0).toBe(0);
  });
});
