// Builds new PDF files from the page list with pdf-lib.
// Pages are copied as they are (text stays selectable, links stay), only
// their order and rotation change.

import { PDFDocument, degrees, EncryptedPDFError } from 'pdf-lib';
import { zipSync } from 'fflate';
import type { PageItem } from './model';
import { normAngle } from './model';
import { drawAnnots, drawStamps, newDrawContext, type DrawContext, type StampOnPage } from './drawAnnots';
import { applyLayout } from './layoutPdf';
import { fillText, stampPlan, type Stamp } from './stamps';
import type { Rect } from './annots';
import { finishPdf, needsFinish, redactPdf, type FinishOptions } from './secure';

export class ProtectedFileError extends Error {
  constructor(public fileName: string) {
    super(`"${fileName}" is password-protected or encrypted, so its pages can't be saved yet.`);
  }
}

export type SourceBytes = (srcId: string) => { bytes: Uint8Array; name: string };

/** Loads each source at most once per export. */
function sourceLoader(getSource: SourceBytes) {
  const cache = new Map<string, Promise<PDFDocument>>();
  return (srcId: string) => {
    let doc = cache.get(srcId);
    if (!doc) {
      const { bytes, name } = getSource(srcId);
      doc = PDFDocument.load(bytes, { updateMetadata: false }).catch((e) => {
        if (e instanceof EncryptedPDFError) throw new ProtectedFileError(name);
        throw e;
      });
      cache.set(srcId, doc);
    }
    return doc;
  };
}

export type BuildOptions = {
  title?: string;
  load?: (id: string) => Promise<PDFDocument>;
  /** Image bytes for image and signature annotations. */
  getAsset?: DrawContext['getAsset'];
  rasterizeText?: DrawContext['rasterizeText'];
  baseline?: DrawContext['baseline'];
  loadFont?: DrawContext['loadFont'];
  measure?: DrawContext['measure'];
  /** Watermarks, page numbers and other stamps; numbered within this file. */
  stamps?: Stamp[];
  /** File name for the {file} stamp. */
  fileName?: string;
  /** Also remove what lies under white-outs and replaced text, not only redactions. */
  removeHidden?: boolean;
  /** Flattening and compression. */
  finish?: FinishOptions;
  /** Author, subject and keywords for the file's properties. */
  meta?: DocMeta;
  /** Told the file size before and after the final step. */
  onSize?: (before: number, after: number) => void;
};

export type DocMeta = { title?: string; author?: string; subject?: string; keywords?: string };

/** The areas of a page whose original content is removed when saving. */
export function redactAreas(p: PageItem, removeHidden = false): Rect[] {
  if (p.src === null) return [];
  return (p.annots ?? []).flatMap((a) => {
    if (a.kind === 'redact') return [a];
    if (!removeHidden) return [];
    if (a.kind === 'whiteout') return [a];
    if (a.kind === 'text' && a.cover) return [a.cover];
    return [];
  });
}

/**
 * Pages with redactions are taken from redacted copies of their files. Each
 * copy redacts any page once, so the same page used twice with different
 * redactions gets a second copy.
 */
function redactedLoader(pages: PageItem[], getSource: SourceBytes, load: (id: string) => Promise<PDFDocument>, removeHidden: boolean) {
  const copies = new Map<string, Map<number, Rect[]>[]>();
  const pick = new Map<string, string>();
  for (const p of pages) {
    const areas = redactAreas(p, removeHidden);
    if (!areas.length || p.src === null) continue;
    const list = copies.get(p.src) ?? [];
    copies.set(p.src, list);
    let n = list.findIndex((c) => !c.has(p.index));
    if (n < 0) n = list.push(new Map()) - 1;
    list[n].set(p.index, areas);
    pick.set(p.id, `${p.src}#${n}`);
  }
  const cache = new Map<string, Promise<PDFDocument>>();
  return (p: PageItem) => {
    const key = pick.get(p.id);
    if (!key) return load(p.src!);
    let doc = cache.get(key);
    if (!doc) {
      const [src, n] = key.split('#');
      doc = (async () => {
        await load(src); // reports a protected file as such
        return PDFDocument.load(await redactPdf(getSource(src).bytes, copies.get(src)![Number(n)]), { updateMetadata: false });
      })();
      cache.set(key, doc);
    }
    return doc;
  };
}

export async function buildPdf(pages: PageItem[], getSource: SourceBytes, opts: BuildOptions = {}): Promise<Uint8Array> {
  const load = opts.load ?? sourceLoader(getSource);
  const loadPage = redactedLoader(pages, getSource, load, !!opts.removeHidden);
  const out = await PDFDocument.create();
  const ctx = newDrawContext(out, {
    getAsset:
      opts.getAsset ??
      (() => {
        throw new Error('No images available');
      }),
    rasterizeText: opts.rasterizeText,
    baseline: opts.baseline,
    loadFont: opts.loadFont,
    measure: opts.measure,
  });
  const plans = (opts.stamps ?? []).map((s) => ({ s, plan: stampPlan(s, pages.length, opts.fileName ?? opts.title ?? '') }));
  const stampsFor = (i: number): StampOnPage[] =>
    plans.flatMap(({ s, plan }) => (plan[i] ? [{ stamp: s, text: s.kind === 'text' ? fillText(s, plan[i]!) : '' }] : []));
  const meta = opts.meta ?? {};
  const title = meta.title?.trim() || opts.title;
  if (title) out.setTitle(title);
  if (meta.author?.trim()) out.setAuthor(meta.author.trim());
  if (meta.subject?.trim()) out.setSubject(meta.subject.trim());
  if (meta.keywords?.trim()) out.setKeywords(meta.keywords.split(',').map((k) => k.trim()).filter(Boolean));
  out.setProducer('PDF Editor (runs in your browser)');

  for (const [i, p] of pages.entries()) {
    let page;
    if (p.src === null) {
      const size = p.size ?? { w: 595.28, h: 841.89 };
      page = out.addPage([size.w, size.h]);
    } else {
      const src = await loadPage(p);
      const [copied] = await out.copyPages(src, [p.index]);
      page = out.addPage(copied);
    }
    const own = normAngle(page.getRotation().angle);
    await drawAnnots(page, p.annots ?? [], ctx, own, page.getCropBox());
    const box = applyLayout(out, page, own, page.getCropBox(), p.layout);
    const total = normAngle(own + p.rot);
    await drawStamps(page, stampsFor(i), ctx, total, box);
    page.setRotation(degrees(total));
  }
  const bytes = await out.save();
  if (!opts.finish || !needsFinish(opts.finish)) return bytes;
  const done = await finishPdf(bytes, opts.finish);
  opts.onSize?.(bytes.length, done.length);
  return done;
}

export type SplitFile = { name: string; pages: PageItem[] };

/** Builds several PDFs (sharing one source cache) and zips them. */
export async function buildZip(files: SplitFile[], getSource: SourceBytes, opts: BuildOptions = {}): Promise<Uint8Array> {
  const load = sourceLoader(getSource);
  const entries: Record<string, Uint8Array> = {};
  for (const f of files) {
    entries[f.name] = await buildPdf(f.pages, getSource, { ...opts, load });
  }
  // PDFs are already compressed; storing them is faster and about as small.
  return zipSync(entries, { level: 0 });
}
