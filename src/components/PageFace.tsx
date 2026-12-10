import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { PageItem } from '../lib/model';
import { baseSize, renderInto, thumbnail } from '../lib/sources';
import { AnnotLayer } from './AnnotLayer';

/** Base size in points (the page as the file shows it, before the user's rotation). */
export function useBaseSize(page: PageItem) {
  const [size, setSize] = useState<{ w: number; h: number } | null>(page.size ?? null);
  useEffect(() => {
    let live = true;
    baseSize(page).then((s) => live && setSize(s));
    return () => {
      live = false;
    };
  }, [page.src, page.index, page.size?.w, page.size?.h]);
  return size;
}

export const displaySize = (base: { w: number; h: number }, rot: number) => (rot % 180 ? { w: base.h, h: base.w } : base);

type Props = {
  page: PageItem;
  /** Displayed width in CSS pixels. */
  width: number;
  /** 'image' uses a cached thumbnail; 'canvas' renders sharply at this size. */
  mode: 'image' | 'canvas';
  /** Render only when near the screen. */
  lazy?: boolean;
  /** Extra layer drawn inside the base (unrotated) frame, e.g. editing tools. */
  children?: (scale: number, base: { w: number; h: number }) => ReactNode;
  /** Hide these annotations (they are being edited in `children`). */
  hide?: Set<string>;
  label?: string;
};

/**
 * A page with its annotations. The page is drawn in its base orientation and
 * the whole stack is turned with CSS, so annotations always turn with it.
 */
export function PageFace({ page, width, mode, lazy = true, children, hide, label }: Props) {
  const base = useBaseSize(page);
  const box = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(!lazy);

  useEffect(() => {
    if (!lazy || !box.current) return;
    const io = new IntersectionObserver(([e]) => setNear(e.isIntersecting), { rootMargin: '600px 0px' });
    io.observe(box.current);
    return () => io.disconnect();
  }, [lazy]);

  const rot = page.rot;
  const disp = base ? displaySize(base, rot) : { w: 1, h: 1.414 };
  const scale = width / disp.w;
  const height = Math.round(disp.h * scale);
  const bw = base ? base.w * scale : width;
  const bh = base ? base.h * scale : height;

  return (
    <div ref={box} className="face" style={{ width, height }} aria-label={label}>
      {base && (
        <div
          className="face-base"
          style={{ width: bw, height: bh, transform: `translate(-50%, -50%) rotate(${rot}deg)` }}
          data-rot={rot}
        >
          {near && (mode === 'canvas' ? <PageCanvas page={page} width={bw} /> : <PageImage page={page} />)}
          <AnnotLayer annots={page.annots ?? []} scale={scale} hide={hide} />
          {children?.(scale, base)}
        </div>
      )}
    </div>
  );
}

function PageCanvas({ page, width }: { page: PageItem; width: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!canvas.current) return;
    const signal = { cancelled: false };
    // A short wait so zooming doesn't start one render per step.
    const t = setTimeout(() => renderInto(canvas.current!, page, width, signal).catch(() => {}), 60);
    return () => {
      signal.cancelled = true;
      clearTimeout(t);
    };
  }, [page.src, page.index, page.size?.w, page.size?.h, width]);
  return <canvas ref={canvas} className="face-page" />;
}

function PageImage({ page }: { page: PageItem }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    let live = true;
    thumbnail(page, 240).then((u) => live && setUrl(u), () => {});
    return () => {
      live = false;
    };
  }, [page.src, page.index, page.size?.w, page.size?.h]);
  return url ? <img className="face-page" src={url} alt="" draggable={false} /> : <div className="face-page blank-wait" />;
}
