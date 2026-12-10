import { describe, expect, it } from 'vitest';
import { PDFDocument, degrees } from 'pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { apply, baseToUser } from './drawAnnots';
import { buildPdf } from './exportPdf';
import type { TextAnnot } from './annots';
import type { PageItem } from './model';

const box = { x: 10, y: 20, width: 200, height: 300 };

describe('baseToUser', () => {
  // Base display space here is y-up with the origin at the displayed bottom-left.
  // The displayed top-left corner must land on the right corner of the crop box.
  it.each([
    [0, { x: 10, y: 320 }],
    [90, { x: 10, y: 20 }],
    [180, { x: 210, y: 20 }],
    [270, { x: 210, y: 320 }],
  ])('rotation %i maps the displayed top-left correctly', (rot, expected) => {
    const m = baseToUser(rot, box);
    const H = rot % 180 ? box.width : box.height;
    expect(apply(m, 0, H)).toEqual(expected);
  });
});

const text = (over: Partial<TextAnnot> = {}): TextAnnot => ({
  id: 't',
  kind: 'text',
  x: 50,
  y: 60,
  w: 100,
  h: 24,
  angle: 0,
  text: 'HELLO',
  size: 20,
  color: '#000000',
  font: 'sans',
  bold: false,
  ...over,
});

/** Where pdf.js, seeing the page as a viewer would, finds the start of the text baseline. */
async function textOrigin(bytes: Uint8Array) {
  const doc = await getDocument({ data: bytes, useSystemFonts: false }).promise;
  const page = await doc.getPage(1);
  const vp = page.getViewport({ scale: 1 });
  const content = await page.getTextContent();
  const item = content.items.find((i) => 'str' in i && i.str === 'HELLO') as { transform: number[] };
  const [x, y] = vp.convertToViewportPoint(item.transform[4], item.transform[5]);
  return { x: Math.round(x), y: Math.round(y), w: Math.round(vp.width), h: Math.round(vp.height) };
}

describe('text export', () => {
  it.each([0, 90, 180, 270])('lands where it was placed on a page the file rotates by %i', async (rot) => {
    const src = await PDFDocument.create();
    src.addPage([400, 600]).setRotation(degrees(rot));
    const bytes = await src.save();
    const page: PageItem = { id: 'p', src: 'a', index: 0, rot: 0, annots: [text()] };
    const out = await buildPdf([page], () => ({ bytes, name: 'a' }));
    const o = await textOrigin(out);
    // Baseline sits about 0.947 × size below the top of the box.
    expect(o.x).toBe(50);
    expect(o.y).toBe(60 + 19);
  });

  it('turns with the page when the user rotates it', async () => {
    const src = await PDFDocument.create();
    src.addPage([400, 600]);
    const bytes = await src.save();
    const page: PageItem = { id: 'p', src: 'a', index: 0, rot: 90, annots: [text()] };
    const o = await textOrigin(await buildPdf([page], () => ({ bytes, name: 'a' })));
    // Page now shows 600 wide; base point (50, 79) turns clockwise to (600-79, 50).
    expect(o).toEqual({ x: 600 - 79, y: 50, w: 600, h: 400 });
  });

  it('writes upright text into a box turned for a rotated view', async () => {
    const src = await PDFDocument.create();
    src.addPage([400, 600]);
    const bytes = await src.save();
    // Shown rotated 90° clockwise, text typed upright is turned 270° in base space.
    const page: PageItem = { id: 'p', src: 'a', index: 0, rot: 90, annots: [text({ angle: 270, w: 24, h: 100 })] };
    const o = await textOrigin(await buildPdf([page], () => ({ bytes, name: 'a' })));
    // Base box x 50..74, y 60..160 shows at x 600-160..600-60, y 50..74:
    // 100 wide and 24 tall, upright. The baseline starts at its left, 19 below its top.
    expect(o.x).toBe(600 - 160);
    expect(o.y).toBe(50 + 19);
  });
});

describe('notes', () => {
  it('become real PDF comments', async () => {
    const page: PageItem = {
      id: 'p',
      src: null,
      index: 0,
      rot: 0,
      size: { w: 300, h: 300 },
      annots: [{ id: 'n', kind: 'note', x: 10, y: 10, w: 22, h: 22, angle: 0, text: 'Check this', color: '#f5c400' }],
    };
    const doc = await getDocument({ data: await buildPdf([page], () => ({ bytes: new Uint8Array(), name: '' })) }).promise;
    const annots = await (await doc.getPage(1)).getAnnotations();
    expect(annots[0].subtype).toBe('Text');
    expect(annots[0].contentsObj.str).toBe('Check this');
  });
});
