import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { fontDef, italicOf } from '../lib/fonts';
import { loadFont } from '../lib/fontFaces';
import { measureText } from '../lib/geometry';
import { assetInfo } from '../lib/assets';
import { LINE_HEIGHT } from '../lib/annots';
import { boxSize, fillText, stampCenter, stampPlan, type Stamp, type StampInfo } from '../lib/stamps';
import type { PageItem } from '../lib/model';

type StampCtx = { stamps: Stamp[]; plans: (StampInfo | null)[][]; order: Map<string, number> };
const Ctx = createContext<StampCtx>({ stamps: [], plans: [], order: new Map() });

/** Makes the document's stamps visible to every page drawn inside it. */
export function StampProvider({ stamps, pages, file, children }: { stamps: Stamp[]; pages: PageItem[]; file: string; children: ReactNode }) {
  const value = useMemo(
    () => ({
      stamps,
      plans: stamps.map((s) => stampPlan(s, pages.length, file)),
      order: new Map(pages.map((p, i) => [p.id, i])),
    }),
    [stamps, pages, file],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** Re-renders when a web font finishes loading, so text is measured in the right font. */
function useFontsReady() {
  const [, bump] = useState(0);
  useEffect(() => {
    const f = () => bump((n) => n + 1);
    document.fonts.addEventListener('loadingdone', f);
    return () => document.fonts.removeEventListener('loadingdone', f);
  }, []);
}

/** The stamps on one page, drawn over it as shown (size in points, scale in px per point). */
export function StampLayer({ pageId, w, h, scale }: { pageId: string; w: number; h: number; scale: number }) {
  const { stamps, plans, order } = useContext(Ctx);
  useFontsReady();
  useEffect(() => {
    for (const s of stamps) if (s.kind === 'text') loadFont(s.font, s);
  }, [stamps]);
  const i = order.get(pageId);
  if (i === undefined || !stamps.length) return null;
  return (
    <div className="stamps" aria-hidden>
      {stamps.map((s, k) => {
        const info = plans[k][i];
        if (!info) return null;
        let bw: number;
        let bh: number;
        let inner: ReactNode;
        if (s.kind === 'image') {
          const img = s.asset ? assetInfo(s.asset) : undefined;
          if (!img) return null;
          ({ w: bw, h: bh } = boxSize(s, 0, img.height / img.width, w));
          inner = <img src={img.url} alt="" draggable={false} style={{ width: bw * scale, height: bh * scale }} />;
        } else {
          const text = fillText(s, info);
          if (!text.trim()) return null;
          const tw = measureText(text, s.size, s.font, s.bold, s.italic).w - s.size * 0.15;
          ({ w: bw, h: bh } = boxSize(s, tw));
          inner = (
            <span
              style={{
                fontFamily: fontDef(s.font).css,
                fontWeight: s.bold ? 700 : 400,
                fontStyle: italicOf(s.font, s.italic) ? 'italic' : 'normal',
                fontSize: s.size * scale,
                lineHeight: LINE_HEIGHT,
                color: s.color,
              }}
            >
              {text}
            </span>
          );
        }
        const c = stampCenter(s, w, h, bw, bh);
        return (
          <div key={s.id} className="stamp" style={{ left: c.x * scale, top: c.y * scale, opacity: s.opacity, transform: `translate(-50%, -50%) rotate(${-s.angle}deg)` }}>
            {inner}
          </div>
        );
      })}
    </div>
  );
}
