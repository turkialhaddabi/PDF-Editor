import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Minus, Plus, Maximize2 } from 'lucide-react';
import type { PageItem } from '../lib/model';
import { PageFace } from './PageFace';
import { Thumb } from './Thumb';

const ZOOMS = [0.5, 0.67, 0.8, 1, 1.25, 1.5, 2, 3];

type Props = {
  pages: PageItem[];
  /** Extra controls shown in the bar above the pages (the editing tools). */
  toolbar?: ReactNode;
  /** Floats over the top of the pages, e.g. a tool's options. */
  overlay?: ReactNode;
  /** Draws one page; defaults to a plain read-only page. */
  renderPage?: (page: PageItem, index: number, width: number) => ReactNode;
  className?: string;
  /** Told which page fills most of the view. */
  onCurrent?: (index: number) => void;
};

/** Pages scrolling in the middle, thumbnails on the side, zoom on top. */
export function Viewer({ pages, toolbar, overlay, renderPage, className = '', onCurrent }: Props) {
  const scroller = useRef<HTMLDivElement>(null);
  const [fitWidth, setFitWidth] = useState(800);
  const [zoom, setZoom] = useState(1);
  const [current, setCurrent] = useState(0);
  const width = Math.round(Math.min(fitWidth, 1000) * zoom);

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
  }, [pages.length]);

  useEffect(() => onCurrent?.(current), [current]);

  const goTo = (i: number) => {
    const target = scroller.current?.querySelector<HTMLElement>(`.vpage[data-i="${i}"]`);
    target?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  };

  const step = (dir: 1 | -1) => {
    const i = ZOOMS.findIndex((z) => z >= zoom);
    setZoom(ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, (i === -1 ? ZOOMS.length - 1 : i) + dir))]);
  };

  return (
    <div className={`viewer ${className}`}>
      <aside className="side" aria-label="Page thumbnails">
        <ol>
          {pages.map((p, i) => (
            <li key={p.id}>
              <button className={i === current ? 'on' : ''} onClick={() => goTo(i)} aria-label={`Go to page ${i + 1}`}>
                <Thumb page={p} width={124} />
                <span>{i + 1}</span>
              </button>
            </li>
          ))}
        </ol>
      </aside>
      <div className="stage">
        <div className={`stagebar${toolbar ? ' with-tools' : ''}`}>
          {toolbar}
          <div className="zoomctl">
            <span className="count">
              <span className="wide-only">Page </span>
              {Math.min(current + 1, pages.length)} of {pages.length}
            </span>
            <button className="btn icon ghost" aria-label="Zoom out" onClick={() => step(-1)} disabled={zoom <= ZOOMS[0]}>
              <Minus size={18} />
            </button>
            <span className="zoom">{Math.round(zoom * 100)}%</span>
            <button className="btn icon ghost" aria-label="Zoom in" onClick={() => step(1)} disabled={zoom >= ZOOMS.at(-1)!}>
              <Plus size={18} />
            </button>
            <button className="btn icon ghost fit-btn" aria-label="Fit to width" title="Fit to width" onClick={() => setZoom(1)}>
              <Maximize2 size={18} />
            </button>
          </div>
        </div>
        <div className="stage-body">
          {overlay}
          <div className="scroller" ref={scroller}>
            {pages.map((p, i) => (
              <div className="vpage" data-i={i} key={p.id}>
                {renderPage ? renderPage(p, i, width) : <PageFace page={p} width={width} mode="canvas" label={`Page ${i + 1}`} />}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
