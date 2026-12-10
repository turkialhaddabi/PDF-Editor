// Keeps the opened files (their bytes and pdf.js handles) outside React state,
// and renders their pages to images.

import * as pdfjs from 'pdfjs-dist';
import type { PDFDocumentLoadingTask, PDFDocumentProxy } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { newId, normAngle, type PageItem, type SourceMeta } from './model';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
const assets = `${import.meta.env.BASE_URL}pdfjs/`;

type Source = { meta: SourceMeta; bytes: Uint8Array; doc: PDFDocumentProxy; task: PDFDocumentLoadingTask };
const sources = new Map<string, Source>();
let colorCounter = 0;

export class OpenError extends Error {}

export function getSource(id: string) {
  const s = sources.get(id);
  if (!s) throw new Error('Unknown file');
  return { bytes: s.bytes, name: s.meta.name };
}

export async function openPdf(file: File): Promise<{ meta: SourceMeta; pages: PageItem[] }> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const task = pdfjs.getDocument({
    // pdf.js takes ownership of the buffer it is given, so it gets a copy.
    data: bytes.slice(),
    cMapUrl: `${assets}cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${assets}standard_fonts/`,
    wasmUrl: `${assets}wasm/`,
    iccUrl: `${assets}iccs/`,
  });
  task.onPassword = () => {
    task.destroy();
  };
  let doc: PDFDocumentProxy;
  try {
    doc = await task.promise;
  } catch (e) {
    const name = (e as Error)?.name;
    if (name === 'PasswordException') {
      throw new OpenError(`"${file.name}" needs a password. Password-protected PDFs aren't supported yet.`);
    }
    throw new OpenError(`"${file.name}" couldn't be opened. It may be damaged or not a PDF.`);
  }
  const meta: SourceMeta = { id: newId('f'), name: file.name, pageCount: doc.numPages, color: colorCounter++ % 6 };
  sources.set(meta.id, { meta, bytes, doc, task });
  const pages: PageItem[] = Array.from({ length: doc.numPages }, (_, index) => ({
    id: newId(),
    src: meta.id,
    index,
    rot: 0,
  }));
  return { meta, pages };
}

export function closeAll() {
  for (const s of sources.values()) s.task.destroy();
  sources.clear();
  thumbCache.clear();
  textCache.clear();
}

/** Page size in points as displayed (after all rotation). */
export async function pageSize(p: PageItem): Promise<{ w: number; h: number }> {
  if (p.src === null) {
    const s = p.size!;
    return p.rot % 180 ? { w: s.h, h: s.w } : s;
  }
  const page = await sources.get(p.src)!.doc.getPage(p.index + 1);
  const vp = page.getViewport({ scale: 1, rotation: normAngle(page.rotate + p.rot) });
  return { w: vp.width, h: vp.height };
}

/** Size in points with only the file's own rotation (what a blank page next to it should match). */
export async function baseSize(p: PageItem): Promise<{ w: number; h: number }> {
  if (p.src === null) return p.size!;
  const page = await sources.get(p.src)!.doc.getPage(p.index + 1);
  const vp = page.getViewport({ scale: 1 });
  return { w: vp.width, h: vp.height };
}

// ---- Rendering ----

/**
 * Renders a page in its base orientation (the file's own rotation, ignoring
 * the user's) so that it is `cssWidth` CSS pixels wide. The app turns the
 * result, and everything drawn on it, with CSS.
 */
export async function renderInto(
  canvas: HTMLCanvasElement,
  p: PageItem,
  cssWidth: number,
  signal?: { cancelled: boolean },
): Promise<void> {
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  if (p.src === null) {
    const { w, h } = p.size!;
    canvas.width = Math.round(cssWidth * dpr);
    canvas.height = Math.round((cssWidth * h * dpr) / w);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    return;
  }
  const page = await sources.get(p.src)!.doc.getPage(p.index + 1);
  if (signal?.cancelled) return;
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: (cssWidth * dpr) / base.width });
  // Render off-screen first so a cancelled or failed render never leaves a half-drawn page.
  const off = document.createElement('canvas');
  off.width = Math.round(viewport.width);
  off.height = Math.round(viewport.height);
  await page.render({ canvas: off, viewport }).promise;
  if (signal?.cancelled) return;
  canvas.width = off.width;
  canvas.height = off.height;
  canvas.getContext('2d')!.drawImage(off, 0, 0);
}

/** Boxes of the text on a page, in base coordinates (points, y down), for snapping highlights to lines. */
const textCache = new Map<string, Promise<{ x: number; y: number; w: number; h: number }[]>>();
export function textBoxes(p: PageItem) {
  if (p.src === null) return Promise.resolve([]);
  const key = `${p.src}:${p.index}`;
  let boxes = textCache.get(key);
  if (!boxes) {
    boxes = (async () => {
      const page = await sources.get(p.src!)!.doc.getPage(p.index + 1);
      const vp = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      const out: { x: number; y: number; w: number; h: number }[] = [];
      for (const item of content.items) {
        if (!('str' in item) || !item.str.trim()) continue;
        const t = pdfjs.Util.transform(vp.transform, item.transform);
        const fh = Math.hypot(t[2], t[3]);
        // Only text running left to right on screen; anything else falls back to a plain box.
        if (Math.abs(t[1]) > 0.01 || t[0] <= 0 || !fh) continue;
        out.push({ x: t[4], y: t[5] - fh * 0.88, w: item.width * (t[0] / Math.hypot(item.transform[0], item.transform[1]) || 1), h: fh * 1.12 });
      }
      return out;
    })().catch(() => []);
    textCache.set(key, boxes);
  }
  return boxes;
}

// Thumbnails are cached as object URLs, keyed by page content and rotation,
// and rendered a few at a time so a 500-page file doesn't freeze the tab.
const thumbCache = new Map<string, Promise<string>>();
const queue: (() => void)[] = [];
let running = 0;
const MAX_RUNNING = 3;

function schedule<T>(job: () => Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const run = () => {
      running++;
      job()
        .then(resolve, reject)
        .finally(() => {
          running--;
          queue.shift()?.();
        });
    };
    if (running < MAX_RUNNING) run();
    else queue.push(run);
  });
}

export function thumbnail(p: PageItem, width = 220): Promise<string> {
  const key = `${p.src}:${p.index}:${p.size?.w}x${p.size?.h}:${width}`;
  let url = thumbCache.get(key);
  if (!url) {
    url = schedule(async () => {
      const canvas = document.createElement('canvas');
      await renderInto(canvas, p, width);
      const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'));
      return blob ? URL.createObjectURL(blob) : '';
    });
    thumbCache.set(key, url);
    url.catch(() => thumbCache.delete(key));
  }
  return url;
}
