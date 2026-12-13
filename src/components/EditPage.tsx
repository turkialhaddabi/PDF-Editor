import { useEffect, useMemo, useRef, useState } from 'react';
import { canResize, moved, unionRect, type Annot, type ImageAnnot, type InkAnnot, type MarkKind, type Rect, type TextAnnot } from '../lib/annots';
import { newId, type PageItem } from '../lib/model';
import { markRects, measureText, normRect, placeContent, resizeContent, turn, uprightAngle } from '../lib/geometry';
import { assetInfo } from '../lib/assets';
import { textBoxes, textRuns, type TextRun } from '../lib/sources';
import { textFromRun } from '../lib/retype';
import { AnnotBox, Content, Cover, textStyle } from './AnnotLayer';
import { PageFace } from './PageFace';

export type Tool = 'select' | 'text' | 'retype' | 'draw' | 'erase' | 'highlight' | 'underline' | 'strike' | 'whiteout' | 'redact' | 'note' | 'place';

export type Style = {
  textColor: string;
  size: number;
  font: TextAnnot['font'];
  bold: boolean;
  italic: boolean;
  inkColor: string;
  inkWidth: number;
  highlight: string;
  underline: string;
  strike: string;
  whiteout: string;
  redact: string;
  note: string;
};

export type Placing = { asset: string; kind: 'image' | 'signature' };

/** A text box being typed in. `isNew` means it isn't on the page yet. */
export type TextEdit = { pageId: string; annot: TextAnnot; isNew: boolean };

export type EditApi = {
  tool: Tool;
  style: Style;
  selected: { pageId: string; id: string } | null;
  edit: TextEdit | null;
  placing: Placing | null;
  select: (pageId: string, id: string | null) => void;
  add: (pageId: string, a: Annot) => void;
  update: (pageId: string, a: Annot) => void;
  removeMany: (pageId: string, ids: string[]) => void;
  startEdit: (e: TextEdit) => void;
  changeEdit: (a: TextAnnot) => void;
  finishEdit: () => void;
  placed: () => void;
};

type Gesture =
  | { kind: 'move'; id: string; start: Pt; orig: Annot }
  | { kind: 'resize'; id: string; start: Pt; orig: Annot }
  | { kind: 'ink'; pts: number[] }
  | { kind: 'rect'; start: Pt; now: Pt }
  | { kind: 'erase'; ids: string[] };

type Pt = { x: number; y: number };

export function EditPage({ page, index, width, api }: { page: PageItem; index: number; width: number; api: EditApi }) {
  const editing = api.edit?.pageId === page.id ? api.edit : null;
  const [draft, setDraft] = useState<Annot | null>(null);
  /** Items the eraser has passed over; removed for good when the drag ends. */
  const [erased, setErased] = useState<string[]>([]);
  const hide = useMemo(() => {
    const s = new Set<string>(erased);
    if (draft) s.add(draft.id);
    if (editing) s.add(editing.annot.id);
    return s;
  }, [draft, editing, erased]);

  return (
    <PageFace page={page} width={width} mode="canvas" hide={hide} label={`Page ${index + 1}`}>
      {(scale, base) => <Layer page={page} scale={scale} base={base} api={api} editing={editing} draft={draft} setDraft={setDraft} setErased={setErased} />}
    </PageFace>
  );
}

type LayerProps = {
  page: PageItem;
  scale: number;
  base: { w: number; h: number };
  api: EditApi;
  editing: TextEdit | null;
  draft: Annot | null;
  setDraft: (a: Annot | null) => void;
  setErased: (ids: string[]) => void;
};

function Layer({ page, scale: s, base, api, editing, draft, setDraft, setErased }: LayerProps) {
  const el = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const [live, setLive] = useState<Gesture | null>(null);
  const annots = page.annots ?? [];
  const { tool, style } = api;
  const selectedId = api.selected?.pageId === page.id ? api.selected.id : null;

  /** Pointer position in the page's base frame (points). */
  const toBase = (e: { clientX: number; clientY: number }): Pt => {
    const r = el.current!.getBoundingClientRect();
    const v = turn(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2), -page.rot);
    return { x: v.x / s + base.w / 2, y: v.y / s + base.h / 2 };
  };
  const clamp = (p: Pt): Pt => ({ x: Math.min(base.w, Math.max(0, p.x)), y: Math.min(base.h, Math.max(0, p.y)) });

  const begin = (e: React.PointerEvent, g: Gesture) => {
    el.current!.setPointerCapture(e.pointerId);
    gesture.current = g;
    setLive(g);
  };

  function onPointerDown(e: React.PointerEvent) {
    if (e.button !== 0) return;
    const p = clamp(toBase(e));
    const angle = uprightAngle(page.rot);
    switch (tool) {
      case 'select':
        api.select(page.id, null);
        return;
      case 'retype':
        if (editing) api.finishEdit();
        return;
      case 'text': {
        e.preventDefault();
        if (editing) {
          api.finishEdit();
          return;
        }
        const size = style.size;
        const m = measureText('', size, style.font, style.bold, style.italic);
        const blank: TextAnnot = { id: newId('a'), kind: 'text', x: 0, y: 0, w: 0, h: 0, angle, text: '', size, color: style.textColor, font: style.font, bold: style.bold, italic: style.italic };
        // The click marks the middle of the first line.
        const off = turn(0, -0.6 * size, angle);
        api.startEdit({ pageId: page.id, annot: placeContent(blank, { x: p.x + off.x, y: p.y + off.y }, m.w, m.h), isNew: true });
        return;
      }
      case 'draw':
        e.preventDefault();
        begin(e, { kind: 'ink', pts: [p.x, p.y] });
        return;
      case 'highlight':
      case 'underline':
      case 'strike':
        textBoxes(page); // warm the cache before the drag ends
        e.preventDefault();
        begin(e, { kind: 'rect', start: p, now: p });
        return;
      case 'whiteout':
      case 'redact':
        e.preventDefault();
        begin(e, { kind: 'rect', start: p, now: p });
        return;
      case 'erase': {
        e.preventDefault();
        const g: Gesture = { kind: 'erase', ids: [] };
        begin(e, g);
        eraseAt(g, p);
        return;
      }
      case 'note': {
        const n = 22;
        api.add(page.id, { id: newId('a'), kind: 'note', x: p.x - n / 2, y: p.y - n / 2, w: n, h: n, angle: 0, text: '', color: style.note });
        return;
      }
      case 'place': {
        if (!api.placing) return;
        const info = assetInfo(api.placing.asset);
        if (!info) return;
        const ratio = info.height / info.width;
        const cw = Math.min(api.placing.kind === 'signature' ? 160 : Math.min(240, info.width * 0.75), base.w * 0.8);
        const ch = cw * ratio;
        const img: ImageAnnot = { id: newId('a'), kind: 'image', asset: api.placing.asset, x: 0, y: 0, w: 0, h: 0, angle };
        const tl = turn(-cw / 2, -ch / 2, angle);
        api.add(page.id, placeContent(img, { x: p.x + tl.x, y: p.y + tl.y }, cw, ch));
        api.placed();
        return;
      }
    }
  }

  function onPointerMove(e: React.PointerEvent) {
    const g = gesture.current;
    if (!g) return;
    const p = toBase(e);
    if (g.kind === 'ink') {
      const q = clamp(p);
      const lx = g.pts[g.pts.length - 2];
      const ly = g.pts[g.pts.length - 1];
      if (Math.hypot(q.x - lx, q.y - ly) * s < 2) return;
      const next = { ...g, pts: [...g.pts, q.x, q.y] };
      gesture.current = next;
      setLive(next);
    } else if (g.kind === 'erase') {
      eraseAt(g, p);
    } else if (g.kind === 'rect') {
      const next = { ...g, now: clamp(p) };
      gesture.current = next;
      setLive(next);
    } else if (g.kind === 'move') {
      setDraft(moved(g.orig, p.x - g.start.x, p.y - g.start.y));
    } else if (g.kind === 'resize') {
      setDraft(resized(g.orig, p.x - g.start.x, p.y - g.start.y));
    }
  }

  function onPointerUp() {
    const g = gesture.current;
    gesture.current = null;
    setLive(null);
    if (!g) return;
    if (g.kind === 'erase') {
      if (g.ids.length) api.removeMany(page.id, g.ids);
      setErased([]);
      return;
    }
    if (g.kind === 'move' || g.kind === 'resize') {
      if (draft && (Math.abs(draft.x - g.orig.x) > 0.3 || Math.abs(draft.y - g.orig.y) > 0.3 || Math.abs(draft.w - g.orig.w) > 0.3)) {
        api.update(page.id, draft);
      }
      setDraft(null);
    } else if (g.kind === 'ink') {
      const pad = style.inkWidth / 2 + 1;
      const xs = g.pts.filter((_, i) => i % 2 === 0);
      const ys = g.pts.filter((_, i) => i % 2 === 1);
      const box = { x: Math.min(...xs) - pad, y: Math.min(...ys) - pad, w: Math.max(...xs) - Math.min(...xs) + pad * 2, h: Math.max(...ys) - Math.min(...ys) + pad * 2 };
      const ink: InkAnnot = {
        id: newId('a'),
        kind: 'ink',
        ...box,
        angle: 0,
        strokes: [g.pts.map((v, i) => +(v - (i % 2 ? box.y : box.x)).toFixed(2))],
        vw: box.w,
        vh: box.h,
        color: style.inkColor,
        width: style.inkWidth,
      };
      api.add(page.id, ink);
    } else if (g.kind === 'rect') {
      const r = normRect(g.start.x, g.start.y, g.now.x, g.now.y);
      if (r.w < 3 && r.h < 3) return;
      if (tool === 'whiteout' || tool === 'redact') {
        api.add(page.id, { id: newId('a'), kind: tool, ...r, angle: 0, color: style[tool] });
      } else {
        addMark(tool as MarkKind, r);
      }
    }
  }

  /** Marks drawings and highlights under the eraser (about 10 screen pixels around it). */
  function eraseAt(g: Extract<Gesture, { kind: 'erase' }>, p: Pt) {
    const r = 10 / s;
    let changed = false;
    for (const a of annots) {
      if (g.ids.includes(a.id)) continue;
      if (p.x < a.x - r || p.x > a.x + a.w + r || p.y < a.y - r || p.y > a.y + a.h + r) continue;
      let hit = false;
      if (a.kind === 'ink') {
        const sx = a.w / (a.vw || 1);
        const sy = a.h / (a.vh || 1);
        const reach = r + (a.width * Math.sqrt(sx * sy)) / 2;
        hit = a.strokes.some((pts) => {
          for (let i = 0; i < pts.length; i += 2) {
            const x = a.x + pts[i] * sx;
            const y = a.y + pts[i + 1] * sy;
            if (Math.hypot(x - p.x, y - p.y) <= reach) return true;
            if (i + 2 < pts.length && segDist(p, { x, y }, { x: a.x + pts[i + 2] * sx, y: a.y + pts[i + 3] * sy }) <= reach) return true;
          }
          return false;
        });
      } else if (a.kind === 'highlight' || a.kind === 'underline' || a.kind === 'strike') {
        hit = a.rects.some((q) => p.x >= a.x + q.x - r && p.x <= a.x + q.x + q.w + r && p.y >= a.y + q.y - r && p.y <= a.y + q.y + q.h + r);
      }
      if (hit) {
        g.ids.push(a.id);
        changed = true;
      }
    }
    if (changed) setErased([...g.ids]);
  }

  async function addMark(kind: MarkKind, r: Rect) {
    const rects = markRects(r, await textBoxes(page));
    const u = unionRect(rects);
    api.add(page.id, {
      id: newId('a'),
      kind,
      ...u,
      angle: 0,
      rects: rects.map((q) => ({ x: q.x - u.x, y: q.y - u.y, w: q.w, h: q.h })),
      color: style[kind],
    });
  }

  /** Starts moving or resizing an existing item. */
  function onItemDown(e: React.PointerEvent, a: Annot, mode: 'move' | 'resize') {
    if (e.button !== 0) return;
    if ((tool === 'text' || tool === 'retype') && a.kind === 'text') {
      e.stopPropagation();
      e.preventDefault();
      api.startEdit({ pageId: page.id, annot: a, isNew: false });
      return;
    }
    if (tool !== 'select') return;
    e.stopPropagation();
    e.preventDefault();
    api.select(page.id, a.id);
    begin(e, { kind: mode, id: a.id, start: toBase(e), orig: a });
  }

  const shown = annots.map((a) => (draft?.id === a.id ? draft : a));
  const interactive = tool === 'select' || tool === 'text' || tool === 'retype';

  // "Edit text": the lines of text in the PDF that can be picked.
  const [runs, setRuns] = useState<TextRun[]>([]);
  const [busy, setBusy] = useState<TextRun | null>(null);
  useEffect(() => {
    if (tool !== 'retype') return;
    let live = true;
    textRuns(page).then((r) => live && setRuns(r));
    return () => {
      live = false;
    };
  }, [tool, page.src, page.index]);
  const covers: Rect[] = annots.flatMap((a) => (a.kind === 'text' && a.cover ? [a.cover] : a.kind === 'whiteout' || a.kind === 'redact' ? [a] : []));
  if (editing?.annot.cover) covers.push(editing.annot.cover);
  const pickable =
    tool === 'retype'
      ? runs.filter((r) => {
          const cx = r.box.x + r.box.w / 2;
          const cy = r.box.y + r.box.h / 2;
          return !covers.some((c) => cx > c.x && cx < c.x + c.w && cy > c.y && cy < c.y + c.h);
        })
      : [];

  async function retype(e: React.PointerEvent, run: TextRun) {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    if (editing) api.finishEdit();
    setBusy(run);
    try {
      const a = await textFromRun(page, run);
      api.startEdit({ pageId: page.id, annot: a, isNew: true });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div
      ref={el}
      className={`edit-layer tool-${tool}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      {draft && <AnnotBox a={draft} scale={s} />}

      {pickable.map((r, i) => (
        <div
          key={i}
          className={`run${busy === r ? ' busy' : ''}`}
          style={{ left: r.box.x * s, top: r.box.y * s, width: r.box.w * s, height: r.box.h * s }}
          title="Click to edit this text"
          onPointerDown={(e) => retype(e, r)}
        />
      ))}

      {interactive &&
        shown.map((a) =>
          tool !== 'select' && a.kind !== 'text' ? null : (
            <div
              key={a.id}
              className={`hit${a.id === selectedId ? ' selected' : ''}`}
              style={{ left: a.x * s, top: a.y * s, width: a.w * s, height: a.h * s }}
              onPointerDown={(e) => onItemDown(e, a, 'move')}
              onDoubleClick={() => a.kind === 'text' && api.startEdit({ pageId: page.id, annot: a, isNew: false })}
              title={a.kind === 'note' ? a.text || 'Empty note' : undefined}
            >
              {a.id === selectedId && tool === 'select' && canResize(a) && (
                <span className="handle" onPointerDown={(e) => onItemDown(e, a, 'resize')} aria-hidden />
              )}
            </div>
          ),
        )}

      {live?.kind === 'ink' && (
        <svg className="live" width="100%" height="100%" viewBox={`0 0 ${base.w} ${base.h}`} preserveAspectRatio="none">
          <polyline points={live.pts.join(' ')} fill="none" stroke={style.inkColor} strokeWidth={style.inkWidth} strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      )}
      {live?.kind === 'rect' && <RectPreview r={normRect(live.start.x, live.start.y, live.now.x, live.now.y)} s={s} tool={tool} style={style} />}

      {editing && <TextEditor key={editing.annot.id} edit={editing} scale={s} api={api} />}
    </div>
  );
}

/** Distance from p to the segment a–b. */
function segDist(p: Pt, a: Pt, b: Pt) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len)) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function RectPreview({ r, s, tool, style }: { r: Rect; s: number; tool: Tool; style: Style }) {
  const color = tool === 'whiteout' || tool === 'redact' ? style[tool] : tool === 'highlight' ? style.highlight : tool === 'underline' ? style.underline : style.strike;
  return <div className={`rect-preview p-${tool}`} style={{ left: r.x * s, top: r.y * s, width: r.w * s, height: r.h * s, ['--c' as string]: color }} />;
}

/** New box after dragging the resize handle by dx, dy (base frame). */
function resized(a: Annot, dx: number, dy: number): Annot {
  if (a.kind === 'whiteout' || a.kind === 'redact') return { ...a, w: Math.max(4, a.w + dx), h: Math.max(4, a.h + dy) };
  const f = Math.max(8 / Math.min(a.w, a.h), Math.max((a.w + dx) / a.w, (a.h + dy) / a.h));
  if (a.kind === 'text') {
    const size = Math.min(300, Math.max(4, Math.round(a.size * f * 10) / 10));
    const m = measureText(a.text, size, a.font, a.bold, a.italic);
    const w = a.angle % 180 ? m.h : m.w;
    const h = a.angle % 180 ? m.w : m.h;
    return { ...a, size, w, h };
  }
  return { ...a, w: a.w * f, h: a.h * f };
}

/** Typing in a text box: an editable copy of the text, shown in place. */
function TextEditor({ edit, scale: s, api }: { edit: TextEdit; scale: number; api: EditApi }) {
  const ref = useRef<HTMLDivElement>(null);
  const a = edit.annot;

  useEffect(() => {
    const node = ref.current!;
    node.innerText = a.text;
    node.focus({ preventScroll: true });
    // Caret at the end.
    const range = document.createRange();
    range.selectNodeContents(node);
    range.collapse(false);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
    // Only on mount: the text then lives in the element while typing.
  }, []);

  const onInput = () => {
    const text = ref.current!.innerText.replace(/\n$/, '');
    const m = measureText(text, a.size, a.font, a.bold, a.italic);
    api.changeEdit(resizeContent({ ...a, text }, m.w, m.h));
  };

  return (
    <>
    {edit.isNew && a.cover && <Cover c={a.cover} scale={s} />}
    <div className="annot k-text editing" style={{ left: a.x * s, top: a.y * s, width: a.w * s, height: a.h * s }}>
      <Content
        a={a}
        scale={s}
        editor={
          <div
            ref={ref}
            className="text-edit"
            contentEditable="plaintext-only"
            suppressContentEditableWarning
            spellCheck
            dir="auto"
            role="textbox"
            aria-multiline
            aria-label="Text"
            style={textStyle(a, s)}
            onInput={onInput}
            onBlur={() => api.finishEdit()}
            onKeyDown={(e) => {
              if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) {
                e.preventDefault();
                ref.current!.blur();
              }
              e.stopPropagation();
            }}
            onPointerDown={(e) => e.stopPropagation()}
          />
        }
      />
    </div>
    </>
  );
}
