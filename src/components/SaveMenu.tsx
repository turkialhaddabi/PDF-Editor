import { useEffect, useRef } from 'react';
import { Download, ShieldCheck } from 'lucide-react';
import { QUALITY, type Quality } from '../lib/secure';

export type SaveSettings = { quality: Quality; flatten: boolean; removeHidden: boolean };

const KEY = 'pdf-editor.save';
export const DEFAULT_SAVE: SaveSettings = { quality: 'original', flatten: false, removeHidden: true };

export function loadSaveSettings(): SaveSettings {
  try {
    return { ...DEFAULT_SAVE, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
  } catch {
    return DEFAULT_SAVE;
  }
}
export const storeSaveSettings = (s: SaveSettings) => localStorage.setItem(KEY, JSON.stringify(s));

type Props = {
  value: SaveSettings;
  onChange: (s: SaveSettings) => void;
  onDownload: () => void;
  onClose: () => void;
  /** How many areas are marked for redaction. */
  redactions: number;
  busy: boolean;
};

/** Options for the saved file, hanging under the Download button. */
export function SaveMenu({ value, onChange, onDownload, onClose, redactions, busy }: Props) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const away = (e: PointerEvent) => {
      if (!el.current?.contains(e.target as Node) && !(e.target as HTMLElement).closest('.save-split')) onClose();
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', esc);
    };
  }, [onClose]);
  const set = (patch: Partial<SaveSettings>) => onChange({ ...value, ...patch });

  return (
    <div className="save-menu" ref={el} role="dialog" aria-label="Download options">
      <h2>Download options</h2>
      <fieldset>
        <legend>File size</legend>
        {(Object.keys(QUALITY) as Quality[]).map((q) => (
          <label key={q} className="radio">
            <input type="radio" name="quality" checked={value.quality === q} onChange={() => set({ quality: q })} />
            <span>
              <b>{QUALITY[q].label}</b>
              <small>{QUALITY[q].hint}</small>
            </span>
          </label>
        ))}
      </fieldset>
      <label className="radio">
        <input type="checkbox" checked={value.flatten} onChange={(e) => set({ flatten: e.target.checked })} />
        <span>
          <b>Flatten</b>
          <small>Fill-in fields and comments become part of the page, so they can't be changed</small>
        </span>
      </label>
      <label className="radio">
        <input type="checkbox" checked={value.removeHidden} onChange={(e) => set({ removeHidden: e.target.checked })} />
        <span>
          <b>Delete covered text</b>
          <small>Text under white-outs and under text you replaced with Edit text is removed, not just hidden</small>
        </span>
      </label>
      {redactions > 0 && (
        <p className="save-note">
          <ShieldCheck size={16} />
          {redactions} redaction{redactions === 1 ? '' : 's'} will be removed for good.
        </p>
      )}
      <button
        className="btn primary"
        disabled={busy}
        onClick={() => {
          onClose();
          onDownload();
        }}
      >
        <Download size={18} /> Download
      </button>
    </div>
  );
}
