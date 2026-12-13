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
};

export async function buildPdf(pages: PageItem[], getSource: SourceBytes, opts: BuildOptions = {}): Promise<Uint8Array> {
  const load = opts.load ?? sourceLoader(getSource);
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
  if (opts.title) out.setTitle(opts.title);
  out.setProducer('PDF Editor (runs in your browser)');

  for (const [i, p] of pages.entries()) {
    let page;
    if (p.src === null) {
      const size = p.size ?? { w: 595.28, h: 841.89 };
      page = out.addPage([size.w, size.h]);
    } else {
      const src = await load(p.src);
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
  return out.save();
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
