import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeftRight, FilePlus, X } from 'lucide-react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { SourceMeta } from '../lib/model';
import { getSource, openBytes } from '../lib/sources';
import { pdfText } from '../lib/exporters';
import { hasChanges, pixelDiff, wordDiff, type DiffPart } from '../lib/compare';
import { formatRanges } from '../lib/ranges';

type Mode = 'side' | 'overlay' | 'blink' | 'text';

type Props = {
  sources: Record<string, SourceMeta>;
  /** The document with all changes, as it would be downloaded. */
  build: () => Promise<Uint8Array>;
  notify: (msg: string, error?: boolean) => void;
  onClose: () => void;
};

type Opened = { doc: PDFDocumentProxy; text: string[] };
type Extra = { id: string; name: string; bytes: Uint8Array };

const MODES: { id: Mode; label: string; tip: string }[] = [
  { id: 'side', label: 'Side by side', tip: 'The two versions next to each other' },
  { id: 'overlay', label: 'Overlay', tip: 'One on top of the other, changes in red' },
  { id: 'blink', label: 'Blink', tip: 'Flips between the two so changes jump out' },
  { id: 'text', label: 'Text', tip: 'Words added and removed' },
];

/** Two versions of a document, compared page by page. */
export function CompareView({ sources, build, notify, onClose }: Props) {
  const srcList = Object.values(sources);
  const [extras, setExtras] = useState<Extra[]>([]);
  // By default: two opened files against each other, or the original file against your changes.
  const [a, setA] = useState(srcList[0] ? `src:${srcList[0].id}` : 'doc');
  const [b, setB] = useState(srcList.length > 1 ? `src:${srcList[1].id}` : 'doc');
  const [mode, setMode] = useState<Mode>('side');
  const [opacity, setOpacity] = useState(50);
  const [highlight, setHighlight] = useState(true);
  const [blinkMs, setBlinkMs] = useState(700);
  const [showB, setShowB] = useState(false);
  const [A, setDocA] = useState<Opened | null>(null);
  const [B, setDocB] = useState<Opened | null>(null);
  const [width, setWidth] = useState(800);
  const scroller = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const choices = [
    { id: 'doc', label: 'Your document, with your changes' },
    ...srcList.map((s) => ({ id: `src:${s.id}`, label: `${s.name} (as opened)` })),
    ...extras.map((e) => ({ id: e.id, label: e.name })),
  ];
  const labelOf = (id: string) => choices.find((c) => c.id === id)?.label ?? '';

  const bytesOf = async (id: string) => {
    if (id === 'doc') return build();
    if (id.startsWith('src:')) return getSource(id.slice(4)).bytes;
    return extras.find((e) => e.id === id)!.bytes;
  };

  // Opens a version with pdf.js, and reads its text for the summary.
  function useOpened(id: string, set: (o: Opened | null) => void) {
    useEffect(() => {
      let live = true;
      let destroy: (() => void) | null = null;
      set(null);
      (async () => {
        const bytes = await bytesOf(id);
        const [opened, text] = await Promise.all([openBytes(bytes), pdfText(bytes)]);
        if (!live) return opened.destroy();
        destroy = opened.destroy;
        set({ doc: opened.doc, text });
      })().catch((e) => {
        console.error(e);
        if (live) notify("That version couldn't be opened for comparing.", true);
      });
      return () => {
        live = false;
        destroy?.();
      };
    }, [id, id === 'doc' ? build : null]);
  }
  useOpened(a, setDocA);
  useOpened(b, setDocB);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(Math.max(240, Math.min(1000, el.clientWidth - 48))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (mode !== 'blink') return;
    const t = setInterval(() => setShowB((v) => !v), blinkMs);
    return () => clearInterval(t);
  }, [mode, blinkMs]);

  const count = Math.max(A?.doc.numPages ?? 0, B?.doc.numPages ?? 0);
  const diffs = useMemo(() => {
    if (!A || !B) return null;
    return Array.from({ length: count }, (_, i) => wordDiff(A.text[i] ?? '', B.text[i] ?? ''));
  }, [A, B, count]);
  const changedPages = diffs ? diffs.flatMap((d, i) => (hasChanges(d) || !A!.text[i] !== !B!.text[i] ? [i] : [])) : [];

  const pick = (label: string, value: string, set: (v: string) => void) => (
    <label className="cmp-pick">
      <span>{label}</span>
      <select value={value} onChange={(e) => set(e.target.value)}>
        {choices.map((c) => (
          <option key={c.id} value={c.id}>
            {c.label}
          </option>
        ))}
      </select>
    </label>
  );

  const pageW = mode === 'side' ? Math.floor((width - 16) / 2) : width;

  return (
    <div className="compare">
      <div className="cmp-bar">
        <div className="cmp-files">
          {pick('Before', a, setA)}
          <button
            className="btn icon ghost"
            aria-label="Swap before and after"
            title="Swap"
            onClick={() => {
              setA(b);
              setB(a);
            }}
          >
            <ArrowLeftRight size={18} />
          </button>
          {pick('After', b, setB)}
          <button className="btn" onClick={() => fileInput.current?.click()}>
            <FilePlus size={16} /> <span className="wide-only">Another PDF…</span>
          </button>
          <input
            ref={fileInput}
            type="file"
            accept="application/pdf,.pdf"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              const extra = { id: `file:${Date.now()}`, name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) };
              setExtras((x) => [...x, extra]);
              setB(extra.id);
            }}
          />
          <button className="btn ghost" onClick={onClose}>
            <X size={16} /> Done
          </button>
        </div>
        <div className="cmp-modes">
          <div className="seg mini-seg" role="group" aria-label="How to compare">
            {MODES.map((m) => (
              <button key={m.id} className={mode === m.id ? 'on' : ''} aria-pressed={mode === m.id} title={m.tip} onClick={() => setMode(m.id)}>
                {m.label}
              </button>
            ))}
          </div>
          {mode === 'overlay' && (
            <>
              <label className="field slim">
                <span>After on top</span>
                <input type="range" min={0} max={100} value={opacity} onChange={(e) => setOpacity(Number(e.target.value))} aria-label="How much of the after version shows" />
                <output>{opacity}%</output>
              </label>
              <label className="check-row">
                <input type="checkbox" checked={highlight} onChange={(e) => setHighlight(e.target.checked)} />
                Show changes in red
              </label>
            </>
          )}
          {mode === 'blink' && (
            <>
              <select value={blinkMs} onChange={(e) => setBlinkMs(Number(e.target.value))} aria-label="Blink speed">
                <option value={400}>Fast</option>
                <option value={700}>Medium</option>
                <option value={1200}>Slow</option>
              </select>
              <span className={`blink-tag${showB ? ' b' : ''}`}>{showB ? 'After' : 'Before'}</span>
            </>
          )}
          <span className="cmp-summary">
            {!A || !B
              ? 'Opening…'
              : changedPages.length
                ? `Text differs on page${changedPages.length === 1 ? '' : 's'} ${formatRanges(changedPages)}`
                : 'The text is the same'}
            {A && B && A.doc.numPages !== B.doc.numPages ? ` · ${A.doc.numPages} pages before, ${B.doc.numPages} after` : ''}
          </span>
        </div>
      </div>
      <div className="cmp-scroller" ref={scroller}>
        {A && B && a === b && <p className="hint cmp-same">Both sides are the same version. Pick a different one for After.</p>}
        {A &&
          B &&
          Array.from({ length: count }, (_, i) =>
            mode === 'text' ? (
              <TextPage key={i} index={i} parts={diffs![i]} />
            ) : (
              <PagePair
                key={`${i}:${a}:${b}`}
                index={i}
                A={i < A.doc.numPages ? A.doc : null}
                B={i < B.doc.numPages ? B.doc : null}
                mode={mode}
                width={pageW}
                opacity={opacity / 100}
                highlight={highlight}
                showB={showB}
                textChanged={changedPages.includes(i)}
                labels={[labelOf(a), labelOf(b)]}
              />
            ),
          )}
      </div>
    </div>
  );
}

function TextPage({ index, parts }: { index: number; parts: DiffPart[] }) {
  const changed = hasChanges(parts);
  return (
    <section className={`cmp-text${changed ? '' : ' same'}`}>
      <h3>
        Page {index + 1} {changed ? <span className="badge diff">Changed</span> : <span className="badge">No text changes</span>}
      </h3>
      {changed && (
        <p>
          {parts.map((p, k) =>
            p.kind === 'same' ? (
              <span key={k}>{p.text.length > 400 ? `${p.text.slice(0, 180)} … ${p.text.slice(-180)}` : p.text}</span>
            ) : p.kind === 'add' ? (
              <ins key={k}>{p.text}</ins>
            ) : (
              <del key={k}>{p.text}</del>
            ),
          )}
        </p>
      )}
    </section>
  );
}

/** Draws page i of a document to a canvas `cssWidth` wide. */
async function renderPage(doc: PDFDocumentProxy, i: number, cssWidth: number) {
  const page = await doc.getPage(i + 1);
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const base = page.getViewport({ scale: 1 });
  const vp = page.getViewport({ scale: (cssWidth * dpr) / base.width });
  const c = document.createElement('canvas');
  c.width = Math.round(vp.width);
  c.height = Math.round(vp.height);
  await page.render({ canvas: c, viewport: vp, background: '#ffffff' }).promise;
  return c;
}

type PairProps = {
  index: number;
  A: PDFDocumentProxy | null;
  B: PDFDocumentProxy | null;
  mode: Mode;
  width: number;
  opacity: number;
  highlight: boolean;
  showB: boolean;
  textChanged: boolean;
  labels: [string, string];
};

function PagePair({ index, A, B, mode, width, opacity, highlight, showB, textChanged, labels }: PairProps) {
  const box = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const [pics, setPics] = useState<{ a: HTMLCanvasElement | null; b: HTMLCanvasElement | null; mask: HTMLCanvasElement | null; changed: number } | null>(null);

  useEffect(() => {
    const io = new IntersectionObserver(([e]) => setNear(e.isIntersecting), { rootMargin: '800px 0px' });
    io.observe(box.current!);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!near) return;
    let live = true;
    (async () => {
      const [ca, cb] = await Promise.all([A ? renderPage(A, index, width) : null, B ? renderPage(B, index, width) : null]);
      let mask: HTMLCanvasElement | null = null;
      let changed = 1;
      if (ca && cb) {
        // Compare over the larger of the two; whatever only one page covers counts as changed.
        const w = ca.width;
        const h = Math.max(ca.height, cb.height);
        const grab = (c: HTMLCanvasElement) => {
          const t = document.createElement('canvas');
          t.width = w;
          t.height = h;
          const x = t.getContext('2d', { willReadFrequently: true })!;
          x.fillStyle = '#fff';
          x.fillRect(0, 0, w, h);
          x.drawImage(c, 0, 0);
          return x.getImageData(0, 0, w, h).data;
        };
        const d = pixelDiff(grab(ca), grab(cb));
        changed = d.changed;
        mask = document.createElement('canvas');
        mask.width = w;
        mask.height = h;
        mask.getContext('2d')!.putImageData(new ImageData(d.mask, w, h), 0, 0);
      }
      if (live) setPics({ a: ca, b: cb, mask, changed });
    })().catch(() => {});
    return () => {
      live = false;
    };
  }, [near, A, B, index, width]);

  const different = textChanged || (pics ? pics.changed > 0.0002 : false);
  const ready = pics !== null;
  const ratio = pics ? Math.max(pics.a?.height ?? 0, pics.b?.height ?? 0) / (pics.a?.width || pics.b?.width || 1) : 1.414;
  const h = Math.round(width * ratio);

  const missing = (which: string) => <div className="cmp-missing" style={{ width, height: h }}>No page {index + 1} in {which}</div>;

  return (
    <div className="cmp-pair" ref={box}>
      <div className="cmp-pair-head">
        <span>Page {index + 1}</span>
        {ready && (different ? <span className="badge diff">Different</span> : <span className="badge">Same</span>)}
      </div>
      {!ready ? (
        <div className="cmp-wait" style={{ width: mode === 'side' ? width * 2 + 16 : width, height: h }} />
      ) : mode === 'side' ? (
        <div className="cmp-side">
          <figure>
            {pics.a ? <Canvas c={pics.a} width={width} /> : missing('Before')}
            <figcaption>{labels[0]}</figcaption>
          </figure>
          <figure>
            {pics.b ? <Canvas c={pics.b} width={width} /> : missing('After')}
            <figcaption>{labels[1]}</figcaption>
          </figure>
        </div>
      ) : mode === 'overlay' ? (
        <div className="cmp-stack" style={{ width, height: h }}>
          {pics.a && <Canvas c={pics.a} width={width} />}
          {pics.b && <Canvas c={pics.b} width={width} style={{ opacity }} />}
          {highlight && pics.mask && <Canvas c={pics.mask} width={width} />}
        </div>
      ) : (
        <div className="cmp-stack" style={{ width, height: h }}>
          {showB ? pics.b ? <Canvas c={pics.b} width={width} /> : missing('After') : pics.a ? <Canvas c={pics.a} width={width} /> : missing('Before')}
        </div>
      )}
    </div>
  );
}

/** Shows an already drawn canvas. */
function Canvas({ c, width, style }: { c: HTMLCanvasElement; width: number; style?: React.CSSProperties }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current!;
    c.style.width = `${width}px`;
    c.style.height = 'auto';
    c.style.display = 'block';
    el.replaceChildren(c);
  }, [c, width]);
  return <div ref={ref} className="cmp-canvas" style={style} />;
}
