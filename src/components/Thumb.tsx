import { useEffect, useRef, useState } from 'react';
import type { PageItem } from '../lib/model';
import { thumbnail } from '../lib/sources';

/** A page thumbnail that renders only once it scrolls near the screen. */
export function Thumb({ page, width = 220 }: { page: PageItem; width?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [url, setUrl] = useState('');
  const [visible, setVisible] = useState(false);
  const landscape = page.rot % 180 !== 0;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => e.isIntersecting && setVisible(true), { rootMargin: '400px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) return;
    let live = true;
    thumbnail(page, width)
      .then((u) => live && setUrl(u))
      .catch(() => live && setUrl(''));
    return () => {
      live = false;
    };
    // Re-render only when what the page shows changes.
  }, [visible, page.src, page.index, page.rot, page.size?.w, page.size?.h, width]);

  return (
    <div ref={ref} className={`thumb${url ? '' : ' loading'}${landscape ? ' wide' : ''}`}>
      {url && <img src={url} alt="" draggable={false} />}
    </div>
  );
}
