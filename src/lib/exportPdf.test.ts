import { describe, expect, it } from 'vitest';
import { PDFDocument, degrees } from 'pdf-lib';
import { unzipSync } from 'fflate';
import { buildPdf, buildZip } from './exportPdf';
import type { PageItem } from './model';

/** A source whose page N is (100+N) points wide, so pages can be told apart. */
async function makeSource(count: number, firstRotation = 0) {
  const doc = await PDFDocument.create();
  for (let i = 0; i < count; i++) doc.addPage([100 + i, 200]);
  doc.getPage(0).setRotation(degrees(firstRotation));
  return doc.save();
}

const page = (src: string, index: number, rot = 0): PageItem => ({ id: `${src}${index}${rot}`, src, index, rot });

describe('buildPdf', () => {
  it('merges, reorders, duplicates and rotates pages', async () => {
    const a = await makeSource(3, 90);
    const b = await makeSource(2);
    const files: Record<string, Uint8Array> = { a, b };
    const get = (id: string) => ({ bytes: files[id], name: id });

    const out = await PDFDocument.load(
      await buildPdf([page('b', 1), page('a', 0, 90), page('a', 2), page('a', 2, 270)], get),
    );
    expect(out.getPageCount()).toBe(4);
    expect(out.getPages().map((p) => p.getWidth())).toEqual([101, 100, 102, 102]);
    // Page a0 already had 90° in the file; the user's 90° adds to it.
    expect(out.getPages().map((p) => p.getRotation().angle)).toEqual([0, 180, 0, 270]);
  });

  it('adds blank pages of the given size', async () => {
    const out = await PDFDocument.load(
      await buildPdf([{ id: 'x', src: null, index: 0, rot: 0, size: { w: 300, h: 400 } }], () => {
        throw new Error('no sources needed');
      }),
    );
    expect(out.getPage(0).getSize()).toEqual({ width: 300, height: 400 });
  });
});

describe('buildZip', () => {
  it('writes one PDF per part', async () => {
    const a = await makeSource(4);
    const get = () => ({ bytes: a, name: 'a' });
    const zip = unzipSync(
      await buildZip(
        [
          { name: 'part-1.pdf', pages: [page('a', 0), page('a', 1)] },
          { name: 'part-2.pdf', pages: [page('a', 3)] },
        ],
        get,
      ),
    );
    expect(Object.keys(zip)).toEqual(['part-1.pdf', 'part-2.pdf']);
    expect((await PDFDocument.load(zip['part-2.pdf'])).getPage(0).getWidth()).toBe(103);
  });
});
