import { FONTS, GROUP_LABELS, fontDef, type FontGroup } from '../lib/fonts';

/** Font menu, grouped, each name shown in its own font where the browser allows. */
export function FontSelect({ id, value, onChange }: { id?: string; value: string; onChange: (font: string) => void }) {
  return (
    <select id={id} className="font-select" value={value} style={{ fontFamily: fontDef(value).css }} onChange={(e) => onChange(e.target.value)} aria-label="Font">
      {(Object.keys(GROUP_LABELS) as FontGroup[]).map((g) => (
        <optgroup key={g} label={GROUP_LABELS[g]}>
          {FONTS.filter((f) => f.group === g).map((f) => (
            <option key={f.id} value={f.id} style={{ fontFamily: f.css }}>
              {f.label}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}
