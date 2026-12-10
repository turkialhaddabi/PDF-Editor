import { useMemo, useRef, useState } from 'react';
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { SortableContext, rectSortingStrategy, sortableKeyboardCoordinates, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  ArrowDownToLine,
  ArrowUpToLine,
  Check,
  Copy,
  FilePlus2,
  FileOutput,
  RotateCcw,
  RotateCw,
  Scissors,
  Trash2,
} from 'lucide-react';
import type { PageItem, SourceMeta } from '../lib/model';
import { parseRanges } from '../lib/ranges';
import { Thumb } from './Thumb';

export type PageOps = {
  rotate: (ids: string[], delta: number) => void;
  duplicate: (ids: string[]) => void;
  remove: (ids: string[]) => void;
  move: (from: number, to: number) => void;
  moveToEdge: (ids: string[], edge: 'start' | 'end') => void;
  insertBlank: (afterId: string | null) => void;
  extract: (ids: string[]) => void;
  openSplit: () => void;
  select: (ids: string[]) => void;
  notify: (msg: string) => void;
};

type Props = {
  pages: PageItem[];
  sources: Record<string, SourceMeta>;
  selected: string[];
  ops: PageOps;
};

export function PagesView({ pages, sources, selected, ops }: Props) {
  const sel = useMemo(() => new Set(selected), [selected]);
  const anchor = useRef<string | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [range, setRange] = useState('');
  const [rangeError, setRangeError] = useState('');
  const multiFile = Object.keys(sources).length > 1;

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const target = selected.length ? selected : [];
  const none = target.length === 0;

  function click(e: React.MouseEvent, id: string) {
    e.stopPropagation();
    if (e.shiftKey && anchor.current) {
      const a = pages.findIndex((p) => p.id === anchor.current);
      const b = pages.findIndex((p) => p.id === id);
      const [lo, hi] = a < b ? [a, b] : [b, a];
      ops.select(pages.slice(lo, hi + 1).map((p) => p.id));
      return;
    }
    anchor.current = id;
    if (e.metaKey || e.ctrlKey) toggle(id);
    else ops.select(sel.has(id) && selected.length === 1 ? [] : [id]);
  }

  function toggle(id: string) {
    anchor.current = id;
    ops.select(sel.has(id) ? selected.filter((s) => s !== id) : [...selected, id]);
  }

  function applyRange(action: 'select' | 'remove') {
    const r = parseRanges(range, pages.length);
    if (!r.ok) {
      setRangeError(r.error);
      return;
    }
    setRangeError('');
    const ids = r.pages.map((i) => pages[i].id);
    if (action === 'select') ops.select(ids);
    else {
      if (ids.length === pages.length) {
        setRangeError("That's every page. A PDF needs at least one page.");
        return;
      }
      ops.remove(ids);
      setRange('');
    }
  }

  function dragStart(e: DragStartEvent) {
    setDragId(String(e.active.id));
  }
  function dragEnd(e: DragEndEvent) {
    setDragId(null);
    if (!e.over || e.active.id === e.over.id) return;
    const from = pages.findIndex((p) => p.id === e.active.id);
    const to = pages.findIndex((p) => p.id === e.over!.id);
    ops.move(from, to);
  }

  const dragPage = dragId ? pages.find((p) => p.id === dragId) : null;

  return (
    <div className="pages-view" onClick={() => ops.select([])}>
      <div className="toolbar" onClick={(e) => e.stopPropagation()}>
        <div className="tool-group">
          <button className="btn ghost" onClick={() => ops.select(selected.length === pages.length ? [] : pages.map((p) => p.id))}>
            <Check size={18} />
            {selected.length === pages.length ? 'Select none' : 'Select all'}
          </button>
          <span className="count" aria-live="polite">
            {selected.length
              ? `${selected.length} of ${pages.length} selected`
              : `${pages.length} page${pages.length === 1 ? '' : 's'} · click to select, drag to reorder`}
          </span>
        </div>
        <div className="tool-group">
          <IconBtn label="Rotate left" short="Left" disabled={none} onClick={() => ops.rotate(target, -90)} icon={<RotateCcw size={18} />} />
          <IconBtn label="Rotate right" short="Right" disabled={none} onClick={() => ops.rotate(target, 90)} icon={<RotateCw size={18} />} />
          <IconBtn label="Duplicate" short="Duplicate" disabled={none} onClick={() => ops.duplicate(target)} icon={<Copy size={18} />} />
          <IconBtn label="Delete" short="Delete" disabled={none} onClick={() => ops.remove(target)} icon={<Trash2 size={18} />} />
          <IconBtn label="Move to start" short="To start" disabled={none} onClick={() => ops.moveToEdge(target, 'start')} icon={<ArrowUpToLine size={18} />} />
          <IconBtn label="Move to end" short="To end" disabled={none} onClick={() => ops.moveToEdge(target, 'end')} icon={<ArrowDownToLine size={18} />} />
          <IconBtn
            label={none ? 'Add blank page at end' : 'Add blank page after selection'}
            short="Blank page"
            onClick={() => ops.insertBlank(none ? null : pages.filter((p) => sel.has(p.id)).at(-1)!.id)}
            icon={<FilePlus2 size={18} />}
          />
        </div>
        <div className="tool-group">
          <button className="btn" disabled={none} onClick={() => ops.extract(target)}>
            <FileOutput size={18} />
            Save selected
          </button>
          <button className="btn" onClick={ops.openSplit} disabled={pages.length < 2}>
            <Scissors size={18} />
            Split
          </button>
        </div>
      </div>

      <form
        className="range-bar"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          applyRange('select');
        }}
      >
        <label htmlFor="range">Pages</label>
        <input
          id="range"
          value={range}
          onChange={(e) => {
            setRange(e.target.value);
            setRangeError('');
          }}
          placeholder="e.g. 3-7, 12"
          inputMode="text"
          autoComplete="off"
          aria-invalid={!!rangeError}
          aria-describedby="range-help"
        />
        <button className="btn" type="submit" disabled={!range.trim()}>
          Select
        </button>
        <button className="btn danger" type="button" disabled={!range.trim()} onClick={() => applyRange('remove')}>
          Remove
        </button>
        <span id="range-help" className={rangeError ? 'error' : 'hint'}>
          {rangeError || 'Use commas and dashes. "10-" means 10 to the end.'}
        </span>
      </form>

      {multiFile && (
        <div className="legend" onClick={(e) => e.stopPropagation()}>
          {Object.values(sources).map((s) => (
            <span key={s.id} className={`chip c${s.color}`} title={s.name}>
              <i />
              {s.name} · {s.pageCount} page{s.pageCount === 1 ? '' : 's'}
            </span>
          ))}
        </div>
      )}

      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragStart={dragStart} onDragEnd={dragEnd} onDragCancel={() => setDragId(null)}>
        <SortableContext items={pages.map((p) => p.id)} strategy={rectSortingStrategy}>
          <ol className="grid" aria-label="Pages. Drag to reorder.">
            {pages.map((p, i) => (
              <Card
                key={p.id}
                page={p}
                n={i + 1}
                color={multiFile && p.src ? sources[p.src]?.color : undefined}
                selected={sel.has(p.id)}
                onClick={(e) => click(e, p.id)}
                onToggle={() => toggle(p.id)}
                ops={ops}
                only={pages.length === 1}
              />
            ))}
          </ol>
        </SortableContext>
        <DragOverlay>{dragPage ? <div className="card overlay"><Thumb page={dragPage} /></div> : null}</DragOverlay>
      </DndContext>
    </div>
  );
}

/** A toolbar button: icon only on smaller screens, icon and short text on wide ones. */
function IconBtn({ label, short, icon, onClick, disabled }: { label: string; short: string; icon: React.ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <button className="btn labeled" onClick={onClick} disabled={disabled} title={label} aria-label={label}>
      {icon}
      <span className="lbl" aria-hidden>
        {short}
      </span>
    </button>
  );
}

type CardProps = {
  page: PageItem;
  n: number;
  color?: number;
  selected: boolean;
  onClick: (e: React.MouseEvent) => void;
  onToggle: () => void;
  ops: PageOps;
  only: boolean;
};

function Card({ page, n, color, selected, onClick, onToggle, ops, only }: CardProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: page.id });
  const style = { transform: CSS.Translate.toString(transform), transition };
  return (
    <li
      ref={setNodeRef}
      style={style}
      className={`card${selected ? ' selected' : ''}${isDragging ? ' dragging' : ''}`}
      onClick={onClick}
      {...attributes}
      {...listeners}
      aria-label={`Page ${n}${page.src === null ? ', blank' : ''}${selected ? ', selected' : ''}`}
    >
      <Thumb page={page} />
      <button
        className="check"
        aria-label={selected ? `Unselect page ${n}` : `Select page ${n}`}
        onClick={(e) => {
          e.stopPropagation();
          onToggle();
        }}
        onPointerDown={(e) => e.stopPropagation()}
      >
        {selected && <Check size={14} strokeWidth={3} />}
      </button>
      <div className="card-actions" onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
        <button aria-label={`Rotate page ${n}`} title="Rotate right" onClick={() => ops.rotate([page.id], 90)}>
          <RotateCw size={16} />
        </button>
        <button aria-label={`Duplicate page ${n}`} title="Duplicate" onClick={() => ops.duplicate([page.id])}>
          <Copy size={16} />
        </button>
        <button aria-label={`Delete page ${n}`} title="Delete" disabled={only} onClick={() => ops.remove([page.id])}>
          <Trash2 size={16} />
        </button>
      </div>
      <div className="card-foot">
        {color !== undefined && <i className={`dot c${color}`} />}
        <span>{n}</span>
        {page.src === null && <em>blank</em>}
      </div>
    </li>
  );
}
