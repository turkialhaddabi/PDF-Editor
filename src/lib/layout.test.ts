import { describe, expect, it } from 'vitest';
import { PDFDocument, StandardFonts, degrees } from 'pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { buildPdf } from './exportPdf';
import { frameOf, type PageLayout } from './layout';
import { newStamp, stampPlan, fillText } from './stamps';
import type { PageItem } from './model';

/** A 400 × 600 page with HELLO near its top-left, turned by the file's own /Rotate. */
async function source(rot: number) {
  const d = await PDFDocument.create();
  const f = await d.embedFont(StandardFonts.Helvetica);
  const p = d.addPage([400, 600]);
  p.drawText('HELLO', { x: 100, y: 500, size: 20, font: f });
  p.drawText('WORLD', { x: 300, y: 50, size: 20, font: f });
  p.setRotation(degrees(rot));
  return d.save();
}

/** Where a viewer shows each word's baseline start, and the page size. */
async function look(bytes: Uint8Array) {
  const doc = await getDocument({ data: bytes.slice(), useSystemFonts: false }).promise;
  const page = await doc.getPage(1);
  const vp = page.getViewport({ scale: 1 });
  const content = await page.getTextContent();
  const pos: Record<string, { x: number; y: number }> = {};
  for (const i of content.items) {
    if (!('str' in i) || !i.str.trim()) continue;
    const [x, y] = vp.convertToViewportPoint(i.transform[4], i.transform[5]);
    pos[i.str] = { x: +x.toFixed(1), y: +y.toFixed(1) };
  }
  return { pos, w: +vp.width.toFixed(1), h: +vp.height.toFixed(1) };
}

const run = (bytes: Uint8Array, page: Partial<PageItem>, opts = {}) =>
  buildPdf([{ id: 'p', src: 'a', index: 0, rot: 0, ...page }], () => ({ bytes, name: 'a' }), opts);

describe('page layout export', () => {
  it.each([0, 90, 180, 270])('crop, margins and paper size move content as shown (file rotated %i)', async (rot) => {
    const bytes = await source(rot);
    const before = await look(bytes);
    const base = { w: before.w, h: before.h };
    const hello = before.pos.HELLO;
    const layouts: PageLayout[] = [
      { crop: { x: hello.x - 30, y: hello.y - 40, w: 150, h: 120 } },
      { crop: { x: hello.x - 30, y: hello.y - 40, w: 150, h: 120 }, margin: 20 },
      { margin: 36 },
      { paper: { w: 612, h: 792 }, margin: 18 },
    ];
    for (const layout of layouts) {
      const f = frameOf(base, layout);
      const after = await look(await run(bytes, { layout }));
      expect(after.w).toBeCloseTo(f.W, 0);
      expect(after.h).toBeCloseTo(f.H, 0);
      // A viewer drops letters cut off by the crop, so look for the start of the word.
      const got = Object.entries(after.pos).find(([k]) => k.startsWith('HE'))![1];
      expect(got.x).toBeCloseTo((hello.x - f.C.x) * f.s + f.ox, 0);
      expect(got.y).toBeCloseTo((hello.y - f.C.y) * f.s + f.oy, 0);
    }
  });

  it('keeps the user rotation on top of the layout', async () => {
    const bytes = await source(0);
    const after = await look(await run(bytes, { rot: 90, layout: { margin: 10 } }));
    expect(after.w).toBeCloseTo(620, 0);
    expect(after.h).toBeCloseTo(420, 0);
  });
});

describe('stamps', () => {
  it('numbers only the chosen pages', () => {
    const s = { ...newStamp('s', 'numbers'), pages: '2-' };
    const plan = stampPlan(s, 4, 'f.pdf');
    expect(plan[0]).toBeNull();
    expect(plan.slice(1).map((i) => fillText(s, i!))).toEqual(['Page 1 of 3', 'Page 2 of 3', 'Page 3 of 3']);
  });

  it('fills in the file name and date', () => {
    const s = { ...newStamp('s', 'custom'), text: '{file} · {date}', date: '2026-03-05', dateFormat: 'D MMMM YYYY' };
    expect(fillText(s, { num: 1, total: 1, file: 'Report.pdf' })).toBe('Report.pdf · 5 March 2026');
  });

  it.each([0, 90])('puts page numbers at the bottom centre of the page as shown (user rotation %i)', async (rot) => {
    const bytes = await source(0);
    const stamp = { ...newStamp('n', 'numbers'), text: 'Page {page}', size: 10, margin: 20 };
    const out = await run(bytes, { rot, layout: { margin: 10 } }, { stamps: [stamp] });
    const after = await look(out);
    const p = after.pos['Page 1'];
    expect(p).toBeTruthy();
    expect(Math.abs(p.x + 14 - after.w / 2)).toBeLessThan(6); // "Page 1" is about 28pt wide
    expect(after.h - p.y).toBeGreaterThan(20);
    expect(after.h - p.y).toBeLessThan(30);
  });

  it('draws a turned, see-through watermark', async () => {
    const bytes = await source(0);
    const out = await run(bytes, {}, { stamps: [newStamp('w', 'watermark')] });
    const doc = await getDocument({ data: out, useSystemFonts: false }).promise;
    const content = await (await doc.getPage(1)).getTextContent();
    const wm = content.items.find((i) => 'str' in i && i.str === 'CONFIDENTIAL') as { transform: number[] };
    expect(wm).toBeTruthy();
    expect(wm.transform[1]).toBeGreaterThan(0); // rising: turned counter-clockwise
  });
});
