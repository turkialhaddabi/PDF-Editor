import { useEffect, useRef, useState } from 'react';
import type { PageItem } from '../lib/model';
import { PageFace, displaySize, useFrame } from './PageFace';

/**
 * A page thumbnail (with its annotations) fitted into a 3:4 box. It renders
 * only once it scrolls near the screen.
 */
export function Thumb({ page, width = 150 }: { page: PageItem; width?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [boxW, setBoxW] = useState(width);
  const { frame } = useFrame(page);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => el.clientWidth && setBoxW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const boxH = (boxW * 4) / 3;
  const d = frame ? displaySize({ w: frame.W, h: frame.H }, page.rot) : null;
  const w = d ? Math.floor(Math.min(boxW, (boxH * d.w) / d.h)) : 0;

  return (
    <div ref={ref} className={`thumb${d ? '' : ' loading'}`}>
      {d && <PageFace page={page} width={w} mode="image" />}
    </div>
  );
}
