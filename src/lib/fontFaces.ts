// Browser side of the fonts: loading them and measuring where their baseline sits.

import { BASELINE, baselineFrom, type TextAnnot } from './annots';
import { FONTS, cssFont, familyOf, fontUrl, type Variant } from './fonts';

let registered = false;

/** Tells the browser about the shipped fonts. Each file is only downloaded once something uses it. */
export function registerFonts() {
  if (registered || typeof FontFace === 'undefined') return;
  registered = true;
  for (const f of FONTS) {
    if (!f.pkg) continue;
    for (const bold of [false, true]) {
      for (const italic of f.italic ? [false, true] : [false]) {
        const url = fontUrl(f.id, { bold, italic });
        if (!url) continue;
        const face = new FontFace(familyOf(f.id), `url(${url}) format("woff")`, { weight: bold ? '700' : '400', style: italic ? 'italic' : 'normal' });
        document.fonts.add(face);
      }
    }
  }
}

/** Waits until a font is ready to draw with (resolves at once for system fonts). */
export async function loadFont(id: string, v: Variant) {
  registerFonts();
  try {
    await document.fonts.load(cssFont(id, v, 16), 'Ag');
  } catch {
    // A font that fails to load falls back to a system font, which is still usable.
  }
}

const baselines = new Map<string, number>();
let ctx: CanvasRenderingContext2D | null = null;

/**
 * Where the first baseline sits below the top of a line, as a fraction of the
 * font size, measured the way the browser lays out the text on screen.
 */
export function baselineOf(id: string, v: Variant): number {
  const font = cssFont(id, v, 100);
  let b = baselines.get(font);
  if (b !== undefined) return b;
  ctx ??= document.createElement('canvas').getContext('2d')!;
  ctx.font = font;
  const m = ctx.measureText('Hg');
  b = m.fontBoundingBoxAscent ? baselineFrom(m.fontBoundingBoxAscent / 100, m.fontBoundingBoxDescent / 100) : BASELINE[id] ?? 0.95;
  // Only remember it once the real font is in, not a stand-in.
  if (document.fonts.check(font)) baselines.set(font, b);
  return b;
}

/** For saving: the baseline of a text item once its font is loaded. */
export async function textBaseline(a: TextAnnot) {
  await loadFont(a.font, a);
  return baselineOf(a.font, a);
}
