// Facts about a PDF file, for the File info panel.

import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, PDFStream } from 'pdf-lib';

export type FontInfo = { name: string; type: string; embedded: boolean };
export type FileInfo = {
  version: string;
  pages: number;
  title?: string;
  author?: string;
  subject?: string;
  keywords?: string;
  creator?: string;
  producer?: string;
  created?: Date;
  modified?: Date;
  fonts: FontInfo[];
  images: number;
  formFields: number;
  bookmarks: boolean;
  attachments: number;
  encrypted: boolean;
};

/** Facts about a PDF file: properties, fonts, pictures, forms. */
export async function fileInfo(bytes: Uint8Array): Promise<FileInfo> {
  const head = new TextDecoder().decode(bytes.slice(0, 16));
  const version = /%PDF-(\d\.\d)/.exec(head)?.[1] ?? '?';
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  const fonts = new Map<string, FontInfo>();
  let images = 0;
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    const dict = obj instanceof PDFDict ? obj : obj instanceof PDFStream || obj instanceof PDFRawStream ? obj.dict : null;
    if (!dict) continue;
    const type = dict.lookup(PDFName.of('Type'));
    const sub = dict.lookup(PDFName.of('Subtype'));
    if (sub === PDFName.of('Image') && (obj instanceof PDFStream || obj instanceof PDFRawStream)) images++;
    if (type !== PDFName.of('Font') || sub === PDFName.of('Type0')) continue;
    const base = dict.lookup(PDFName.of('BaseFont'));
    if (!(base instanceof PDFName)) continue;
    const name = base.decodeText().replace(/^[A-Z]{6}\+/, '');
    const desc = dict.lookup(PDFName.of('FontDescriptor'));
    const embedded = desc instanceof PDFDict && ['FontFile', 'FontFile2', 'FontFile3'].some((k) => desc.has(PDFName.of(k)));
    const kind = sub instanceof PDFName ? sub.decodeText().replace('CIDFontType2', 'TrueType').replace('CIDFontType0', 'Type 1 (CFF)').replace('Type1', 'Type 1') : '';
    const prev = fonts.get(name);
    if (!prev || (!prev.embedded && embedded)) fonts.set(name, { name, type: kind, embedded });
  }
  const catalog = doc.catalog;
  const acro = catalog.lookup(PDFName.of('AcroForm'));
  const fields = acro instanceof PDFDict ? acro.lookup(PDFName.of('Fields')) : undefined;
  const names = catalog.lookup(PDFName.of('Names'));
  const ef = names instanceof PDFDict ? names.lookup(PDFName.of('EmbeddedFiles')) : undefined;
  const efNames = ef instanceof PDFDict ? ef.lookup(PDFName.of('Names')) : undefined;
  return {
    version,
    pages: doc.getPageCount(),
    title: doc.getTitle(),
    author: doc.getAuthor(),
    subject: doc.getSubject(),
    keywords: doc.getKeywords(),
    creator: doc.getCreator(),
    producer: doc.getProducer(),
    created: doc.getCreationDate(),
    modified: doc.getModificationDate(),
    fonts: [...fonts.values()].sort((a, b) => a.name.localeCompare(b.name)),
    images,
    formFields: fields instanceof PDFArray ? fields.size() : 0,
    bookmarks: catalog.has(PDFName.of('Outlines')),
    attachments: efNames instanceof PDFArray ? efNames.size() / 2 : 0,
    encrypted: doc.isEncrypted,
  };
}

/** "210 × 297 mm (A4)" for a page size in points. */
export function describeSize(w: number, h: number) {
  const mm = (v: number) => Math.round((v * 25.4) / 72);
  const names: [number, number, string][] = [
    [595.28, 841.89, 'A4'],
    [612, 792, 'Letter'],
    [612, 1008, 'Legal'],
    [841.89, 1190.55, 'A3'],
    [419.53, 595.28, 'A5'],
  ];
  const [a, b] = w < h ? [w, h] : [h, w];
  const n = names.find(([x, y]) => Math.abs(x - a) < 2 && Math.abs(y - b) < 2)?.[2];
  const orient = w > h ? ', landscape' : '';
  return `${mm(w)} × ${mm(h)} mm${n ? ` (${n}${orient})` : orient}`;
}

