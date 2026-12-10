import { useEffect, useRef, useState } from 'react';
import { Trash2, X } from 'lucide-react';
import '@fontsource/dancing-script/600.css';

const KEY = 'pdf-editor.signatures';
const INKS = ['#111111', '#1d3f9e'];

function loadSaved(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x.startsWith('data:image/png')) : [];
  } catch {
    return [];
  }
}
function storeSaved(list: string[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, 6)));
  } catch {
    // Storage full or blocked: signatures just won't be remembered.
  }
}

/** Crops a canvas to its non-transparent pixels, with a little margin. */
function trimmed(c: HTMLCanvasElement): string | null {
  const ctx = c.getContext('2d')!;
  const { width: w, height: h } = c;
  const d = ctx.getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (d[(y * w + x) * 4 + 3] > 8) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  if (x1 < 0) return null;
  const pad = 6;
  x0 = Math.max(0, x0 - pad);
  y0 = Math.max(0, y0 - pad);
  x1 = Math.min(w - 1, x1 + pad);
  y1 = Math.min(h - 1, y1 + pad);
  const out = document.createElement('canvas');
  out.width = x1 - x0 + 1;
  out.height = y1 - y0 + 1;
  out.getContext('2d')!.drawImage(c, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
  return out.toDataURL('image/png');
}

type Tab = 'draw' | 'type' | 'upload';

/** Draw, type or upload a signature. Returns a transparent PNG as a data URL. */
export function SignatureDialog({ onClose, onUse }: { onClose: () => void; onUse: (png: string) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [saved, setSaved] = useState(loadSaved);
  const [tab, setTab] = useState<Tab>('draw');
  const [ink, setInk] = useState(INKS[0]);
  const [name, setName] = useState('');
  const [upload, setUpload] = useState<string | null>(null);
  const [cleanBg, setCleanBg] = useState(true);
  const [remember, setRemember] = useState(true);
  const [drawn, setDrawn] = useState(false);
  const pad = useRef<HTMLCanvasElement>(null);
  const uploadImg = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  // ---- Drawing pad ----
  useEffect(() => {
    if (tab !== 'draw') return;
    const c = pad.current!;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    c.width = c.clientWidth * dpr;
    c.height = c.clientHeight * dpr;
    setDrawn(false);
  }, [tab]);

  const last = useRef<{ x: number; y: number } | null>(null);
  const padPoint = (e: React.PointerEvent) => {
    const r = pad.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) * pad.current!.width) / r.width, y: ((e.clientY - r.top) * pad.current!.height) / r.height };
  };
  const padDown = (e: React.PointerEvent) => {
    pad.current!.setPointerCapture(e.pointerId);
    last.current = padPoint(e);
    padMove(e);
  };
  const padMove = (e: React.PointerEvent) => {
    if (!last.current) return;
    const p = padPoint(e);
    const ctx = pad.current!.getContext('2d')!;
    ctx.strokeStyle = ink;
    ctx.lineWidth = 2.6 * (pad.current!.width / pad.current!.clientWidth);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(last.current.x, last.current.y);
    ctx.lineTo(p.x + 0.01, p.y);
    ctx.stroke();
    last.current = p;
    setDrawn(true);
  };
  const clearPad = () => {
    const c = pad.current!;
    c.getContext('2d')!.clearRect(0, 0, c.width, c.height);
    setDrawn(false);
  };

  // ---- Producing the PNG ----
  async function make(): Promise<string | null> {
    if (tab === 'draw') return trimmed(pad.current!);
    if (tab === 'type') {
      await document.fonts.load('600 96px "Dancing Script"');
      const c = document.createElement('canvas');
      const ctx = c.getContext('2d')!;
      ctx.font = '600 96px "Dancing Script", cursive';
      c.width = Math.ceil(ctx.measureText(name).width) + 40;
      c.height = 150;
      ctx.font = '600 96px "Dancing Script", cursive';
      ctx.fillStyle = ink;
      ctx.textBaseline = 'middle';
      ctx.fillText(name, 20, 75);
      return trimmed(c);
    }
    const img = uploadImg.current;
    if (!img) return null;
    const c = document.createElement('canvas');
    const scale = Math.min(1, 1200 / img.naturalWidth);
    c.width = Math.round(img.naturalWidth * scale);
    c.height = Math.round(img.naturalHeight * scale);
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0, c.width, c.height);
    if (cleanBg) {
      // Paper-white becomes transparent, with a soft edge so strokes stay smooth.
      const data = ctx.getImageData(0, 0, c.width, c.height);
      const d = data.data;
      for (let i = 0; i < d.length; i += 4) {
        const light = (d[i] + d[i + 1] + d[i + 2]) / 3;
        if (light > 215) d[i + 3] = 0;
        else if (light > 160) d[i + 3] = Math.round((d[i + 3] * (215 - light)) / 55);
      }
      ctx.putImageData(data, 0, 0);
    }
    return trimmed(c);
  }

  async function use(png?: string) {
    const out = png ?? (await make());
    if (!out) return;
    if (!png && remember) {
      const next = [out, ...saved.filter((s) => s !== out)];
      storeSaved(next);
    }
    onUse(out);
    dialog.current?.close();
  }

  const ready = tab === 'draw' ? drawn : tab === 'type' ? name.trim().length > 0 : !!upload;

  return (
    <dialog ref={dialog} className="dialog sig-dialog" onClose={onClose} aria-labelledby="sig-title">
      <div className="dialog-body">
        <header>
          <h2 id="sig-title">Add a signature</h2>
          <button type="button" className="btn icon ghost" aria-label="Close" onClick={() => dialog.current?.close()}>
            <X size={20} />
          </button>
        </header>

        {saved.length > 0 && (
          <section>
            <h3 className="small-title">Saved on this device</h3>
            <div className="saved-sigs">
              {saved.map((s) => (
                <div key={s} className="saved-sig">
                  <button className="sig-pick" onClick={() => use(s)} aria-label="Use this signature">
                    <img src={s} alt="" />
                  </button>
                  <button
                    className="btn icon ghost"
                    aria-label="Forget this signature"
                    onClick={() => {
                      const next = saved.filter((x) => x !== s);
                      setSaved(next);
                      storeSaved(next);
                    }}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}

        <div className="seg" role="tablist" aria-label="How to make the signature">
          {(['draw', 'type', 'upload'] as Tab[]).map((t) => (
            <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>
              {t === 'draw' ? 'Draw' : t === 'type' ? 'Type' : 'Upload'}
            </button>
          ))}
        </div>

        {tab !== 'upload' && (
          <div className="inks" aria-label="Ink colour">
            {INKS.map((c) => (
              <button key={c} className={`swatch${ink === c ? ' on' : ''}`} style={{ background: c }} aria-label={c === INKS[0] ? 'Black ink' : 'Blue ink'} onClick={() => setInk(c)} />
            ))}
          </div>
        )}

        {tab === 'draw' && (
          <div className="pad-wrap">
            <canvas ref={pad} className="pad" onPointerDown={padDown} onPointerMove={padMove} onPointerUp={() => (last.current = null)} onPointerCancel={() => (last.current = null)} aria-label="Signature pad: sign with your mouse, finger or pen" />
            <span className="pad-line" aria-hidden />
            <button className="btn ghost pad-clear" onClick={clearPad} disabled={!drawn}>
              Clear
            </button>
          </div>
        )}
        {tab === 'type' && (
          <div className="type-sig">
            <input id="sig-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Type your name" autoFocus autoComplete="name" />
            <div className="type-preview" style={{ color: ink }}>
              {name || 'Your name'}
            </div>
          </div>
        )}
        {tab === 'upload' && (
          <div className="upload-sig">
            <label className="btn">
              Choose an image
              <input
                type="file"
                accept="image/*"
                hidden
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (!f) return;
                  const url = URL.createObjectURL(f);
                  const img = new Image();
                  img.onload = () => {
                    uploadImg.current = img;
                    setUpload(url);
                  };
                  img.src = url;
                }}
              />
            </label>
            {upload && <img className="upload-preview" src={upload} alt="Uploaded signature" />}
            <label className="check-row">
              <input type="checkbox" checked={cleanBg} onChange={(e) => setCleanBg(e.target.checked)} />
              Remove the white background
            </label>
          </div>
        )}

        <footer>
          <label className="check-row">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
            Remember on this device
          </label>
          <button className="btn primary" disabled={!ready} onClick={() => use()}>
            Place signature
          </button>
        </footer>
      </div>
    </dialog>
  );
}
