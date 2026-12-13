import { useReducer } from 'react';
import type { PageItem, SourceMeta } from '../lib/model';
import type { Stamp } from '../lib/stamps';
import type { DocMeta } from '../lib/exportPdf';

/** What undo and redo step through. */
type Snapshot = { pages: PageItem[]; stamps: Stamp[] };

export type State = {
  pages: PageItem[];
  /** Watermarks, page numbers and other stamps on the whole document. */
  stamps: Stamp[];
  sources: Record<string, SourceMeta>;
  selected: string[];
  /** Title, author, subject and keywords saved into the file. */
  meta: DocMeta;
  /** Name used for the saved file, without ".pdf". */
  name: string;
  past: Snapshot[];
  future: Snapshot[];
};

export type Action =
  | { type: 'addSource'; meta: SourceMeta; pages: PageItem[]; at?: number }
  | { type: 'setPages'; pages: PageItem[]; select?: string[] }
  | { type: 'addPages'; pages: PageItem[]; name: string }
  | { type: 'setStamps'; stamps: Stamp[]; merge?: boolean }
  | { type: 'select'; ids: string[] }
  | { type: 'rename'; name: string }
  | { type: 'setMeta'; meta: DocMeta }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'reset' };

const HISTORY_LIMIT = 100;

export const initialState: State = { pages: [], stamps: [], sources: {}, selected: [], name: '', meta: {}, past: [], future: [] };

const stripPdf = (n: string) => n.replace(/\.pdf$/i, '');

const snap = (s: State): Snapshot => ({ pages: s.pages, stamps: s.stamps });

function commit(state: State, pages: PageItem[], stamps = state.stamps): State {
  return {
    ...state,
    pages,
    stamps,
    past: [...state.past.slice(-HISTORY_LIMIT + 1), snap(state)],
    future: [],
  };
}

/** Keeps only selected ids that still exist. */
function prune(selected: string[], pages: PageItem[]) {
  const ids = new Set(pages.map((p) => p.id));
  return selected.filter((id) => ids.has(id));
}

export function reducer(state: State, a: Action): State {
  switch (a.type) {
    case 'addSource': {
      const pages = state.pages.slice();
      pages.splice(a.at ?? pages.length, 0, ...a.pages);
      const next = commit(state, pages);
      return {
        ...next,
        sources: { ...state.sources, [a.meta.id]: a.meta },
        name: state.name || stripPdf(a.meta.name),
      };
    }
    case 'addPages': {
      const next = commit(state, [...state.pages, ...a.pages]);
      return { ...next, name: state.name || a.name };
    }
    case 'setPages': {
      const next = commit(state, a.pages);
      return { ...next, selected: a.select ?? prune(state.selected, a.pages) };
    }
    case 'setStamps':
      // Typing into a stamp's text changes it many times; those changes are one undo step.
      if (a.merge && state.past.length) return { ...state, stamps: a.stamps, future: [] };
      return commit(state, state.pages, a.stamps);
    case 'select':
      return { ...state, selected: a.ids };
    case 'rename':
      return { ...state, name: a.name };
    case 'setMeta':
      return { ...state, meta: a.meta };
    case 'undo': {
      if (!state.past.length) return state;
      const { pages, stamps } = state.past[state.past.length - 1];
      return {
        ...state,
        pages,
        stamps,
        past: state.past.slice(0, -1),
        future: [snap(state), ...state.future],
        selected: prune(state.selected, pages),
      };
    }
    case 'redo': {
      if (!state.future.length) return state;
      const [{ pages, stamps }, ...future] = state.future;
      return {
        ...state,
        pages,
        stamps,
        past: [...state.past, snap(state)],
        future,
        selected: prune(state.selected, pages),
      };
    }
    case 'reset':
      return initialState;
  }
}

export const useStore = () => useReducer(reducer, initialState);
