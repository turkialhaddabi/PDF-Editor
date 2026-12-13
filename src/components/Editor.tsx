import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Bold,
  EyeOff,
  Search,
  Italic,
  TextCursorInput,
  Copy,
  Eraser,
  SquareDashed,
  Pen,
  Highlighter,
  ImagePlus,
  MessageSquarePlus,
  MousePointer2,
  PenLine,
  PenTool,
  Strikethrough,
  Trash2,
  Type,
  Underline,
  X,
} from 'lucide-react';
import { setAnnots, newId, type PageItem } from '../lib/model';
import { moved, type Annot, type Rect, type TextAnnot } from '../lib/annots';
import { findText } from '../lib/secure';
import { getSource } from '../lib/sources';
import { measureText, resizeContent, turn } from '../lib/geometry';
import { fontDef } from '../lib/fonts';
import { loadFont } from '../lib/fontFaces';
import { addDataUrl, addImage } from '../lib/assets';
import { EditPage, type EditApi, type Placing, type Style, type TextEdit, type Tool } from './EditPage';
import { SignatureDialog } from './SignatureDialog';
import { Viewer } from './Viewer';
import { Swatches } from './Swatches';
import { FontSelect } from './FontSelect';

type Props = {
  pages: PageItem[];
  setPages: (pages: PageItem[]) => void;
  notify: (msg: string, error?: boolean) => void;
};

const TOOLS: { id: Tool; label: string; key: string; icon: ReactNode }[] = [
  { id: 'select', label: 'Select', key: 'v', icon: <MousePointer2 size={18} /> },
  { id: 'text', label: 'Text', key: 't', icon: <Type size={18} /> },
  { id: 'retype', label: 'Edit text', key: 'r', icon: <TextCursorInput size={18} /> },
  { id: 'draw', label: 'Draw', key: 'd', icon: <PenLine size={18} /> },
  { id: 'highlight', label: 'Highlight', key: 'h', icon: <Highlighter size={18} /> },
  { id: 'underline', label: 'Underline', key: 'u', icon: <Underline size={18} /> },
  { id: 'strike', label: 'Strike out', key: 's', icon: <Strikethrough size={18} /> },
  { id: 'whiteout', label: 'White-out', key: 'w', icon: <SquareDashed size={18} /> },
  { id: 'redact', label: 'Redact', key: 'x', icon: <EyeOff size={18} /> },
  { id: 'note', label: 'Comment', key: 'n', icon: <MessageSquarePlus size={18} /> },
];

const HINTS: Record<Tool, string> = {
  select: 'Click something you added to move, resize or change it.',
  text: 'Click where the text should go, then type. Click a text box to change it.',
  retype: "Click a line of the PDF's own text to change it. The new text gets a matching font, size and colour.",
  draw: 'Draw with your mouse, finger or pen.',
  erase: 'Drag over drawings or highlights to erase them.',
  highlight: 'Drag across text to highlight it.',
  underline: 'Drag across text to underline it.',
  strike: 'Drag across text to strike it out.',
  whiteout: 'Drag a box to cover something up. Add text on top to correct it.',
  redact: 'Drag a box over anything that must go. When you download, the text, pictures and drawings under it are deleted for good, not just covered.',
  note: 'Click to pin a comment. It shows as a real comment in other PDF readers.',
  place: 'Click on a page to place it. Press Esc to cancel.',
};

const PALETTES = {
  ink: ['#111111', '#1d4ed8', '#dc2626', '#15803d', '#7c3aed'],
  highlight: ['#ffd400', '#7ee787', '#ff8fc8', '#7cc4ff', '#ffb347'],
  whiteout: ['#ffffff', '#f5f5f0', '#000000'],
  redact: ['#000000', '#ffffff'],
  note: ['#ffd400', '#ff8fc8', '#7cc4ff', '#7ee787'],
};
const SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 64, 72];
const WIDTHS = [1, 2, 3, 5, 8];

export function Editor({ pages, setPages, notify }: Props) {
  const [tool, setTool] = useState<Tool>('text');
  const [style, setStyle] = useState<Style>({
    textColor: '#111111',
    size: 14,
    font: 'sans',
    bold: false,
    italic: false,
    inkColor: '#1d4ed8',
    inkWidth: 2,
    highlight: '#ffd400',
    underline: '#dc2626',
    strike: '#dc2626',
    whiteout: '#ffffff',
    redact: '#000000',
    note: '#ffd400',
  });
  const [selected, setSelected] = useState<{ pageId: string; id: string } | null>(null);
  const [edit, setEdit] = useState<TextEdit | null>(null);
  const [placing, setPlacing] = useState<Placing | null>(null);
  const [signing, setSigning] = useState(false);
  /** Whether the floating options panel is open, and which tool button it hangs from. */
  const [opts, setOpts] = useState<{ open: boolean; anchor: Tool }>({ open: false, anchor: 'text' });
  const imageInput = useRef<HTMLInputElement>(null);
  const noteBox = useRef<HTMLTextAreaElement>(null);
  const panelEl = useRef<HTMLDivElement>(null);
  const buttons = useRef<Partial<Record<Tool, HTMLButtonElement | null>>>({});
  const [panelLeft, setPanelLeft] = useState(8);
  const openOpts = (anchor: Tool) => setOpts({ open: true, anchor });
  const closeOpts = () => setOpts((o) => (o.open ? { ...o, open: false } : o));

  // Latest values for callbacks that outlive a render (blur handlers, keys).
  const pagesRef = useRef(pages);
  pagesRef.current = pages;
  const editRef = useRef(edit);
  editRef.current = edit;
  const selectedRef = useRef(selected);
  selectedRef.current = selected;

  const selAnnot = useMemo(() => {
    if (!selected) return null;
    return pages.find((p) => p.id === selected.pageId)?.annots?.find((a) => a.id === selected.id) ?? null;
  }, [pages, selected]);

  const update = useCallback(
    (pageId: string, a: Annot) => setPages(setAnnots(pagesRef.current, pageId, (l) => l.map((x) => (x.id === a.id ? a : x)))),
    [setPages],
  );
  const remove = useCallback(
    (pageId: string, id: string) => {
      setPages(setAnnots(pagesRef.current, pageId, (l) => l.filter((x) => x.id !== id)));
      setSelected(null);
    },
    [setPages],
  );

  const finishEdit = useCallback(() => {
    const e = editRef.current;
    if (!e) return;
    editRef.current = null;
    setEdit(null);
    const text = e.annot.text.replace(/\s+$/, '');
    const a = { ...e.annot, text };
    if (!text && a.cover) {
      // Clearing replaced text deletes it: the patch stays, as a white-out.
      const { color, ...r } = a.cover;
      const cover: Annot = { id: a.id, kind: 'whiteout', ...r, angle: 0, color };
      setPages(setAnnots(pagesRef.current, e.pageId, (l) => (e.isNew ? [...l, cover] : l.map((x) => (x.id === a.id ? cover : x)))));
      setSelected(null);
      return;
    }
    if (e.isNew) {
      if (text) {
        setPages(setAnnots(pagesRef.current, e.pageId, (l) => [...l, a]));
        setSelected({ pageId: e.pageId, id: a.id });
      }
    } else if (!text) {
      remove(e.pageId, a.id);
    } else {
      const before = pagesRef.current.find((p) => p.id === e.pageId)?.annots?.find((x) => x.id === a.id) as TextAnnot | undefined;
      if (!before || before.text !== a.text || before.x !== a.x || before.y !== a.y) update(e.pageId, a);
      setSelected({ pageId: e.pageId, id: a.id });
    }
  }, [remove, setPages, update]);

  const api: EditApi = {
    tool,
    style,
    selected,
    edit,
    placing,
    select: (pageId, id) => {
      if (editRef.current) finishEdit();
      setSelected(id ? { pageId, id } : null);
      if (id) openOpts('select');
      else closeOpts();
    },
    add: (pageId, a) => {
      setPages(setAnnots(pagesRef.current, pageId, (l) => [...l, a]));
      setSelected({ pageId, id: a.id });
      if (a.kind === 'note') {
        openOpts('note');
        setTimeout(() => noteBox.current?.focus(), 30);
      }
    },
    update,
    removeMany: (pageId, ids) => setPages(setAnnots(pagesRef.current, pageId, (l) => l.filter((x) => !ids.includes(x.id)))),
    startEdit: (e) => {
      if (editRef.current && editRef.current.annot.id !== e.annot.id) finishEdit();
      setSelected(null);
      setEdit(e);
      openOpts('text');
    },
    changeEdit: (a) => setEdit((e) => (e ? { ...e, annot: a } : e)),
    finishEdit,
    placed: () => {
      setPlacing(null);
      setTool('select');
    },
  };

  const chooseTool = (t: Tool) => {
    finishEdit();
    setPlacing(null);
    setTool(t);
    if (t !== 'select') setSelected(null);
    // Clicking a tool shows its options; clicking it again hides them.
    if (t === 'select') closeOpts();
    else setOpts((o) => ({ open: !(o.open && o.anchor === t && tool === t), anchor: t }));
  };

  async function startPlacing(make: () => Promise<string>, kind: Placing['kind']) {
    try {
      const asset = await make();
      finishEdit();
      setSelected(null);
      setPlacing({ asset, kind });
      setTool('place');
    } catch (e) {
      notify((e as Error).message || 'That image could not be used.', true);
    }
  }

  // "Find and redact": marks every place a piece of text appears.
  const [query, setQuery] = useState('');
  const [finding, setFinding] = useState(false);
  async function findAndMark() {
    const q = query.trim();
    if (!q) return;
    setFinding(true);
    try {
      const srcs = [...new Set(pages.flatMap((p) => (p.src ? [p.src] : [])))];
      const hits = new Map<string, Map<number, Rect[]>>();
      for (const src of srcs) hits.set(src, await findText(getSource(src).bytes, q));
      let count = 0;
      let onPages = 0;
      const next = pagesRef.current.map((p) => {
        const found = p.src ? hits.get(p.src)?.get(p.index) : undefined;
        if (!found) return p;
        const have = (p.annots ?? []).filter((a) => a.kind === 'redact');
        const fresh = found.filter((r) => !have.some((a) => a.x <= r.x && a.y <= r.y && a.x + a.w >= r.x + r.w && a.y + a.h >= r.y + r.h));
        if (!fresh.length) return p;
        count += fresh.length;
        onPages++;
        const added: Annot[] = fresh.map((r) => ({ id: newId('a'), kind: 'redact', ...r, angle: 0, color: style.redact }));
        return { ...p, annots: [...(p.annots ?? []), ...added] };
      });
      if (!count) {
        notify(`"${q}" wasn't found${pages.some((p) => p.src) ? '' : ': these pages have no text'}.`, true);
        return;
      }
      setPages(next);
      notify(`Marked ${count} place${count === 1 ? '' : 's'} on ${onPages} page${onPages === 1 ? '' : 's'}. ${count === 1 ? 'It is' : 'They are'} removed for good when you download.`);
    } catch (e) {
      console.error(e);
      notify("Searching didn't work. Please try again.", true);
    } finally {
      setFinding(false);
    }
  }

  /** Applies a style change to the selected item (if any) and remembers it for new ones. */
  function restyle(patch: Partial<Style>) {
    setStyle((s) => ({ ...s, ...patch }));
    const apply = () => {
      const e = editRef.current;
      const sel = selectedRef.current;
      const target = e ? e.annot : sel ? pagesRef.current.find((p) => p.id === sel.pageId)?.annots?.find((a) => a.id === sel.id) : null;
      if (!target) return;
      let next: Annot = target;
      if (target.kind === 'text') {
        const t = {
          ...target,
          color: patch.textColor ?? target.color,
          size: patch.size ?? target.size,
          font: patch.font ?? target.font,
          bold: patch.bold ?? target.bold,
          italic: patch.italic ?? target.italic,
        };
        const m = measureText(t.text, t.size, t.font, t.bold, t.italic);
        next = resizeContent(t, m.w, m.h);
      } else if (target.kind === 'ink') next = { ...target, color: patch.inkColor ?? target.color, width: patch.inkWidth ?? target.width };
      else if (target.kind === 'highlight' || target.kind === 'underline' || target.kind === 'strike') next = { ...target, color: patch[target.kind] ?? target.color };
      else if (target.kind === 'whiteout') next = { ...target, color: patch.whiteout ?? target.color };
      else if (target.kind === 'redact') next = { ...target, color: patch.redact ?? target.color };
      else if (target.kind === 'note') next = { ...target, color: patch.note ?? target.color };
      if (e) setEdit({ ...e, annot: next as TextAnnot });
      else if (sel) update(sel.pageId, next);
    };
    if (patch.font !== undefined || patch.bold !== undefined || patch.italic !== undefined) {
      // Text is measured in its font, so wait for the font file first.
      const t = (editRef.current?.annot ?? selAnnot ?? null) as TextAnnot | null;
      const font = patch.font ?? t?.font ?? style.font;
      loadFont(font, { bold: patch.bold ?? t?.bold ?? style.bold, italic: patch.italic ?? t?.italic ?? style.italic }).then(apply);
    } else apply();
  }

  // Keyboard: tool letters, Delete, arrows to nudge, Esc.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).closest('input, textarea, select, [contenteditable], dialog');
      if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'Escape') {
        setPlacing(null);
        setSelected(null);
        closeOpts();
        if (tool === 'place') setTool('select');
        return;
      }
      if (selected && selAnnot && (e.key === 'Delete' || e.key === 'Backspace')) {
        e.preventDefault();
        remove(selected.pageId, selected.id);
        return;
      }
      const arrows: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
      if (selected && selAnnot && arrows[e.key]) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        // Arrows move things as they look on screen, so undo the page's turn.
        const rot = pages.find((p) => p.id === selected.pageId)?.rot ?? 0;
        const [dx, dy] = arrows[e.key];
        const v = turn(dx * step, dy * step, -rot);
        update(selected.pageId, moved(selAnnot, v.x, v.y));
        return;
      }
      if (e.key.toLowerCase() === 'e') {
        chooseTool('draw');
        setTool('erase');
        return;
      }
      const t = TOOLS.find((x) => x.key === e.key.toLowerCase());
      if (t) chooseTool(t.id);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const activeKind = edit ? 'text' : selAnnot?.kind ?? (tool === 'place' ? null : tool);
  const current: Partial<Annot> | null = edit ? edit.annot : selAnnot;

  const textCur = current?.kind === 'text' ? (current as TextAnnot) : null;
  const textFont = textCur?.font ?? style.font;
  const textBold = textCur?.bold ?? style.bold;
  const textItalic = !!(textCur ? textCur.italic : style.italic) && fontDef(textFont).italic;

  const hasOptions = !!(edit || selAnnot) || ['text', 'retype', 'draw', 'erase', 'highlight', 'underline', 'strike', 'whiteout', 'redact', 'note'].includes(tool);
  const showPanel = opts.open && hasOptions;

  // Hangs the panel under its tool button, kept inside the page area.
  useLayoutEffect(() => {
    if (!showPanel) return;
    const btn = buttons.current[opts.anchor === 'erase' ? 'draw' : opts.anchor];
    const panel = panelEl.current;
    if (!btn || !panel) return;
    const area = panel.parentElement!;
    const want = btn.getBoundingClientRect().left - area.getBoundingClientRect().left;
    setPanelLeft(Math.round(Math.max(8, Math.min(want, area.clientWidth - panel.offsetWidth - 8))));
  });

  const toolbar = (
    <>
      <div className="tools" role="toolbar" aria-label="Editing tools">
        {TOOLS.map((t) => (
          <button
            key={t.id}
            ref={(el) => {
              buttons.current[t.id] = el;
            }}
            className={`tool${tool === t.id || (t.id === 'draw' && tool === 'erase') ? ' on' : ''}`}
            aria-pressed={tool === t.id || (t.id === 'draw' && tool === 'erase')}
            aria-expanded={t.id !== 'select' ? showPanel && opts.anchor === t.id : undefined}
            title={`${t.label} (${t.key.toUpperCase()}): ${HINTS[t.id]}`}
            onClick={() => chooseTool(t.id)}
          >
            {t.icon}
            <span>{t.label}</span>
          </button>
        ))}
        <span className="tool-sep" aria-hidden />
        <button className={`tool${placing?.kind === 'image' ? ' on' : ''}`} title="Add an image, then click on a page to place it" onClick={() => imageInput.current?.click()}>
          <ImagePlus size={18} />
          <span>Image</span>
        </button>
        <button className={`tool${placing?.kind === 'signature' ? ' on' : ''}`} title="Draw, type or upload a signature, then click on a page to place it" onClick={() => setSigning(true)}>
          <PenTool size={18} />
          <span>Sign</span>
        </button>
        <input
          ref={imageInput}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) startPlacing(() => addImage(f), 'image');
          }}
        />
      </div>
    </>
  );

  const panel = showPanel && (
    <div className="opts-panel" ref={panelEl} style={{ left: panelLeft }} role="dialog" aria-label="Options">
      <div className="inspector">
        {(activeKind === 'text' || (!current && tool === 'text')) && (
          <>
            <Swatches colors={PALETTES.ink} value={(current as TextAnnot | null)?.color ?? style.textColor} onPick={(c) => restyle({ textColor: c })} label="Text colour" />
            <label className="mini">
              <span className="sr-only">Size</span>
              <select id="text-size" value={Math.round((current as TextAnnot | null)?.size ?? style.size)} onChange={(e) => restyle({ size: Number(e.target.value) })}>
                {[...new Set([...SIZES, Math.round((current as TextAnnot | null)?.size ?? style.size)])].sort((a, b) => a - b).map((s) => (
                  <option key={s} value={s}>
                    {s} pt
                  </option>
                ))}
              </select>
            </label>
            <label className="mini">
              <span className="sr-only">Font</span>
              <FontSelect id="text-font" value={textFont} onChange={(font) => restyle({ font })} />
            </label>
            <button
              className={`btn icon${textBold ? ' pressed' : ''}`}
              aria-pressed={textBold}
              aria-label="Bold"
              title="Bold"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => restyle({ bold: !textBold })}
            >
              <Bold size={18} />
            </button>
            <button
              className={`btn icon${textItalic ? ' pressed' : ''}`}
              aria-pressed={textItalic}
              aria-label="Italic"
              title={fontDef(textFont).italic ? 'Italic' : 'This font has no italics'}
              disabled={!fontDef(textFont).italic}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => restyle({ italic: !textItalic })}
            >
              <Italic size={18} />
            </button>
          </>
        )}
        {activeKind === 'retype' && !current && <span className="hint">Click a line of text in the PDF to change it. Its font, size and colour are matched.</span>}
        {activeKind === 'draw' || activeKind === 'erase' || activeKind === 'ink' ? (
          <>
            {!selAnnot && (
              <div className="seg mini-seg" role="group" aria-label="Pen or eraser">
                <button className={tool === 'draw' ? 'on' : ''} aria-pressed={tool === 'draw'} onMouseDown={(e) => e.preventDefault()} onClick={() => setTool('draw')}>
                  <Pen size={16} />
                  Pen
                </button>
                <button className={tool === 'erase' ? 'on' : ''} aria-pressed={tool === 'erase'} onMouseDown={(e) => e.preventDefault()} onClick={() => setTool('erase')}>
                  <Eraser size={16} />
                  Eraser
                </button>
              </div>
            )}
            {tool === 'erase' && !selAnnot && <span className="hint">Drag over a drawing or highlight to erase it</span>}
            {(tool !== 'erase' || selAnnot) && (
              <Swatches colors={PALETTES.ink} value={current?.kind === 'ink' ? current.color! : style.inkColor} onPick={(c) => restyle({ inkColor: c })} label="Pen colour" />
            )}
            {(tool !== 'erase' || selAnnot) && (
            <div className="widths" role="group" aria-label="Pen thickness">
              {WIDTHS.map((w) => (
                <button key={w} className={`width${(current?.kind === 'ink' ? (current as { width: number }).width : style.inkWidth) === w ? ' on' : ''}`} aria-label={`${w} point pen`} onClick={() => restyle({ inkWidth: w })}>
                  <i style={{ width: w + 2, height: w + 2 }} />
                </button>
              ))}
            </div>
            )}
          </>
        ) : null}
        {(activeKind === 'highlight' || activeKind === 'underline' || activeKind === 'strike') && (
          <Swatches
            colors={activeKind === 'highlight' ? PALETTES.highlight : PALETTES.ink}
            value={current && 'color' in current ? (current.color as string) : style[activeKind]}
            onPick={(c) => restyle({ [activeKind]: c })}
            label="Colour"
          />
        )}
        {activeKind === 'whiteout' && (
          <Swatches colors={PALETTES.whiteout} value={current?.kind === 'whiteout' ? current.color! : style.whiteout} onPick={(c) => restyle({ whiteout: c })} label="Cover colour" />
        )}
        {activeKind === 'redact' && (
          <>
            <Swatches colors={PALETTES.redact} value={current?.kind === 'redact' ? current.color! : style.redact} onPick={(c) => restyle({ redact: c })} label="Box colour" />
            {!selAnnot && (
              <form
                className="find"
                onSubmit={(e) => {
                  e.preventDefault();
                  findAndMark();
                }}
              >
                <input id="redact-find" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find text, e.g. a name or number" aria-label="Text to find and redact" />
                <button className="btn" type="submit" disabled={finding || !query.trim()}>
                  <Search size={16} />
                  {finding ? 'Searching…' : 'Mark all'}
                </button>
              </form>
            )}
          </>
        )}
        {activeKind === 'note' && (
          <Swatches colors={PALETTES.note} value={current?.kind === 'note' ? current.color! : style.note} onPick={(c) => restyle({ note: c })} label="Comment colour" />
        )}
        {selAnnot?.kind === 'note' && selected && (
          <textarea
            key={selAnnot.id}
            ref={noteBox}
            id="note-text"
            className="note-text"
            defaultValue={selAnnot.text}
            placeholder="Write a comment…"
            rows={2}
            aria-label="Comment text"
            onBlur={(e) => e.target.value !== selAnnot.text && update(selected.pageId, { ...selAnnot, text: e.target.value })}
          />
        )}

        {selAnnot && selected && !edit && (
          <>
            <button
              className="btn"
              aria-label="Duplicate"
              onClick={() => {
                const copy = { ...moved(selAnnot, 12, 12), id: newId('a') };
                api.add(selected.pageId, copy);
              }}
            >
              <Copy size={16} />
              <span className="wide-only">Duplicate</span>
            </button>
            <button className="btn danger" aria-label="Delete" onClick={() => remove(selected.pageId, selected.id)}>
              <Trash2 size={16} />
              <span className="wide-only">Delete</span>
            </button>
          </>
        )}
      </div>
      <button className="btn icon ghost opts-close" aria-label="Hide options" title="Hide options" onMouseDown={(e) => e.preventDefault()} onClick={closeOpts}>
        <X size={16} />
      </button>
    </div>
  );

  const placingNote = tool === 'place' && <div className="placing-note">Click on a page to place it · Esc to cancel</div>;

  return (
    <>
      <Viewer
        className={`editing${tool === 'place' ? ' placing' : ''}`}
        pages={pages}
        toolbar={toolbar}
        overlay={
          <>
            {panel}
            {placingNote}
          </>
        }
        renderPage={(p, i, width) => (
          <div
            onPointerDownCapture={() => {
              // Drawing or marking on the page tucks the options away.
              if (['draw', 'erase', 'highlight', 'underline', 'strike', 'whiteout', 'redact', 'place'].includes(tool)) closeOpts();
            }}
          >
            <EditPage page={p} index={i} width={width} api={api} />
          </div>
        )}
      />
      {signing && (
        <SignatureDialog
          onClose={() => setSigning(false)}
          onUse={(png) => startPlacing(() => addDataUrl(png), 'signature')}
        />
      )}
    </>
  );
}
