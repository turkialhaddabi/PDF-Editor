import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { zipSync } from 'fflate';
import { Check, Copy, Crop, Download, FileText, Images, Info, X } from 'lucide-react';
import type { PageItem, SourceMeta } from '../lib/model';
import { parseRanges } from '../lib/ranges';
import { captureArea, joinPages, pagesToImages, pdfText, type ImageFormat } from '../lib/exporters';
import { describeSize, fileInfo, type FileInfo } from '../lib/fileInfo';
import type { DocMeta } from '../lib/exportPdf';
import { frameOf } from '../lib/layout';
import { baseSize, getSource } from '../lib/sources';
import { saveFile } from '../lib/download';
import { normRect } from '../lib/geometry';
import type { Rect } from '../lib/annots';
import { Viewer } from './Viewer';
import { PageFace } from './PageFace';

type Panel = 'images' | 'text' | 'capture' | 'info';

type Props = {
  pages: PageItem[];
  sources: Record<string, SourceMeta>;
  /** The document as it will be downloaded (edits, stamps and redactions applied). */
  build: () => Promise<Uint8Array>;
  meta: DocMeta;
  setMeta: (m: DocMeta) => void;
  notify: (msg: string, error?: boolean) => void;
  /** File name without ".pdf". */
  fileName: string;
};

const TOOLS: { id: Panel; label: string; icon: ReactNode; tip: string }[] = [
  { id: 'images', label: 'Images', icon: <Images size={18} />, tip: 'Save pages as PNG or JPG pictures' },
  { id: 'text', label: 'Text', icon: <FileText size={18} />, tip: 'Copy or save all the text' },
  { id: 'capture', label: 'Capture', icon: <Crop size={18} />, tip: 'Take a sharp picture of part of a page' },
  { id: 'info', label: 'File info', icon: <Info size={18} />, tip: 'Pages, sizes, fonts and properties' },
];

const DPIS = [
  { dpi: 72, label: 'Small (72 dpi, for screens)' },
  { dpi: 150, label: 'Medium (150 dpi)' },
  { dpi: 300, label: 'Sharp (300 dpi, for print)' },
];

const kb = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`);

export function ExportView({ pages, sources, build, meta, setMeta, notify, fileName }: Props) {
  const [panel, setPanel] = useState<Panel | null>(null);
  const [current, setCurrent] = useState(0);
  const panelEl = useRef<HTMLDivElement>(null);
  const buttons = useRef<Partial<Record<Panel, HTMLButtonElement | null>>>({});
  const [panelLeft, setPanelLeft] = useState(8);

  // Images
  const [format, setFormat] = useState<ImageFormat>('png');
  const [dpi, setDpi] = useState(150);
  const [range, setRange] = useState('');
  const [progress, setProgress] = useState<string | null>(null);

  // Text
  const [text, setText] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // Capture
  const [capDpi, setCapDpi] = useState(300);
  const [shot, setShot] = useState<{ url: string; blob: Blob; width: number; height: number; page: number } | null>(null);
  const [capturing, setCapturing] = useState(false);

  useLayoutEffect(() => {
    if (!panel) return;
    const btn = buttons.current[panel];
    const el = panelEl.current;
    if (!btn || !el) return;
    const area = el.parentElement!;
    const want = btn.getBoundingClientRect().left - area.getBoundingClientRect().left;
    setPanelLeft(Math.round(Math.max(8, Math.min(want, area.clientWidth - el.offsetWidth - 8))));
  });

  // The text is read from the finished document whenever the Text panel opens.
  useEffect(() => {
    if (panel !== 'text') return;
    let live = true;
    setText(null);
    build()
      .then(pdfText)
      .then((t) => live && setText(joinPages(t)))
      .catch(() => live && setText(''));
    return () => {
      live = false;
    };
  }, [panel, build]);

  useEffect(
    () => () => {
      if (shot) URL.revokeObjectURL(shot.url);
    },
    [shot],
  );

  async function saveImages() {
    const chosen = range.trim() ? parseRanges(range, pages.length) : { ok: true as const, pages: pages.map((_, i) => i) };
    if (!chosen.ok) {
      notify(chosen.error, true);
      return;
    }
    if (!chosen.pages.length) return;
    setProgress('Preparing…');
    try {
      const bytes = await build();
      const ext = format === 'png' ? 'png' : 'jpg';
      const files: Record<string, Uint8Array> = {};
      let done = 0;
      let single: Blob | null = null;
      await pagesToImages(bytes, chosen.pages, dpi, format, async (i, blob) => {
        setProgress(`Page ${++done} of ${chosen.pages.length}…`);
        if (chosen.pages.length === 1) single = blob;
        else files[`${fileName} page ${String(i + 1).padStart(String(pages.length).length, '0')}.${ext}`] = new Uint8Array(await blob.arrayBuffer());
      });
      if (single) saveFile(single, `${fileName} page ${chosen.pages[0] + 1}.${ext}`);
      else saveFile(zipSync(files, { level: 0 }), `${fileName} (${ext.toUpperCase()}).zip`, 'application/zip');
      notify(chosen.pages.length === 1 ? 'Saved the page as a picture' : `Saved ${chosen.pages.length} pictures in a .zip file`);
    } catch (e) {
      console.error(e);
      notify("The pictures couldn't be made. Please try again.", true);
    } finally {
      setProgress(null);
    }
  }

  async function capture(pageIndex: number, f: Rect) {
    setCapturing(true);
    try {
      const r = await captureArea(await build(), pageIndex, f, capDpi);
      setShot({ ...r, url: URL.createObjectURL(r.blob), page: pageIndex });
    } catch (e) {
      console.error(e);
      notify("That area couldn't be captured. Please try again.", true);
    } finally {
      setCapturing(false);
    }
  }

  async function copyShot() {
    if (!shot) return;
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': shot.blob })]);
      notify('Copied. Paste it into a document, chat or email.');
    } catch {
      notify("Your browser didn't allow copying the picture. Use Download instead.", true);
    }
  }

  let body: ReactNode = null;
  if (panel === 'images') {
    body = (
      <>
        <PanelHead title="Pages as pictures" />
        <div className="seg mini-seg" role="group" aria-label="Format">
          <button className={format === 'png' ? 'on' : ''} aria-pressed={format === 'png'} onClick={() => setFormat('png')}>
            PNG
          </button>
          <button className={format === 'jpg' ? 'on' : ''} aria-pressed={format === 'jpg'} onClick={() => setFormat('jpg')}>
            JPG
          </button>
        </div>
        <p className="hint">{format === 'png' ? 'PNG keeps text and lines perfectly crisp.' : 'JPG makes smaller files; best for photos and scans.'}</p>
        <label className="field">
          <span>Quality</span>
          <select value={dpi} onChange={(e) => setDpi(Number(e.target.value))}>
            {DPIS.map((d) => (
              <option key={d.dpi} value={d.dpi}>
                {d.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Pages</span>
          <input value={range} onChange={(e) => setRange(e.target.value)} placeholder={`All ${pages.length} pages, or e.g. 1-3, 5`} spellCheck={false} />
        </label>
        <div className="row">
          <button className="btn" onClick={() => setRange(String(current + 1))}>
            Just page {current + 1}
          </button>
          {range && (
            <button className="btn ghost" onClick={() => setRange('')}>
              All pages
            </button>
          )}
        </div>
        <button className="btn primary" disabled={!!progress} onClick={saveImages}>
          <Download size={18} /> {progress ?? 'Download pictures'}
        </button>
        <p className="hint">Several pages download together as a .zip file.</p>
      </>
    );
  } else if (panel === 'text') {
    const empty = text !== null && !text.replace(/--- Page \d+ ---/g, '').trim();
    body = (
      <>
        <PanelHead title="Text" />
        {text === null ? (
          <p className="hint">Reading the text…</p>
        ) : empty ? (
          <p className="hint">No text found. Scanned pages are pictures of text, so there is nothing to copy; reading text from pictures (OCR) isn't available yet.</p>
        ) : (
          <>
            <textarea className="text-out" readOnly value={text} aria-label="All the text" />
            <div className="row">
              <button
                className="btn primary"
                onClick={async () => {
                  await navigator.clipboard.writeText(text);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                }}
              >
                {copied ? <Check size={16} /> : <Copy size={16} />} {copied ? 'Copied' : 'Copy all'}
              </button>
              <button className="btn" onClick={() => saveFile(new Blob([text], { type: 'text/plain;charset=utf-8' }), `${fileName}.txt`)}>
                <Download size={16} /> Save as .txt
              </button>
            </div>
            <p className="hint">Includes text you added; redacted text is left out.</p>
          </>
        )}
      </>
    );
  } else if (panel === 'capture') {
    body = (
      <>
        <PanelHead title="Capture an area" />
        <p className="hint">Drag a box on any page. You get a sharp picture of just that part, to copy or download.</p>
        <label className="field">
          <span>Sharpness</span>
          <select value={capDpi} onChange={(e) => setCapDpi(Number(e.target.value))}>
            <option value={150}>Normal (150 dpi)</option>
            <option value={300}>Sharp (300 dpi)</option>
            <option value={600}>Extra sharp (600 dpi)</option>
          </select>
        </label>
        {capturing && <p className="hint">Capturing…</p>}
        {shot && !capturing && (
          <>
            <div className="shot">
              <img src={shot.url} alt={`Captured area of page ${shot.page + 1}`} />
            </div>
            <p className="hint">
              {shot.width} × {shot.height} pixels · {kb(shot.blob.size)}
            </p>
            <div className="row">
              <button className="btn primary" onClick={copyShot}>
                <Copy size={16} /> Copy
              </button>
              <button className="btn" onClick={() => saveFile(shot.blob, `${fileName} page ${shot.page + 1} capture.png`)}>
                <Download size={16} /> Download PNG
              </button>
            </div>
          </>
        )}
      </>
    );
  } else if (panel === 'info') {
    body = <InfoPanel pages={pages} sources={sources} meta={meta} setMeta={setMeta} />;
  }

  const capturingMode = panel === 'capture';

  return (
    <Viewer
      className={`exporting${capturingMode ? ' capturing' : ''}`}
      pages={pages}
      onCurrent={setCurrent}
      toolbar={
        <div className="tools" role="toolbar" aria-label="Export tools">
          {TOOLS.map((t) => (
            <button
              key={t.id}
              ref={(el) => {
                buttons.current[t.id] = el;
              }}
              className={`tool${panel === t.id ? ' on' : ''}`}
              aria-pressed={panel === t.id}
              title={t.tip}
              onClick={() => setPanel((p) => (p === t.id ? null : t.id))}
            >
              {t.icon}
              <span>{t.label}</span>
            </button>
          ))}
        </div>
      }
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
        capturingMode ? (
          <div className="capture-wrap">
            <PageFace page={p} width={width} mode="canvas" label={`Page ${i + 1}`} />
            <CaptureLayer onArea={(f) => capture(i, f)} />
          </div>
        ) : (
          <PageFace page={p} width={width} mode="canvas" label={`Page ${i + 1}`} />
        )
      }
    />
  );
}

function PanelHead({ title }: { title: string }) {
  return (
    <div className="panel-head">
      <h2>{title}</h2>
    </div>
  );
}

/** Dragging a box over a page; reports it as fractions of the page. */
function CaptureLayer({ onArea }: { onArea: (f: Rect) => void }) {
  const el = useRef<HTMLDivElement>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const [box, setBox] = useState<Rect | null>(null);
  const at = (e: React.PointerEvent) => {
    const r = el.current!.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
  };
  return (
    <div
      ref={el}
      className="capture-layer"
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        el.current!.setPointerCapture(e.pointerId);
        start.current = at(e);
        setBox(null);
      }}
      onPointerMove={(e) => {
        if (!start.current) return;
        const p = at(e);
        setBox(normRect(start.current.x, start.current.y, p.x, p.y));
      }}
      onPointerUp={() => {
        start.current = null;
        const r = el.current!.getBoundingClientRect();
        if (box && box.w * r.width > 6 && box.h * r.height > 6) onArea(box);
        setBox(null);
      }}
    >
      {box && <div className="capture-box" style={{ left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.w * 100}%`, height: `${box.h * 100}%` }} />}
    </div>
  );
}

/** What the document and its files are made of, and its editable properties. */
function InfoPanel({ pages, sources, meta, setMeta }: { pages: PageItem[]; sources: Record<string, SourceMeta>; meta: DocMeta; setMeta: (m: DocMeta) => void }) {
  const [sizes, setSizes] = useState<[string, number][] | null>(null);
  const [infos, setInfos] = useState<Record<string, FileInfo | 'error'>>({});

  useEffect(() => {
    let live = true;
    (async () => {
      const count = new Map<string, number>();
      for (const p of pages) {
        const f = frameOf(await baseSize(p), p.layout);
        const [w, h] = p.rot % 180 ? [f.H, f.W] : [f.W, f.H];
        const d = describeSize(w, h);
        count.set(d, (count.get(d) ?? 0) + 1);
      }
      if (live) setSizes([...count.entries()].sort((a, b) => b[1] - a[1]));
    })();
    return () => {
      live = false;
    };
  }, [pages]);

  useEffect(() => {
    let live = true;
    for (const id of Object.keys(sources)) {
      if (infos[id]) continue;
      fileInfo(getSource(id).bytes).then(
        (i) => live && setInfos((s) => ({ ...s, [id]: i })),
        () => live && setInfos((s) => ({ ...s, [id]: 'error' })),
      );
    }
    return () => {
      live = false;
    };
  }, [sources]);

  const used = new Set(pages.map((p) => p.src));
  const first = Object.values(infos).find((i): i is FileInfo => i !== 'error');
  const field = (k: keyof DocMeta, label: string, ph?: string) => (
    <label className="field">
      <span>{label}</span>
      <input value={meta[k] ?? ''} placeholder={ph} onChange={(e) => setMeta({ ...meta, [k]: e.target.value })} />
    </label>
  );
  const date = (d?: Date) => (d ? d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—');

  return (
    <>
      <PanelHead title="File info" />
      <section className="info-sec">
        <h3>This document</h3>
        <dl className="facts">
          <dt>Pages</dt>
          <dd>{pages.length}</dd>
          <dt>Page size</dt>
          <dd>
            {sizes === null
              ? '…'
              : sizes.map(([d, n]) => (
                  <div key={d}>
                    {d}
                    {sizes.length > 1 ? ` · ${n} page${n === 1 ? '' : 's'}` : ''}
                  </div>
                ))}
          </dd>
        </dl>
      </section>
      <section className="info-sec">
        <h3>Properties</h3>
        <p className="hint">Saved into the file when you download. Shown by PDF readers and search engines.</p>
        {field('title', 'Title', first?.title || 'Uses the file name')}
        {field('author', 'Author', first?.author)}
        {field('subject', 'Subject', first?.subject)}
        {field('keywords', 'Keywords', first?.keywords || 'Separated by commas')}
      </section>
      {Object.values(sources)
        .filter((s) => used.has(s.id))
        .map((s) => {
          const i = infos[s.id];
          return (
            <section className="info-sec" key={s.id}>
              <h3>{s.name}</h3>
              {!i ? (
                <p className="hint">Reading…</p>
              ) : i === 'error' ? (
                <p className="hint">This file's details couldn't be read.</p>
              ) : (
                <dl className="facts">
                  <dt>File size</dt>
                  <dd>{kb(getSource(s.id).bytes.length)}</dd>
                  <dt>Pages</dt>
                  <dd>{i.pages}</dd>
                  <dt>PDF version</dt>
                  <dd>{i.version}</dd>
                  {i.title && (
                    <>
                      <dt>Title</dt>
                      <dd>{i.title}</dd>
                    </>
                  )}
                  {i.author && (
                    <>
                      <dt>Author</dt>
                      <dd>{i.author}</dd>
                    </>
                  )}
                  <dt>Made with</dt>
                  <dd>{[i.creator, i.producer].filter(Boolean).join(' · ') || '—'}</dd>
                  <dt>Created</dt>
                  <dd>{date(i.created)}</dd>
                  <dt>Changed</dt>
                  <dd>{date(i.modified)}</dd>
                  <dt>Pictures</dt>
                  <dd>{i.images}</dd>
                  <dt>Form fields</dt>
                  <dd>{i.formFields || 'None'}</dd>
                  <dt>Bookmarks</dt>
                  <dd>{i.bookmarks ? 'Yes' : 'None'}</dd>
                  {i.attachments > 0 && (
                    <>
                      <dt>Attachments</dt>
                      <dd>{i.attachments}</dd>
                    </>
                  )}
                  {i.encrypted && (
                    <>
                      <dt>Protection</dt>
                      <dd>Encrypted</dd>
                    </>
                  )}
                  <dt>Fonts</dt>
                  <dd>
                    {i.fonts.length === 0
                      ? 'None (no text, or scanned)'
                      : i.fonts.map((f) => (
                          <div key={f.name} className="font-row">
                            <span>{f.name}</span>
                            <small>{f.embedded ? 'included in the file' : 'not included: the reader supplies it'}</small>
                          </div>
                        ))}
                  </dd>
                </dl>
              )}
            </section>
          );
        })}
    </>
  );
}
