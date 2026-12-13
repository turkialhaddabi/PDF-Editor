import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { describeSize, fileInfo } from './fileInfo';

describe('fileInfo', () => {
  it('reports properties, fonts and pictures', async () => {
    const d = await PDFDocument.create();
    d.setTitle('Report');
    d.setAuthor('Sam');
    const p = d.addPage([595.28, 841.89]);
    p.drawText('Hi', { font: await d.embedFont(StandardFonts.TimesRoman) });
    const woff = readFileSync('node_modules/@fontsource/carlito/files/carlito-latin-400-normal.woff');
    d.registerFontkit((await import('@pdf-lib/fontkit')).default);
    p.drawText('Hello', { font: await d.embedFont(woff, { subset: true }), y: 100 });
    const info = await fileInfo(await d.save());
    expect(info.pages).toBe(1);
    expect(info.title).toBe('Report');
    expect(info.author).toBe('Sam');
    expect(info.fonts.find((f) => f.name === 'Times-Roman')?.embedded).toBe(false);
    expect(info.fonts.find((f) => f.name.startsWith('Carlito'))?.embedded).toBe(true);
    expect(info.images).toBe(0);
  });

  it('names paper sizes', () => {
    expect(describeSize(595.28, 841.89)).toBe('210 × 297 mm (A4)');
    expect(describeSize(792, 612)).toBe('279 × 216 mm (Letter, landscape)');
    expect(describeSize(500, 500)).toBe('176 × 176 mm');
  });
});
