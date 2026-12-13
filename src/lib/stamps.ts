// Stamps: watermarks, page numbers and text such as the file name or the
// date, put on every page (or a range of pages) of the document.
//
// They are placed on the page as it is shown (after rotation, crop and
// resizing), measured in points from its top-left corner.

import { LINE_HEIGHT } from './annots';
import { parseRanges } from './ranges';

export type Pos = 'tl' | 'tc' | 'tr' | 'ml' | 'mc' | 'mr' | 'bl' | 'bc' | 'br';
export type StampRole = 'watermark' | 'numbers' | 'text';

export type Stamp = {
  id: string;
  role: StampRole;
  kind: 'text' | 'image';
  /** Text, with {page}, {pages}, {file} and {date} filled in per page. */
  text: string;
  asset?: string;
  font: string;
  bold: boolean;
  italic?: boolean;
  size: number;
  color: string;
  /** 0 to 1. */
  opacity: number;
  /** Degrees, counter-clockwise. */
  angle: number;
  pos: Pos;
  /** Distance from the page edges, points. */
  margin: number;
  /** Image width as a fraction of the page width. */
  imageWidth: number;
  /** Which pages, like "2-" or "1, 3-5"; empty for all. */
  pages: string;
  /** Number shown on the first stamped page. */
  start: number;
  /** For {date}: YYYY-MM-DD. */
  date: string;
  dateFormat: string;
};

export const DATE_FORMATS: { id: string; example: string }[] = [
  { id: 'D MMMM YYYY', example: '13 December 2026' },
  { id: 'MMMM D, YYYY', example: 'December 13, 2026' },
  { id: 'DD/MM/YYYY', example: '13/12/2026' },
  { id: 'MM/DD/YYYY', example: '12/13/2026' },
  { id: 'YYYY-MM-DD', example: '2026-12-13' },
  { id: 'DD.MM.YYYY', example: '13.12.2026' },
];

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function formatDate(iso: string, fmt: string) {
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  const p2 = (n: number) => String(n).padStart(2, '0');
  return fmt.replace(/YYYY|MMMM|MM|DD|D/g, (t) =>
    t === 'YYYY' ? String(y) : t === 'MMMM' ? MONTHS[m - 1] : t === 'MM' ? p2(m) : t === 'DD' ? p2(d) : String(d),
  );
}

export const today = () => {
  const n = new Date();
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;
};

export type StampInfo = { num: number; total: number; file: string };

export const fillText = (s: Stamp, i: StampInfo) =>
  s.text
    .replace(/\{page\}/g, String(i.num))
    .replace(/\{pages\}/g, String(i.total))
    .replace(/\{file\}/g, i.file)
    .replace(/\{date\}/g, formatDate(s.date, s.dateFormat));

/**
 * For each page of a document of `count` pages, what the stamp shows there,
 * or null where it doesn't appear. Numbers count only the stamped pages.
 */
export function stampPlan(s: Stamp, count: number, file: string): (StampInfo | null)[] {
  const r = s.pages.trim() ? parseRanges(s.pages, count) : null;
  const chosen = r ? (r.ok ? new Set(r.pages) : new Set<number>()) : null;
  const out: (StampInfo | null)[] = [];
  const total = chosen ? chosen.size : count;
  let k = 0;
  for (let i = 0; i < count; i++) {
    if (chosen && !chosen.has(i)) out.push(null);
    else out.push({ num: s.start + k++, total: s.start + total - 1, file });
  }
  return out;
}

/** The stamp's own (unturned) box size for content of the given width. */
export const boxSize = (s: Stamp, contentW: number, ratio = 1, pageW = 0) =>
  s.kind === 'image' ? { w: s.imageWidth * pageW, h: s.imageWidth * pageW * ratio } : { w: contentW, h: s.size * LINE_HEIGHT };

/**
 * Centre of a stamp on a W × H page (y down), so that its turned box sits
 * inside the margins at its position.
 */
export function stampCenter(s: Stamp, W: number, H: number, w: number, h: number) {
  const a = (s.angle * Math.PI) / 180;
  const bw = Math.abs(w * Math.cos(a)) + Math.abs(h * Math.sin(a));
  const bh = Math.abs(w * Math.sin(a)) + Math.abs(h * Math.cos(a));
  const col = s.pos[1];
  const row = s.pos[0];
  const x = col === 'l' ? s.margin + bw / 2 : col === 'r' ? W - s.margin - bw / 2 : W / 2;
  const y = row === 't' ? s.margin + bh / 2 : row === 'b' ? H - s.margin - bh / 2 : H / 2;
  return { x, y };
}

const base = (id: string, role: StampRole): Stamp => ({
  id,
  role,
  kind: 'text',
  text: '',
  font: 'sans',
  bold: false,
  size: 10,
  color: '#333333',
  opacity: 1,
  angle: 0,
  pos: 'bc',
  margin: 24,
  imageWidth: 0.4,
  pages: '',
  start: 1,
  date: today(),
  dateFormat: 'D MMMM YYYY',
});

export const NUMBER_FORMATS = ['{page}', 'Page {page}', 'Page {page} of {pages}', '{page} / {pages}', '- {page} -'];

export function newStamp(id: string, what: 'watermark' | 'image' | 'numbers' | 'file' | 'date' | 'custom', asset?: string): Stamp {
  switch (what) {
    case 'watermark':
      return { ...base(id, 'watermark'), text: 'CONFIDENTIAL', bold: true, size: 72, color: '#dc2626', opacity: 0.2, angle: 45, pos: 'mc' };
    case 'image':
      return { ...base(id, 'watermark'), kind: 'image', asset, opacity: 0.25, pos: 'mc', imageWidth: 0.5 };
    case 'numbers':
      return { ...base(id, 'numbers'), text: 'Page {page} of {pages}' };
    case 'file':
      return { ...base(id, 'text'), text: '{file}', size: 9, pos: 'tl', color: '#555555' };
    case 'date':
      return { ...base(id, 'text'), text: '{date}', size: 9, pos: 'tr', color: '#555555' };
    default:
      return { ...base(id, 'text'), text: 'DRAFT', size: 12, pos: 'tc', bold: true, color: '#dc2626' };
  }
}
