// Comparing two versions of a document: which words changed, and which
// pixels differ between two renderings of a page.

export type DiffPart = { kind: 'same' | 'add' | 'del'; text: string };

const MAX_CELLS = 4_000_000;

/**
 * Word-by-word differences from a to b (longest common subsequence).
 * Whitespace is kept with the word before it.
 */
export function wordDiff(a: string, b: string): DiffPart[] {
  const A = a.match(/\S+\s*/g) ?? [];
  const B = b.match(/\S+\s*/g) ?? [];
  // Trim the common start and end first: most pages change only a little.
  let s = 0;
  while (s < A.length && s < B.length && A[s].trim() === B[s].trim()) s++;
  let e = 0;
  while (e < A.length - s && e < B.length - s && A[A.length - 1 - e].trim() === B[B.length - 1 - e].trim()) e++;
  const a2 = A.slice(s, A.length - e);
  const b2 = B.slice(s, B.length - e);
  const out: DiffPart[] = [];
  const push = (kind: DiffPart['kind'], text: string) => {
    if (!text) return;
    const last = out[out.length - 1];
    if (last && last.kind === kind) last.text += text;
    else out.push({ kind, text });
  };
  push('same', A.slice(0, s).join(''));
  if ((a2.length + 1) * (b2.length + 1) > MAX_CELLS) {
    // Too long to line up word by word: show it as replaced.
    push('del', a2.join(''));
    push('add', b2.join(''));
  } else {
    const n = a2.length;
    const m = b2.length;
    const L = new Uint32Array((n + 1) * (m + 1));
    for (let i = n - 1; i >= 0; i--)
      for (let j = m - 1; j >= 0; j--)
        L[i * (m + 1) + j] = a2[i].trim() === b2[j].trim() ? L[(i + 1) * (m + 1) + j + 1] + 1 : Math.max(L[(i + 1) * (m + 1) + j], L[i * (m + 1) + j + 1]);
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (a2[i].trim() === b2[j].trim()) {
        push('same', b2[j]);
        i++;
        j++;
      } else if (L[(i + 1) * (m + 1) + j] >= L[i * (m + 1) + j + 1]) push('del', a2[i++]);
      else push('add', b2[j++]);
    }
    while (i < n) push('del', a2[i++]);
    while (j < m) push('add', b2[j++]);
  }
  push('same', A.slice(A.length - e).join(''));
  return out;
}

export const hasChanges = (parts: DiffPart[]) => parts.some((p) => p.kind !== 'same' && p.text.trim());

/**
 * Marks the pixels that differ between two same-sized pictures (RGBA).
 * Returns a mask (red where different, clear elsewhere) and the share of
 * pixels that changed. Tiny differences from anti-aliasing are ignored.
 */
export function pixelDiff(a: Uint8ClampedArray, b: Uint8ClampedArray, threshold = 48): { mask: Uint8ClampedArray<ArrayBuffer>; changed: number } {
  const mask = new Uint8ClampedArray(a.length);
  let changed = 0;
  const n = a.length / 4;
  for (let p = 0; p < n; p++) {
    const i = p * 4;
    const d = Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
    if (d > threshold) {
      mask[i] = 230;
      mask[i + 1] = 30;
      mask[i + 2] = 40;
      mask[i + 3] = 200;
      changed++;
    }
  }
  return { mask, changed: changed / n };
}
