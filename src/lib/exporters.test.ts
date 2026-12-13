import { describe, expect, it } from 'vitest';
import { readingOrder } from './exporters';

// A plain page 600 points tall: pdf.js maps y up to y down.
const view = [1, 0, 0, -1, 0, 600];
const item = (str: string, x: number, y: number, width: number) => ({ str, transform: [12, 0, 0, 12, x, y], width, height: 12 });

describe('readingOrder', () => {
  it('puts text added later where it sits on the page', () => {
    const text = readingOrder({ items: [
      item('Title', 50, 550, 40),
      item('Thanks.', 50, 510, 50),
      item('Dear Ms. Jones,', 50, 530, 90), // stored last, sits in the middle
    ] }, view);
    expect(text).toBe('Title\nDear Ms. Jones,\nThanks.');
  });

  it('joins pieces of one line left to right, with spaces at gaps', () => {
    const text = readingOrder({ items: [item('world', 90, 500, 30), item('Hello', 50, 500, 30), item('!', 120, 500, 4)] }, view);
    expect(text).toBe('Hello world!');
  });

  it('keeps a blank line between far-apart blocks', () => {
    expect(readingOrder({ items: [item('Top', 50, 550, 20), item('Bottom', 50, 100, 40)] }, view)).toBe('Top\n\nBottom');
  });
});
