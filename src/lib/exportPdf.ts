// Builds new PDF files from the page list with pdf-lib.
// Pages are copied as they are (text stays selectable, links stay), only
// their order and rotation change.

import { PDFDocument, degrees, EncryptedPDFError } from 'pdf-lib';
import { zipSync } from 'fflate';
import type { PageItem } from './model';
import { normAngle } from './model';
import { drawAnnots, newDrawContext, type DrawContext } from './drawAnnots';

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
  });
  if (opts.title) out.setTitle(opts.title);
  out.setProducer('PDF Editor (runs in your browser)');

  for (const p of pages) {
    if (p.src === null) {
      const size = p.size ?? { w: 595.28, h: 841.89 };
      const blank = out.addPage([size.w, size.h]);
      await drawAnnots(blank, p.annots ?? [], ctx, 0, { x: 0, y: 0, width: size.w, height: size.h });
      blank.setRotation(degrees(normAngle(p.rot)));
      continue;
    }
    const src = await load(p.src);
    const [copied] = await out.copyPages(src, [p.index]);
    const page = out.addPage(copied);
    const own = page.getRotation().angle;
    await drawAnnots(page, p.annots ?? [], ctx, own, page.getCropBox());
    page.setRotation(degrees(normAngle(own + p.rot)));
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
