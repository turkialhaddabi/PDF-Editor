import { describe, expect, it } from 'vitest';
import { markRects, placeContent, resizeContent, turn, uprightAngle } from './geometry';
import type { TextAnnot } from './annots';

describe('markRects', () => {
  const words = [
    { x: 10, y: 100, w: 200, h: 12 },
    { x: 10, y: 120, w: 180, h: 12 },
    { x: 10, y: 140, w: 220, h: 12 },
  ];
  it('snaps to the covered lines and trims to the dragged width', () => {
    expect(markRects({ x: 50, y: 104, w: 100, h: 20 }, words)).toEqual([
      { x: 50, y: 100, w: 100, h: 12 },
      { x: 50, y: 120, w: 100, h: 12 },
    ]);
  });
  it('keeps the dragged box where there is no text', () => {
    const r = { x: 300, y: 300, w: 40, h: 20 };
    expect(markRects(r, words)).toEqual([r]);
  });
});

describe('rotation helpers', () => {
  it('turns vectors clockwise like CSS', () => {
    expect(turn(1, 0, 90)).toEqual({ x: -0, y: 1 });
    expect(turn(1, 0, -90)).toEqual({ x: 0, y: -1 });
  });
  it('picks the angle that reads upright', () => {
    expect([0, 90, 180, 270].map(uprightAngle)).toEqual([0, 270, 180, 90]);
  });
});

describe('resizeContent', () => {
  const t: TextAnnot = { id: 'a', kind: 'text', x: 0, y: 0, w: 0, h: 0, angle: 270, text: 'x', size: 10, color: '#000', font: 'sans', bold: false };
  it('keeps the on-screen top-left corner fixed while text grows, even when turned', () => {
    const placed = placeContent(t, { x: 50, y: 80 }, 40, 12);
    // Turned 270°: the box is 12 wide and 40 tall, and the content's top-left is its bottom-left.
    expect(placed).toMatchObject({ x: 50, y: 40, w: 12, h: 40 });
    const grown = resizeContent(placed, 90, 24);
    expect(grown).toMatchObject({ x: 50, y: -10, w: 24, h: 90 });
  });
});
