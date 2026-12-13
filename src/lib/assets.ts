// Images placed on pages (pictures, signatures), kept in memory by id.

import { newId } from './model';
import { LINE_HEIGHT, contentSize, isRtl, type TextAnnot } from './annots';
import { cssFont } from './fonts';
import { textBaseline } from './fontFaces';
import type { Asset } from './drawAnnots';

type Stored = Asset & { url: string; width: number; height: number };
const store = new Map<string, Stored>();

export const getAsset = (id: string): Asset => {
  const a = store.get(id);
  if (!a) throw new Error('Image missing');
  return a;
};
export const assetInfo = (id: string) => store.get(id);

function loadImage(url: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('That image could not be read.'));
    img.src = url;
  });
}

/**
 * Adds an image. PNG and JPEG are kept as they are; anything else the browser
 * can show (WebP, GIF, SVG, ...) is converted to PNG.
 */
export async function addImage(blob: Blob): Promise<string> {
  const url = URL.createObjectURL(blob);
  const img = await loadImage(url).catch((e) => {
    URL.revokeObjectURL(url);
    throw e;
  });
  let bytes: Uint8Array;
  let type: 'png' | 'jpg';
  const head = new Uint8Array(await blob.slice(0, 4).arrayBuffer());
  if (head[0] === 0x89 && head[1] === 0x50) {
    bytes = new Uint8Array(await blob.arrayBuffer());
    type = 'png';
  } else if (head[0] === 0xff && head[1] === 0xd8) {
    bytes = new Uint8Array(await blob.arrayBuffer());
    type = 'jpg';
  } else {
    const c = document.createElement('canvas');
    c.width = img.naturalWidth || 600;
    c.height = img.naturalHeight || 400;
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    const png = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'));
    if (!png) throw new Error('That image could not be read.');
    bytes = new Uint8Array(await png.arrayBuffer());
    type = 'png';
  }
  const id = newId('i');
  store.set(id, { bytes, type, url, width: img.naturalWidth || 600, height: img.naturalHeight || 400 });
  return id;
}

export async function addDataUrl(dataUrl: string) {
  return addImage(await (await fetch(dataUrl)).blob());
}

/**
 * Draws text the standard PDF fonts can't write (Arabic, Chinese, emoji...)
 * as a sharp transparent PNG, laid out like the on-screen text.
 */
export async function rasterizeText(a: TextAnnot): Promise<Uint8Array> {
  const { w, h } = contentSize(a);
  const scale = 4; // 4 pixels per point: about 290 dpi
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w * scale));
  c.height = Math.max(1, Math.ceil(h * scale));
  const baseline = await textBaseline(a);
  const ctx = c.getContext('2d')!;
  ctx.scale(scale, scale);
  ctx.fillStyle = a.color;
  ctx.font = cssFont(a.font, a, a.size);
  a.text.split('\n').forEach((line, i) => {
    const rtl = isRtl(line);
    ctx.direction = rtl ? 'rtl' : 'ltr';
    ctx.textAlign = rtl ? 'right' : 'left';
    ctx.fillText(line, rtl ? w : 0, (i * LINE_HEIGHT + baseline) * a.size);
  });
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'));
  return new Uint8Array(await blob!.arrayBuffer());
}
