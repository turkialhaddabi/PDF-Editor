import { describe, expect, it } from 'vitest';
import { hasChanges, pixelDiff, wordDiff } from './compare';

describe('wordDiff', () => {
  it('finds changed words', () => {
    const d = wordDiff('The total is $1,250 by June.', 'The total is $2,480 by July.');
    expect(d).toEqual([
      { kind: 'same', text: 'The total is ' },
      { kind: 'del', text: '$1,250 ' },
      { kind: 'add', text: '$2,480 ' },
      { kind: 'same', text: 'by ' },
      { kind: 'del', text: 'June.' },
      { kind: 'add', text: 'July.' },
    ]);
    expect(hasChanges(d)).toBe(true);
  });

  it('sees no change in identical text, whatever the spacing', () => {
    expect(hasChanges(wordDiff('a  b\nc', 'a b c'))).toBe(false);
  });

  it('handles added and removed text at the ends', () => {
    expect(wordDiff('', 'new words')).toEqual([{ kind: 'add', text: 'new words' }]);
    expect(wordDiff('old words', '')).toEqual([{ kind: 'del', text: 'old words' }]);
  });
});

describe('pixelDiff', () => {
  it('marks only clearly different pixels', () => {
    const a = new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255, 100, 100, 100, 255]);
    const b = new Uint8ClampedArray([250, 250, 250, 255, 255, 255, 255, 255, 100, 100, 100, 255]);
    const { mask, changed } = pixelDiff(a, b);
    expect(changed).toBeCloseTo(1 / 3);
    expect(mask[3]).toBe(0);
    expect(mask[7]).toBe(200);
  });
});
