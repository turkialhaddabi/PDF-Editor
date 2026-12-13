import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Bold, ChevronDown, ChevronUp, Crop, Droplet, Hash, ImagePlus, Italic, RotateCcw, Scaling, Stamp as StampIcon, Trash2, Type, WandSparkles, X } from 'lucide-react';
import { newId, setLayout, type PageItem } from '../lib/model';
import { MM, PAPERS, isPlain, type PageLayout } from '../lib/layout';
import { DATE_FORMATS, NUMBER_FORMATS, fillText, formatDate, newStamp, type Pos, type Stamp } from '../lib/stamps';
import { fontDef } from '../lib/fonts';
import { loadFont } from '../lib/fontFaces';
import { addImage } from '../lib/assets';
import { contentBox } from '../lib/sources';
import { normRect, turn } from '../lib/geometry';
import type { Rect } from '../lib/annots';
import { Viewer } from './Viewer';
import { PageFace } from './PageFace';
import { Swatches } from './Swatches';
import { FontSelect } from './FontSelect';

type Panel = 'watermark' | 'numbers' | 'text' | 'crop' | 'size';

type Props = {
  pages: PageItem[];
  stamps: Stamp[];
  setPages: (pages: PageItem[]) => void;
  setStamps: (stamps: Stamp[], merge?: boolean) => void;
  notify: (msg: string, error?: boolean) => void;
  /** File name, for previews of the {file} stamp. */
  file: string;
};

const TOOLS: { id: Panel; label: string; icon: ReactNode; tip: string }[] = [
  { id: 'watermark', label: 'Watermark', icon: <Droplet size={18} />, tip: 'Put text or a logo across every page' },
  { id: 'numbers', label: 'Page numbers', icon: <Hash size={18} />, tip: 'Number the pages' },
  { id: 'text', label: 'Text stamp', icon: <StampIcon size={18} />, tip: 'Add the file name, the date or any text to every page' },
  { id: 'crop', label: 'Crop', icon: <Crop size={18} />, tip: 'Cut off the edges of pages' },
  { id: 'size', label: 'Page size', icon: <Scaling size={18} />, tip: 'Resize pages to A4, Letter and more, or add margins' },
];

const COLORS = ['#111111', '#555555', '#1d4ed8', '#dc2626', '#15803d'];

/** Removes empty settings so an untouched page has no layout at all. */
function clean(l: PageLayout): PageLayout | undefined {
  const out: PageLayout = {};
  if (l.crop) out.crop = l.crop;
  if (l.paper) out.paper = l.paper;
  if (l.margin) out.margin = l.margin;
  return isPlain(out) ? undefined : out;
}

export function LayoutView({ pages, stamps, setPages, setStamps, notify, file }: Props) {
  const [panel, setPanel] = useState<Panel | null>(null);
  const [current, setCurrent] = useState(0);
  const [openText, setOpenText] = useState<string | null>(null);
  const [scope, setScope] = useState<'all' | 'this'>('all');
  const [working, setWorking] = useState(false);
  const imageInput = useRef<HTMLInputElement>(null);
  const panelEl = useRef<HTMLDivElement>(null);
  const buttons = useRef<Partial<Record<Panel, HTMLButtonElement | null>>>({});
  const [panelLeft, setPanelLeft] = useState(8);
  const lastEdit = useRef({ key: '', t: 0 });

  const page = pages[Math.min(current, pages.length - 1)];
  const watermark = stamps.find((s) => s.role === 'watermark');
  const numbers = stamps.find((s) => s.role === 'numbers');
  const texts = stamps.filter((s) => s.role === 'text');

  /** Changes a stamp. Quick changes to the same setting (typing, sliding) are one undo step. */
  const upd = (id: string, patch: Partial<Stamp>) => {
    const key = id + Object.keys(patch).join();
    const now = Date.now();
    const merge = key === lastEdit.current.key && now - lastEdit.current.t < 1500;
    lastEdit.current = { key, t: now };
    if (patch.font !== undefined || patch.bold !== undefined || patch.italic !== undefined) {
      const s = stamps.find((x) => x.id === id)!;
      loadFont(patch.font ?? s.font, { bold: patch.bold ?? s.bold, italic: patch.italic ?? s.italic });
    }
    setStamps(
      stamps.map((s) => (s.id === id ? { ...s, ...patch } : s)),
      merge,
    );
  };
  const add = (s: Stamp) => {
    lastEdit.current = { key: '', t: 0 };
    setStamps([...stamps, s]);
  };
  const remove = (id: string) => {
    lastEdit.current = { key: '', t: 0 };
    setStamps(stamps.filter((s) => s.id !== id));
  };

  const layoutPages = (ids: Set<string> | null, fn: (l: PageLayout, p: PageItem) => PageLayout) => setPages(setLayout(pages, ids, (l, p) => clean(fn(l, p))));
  const scoped = () => (scope === 'all' ? null : new Set([page.id]));

  async function autoTrim(targets: PageItem[]) {
    setWorking(true);
    try {
      const found = new Map<string, Rect>();
      for (const p of targets) {
        const r = await contentBox(p);
        if (r) found.set(p.id, r);
      }
      if (!found.size) {
        notify('Nothing to trim: no content found on the page.', true);
        return;
      }
      layoutPages(new Set(found.keys()), (l, p) => ({ ...l, crop: found.get(p.id) }));
      notify(found.size === 1 ? 'Trimmed the white edges' : `Trimmed the white edges of ${found.size} pages`);
    } finally {
      setWorking(false);
    }
  }

  const toggle = (id: Panel) => setPanel((p) => (p === id ? null : id));

  // Hangs the panel under its button, kept inside the page area.
  useLayoutEffect(() => {
    if (!panel) return;
    const btn = buttons.current[panel];
    const el = panelEl.current;
    if (!btn || !el) return;
    const area = el.parentElement!;
    const want = btn.getBoundingClientRect().left - area.getBoundingClientRect().left;
    setPanelLeft(Math.round(Math.max(8, Math.min(want, area.clientWidth - el.offsetWidth - 8))));
  });

  const active: Record<Panel, boolean> = {
    watermark: !!watermark,
    numbers: !!numbers,
    text: texts.length > 0,
    crop: pages.some((p) => p.layout?.crop),
    size: pages.some((p) => p.layout?.paper || p.layout?.margin),
  };

  const toolbar = (
    <div className="tools" role="toolbar" aria-label="Layout tools">
      {TOOLS.map((t) => (
        <button
          key={t.id}
          ref={(el) => {
            buttons.current[t.id] = el;
          }}
          className={`tool${panel === t.id ? ' on' : ''}${active[t.id] ? ' has' : ''}`}
          aria-pressed={panel === t.id}
          title={t.tip}
          onClick={() => toggle(t.id)}
        >
          {t.icon}
          <span>{t.label}</span>
        </button>
      ))}
      <input
        ref={imageInput}
        type="file"
        accept="image/*"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          try {
            const asset = await addImage(f);
            if (watermark) upd(watermark.id, { kind: 'image', asset });
            else add(newStamp(newId('s'), 'image', asset));
          } catch (err) {
            notify((err as Error).message, true);
          }
        }}
      />
    </div>
  );

  const example = (s: Stamp) => fillText(s, { num: s.start, total: s.start + pages.length - 1, file });

  let body: ReactNode = null;
  if (panel === 'watermark') {
    body = watermark ? (
      <>
        <PanelHead title="Watermark" onRemove={() => remove(watermark.id)} removeLabel="Remove watermark" />
        <div className="seg mini-seg" role="group" aria-label="Watermark type">
          <button className={watermark.kind === 'text' ? 'on' : ''} onClick={() => upd(watermark.id, { kind: 'text' })}>
            <Type size={16} /> Text
          </button>
          <button className={watermark.kind === 'image' ? 'on' : ''} onClick={() => (watermark.asset ? upd(watermark.id, { kind: 'image' }) : imageInput.current?.click())}>
            <ImagePlus size={16} /> Image
          </button>
        </div>
        {watermark.kind === 'image' && (
          <button className="btn" onClick={() => imageInput.current?.click()}>
            <ImagePlus size={16} /> Choose another image
          </button>
        )}
        <StampFields s={watermark} upd={upd} count={pages.length} />
      </>
    ) : (
      <>
        <PanelHead title="Watermark" />
        <p className="hint">Put text or a logo across your pages, faint enough to read through.</p>
        <div className="row">
          <button className="btn primary" onClick={() => add(newStamp(newId('s'), 'watermark'))}>
            <Type size={16} /> Text watermark
          </button>
          <button className="btn" onClick={() => imageInput.current?.click()}>
            <ImagePlus size={16} /> Image watermark
          </button>
        </div>
      </>
    );
  } else if (panel === 'numbers') {
    body = numbers ? (
      <>
        <PanelHead title="Page numbers" onRemove={() => remove(numbers.id)} removeLabel="Remove page numbers" />
        <label className="field">
          <span>Style</span>
          <select value={NUMBER_FORMATS.includes(numbers.text) ? numbers.text : 'custom'} onChange={(e) => upd(numbers.id, { text: e.target.value === 'custom' ? `${numbers.text} ` : e.target.value })}>
            {NUMBER_FORMATS.map((f) => (
              <option key={f} value={f}>
                {fillText({ ...numbers, text: f }, { num: 1, total: pages.length, file })}
              </option>
            ))}
            <option value="custom">Your own…</option>
          </select>
        </label>
        <StampFields s={numbers} upd={upd} count={pages.length} numbers />
      </>
    ) : (
      <>
        <PanelHead title="Page numbers" />
        <p className="hint">Pick a style. You can change where it goes and how it looks next.</p>
        <div className="choices">
          {NUMBER_FORMATS.map((f) => {
            const s = { ...newStamp('x', 'numbers'), text: f };
            return (
              <button key={f} className="btn" onClick={() => add({ ...s, id: newId('s') })}>
                {fillText(s, { num: 1, total: pages.length, file })}
              </button>
            );
          })}
        </div>
      </>
    );
  } else if (panel === 'text') {
    body = (
      <>
        <PanelHead title="Text stamps" />
        <p className="hint">Text on every page, such as the file name or the date.</p>
        <div className="row">
          {(['file', 'date', 'custom'] as const).map((k) => (
            <button
              key={k}
              className="btn"
              onClick={() => {
                const s = newStamp(newId('s'), k);
                add(s);
                setOpenText(s.id);
              }}
            >
              + {k === 'file' ? 'File name' : k === 'date' ? 'Date' : 'Your own text'}
            </button>
          ))}
        </div>
        {texts.map((s) => (
          <div key={s.id} className={`stamp-card${openText === s.id ? ' open' : ''}`}>
            <div className="stamp-card-head">
              <button className="stamp-card-title" onClick={() => setOpenText(openText === s.id ? null : s.id)} aria-expanded={openText === s.id}>
                {openText === s.id ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                <span>{example(s) || 'Empty'}</span>
              </button>
              <button className="btn icon ghost" aria-label="Remove this stamp" title="Remove" onClick={() => remove(s.id)}>
                <Trash2 size={16} />
              </button>
            </div>
            {openText === s.id && <StampFields s={s} upd={upd} count={pages.length} />}
          </div>
        ))}
      </>
    );
  } else if (panel === 'crop') {
    body = (
      <>
        <PanelHead title="Crop" />
        <p className="hint">Drag a box on a page to keep only that part. Drag the box or its corners to adjust it. Nothing is deleted: remove the crop to get it all back.</p>
        <div className="row labelled">
          <span>Page {current + 1}</span>
          <button className="btn" disabled={working} onClick={() => autoTrim([page])}>
            <WandSparkles size={16} /> Trim white edges
          </button>
          <button className="btn" disabled={!page.layout?.crop} onClick={() => layoutPages(new Set([page.id]), (l) => ({ ...l, crop: undefined }))}>
            <RotateCcw size={16} /> Remove crop
          </button>
        </div>
        <div className="row labelled">
          <span>All pages</span>
          <button className="btn" disabled={working} onClick={() => autoTrim(pages)}>
            <WandSparkles size={16} /> Trim white edges
          </button>
          <button
            className="btn"
            disabled={!page.layout?.crop}
            title={`Crop every page like page ${current + 1}`}
            onClick={() => {
              const c = page.layout!.crop!;
              layoutPages(null, (l) => ({ ...l, crop: c }));
              notify(`Every page now has page ${current + 1}'s crop`);
            }}
          >
            <Crop size={16} /> Same as page {current + 1}
          </button>
          <button className="btn" disabled={!active.crop} onClick={() => layoutPages(null, (l) => ({ ...l, crop: undefined }))}>
            <RotateCcw size={16} /> Remove all
          </button>
        </div>
        {working && <p className="hint">Looking for the edges…</p>}
      </>
    );
  } else if (panel === 'size') {
    const lay = page.layout ?? {};
    const paperId = lay.paper ? PAPERS.find((p) => p.size.w === lay.paper!.w && p.size.h === lay.paper!.h)?.id ?? 'original' : 'original';
    const marginMm = Math.round((lay.margin ?? 0) / MM);
    body = (
      <>
        <PanelHead title="Page size and margins" />
        <div className="seg mini-seg" role="group" aria-label="Which pages">
          <button className={scope === 'all' ? 'on' : ''} onClick={() => setScope('all')}>
            All pages
          </button>
          <button className={scope === 'this' ? 'on' : ''} onClick={() => setScope('this')}>
            Only page {current + 1}
          </button>
        </div>
        <label className="field">
          <span>Size</span>
          <select
            value={paperId}
            onChange={(e) => {
              const p = PAPERS.find((x) => x.id === e.target.value);
              layoutPages(scoped(), (l) => ({ ...l, paper: p?.size }));
            }}
          >
            <option value="original">As it is</option>
            {PAPERS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label} ({Math.round(p.size.w / MM)} × {Math.round(p.size.h / MM)} mm)
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Margins</span>
          <span className="with-unit">
            <input
              type="number"
              min={0}
              max={100}
              value={marginMm}
              onChange={(e) => {
                const mm = Math.max(0, Math.min(100, Number(e.target.value) || 0));
                layoutPages(scoped(), (l) => ({ ...l, margin: mm * MM }));
              }}
            />
            mm
          </span>
        </label>
        <p className="hint">
          {lay.paper ? 'Pages are scaled to fit the size inside the margins and centred.' : 'Margins add white space around each page.'} Text stays sharp and selectable.
        </p>
      </>
    );
  }

  const cropping = panel === 'crop';

  return (
    <Viewer
      className={`layouting${cropping ? ' cropping' : ''}`}
      pages={pages}
      toolbar={toolbar}
      onCurrent={setCurrent}
      overlay={
        panel && (
          <div className="opts-panel lay-panel" ref={panelEl} style={{ left: panelLeft }} role="dialog" aria-label={TOOLS.find((t) => t.id === panel)!.label}>
            {body}
            <button className="btn icon ghost opts-close" aria-label="Close" title="Close" onClick={() => setPanel(null)}>
              <X size={16} />
            </button>
          </div>
        )
      }
      renderPage={(p, i, width) =>
        cropping ? (
          <PageFace page={{ ...p, layout: p.layout ? { ...p.layout, crop: undefined } : undefined }} width={width} mode="canvas" noStamps label={`Page ${i + 1}`}>
            {(scale, base) => <CropLayer page={p} scale={scale} base={base} onCrop={(r) => layoutPages(new Set([p.id]), (l) => ({ ...l, crop: r }))} />}
          </PageFace>
        ) : (
          <PageFace page={p} width={width} mode="canvas" label={`Page ${i + 1}`} />
        )
      }
    />
  );
}

function PanelHead({ title, onRemove, removeLabel }: { title: string; onRemove?: () => void; removeLabel?: string }) {
  return (
    <div className="panel-head">
      <h2>{title}</h2>
      {onRemove && (
        <button className="btn danger small" onClick={onRemove}>
          <Trash2 size={16} /> {removeLabel}
        </button>
      )}
    </div>
  );
}

const POSITIONS: Pos[] = ['tl', 'tc', 'tr', 'ml', 'mc', 'mr', 'bl', 'bc', 'br'];
const POS_NAMES: Record<string, string> = { t: 'top', m: 'middle', b: 'bottom', l: 'left', c: 'centre', r: 'right' };

/** The settings every stamp has. */
function StampFields({ s, upd, count, numbers }: { s: Stamp; upd: (id: string, patch: Partial<Stamp>) => void; count: number; numbers?: boolean }) {
  const set = (patch: Partial<Stamp>) => upd(s.id, patch);
  const insert = (token: string) => set({ text: s.text + (s.text && !s.text.endsWith(' ') ? ' ' : '') + token });
  return (
    <div className="fields">
      {s.kind === 'text' && (
        <>
          {(!numbers || !NUMBER_FORMATS.includes(s.text)) && (
            <label className="field">
              <span>Text</span>
              <input value={s.text} onChange={(e) => set({ text: e.target.value })} spellCheck={false} />
            </label>
          )}
          {s.role !== 'watermark' && (!numbers || !NUMBER_FORMATS.includes(s.text)) && (
            <div className="tokens" role="group" aria-label="Insert">
              <span className="hint">Insert:</span>
              {[
                ['{page}', 'Page number'],
                ['{pages}', 'Page count'],
                ['{file}', 'File name'],
                ['{date}', 'Date'],
              ].map(([t, label]) => (
                <button key={t} className="chip" onClick={() => insert(t)}>
                  {label}
                </button>
              ))}
            </div>
          )}
          {s.text.includes('{date}') && (
            <div className="row">
              <input type="date" value={s.date} onChange={(e) => e.target.value && set({ date: e.target.value })} aria-label="Date" />
              <select value={s.dateFormat} onChange={(e) => set({ dateFormat: e.target.value })} aria-label="Date format">
                {DATE_FORMATS.map((f) => (
                  <option key={f.id} value={f.id}>
                    {formatDate(s.date, f.id)}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="row">
            <FontSelect value={s.font} onChange={(font) => set({ font })} />
            <span className="with-unit">
              <input type="number" min={4} max={300} value={s.size} onChange={(e) => set({ size: Math.max(4, Math.min(300, Number(e.target.value) || 4)) })} aria-label="Size" />
              pt
            </span>
            <button className={`btn icon${s.bold ? ' pressed' : ''}`} aria-pressed={s.bold} aria-label="Bold" title="Bold" onClick={() => set({ bold: !s.bold })}>
              <Bold size={18} />
            </button>
            <button
              className={`btn icon${s.italic && fontDef(s.font).italic ? ' pressed' : ''}`}
              aria-pressed={!!s.italic}
              aria-label="Italic"
              title="Italic"
              disabled={!fontDef(s.font).italic}
              onClick={() => set({ italic: !s.italic })}
            >
              <Italic size={18} />
            </button>
          </div>
          <Swatches colors={COLORS} value={s.color} onPick={(color) => set({ color })} label="Colour" />
        </>
      )}
      {s.kind === 'image' && (
        <label className="field">
          <span>Size</span>
          <input type="range" min={5} max={100} value={Math.round(s.imageWidth * 100)} onChange={(e) => set({ imageWidth: Number(e.target.value) / 100 })} />
          <output>{Math.round(s.imageWidth * 100)}%</output>
        </label>
      )}
      <div className="row top">
        <div className="pos-grid" role="group" aria-label="Position">
          {POSITIONS.map((p) => (
            <button key={p} className={s.pos === p ? 'on' : ''} aria-pressed={s.pos === p} aria-label={p === 'mc' ? 'Centre' : `${POS_NAMES[p[0]]} ${POS_NAMES[p[1]]}`} title={p === 'mc' ? 'Centre' : `${POS_NAMES[p[0]]} ${POS_NAMES[p[1]]}`} onClick={() => set({ pos: p })}>
              <i />
            </button>
          ))}
        </div>
        <div className="sliders">
          <label className="field">
            <span>Opacity</span>
            <input type="range" min={5} max={100} value={Math.round(s.opacity * 100)} onChange={(e) => set({ opacity: Number(e.target.value) / 100 })} aria-label="Opacity" />
            <output>{Math.round(s.opacity * 100)}%</output>
          </label>
          {s.role === 'watermark' && (
            <label className="field">
              <span>Angle</span>
              <input type="range" min={-90} max={90} step={5} value={s.angle} onChange={(e) => set({ angle: Number(e.target.value) })} aria-label="Angle" />
              <output>{s.angle}°</output>
            </label>
          )}
          {s.pos !== 'mc' && (
            <label className="field">
              <span>From edge</span>
              <span className="with-unit">
                <input type="number" min={0} max={200} value={Math.round(s.margin / MM)} onChange={(e) => set({ margin: Math.max(0, Number(e.target.value) || 0) * MM })} aria-label="Distance from the edge" />
                mm
              </span>
            </label>
          )}
        </div>
      </div>
      <label className="field">
        <span>Pages</span>
        <input value={s.pages} placeholder={`All ${count} pages`} onChange={(e) => set({ pages: e.target.value })} spellCheck={false} />
      </label>
      <label className="check-row">
        <input type="checkbox" checked={s.pages.trim() === '2-'} onChange={(e) => set({ pages: e.target.checked ? '2-' : '' })} />
        Skip the first page
      </label>
      {(numbers || s.text.includes('{page}')) && (
        <label className="field">
          <span>First number</span>
          <input type="number" value={s.start} onChange={(e) => set({ start: Math.round(Number(e.target.value) || 1) })} />
        </label>
      )}
    </div>
  );
}

type Pt = { x: number; y: number };
type CropGesture = { mode: 'new' | 'move' | 'nw' | 'ne' | 'sw' | 'se'; start: Pt; orig: Rect | null };

/** Drawing and adjusting the crop box on an uncropped page. */
function CropLayer({ page, scale: s, base, onCrop }: { page: PageItem; scale: number; base: { w: number; h: number }; onCrop: (r: Rect) => void }) {
  const el = useRef<HTMLDivElement>(null);
  const g = useRef<CropGesture | null>(null);
  const [draft, setDraft] = useState<Rect | null>(null);
  const crop = page.layout?.crop;

  const toBase = (e: { clientX: number; clientY: number }): Pt => {
    const r = el.current!.getBoundingClientRect();
    const v = turn(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2), -page.rot);
    return { x: Math.min(base.w, Math.max(0, v.x / s + base.w / 2)), y: Math.min(base.h, Math.max(0, v.y / s + base.h / 2)) };
  };

  const down = (e: React.PointerEvent, mode: CropGesture['mode']) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    el.current!.setPointerCapture(e.pointerId);
    g.current = { mode, start: toBase(e), orig: crop ?? null };
  };

  const move = (e: React.PointerEvent) => {
    const x = g.current;
    if (!x) return;
    const p = toBase(e);
    const o = x.orig;
    if (x.mode === 'new' || !o) setDraft(normRect(x.start.x, x.start.y, p.x, p.y));
    else if (x.mode === 'move') {
      const dx = Math.max(-o.x, Math.min(base.w - o.x - o.w, p.x - x.start.x));
      const dy = Math.max(-o.y, Math.min(base.h - o.y - o.h, p.y - x.start.y));
      setDraft({ ...o, x: o.x + dx, y: o.y + dy });
    } else {
      const left = x.mode.includes('w');
      const top = x.mode.includes('n');
      setDraft(normRect(left ? p.x : o.x, top ? p.y : o.y, left ? o.x + o.w : p.x, top ? o.y + o.h : p.y));
    }
  };

  const up = () => {
    g.current = null;
    if (draft && draft.w >= 10 && draft.h >= 10) onCrop(draft);
    setDraft(null);
  };

  const r = draft ?? crop;
  return (
    <div ref={el} className="crop-layer" onPointerDown={(e) => down(e, 'new')} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      {r && (
        <div className="crop-rect" style={{ left: r.x * s, top: r.y * s, width: r.w * s, height: r.h * s }} onPointerDown={(e) => down(e, 'move')}>
          {(['nw', 'ne', 'sw', 'se'] as const).map((k) => (
            <span key={k} className={`crop-h h-${k}`} onPointerDown={(e) => down(e, k)} />
          ))}
        </div>
      )}
    </div>
  );
}
