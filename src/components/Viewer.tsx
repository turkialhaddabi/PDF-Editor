import { useEffect, useRef, useState } from 'react';
import { Minus, Plus, Maximize2 } from 'lucide-react';
import type { PageItem } from '../lib/model';
import { pageSize, renderInto } from '../lib/sources';
import { Thumb } from './Thumb';

const ZOOMS = [0.5, 0.67, 0.8, 1, 1.25, 1.5, 2, 3];

/** Reads the document: thumbnails on the side, pages scrolling in the middle. */
export function Viewer({ pages }: { pages: PageItem[] }) {
  const scroller = useRef<HTMLDivElement>(null);
  const [fitWidth, setFitWidth] = useState(800);
  const [zoom, setZoom] = useState(1);
  const [current, setCurrent] = useState(0);
  const width = Math.round(Math.min(fitWidth, 1100) * zoom);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setFitWidth(Math.max(200, el.clientWidth - 48)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Tracks which page fills most of the view, for the page counter and sidebar.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const ratios = new Map<number, number>();
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) ratios.set(Number((e.target as HTMLElement).dataset.i), e.intersectionRatio);
        let best = 0;
        let bestRatio = -1;
        for (const [i, r] of ratios) if (r > bestRatio) [best, bestRatio] = [i, r];
        setCurrent(best);
      },
      { root: el, threshold: [0, 0.25, 0.5, 0.75, 1] },
    );
    el.querySelectorAll('.vpage').forEach((p) => io.observe(p));
    return () => io.disconnect();
  }, [pages]);

  const goTo = (i: number) => {
    const target = scroller.current?.querySelector<HTMLElement>(`.vpage[data-i="${i}"]`);
    target?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  };

  const step = (dir: 1 | -1) => {
    const i = ZOOMS.findIndex((z) => z >= zoom);
    setZoom(ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, (i === -1 ? ZOOMS.length - 1 : i) + dir))]);
  };

  return (
    <div className="viewer">
      <aside className="side" aria-label="Page thumbnails">
        <ol>
          {pages.map((p, i) => (
            <li key={p.id}>
              <button className={i === current ? 'on' : ''} onClick={() => goTo(i)} aria-label={`Go to page ${i + 1}`}>
                <Thumb page={p} width={140} />
                <span>{i + 1}</span>
              </button>
            </li>
          ))}
        </ol>
      </aside>
      <div className="stage">
        <div className="zoombar">
          <span className="count">
            Page {Math.min(current + 1, pages.length)} of {pages.length}
          </span>
          <button className="btn icon ghost" aria-label="Zoom out" onClick={() => step(-1)} disabled={zoom <= ZOOMS[0]}>
            <Minus size={18} />
          </button>
          <span className="zoom">{Math.round(zoom * 100)}%</span>
          <button className="btn icon ghost" aria-label="Zoom in" onClick={() => step(1)} disabled={zoom >= ZOOMS.at(-1)!}>
            <Plus size={18} />
          </button>
          <button className="btn icon ghost" aria-label="Fit to width" title="Fit to width" onClick={() => setZoom(1)}>
            <Maximize2 size={18} />
          </button>
        </div>
        <div className="scroller" ref={scroller}>
          {pages.map((p, i) => (
            <ViewerPage key={p.id} page={p} i={i} width={width} />
          ))}
        </div>
      </div>
    </div>
  );
}

function ViewerPage({ page, i, width }: { page: PageItem; i: number; width: number }) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ratio, setRatio] = useState(1.414);
  const [near, setNear] = useState(false);

  useEffect(() => {
    let live = true;
    pageSize(page).then((s) => live && setRatio(s.h / s.w));
    return () => {
      live = false;
    };
  }, [page]);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setNear(e.isIntersecting), { rootMargin: '800px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!near || !canvas.current) return;
    const signal = { cancelled: false };
    // Waits a moment so dragging the zoom doesn't start a render per step.
    const t = setTimeout(() => renderInto(canvas.current!, page, width, signal).catch(() => {}), 60);
    return () => {
      signal.cancelled = true;
      clearTimeout(t);
    };
  }, [near, page, width]);

  return (
    <div className="vpage" data-i={i} ref={box} style={{ width, height: Math.round(width * ratio) }}>
      <canvas ref={canvas} aria-label={`Page ${i + 1}`} />
    </div>
  );
}
