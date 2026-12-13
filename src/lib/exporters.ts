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

/** The text of each page, in the order it reads on the page. */
export async function pdfText(bytes: Uint8Array): Promise<string[]> {
  const { doc, destroy } = await openBytes(bytes);
  try {
    const out: string[] = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      out.push(readingOrder(await page.getTextContent(), page.getViewport({ scale: 1 }).transform));
    }
    return out;
  } finally {
    destroy();
  }
}

type TextBits = { items: unknown[] };
type Bit = { str: string; x: number; y: number; h: number; end: number };

/** Lays the page's text out as it reads: lines top to bottom, words left to right.
 *  Text added later (for example a retyped line) lands where it sits, not at the end. */
export function readingOrder(content: TextBits, view: number[]): string {
  const [a, b, c, d, e, f] = view;
  const bits: Bit[] = [];
  for (const raw of content.items) {
    const it = raw as { str?: string; transform?: number[]; width?: number; height?: number };
    if (!it.str || !it.transform || !it.str.trim()) continue;
    const [, , , td, tx, ty] = it.transform;
    const x = a * tx + c * ty + e, y = b * tx + d * ty + f;
    const h = Math.max(1, it.height || Math.abs(td));
    const w = it.width ?? 0;
    // Width runs along the text; for turned pages it may run down the screen.
    const ex = a * (tx + w) + c * ty + e;
    bits.push({ str: it.str, x: Math.min(x, ex), y, h, end: Math.max(x, ex) });
  }
  bits.sort((p, q) => p.y - q.y);
  const lines: Bit[][] = [];
  for (const bit of bits) {
    const line = lines[lines.length - 1];
    if (line && Math.abs(line[0].y - bit.y) < 0.5 * Math.max(line[0].h, bit.h)) line.push(bit);
    else lines.push([bit]);
  }
  let out = '', lastY = -Infinity, lastH = 0;
  for (const line of lines) {
    line.sort((p, q) => p.x - q.x);
    let s = '';
    let prev: Bit | null = null;
    for (const bit of line) {
      if (prev && bit.x - prev.end > 0.15 * bit.h && !/\s$/.test(s) && !/^\s/.test(bit.str)) s += ' ';
      s += bit.str;
      prev = bit;
    }
    const y = line[0].y;
    if (out) out += y - lastY > 2 * Math.max(lastH, line[0].h) ? '\n\n' : '\n';
    out += s.trim();
    lastY = y; lastH = line[0].h;
  }
  return out;
}

export const joinPages = (pages: string[]) => pages.map((t, i) => `--- Page ${i + 1} ---\n${t}`).join('\n\n');
