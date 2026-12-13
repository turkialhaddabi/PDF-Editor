import { memo, type CSSProperties, type ReactNode } from 'react';
import { MessageSquareText } from 'lucide-react';
import { LINE_HEIGHT, contentSize, strokePath, type Annot, type Rect } from '../lib/annots';
import { assetInfo } from '../lib/assets';
import { fontDef, italicOf } from '../lib/fonts';

/** Draws annotations (read-only) in the page's base frame at the given scale. */
export const AnnotLayer = memo(function AnnotLayer({ annots, scale, hide }: { annots: Annot[]; scale: number; hide?: Set<string> }) {
  if (!annots.length) return null;
  return (
    <div className="annots">
      {annots.map((a) => (a.kind === 'text' && a.cover ? <Cover key={`c-${a.id}`} c={a.cover} scale={scale} /> : null))}
      {annots.map((a) => (hide?.has(a.id) ? null : <AnnotBox key={a.id} a={a} scale={scale} />))}
    </div>
  );
});

/** The patch hiding text that a text item replaces. */
export function Cover({ c, scale: s }: { c: Rect & { color: string }; scale: number }) {
  return <div className="cover" style={{ left: c.x * s, top: c.y * s, width: c.w * s, height: c.h * s, background: c.color }} />;
}

/** Position of an annotation's box in the base frame. */
export const boxStyle = (a: Annot, s: number): CSSProperties => ({
  left: a.x * s,
  top: a.y * s,
  width: a.w * s,
  height: a.h * s,
});

export function AnnotBox({ a, scale, className = '', children, ...rest }: { a: Annot; scale: number; className?: string; children?: ReactNode } & React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={`annot k-${a.kind} ${className}`} style={boxStyle(a, scale)} {...rest}>
      <Content a={a} scale={scale} />
      {children}
    </div>
  );
}

/** The item itself, upright in its own frame, turned by its angle. */
export function Content({ a, scale: s, editor }: { a: Annot; scale: number; editor?: ReactNode }) {
  const c = contentSize(a);
  const frame: CSSProperties = {
    width: c.w * s,
    height: c.h * s,
    transform: `translate(-50%, -50%) rotate(${a.angle}deg)`,
  };
  let inner: ReactNode = null;
  switch (a.kind) {
    case 'text':
      inner = editor ?? (
        <div className="text-lines" style={textStyle(a, s)}>
          {a.text.split('\n').map((line, i) => (
            <div key={i} dir="auto">
              {line || ' '}
            </div>
          ))}
        </div>
      );
      break;
    case 'ink':
      inner = (
        <svg viewBox={`0 0 ${a.vw} ${a.vh}`} preserveAspectRatio="none" width="100%" height="100%">
          {a.strokes.map((pts, i) => (
            <path key={i} d={strokePath(pts)} fill="none" stroke={a.color} strokeWidth={a.width} strokeLinecap="round" strokeLinejoin="round" />
          ))}
        </svg>
      );
      break;
    case 'highlight':
    case 'underline':
    case 'strike':
      inner = a.rects.map((r, i) => (
        <span key={i} className={`mk m-${a.kind}`} style={{ left: r.x * s, top: r.y * s, width: r.w * s, height: r.h * s, ['--c' as string]: a.color, ['--t' as string]: `${Math.max(1, r.h * 0.07 * s)}px` }} />
      ));
      break;
    case 'whiteout':
    case 'redact':
      inner = <div className="fill" style={{ background: a.color }} />;
      break;
    case 'note':
      inner = (
        <div className="note-icon" style={{ background: a.color }}>
          <MessageSquareText size={Math.max(10, 14 * s)} strokeWidth={2} />
        </div>
      );
      break;
    case 'image': {
      const info = assetInfo(a.asset);
      inner = info ? <img src={info.url} alt="" draggable={false} /> : null;
      break;
    }
  }
  return (
    <div className="content" style={frame}>
      {inner}
    </div>
  );
}

export const textStyle = (a: Extract<Annot, { kind: 'text' }>, s: number): CSSProperties => ({
  fontFamily: fontDef(a.font).css,
  fontSize: a.size * s,
  fontWeight: a.bold ? 700 : 400,
  fontStyle: italicOf(a.font, a.italic) ? 'italic' : 'normal',
  lineHeight: LINE_HEIGHT,
  color: a.color,
});

