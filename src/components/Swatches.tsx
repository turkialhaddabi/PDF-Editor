export function Swatches({ colors, value, onPick, label }: { colors: string[]; value: string; onPick: (c: string) => void; label: string }) {
  const custom = !colors.includes(value.toLowerCase());
  return (
    <div className="swatches" role="group" aria-label={label}>
      {colors.map((c) => (
        <button
          key={c}
          className={`swatch${value.toLowerCase() === c ? ' on' : ''}`}
          style={{ background: c }}
          aria-label={c}
          aria-pressed={value.toLowerCase() === c}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onPick(c)}
        />
      ))}
      <label className={`swatch custom${custom ? ' on' : ''}`} title="Other colour" style={custom ? { background: value } : undefined}>
        <span className="sr-only">Other colour</span>
        <input type="color" value={value} onChange={(e) => onPick(e.target.value)} />
      </label>
    </div>
  );
}

