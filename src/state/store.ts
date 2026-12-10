import { useReducer } from 'react';
import type { PageItem, SourceMeta } from '../lib/model';

export type State = {
  pages: PageItem[];
  sources: Record<string, SourceMeta>;
  selected: string[];
  /** Name used for the saved file, without ".pdf". */
  name: string;
  past: PageItem[][];
  future: PageItem[][];
};

export type Action =
  | { type: 'addSource'; meta: SourceMeta; pages: PageItem[]; at?: number }
  | { type: 'setPages'; pages: PageItem[]; select?: string[] }
  | { type: 'select'; ids: string[] }
  | { type: 'rename'; name: string }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'reset' };

const HISTORY_LIMIT = 100;

export const initialState: State = { pages: [], sources: {}, selected: [], name: '', past: [], future: [] };

const stripPdf = (n: string) => n.replace(/\.pdf$/i, '');

function commit(state: State, pages: PageItem[]): State {
  return {
    ...state,
    pages,
    past: [...state.past.slice(-HISTORY_LIMIT + 1), state.pages],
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
    case 'setPages': {
      const next = commit(state, a.pages);
      return { ...next, selected: a.select ?? prune(state.selected, a.pages) };
    }
    case 'select':
      return { ...state, selected: a.ids };
    case 'rename':
      return { ...state, name: a.name };
    case 'undo': {
      if (!state.past.length) return state;
      const pages = state.past[state.past.length - 1];
      return {
        ...state,
        pages,
        past: state.past.slice(0, -1),
        future: [state.pages, ...state.future],
        selected: prune(state.selected, pages),
      };
    }
    case 'redo': {
      if (!state.future.length) return state;
      const [pages, ...future] = state.future;
      return {
        ...state,
        pages,
        past: [...state.past, state.pages],
        future,
        selected: prune(state.selected, pages),
      };
    }
    case 'reset':
      return initialState;
  }
}

export const useStore = () => useReducer(reducer, initialState);
