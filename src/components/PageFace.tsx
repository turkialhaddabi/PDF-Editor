import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { PageItem } from '../lib/model';
import { frameOf } from '../lib/layout';
import { baseSize, renderInto, thumbnail } from '../lib/sources';
import { AnnotLayer } from './AnnotLayer';
import { StampLayer } from './StampLayer';

/** Base size in points (the page as the file shows it, before the user's rotation and layout). */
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

/** The page's base size and how its layout frames it on its sheet. */
export function useFrame(page: PageItem) {
  const base = useBaseSize(page);
  const frame = useMemo(() => (base ? frameOf(base, page.layout) : null), [base, page.layout]);
  return { base, frame };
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
  /** Leave out watermarks and page numbers. */
  noStamps?: boolean;
  label?: string;
};

/**
 * A page with its annotations and stamps. The page is drawn in its base
 * orientation, cropped and placed on its sheet, and the whole stack is turned
 * with CSS, so annotations always turn with it. Stamps sit on top, upright.
 */
export function PageFace({ page, width, mode, lazy = true, children, hide, noStamps, label }: Props) {
  const { base, frame } = useFrame(page);
  const box = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(!lazy);

  useEffect(() => {
    if (!lazy || !box.current) return;
    const io = new IntersectionObserver(([e]) => setNear(e.isIntersecting), { rootMargin: '600px 0px' });
    io.observe(box.current);
    return () => io.disconnect();
  }, [lazy]);

  const rot = page.rot;
  const sheet = frame ? { w: frame.W, h: frame.H } : null;
  const disp = sheet ? displaySize(sheet, rot) : { w: 1, h: 1.414 };
  const scale = width / disp.w;
  const height = Math.round(disp.h * scale);

  return (
    <div ref={box} className="face" style={{ width, height }} aria-label={label}>
      {base && frame && (
        <div
          className="face-base"
          style={{ width: frame.W * scale, height: frame.H * scale, transform: `translate(-50%, -50%) rotate(${rot}deg)` }}
          data-rot={rot}
        >
          <div className="face-clip" style={{ left: frame.ox * scale, top: frame.oy * scale, width: frame.C.w * frame.s * scale, height: frame.C.h * frame.s * scale }}>
            <div
              className="face-content"
              style={{ left: -frame.C.x * frame.s * scale, top: -frame.C.y * frame.s * scale, width: base.w * frame.s * scale, height: base.h * frame.s * scale }}
            >
              {near && (mode === 'canvas' ? <PageCanvas page={page} width={base.w * frame.s * scale} /> : <PageImage page={page} />)}
              <AnnotLayer annots={page.annots ?? []} scale={frame.s * scale} hide={hide} />
              {children?.(frame.s * scale, base)}
            </div>
          </div>
        </div>
      )}
      {sheet && !noStamps && <StampLayer pageId={page.id} w={disp.w} h={disp.h} scale={scale} />}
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
