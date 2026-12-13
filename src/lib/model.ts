import type { Annot } from './annots';
import type { PageLayout } from './layout';

// The document being edited is a list of pages. Each page points at a page in
// one of the opened source files (or is a blank page), plus the rotation the
// user added. Nothing touches the original files until export.

export type PageItem = {
  /** Unique per page in the workspace, stable across reorders. */
  id: string;
  /** Source file id, or null for an inserted blank page. */
  src: string | null;
  /** 0-based page index in the source file. */
  index: number;
  /** Extra clockwise rotation added by the user: 0, 90, 180 or 270. */
  rot: number;
  /** Size in points, for blank pages only. */
  size?: { w: number; h: number };
  /** Text, drawings, highlights and so on added to the page. */
  annots?: Annot[];
  /** Crop, margins and paper size. */
  layout?: PageLayout;
};

export type SourceMeta = {
  id: string;
  name: string;
  pageCount: number;
  /** Index into the file colour palette, used to tag pages by file. */
  color: number;
};

let counter = 0;
export const newId = (prefix = 'p') => `${prefix}${Date.now().toString(36)}${(counter++).toString(36)}`;

export const normAngle = (a: number) => (((Math.round(a / 90) * 90) % 360) + 360) % 360;

// ---- Pure page operations (each returns a new array) ----

export function rotatePages(pages: PageItem[], ids: Set<string>, delta: number): PageItem[] {
  return pages.map((p) => (ids.has(p.id) ? { ...p, rot: normAngle(p.rot + delta) } : p));
}

export function removePages(pages: PageItem[], ids: Set<string>): PageItem[] {
  return pages.filter((p) => !ids.has(p.id));
}

/** Inserts a copy right after each chosen page. Returns the pages and the new copies' ids. */
export function duplicatePages(pages: PageItem[], ids: Set<string>): { pages: PageItem[]; added: string[] } {
  const out: PageItem[] = [];
  const added: string[] = [];
  for (const p of pages) {
    out.push(p);
    if (ids.has(p.id)) {
      const copy = { ...p, id: newId(), annots: p.annots?.map((a) => ({ ...a, id: newId('a') })) };
      out.push(copy);
      added.push(copy.id);
    }
  }
  return { pages: out, added };
}

export function movePage(pages: PageItem[], from: number, to: number): PageItem[] {
  const out = pages.slice();
  const [item] = out.splice(from, 1);
  out.splice(to, 0, item);
  return out;
}

/** Moves the chosen pages, keeping their order, to the start or the end. */
export function moveToEdge(pages: PageItem[], ids: Set<string>, edge: 'start' | 'end'): PageItem[] {
  const picked = pages.filter((p) => ids.has(p.id));
  const rest = pages.filter((p) => !ids.has(p.id));
  return edge === 'start' ? [...picked, ...rest] : [...rest, ...picked];
}

export function reversePages(pages: PageItem[]): PageItem[] {
  return pages.slice().reverse();
}

export function insertAfter(pages: PageItem[], afterId: string | null, item: PageItem): PageItem[] {
  if (afterId === null) return [...pages, item];
  const i = pages.findIndex((p) => p.id === afterId);
  const out = pages.slice();
  out.splice(i + 1, 0, item);
  return out;
}

/** Replaces one page's annotations. */
export function setAnnots(pages: PageItem[], pageId: string, fn: (a: Annot[]) => Annot[]): PageItem[] {
  return pages.map((p) => (p.id === pageId ? { ...p, annots: fn(p.annots ?? []) } : p));
}

/** Sets the layout of the chosen pages (all when ids is null). */
export function setLayout(pages: PageItem[], ids: Set<string> | null, fn: (l: PageLayout, p: PageItem) => PageLayout | undefined): PageItem[] {
  return pages.map((p) => (!ids || ids.has(p.id) ? { ...p, layout: fn(p.layout ?? {}, p) } : p));
}
