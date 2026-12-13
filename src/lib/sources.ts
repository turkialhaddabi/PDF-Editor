// Keeps the opened files (their bytes and pdf.js handles) outside React state,
// and renders their pages to images.

import * as pdfjs from 'pdfjs-dist';
import type { PDFDocumentLoadingTask, PDFDocumentProxy } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { newId, normAngle, type PageItem, type SourceMeta } from './model';
import type { Angle, Rect } from './annots';
import { turn } from './geometry';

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
    // Keeps fonts' real names, so "Edit text" can match them.
    fontExtraProperties: true,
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

/** Opens PDF bytes with pdf.js for reading (rendering, text). Call destroy when done. */
export async function openBytes(bytes: Uint8Array) {
  const task = pdfjs.getDocument({
    data: bytes.slice(),
    cMapUrl: `${assets}cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${assets}standard_fonts/`,
    wasmUrl: `${assets}wasm/`,
    iccUrl: `${assets}iccs/`,
  });
  const doc = await task.promise;
  return { doc, destroy: () => task.destroy() };
}

export function closeAll() {
  for (const s of sources.values()) s.task.destroy();
  sources.clear();
  thumbCache.clear();
  textCache.clear();
  runCache.clear();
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
  // Very zoomed-in pages (e.g. a small crop) are capped so the canvas stays a sane size.
  const dpr = Math.max(0.5, Math.min(window.devicePixelRatio || 1, 3, 6000 / cssWidth));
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

// ---- Text already on the page, for "Edit text" ----

export type TextRun = {
  str: string;
  /** Start of the baseline, base frame (points, y down). */
  x: number;
  y: number;
  /** Direction the text runs, clockwise from left-to-right. */
  angle: Angle;
  size: number;
  width: number;
  /** The font's name in the file, e.g. "ABCDEF+Calibri-Bold". */
  fontName: string;
  serif: boolean;
  mono: boolean;
  bold: boolean;
  italic: boolean;
  /** Top of the letters above the baseline, and bottom below it, as fractions of the size. */
  ascent: number;
  descent: number;
  /** Area the letters cover, base frame. */
  box: Rect;
};

const runCache = new Map<string, Promise<TextRun[]>>();

/** Lines of text on a page, joined from pdf.js's pieces, with their fonts. */
export function textRuns(p: PageItem): Promise<TextRun[]> {
  if (p.src === null) return Promise.resolve([]);
  const key = `${p.src}:${p.index}`;
  let runs = runCache.get(key);
  if (!runs) {
    runs = (async () => {
      const page = await sources.get(p.src!)!.doc.getPage(p.index + 1);
      const vp = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      // Drawing the page loads its fonts, which carry their real names.
      await page.getOperatorList();
      const out: TextRun[] = [];
      let last: TextRun | null = null;
      for (const item of content.items) {
        if (!('str' in item)) continue;
        const t = pdfjs.Util.transform(vp.transform, item.transform);
        const size = Math.hypot(t[2], t[3]);
        const len = Math.hypot(t[0], t[1]);
        if (!size || !len) continue;
        const dx = t[0] / len;
        const dy = t[1] / len;
        // Only text running straight along the page's edges.
        if (Math.min(Math.abs(dx), Math.abs(dy)) > 0.02) continue;
        const angle: Angle = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 0 : 180) : dy > 0 ? 90 : 270;
        const width = item.width * (len / Math.hypot(item.transform[0], item.transform[1]) || 1);
        const style = content.styles[item.fontName];
        const f = page.commonObjs.has(item.fontName) ? (page.commonObjs.get(item.fontName) as Record<string, unknown>) : {};
        const ascent = Number.isFinite(style?.ascent) && style.ascent > 0.5 ? style.ascent : 0.9;
        const descent = Number.isFinite(style?.descent) && style.descent < 0 ? -style.descent : 0.22;
        const run: TextRun = {
          str: item.str,
          x: t[4],
          y: t[5],
          angle,
          size,
          width,
          fontName: String(f.name ?? style?.fontFamily ?? ''),
          serif: f.isSerifFont === true || style?.fontFamily === 'serif',
          mono: f.isMonospace === true || style?.fontFamily === 'monospace',
          bold: f.bold === true || f.black === true,
          italic: f.italic === true,
          ascent,
          descent,
          box: { x: 0, y: 0, w: 0, h: 0 },
        };
        if (last && joins(last, run)) {
          // Continue the same line, putting back a space pdf.js left out.
          const along = alongOf(last, run);
          const gap = along - last.width;
          if (gap > last.size * 0.15 && !/\s$/.test(last.str) && !/^\s/.test(run.str)) last.str += ' ';
          last.str += run.str;
          last.width = Math.max(last.width, along + run.width);
        } else if (run.str.trim()) {
          out.push(run);
          last = run;
        } else {
          last = null;
        }
        if (item.hasEOL) last = null;
      }
      for (const r of out) {
        r.str = r.str.trim();
        r.box = runBox(r);
      }
      return out.filter((r) => r.str);
    })().catch(() => []);
    runCache.set(key, runs);
  }
  return runs;
}

/** How far along the first run's line the second one starts. */
function alongOf(a: TextRun, b: TextRun) {
  const v = turn(b.x - a.x, b.y - a.y, -a.angle);
  return v.x;
}

/** Whether b carries on a's line: same font and size, same baseline, close behind it. */
function joins(a: TextRun, b: TextRun) {
  if (a.angle !== b.angle || a.fontName !== b.fontName || Math.abs(a.size - b.size) > 0.3) return false;
  const v = turn(b.x - a.x, b.y - a.y, -a.angle);
  return Math.abs(v.y) < a.size * 0.2 && v.x > a.width - a.size * 0.3 && v.x < a.width + a.size * 1.2;
}

/** The area a run's letters cover, in the base frame. */
function runBox(r: TextRun): Rect {
  const pts = [
    [0, -r.ascent * r.size],
    [r.width, -r.ascent * r.size],
    [0, r.descent * r.size],
    [r.width, r.descent * r.size],
  ].map(([x, y]) => {
    const v = turn(x, y, r.angle);
    return { x: r.x + v.x, y: r.y + v.y };
  });
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
}

/**
 * Looks at the page around a box and returns its background colour (the most
 * common colour at the edges) and the colour of the text inside it.
 */
export async function sampleColors(p: PageItem, box: Rect): Promise<{ bg: string; fg: string }> {
  const fallback = { bg: '#ffffff', fg: '#000000' };
  if (p.src === null) return fallback;
  const page = await sources.get(p.src)!.doc.getPage(p.index + 1);
  const scale = 4;
  const pad = 2;
  const vp = page.getViewport({ scale });
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil((box.w + pad * 2) * scale));
  c.height = Math.max(1, Math.ceil((box.h + pad * 2) * scale));
  await page.render({ canvas: c, viewport: vp, transform: [1, 0, 0, 1, -(box.x - pad) * scale, -(box.y - pad) * scale] }).promise;
  const { data, width, height } = c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height);
  const px = (x: number, y: number) => {
    const i = (y * width + x) * 4;
    return [data[i], data[i + 1], data[i + 2], data[i + 3]];
  };
  // Background: the median of the pixels along the edges.
  const edge: number[][] = [];
  for (let x = 0; x < width; x++) edge.push(px(x, 0), px(x, height - 1));
  for (let y = 0; y < height; y++) edge.push(px(0, y), px(width - 1, y));
  const median = (k: number) => edge.map((e) => (e[3] < 128 ? 255 : e[k])).sort((a, b) => a - b)[edge.length >> 1];
  const bg = [median(0), median(1), median(2)];
  // Text: the pixels least like the background, averaged.
  const dist = (q: number[]) => Math.abs(q[0] - bg[0]) + Math.abs(q[1] - bg[1]) + Math.abs(q[2] - bg[2]);
  let max = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) max = Math.max(max, dist(px(x, y)));
  let fg = [0, 0, 0];
  if (max > 60) {
    const sum = [0, 0, 0];
    let n = 0;
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const q = px(x, y);
        if (q[3] > 128 && dist(q) >= max * 0.85) {
          sum[0] += q[0];
          sum[1] += q[1];
          sum[2] += q[2];
          n++;
        }
      }
    fg = sum.map((v) => Math.round(v / n));
  }
  const hex = (c: number[]) => `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
  return { bg: hex(bg), fg: hex(fg) };
}

/**
 * The part of a page that has something on it (not white), with a little
 * room around it, in base coordinates. Null for an empty page.
 */
export async function contentBox(p: PageItem, pad = 8): Promise<Rect | null> {
  if (p.src === null) return null;
  const page = await sources.get(p.src)!.doc.getPage(p.index + 1);
  const scale = 1.5;
  const vp = page.getViewport({ scale });
  const c = document.createElement('canvas');
  c.width = Math.ceil(vp.width);
  c.height = Math.ceil(vp.height);
  await page.render({ canvas: c, viewport: vp }).promise;
  const { data, width, height } = c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height);
  let x0 = width;
  let y0 = height;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (data[i] < 235 || data[i + 1] < 235 || data[i + 2] < 235) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) return null;
  const W = vp.width / scale;
  const H = vp.height / scale;
  const x = Math.max(0, x0 / scale - pad);
  const y = Math.max(0, y0 / scale - pad);
  return { x, y, w: Math.min(W, (x1 + 1) / scale + pad) - x, h: Math.min(H, (y1 + 1) / scale + pad) - y };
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
