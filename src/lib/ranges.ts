// Parses page-range text such as "3-7, 12" or "10-" into page numbers.
// Page numbers in the text are 1-based; the results are 0-based indexes.

export type RangeResult = { ok: true; groups: number[][] } | { ok: false; error: string };

/**
 * Parses comma-separated ranges. Each comma-separated part becomes one group,
 * which is what "split by ranges" needs. Supported parts:
 *   "5"     a single page
 *   "3-7"   pages 3 to 7 (a reversed range like "7-3" also works)
 *   "10-"   page 10 to the last page
 *   "-4"    page 1 to page 4
 */
export function parseRangeGroups(text: string, total: number): RangeResult {
  const parts = text
    .split(/[,;]/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return { ok: false, error: 'Type pages, for example 3-7, 12' };

  const groups: number[][] = [];
  for (const part of parts) {
    const m = /^(\d*)\s*(?:[-–—]|to)\s*(\d*)$/i.exec(part);
    let from: number;
    let to: number;
    if (/^\d+$/.test(part)) {
      from = to = Number(part);
    } else if (m && (m[1] || m[2])) {
      from = m[1] ? Number(m[1]) : 1;
      to = m[2] ? Number(m[2]) : total;
    } else {
      return { ok: false, error: `"${part}" is not a page or range` };
    }
    for (const n of [from, to]) {
      if (n < 1 || n > total) {
        return { ok: false, error: `Page ${n} doesn't exist (the document has ${total} page${total === 1 ? '' : 's'})` };
      }
    }
    const step = from <= to ? 1 : -1;
    const group: number[] = [];
    for (let n = from; n !== to + step; n += step) group.push(n - 1);
    groups.push(group);
  }
  return { ok: true, groups };
}

/** All pages named by the ranges, each once, in ascending order. */
export function parseRanges(text: string, total: number): { ok: true; pages: number[] } | { ok: false; error: string } {
  const r = parseRangeGroups(text, total);
  if (!r.ok) return r;
  return { ok: true, pages: [...new Set(r.groups.flat())].sort((a, b) => a - b) };
}

/** Turns 0-based indexes back into compact text, e.g. [0,1,2,5] -> "1-3, 6". */
export function formatRanges(indexes: number[]): string {
  const sorted = [...new Set(indexes)].sort((a, b) => a - b);
  const out: string[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const start = sorted[i];
    while (i + 1 < sorted.length && sorted[i + 1] === sorted[i] + 1) i++;
    const end = sorted[i];
    out.push(start === end ? `${start + 1}` : `${start + 1}-${end + 1}`);
  }
  return out.join(', ');
}
