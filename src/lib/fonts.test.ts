import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { FONTS, fontUrl, matchFont } from './fonts';
import { buildPdf } from './exportPdf';
import type { TextAnnot } from './annots';

const loadFont = async (url: string) => new Uint8Array(readFileSync(`.${url.replace(/\?.*$/, '')}`));

describe('matchFont', () => {
  it.each([
    ['ABCDEF+Calibri-Bold', 'carlito', true, false],
    ['Cambria-Italic', 'caladea', false, true],
    ['TimesNewRomanPS-BoldItalicMT', 'serif', true, true],
    ['ArialMT', 'sans', false, false],
    ['Arial,Bold', 'sans', true, false],
    ['CourierNewPSMT', 'mono', false, false],
    ['QWERTY+Georgia', 'gelasio', false, false],
    ['Roboto-Regular', 'roboto', false, false],
  ])('%s → %s', (name, font, bold, italic) => {
    expect(matchFont(name)).toEqual({ font, bold, italic });
  });

  it('falls back on what pdf.js knows about an unknown font', () => {
    expect(matchFont('XYZ+SomeFont', { serif: true }).font).toBe('serif');
    expect(matchFont('XYZ+SomeFont').font).toBe('sans');
  });
});

describe('shipped fonts', () => {
  it('has a file for every shipped font and style', () => {
    for (const f of FONTS.filter((f) => f.pkg)) {
      for (const bold of [false, true]) {
        for (const italic of [false, true]) expect(fontUrl(f.id, { bold, italic }), `${f.id} ${bold} ${italic}`).toBeTruthy();
      }
    }
  });

  it('embeds every shipped font in a saved PDF', async () => {
    const annots: TextAnnot[] = FONTS.map((f, i) => ({
      id: `t${i}`,
      kind: 'text',
      x: 20,
      y: 20 + i * 30,
      w: 300,
      h: 20,
      angle: 0,
      text: `Héllo ${f.id}`,
      size: 14,
      color: '#000000',
      font: f.id,
      bold: i % 2 === 1,
      italic: i % 3 === 0,
    }));
    annots[3].cover = { x: 0, y: 0, w: 50, h: 10, color: '#ffffff' };
    const src = await PDFDocument.create();
    src.addPage([400, 600]);
    const bytes = await src.save();
    const out = await buildPdf([{ id: 'p', src: 'a', index: 0, rot: 0, annots }], () => ({ bytes, name: 'a' }), { loadFont });
    const doc = await getDocument({ data: out, fontExtraProperties: true }).promise;
    const page = await doc.getPage(1);
    const content = await page.getTextContent();
    const strs = content.items.map((i) => ('str' in i ? i.str : '')).join('').replace(/\s+/g, '');
    for (const f of FONTS) expect(strs).toContain(`Héllo${f.id}`);
    // Only the letters used are embedded, so the file stays small.
    expect(out.length).toBeLessThan(120_000);
  });
});
