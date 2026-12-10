import { describe, expect, it } from 'vitest';
import { formatRanges, parseRangeGroups, parseRanges } from './ranges';

describe('parseRanges', () => {
  it('reads single pages and ranges', () => {
    expect(parseRanges('3-7, 12', 20)).toEqual({ ok: true, pages: [2, 3, 4, 5, 6, 11] });
  });
  it('supports open ranges, reversed ranges and "to"', () => {
    expect(parseRanges('8-', 10)).toEqual({ ok: true, pages: [7, 8, 9] });
    expect(parseRanges('-2', 10)).toEqual({ ok: true, pages: [0, 1] });
    expect(parseRanges('4-2', 10)).toEqual({ ok: true, pages: [1, 2, 3] });
    expect(parseRanges('1 to 3', 10)).toEqual({ ok: true, pages: [0, 1, 2] });
  });
  it('removes duplicates', () => {
    expect(parseRanges('1-3, 2, 3', 5)).toEqual({ ok: true, pages: [0, 1, 2] });
  });
  it('rejects pages that do not exist and bad text', () => {
    expect(parseRanges('0', 5).ok).toBe(false);
    expect(parseRanges('6', 5).ok).toBe(false);
    expect(parseRanges('abc', 5).ok).toBe(false);
    expect(parseRanges('  ', 5).ok).toBe(false);
  });
});

describe('parseRangeGroups', () => {
  it('keeps each part as its own group, in the given order', () => {
    expect(parseRangeGroups('4-5, 1-2', 5)).toEqual({ ok: true, groups: [[3, 4], [0, 1]] });
  });
});

describe('formatRanges', () => {
  it('compacts runs', () => {
    expect(formatRanges([0, 1, 2, 5, 7, 8])).toBe('1-3, 6, 8-9');
    expect(formatRanges([])).toBe('');
  });
});
