import { useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { PageItem } from '../lib/model';
import { formatRanges, parseRangeGroups } from '../lib/ranges';

type Mode = 'every' | 'ranges' | 'selected' | 'single';

type Props = {
  pages: PageItem[];
  selected: string[];
  onClose: () => void;
  onSplit: (groups: number[][]) => Promise<void>;
};

/** Works out the groups of page indexes for each split mode. */
function planSplit(mode: Mode, pages: PageItem[], selected: Set<string>, every: number, ranges: string) {
  const n = pages.length;
  const chunk = (cuts: number[]) => {
    const groups: number[][] = [];
    let start = 0;
    for (const cut of [...cuts, n]) {
      if (cut > start) groups.push(Array.from({ length: cut - start }, (_, i) => start + i));
      start = cut;
    }
    return groups;
  };
  switch (mode) {
    case 'every': {
      if (!Number.isInteger(every) || every < 1) return { error: 'Enter a whole number of pages' };
      const cuts = [];
      for (let i = every; i < n; i += every) cuts.push(i);
      return { groups: chunk(cuts) };
    }
    case 'single':
      return { groups: pages.map((_, i) => [i]) };
    case 'selected': {
      const cuts = pages.flatMap((p, i) => (selected.has(p.id) && i < n - 1 ? [i + 1] : []));
      if (!cuts.length) return { error: 'Select the pages to split after, on the Pages tab' };
      return { groups: chunk(cuts) };
    }
    case 'ranges': {
      const r = parseRangeGroups(ranges, n);
      return r.ok ? { groups: r.groups } : { error: r.error };
    }
  }
}

export function SplitDialog({ pages, selected, onClose, onSplit }: Props) {
  const [mode, setMode] = useState<Mode>(selected.length ? 'selected' : 'every');
  const [every, setEvery] = useState(Math.max(1, Math.min(5, Math.ceil(pages.length / 2))));
  const [ranges, setRanges] = useState('');
  const [busy, setBusy] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const sel = useMemo(() => new Set(selected), [selected]);
  const plan = planSplit(mode, pages, sel, every, ranges);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  const options: { id: Mode; label: string; hint: string }[] = [
    { id: 'every', label: 'Every few pages', hint: 'Equal parts' },
    { id: 'ranges', label: 'By page ranges', hint: 'Each range becomes a file' },
    { id: 'selected', label: 'After selected pages', hint: `${selected.length} selected` },
    { id: 'single', label: 'Every page', hint: `${pages.length} files` },
  ];

  return (
    <dialog ref={dialog} className="dialog" onClose={onClose} onCancel={onClose} aria-labelledby="split-title">
      <form
        method="dialog"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!plan.groups) return;
          setBusy(true);
          try {
            await onSplit(plan.groups);
            dialog.current?.close();
          } finally {
            setBusy(false);
          }
        }}
      >
        <header>
          <h2 id="split-title">Split into several PDFs</h2>
          <button type="button" className="btn icon ghost" aria-label="Close" onClick={() => dialog.current?.close()}>
            <X size={20} />
          </button>
        </header>

        <fieldset className="modes">
          <legend className="sr-only">How to split</legend>
          {options.map((o) => (
            <label key={o.id} className={mode === o.id ? 'on' : ''}>
              <input type="radio" name="mode" value={o.id} checked={mode === o.id} onChange={() => setMode(o.id)} />
              <strong>{o.label}</strong>
              <span>{o.hint}</span>
            </label>
          ))}
        </fieldset>

        {mode === 'every' && (
          <label className="field">
            Pages in each file
            <input
              id="split-every"
              type="number"
              min={1}
              max={pages.length}
              value={every}
              onChange={(e) => setEvery(Number(e.target.value))}
            />
          </label>
        )}
        {mode === 'ranges' && (
          <label className="field">
            Ranges, one file each
            <input
              id="split-ranges"
              value={ranges}
              placeholder={`e.g. 1-3, 4-${pages.length}`}
              onChange={(e) => setRanges(e.target.value)}
              autoFocus
            />
          </label>
        )}

        <div className="plan" aria-live="polite">
          {plan.error ? (
            <p className="error">{plan.error}</p>
          ) : (
            <>
              <p>
                <strong>
                  {plan.groups!.length} file{plan.groups!.length === 1 ? '' : 's'}
                </strong>
                {plan.groups!.length > 1 ? ', saved together in one .zip' : ''}
              </p>
              <ol>
                {plan.groups!.slice(0, 8).map((g, i) => (
                  <li key={i}>Pages {formatRanges(g)}</li>
                ))}
                {plan.groups!.length > 8 && <li>and {plan.groups!.length - 8} more</li>}
              </ol>
            </>
          )}
        </div>

        <footer>
          <button type="button" className="btn ghost" onClick={() => dialog.current?.close()}>
            Cancel
          </button>
          <button type="submit" className="btn primary" disabled={!plan.groups || busy}>
            {busy ? 'Saving…' : 'Split and save'}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
