// Turning the finished document into other things: pictures of its pages,
// plain text, a crisp picture of part of a page, and facts about a file.

import { openBytes } from './sources';
import type { Rect } from './annots';

export type ImageFormat = 'png' | 'jpg';

const toBlob = (c: HTMLCanvasElement, format: ImageFormat, quality = 0.9) =>
  new Promise<Blob>((resolve, reject) =>
    c.toBlob((b) => (b ? resolve(b) : reject(new Error('The picture could not be made.'))), format === 'png' ? 'image/png' : 'image/jpeg', quality),
  );

/** Keeps a canvas within what browsers can draw (about 16k pixels a side, 120 million in all). */
function fitCanvas(w: number, h: number) {
  const k = Math.min(1, 16000 / Math.max(w, h), Math.sqrt(120e6 / (w * h)));
  return { w: Math.max(1, Math.floor(w * k)), h: Math.max(1, Math.floor(h * k)), k };
}

/**
 * Renders pages of a PDF (0-based indexes) as pictures at `dpi` dots per
 * inch. Calls `onPage` with each one as it's ready.
 */
export async function pagesToImages(bytes: Uint8Array, pages: number[], dpi: number, format: ImageFormat, onPage: (i: number, blob: Blob) => void | Promise<void>) {
  const { doc, destroy } = await openBytes(bytes);
  try {
    for (const i of pages) {
      const page = await doc.getPage(i + 1);
      const base = page.getViewport({ scale: dpi / 72 });
      const size = fitCanvas(base.width, base.height);
      const vp = page.getViewport({ scale: (dpi / 72) * size.k });
      const c = document.createElement('canvas');
      c.width = size.w;
      c.height = size.h;
      // JPEG has no transparency, so pages always get a white background.
      await page.render({ canvas: c, viewport: vp, background: '#ffffff' }).promise;
      await onPage(i, await toBlob(c, format));
      c.width = c.height = 0;
    }
  } finally {
    destroy();
  }
}

/**
 * A part of one page as a PNG at `dpi`. The area is given as fractions of the
 * page as it is shown (0 to 1 across and down).
 */
export async function captureArea(bytes: Uint8Array, pageIndex: number, f: Rect, dpi: number): Promise<{ blob: Blob; width: number; height: number }> {
  const { doc, destroy } = await openBytes(bytes);
  try {
    const page = await doc.getPage(pageIndex + 1);
    const one = page.getViewport({ scale: 1 });
    const r = { x: f.x * one.width, y: f.y * one.height, w: f.w * one.width, h: f.h * one.height };
    const size = fitCanvas((r.w * dpi) / 72, (r.h * dpi) / 72);
    const scale = (dpi / 72) * size.k;
    const vp = page.getViewport({ scale });
    const c = document.createElement('canvas');
    c.width = size.w;
    c.height = size.h;
    await page.render({ canvas: c, viewport: vp, transform: [1, 0, 0, 1, -r.x * scale, -r.y * scale], background: '#ffffff' }).promise;
    return { blob: await toBlob(c, 'png'), width: c.width, height: c.height };
  } finally {
    destroy();
  }
}

/** The text of each page, in reading order as the file stores it. */
export async function pdfText(bytes: Uint8Array): Promise<string[]> {
  const { doc, destroy } = await openBytes(bytes);
  try {
    const out: string[] = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const content = await (await doc.getPage(i)).getTextContent();
      let s = '';
      for (const item of content.items) {
        if (!('str' in item)) continue;
        s += item.str;
        if (item.hasEOL) s += '\n';
      }
      out.push(s.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim());
    }
    return out;
  } finally {
    destroy();
  }
}

export const joinPages = (pages: string[]) => pages.map((t, i) => `--- Page ${i + 1} ---\n${t}`).join('\n\n');
