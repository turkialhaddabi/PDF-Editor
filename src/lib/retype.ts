// "Edit text": turns a line of text already in the PDF into an editable text
// item that looks the same, sitting on a patch that hides the original.

import type { TextAnnot } from './annots';
import { matchFont } from './fonts';
import { baselineOf, loadFont } from './fontFaces';
import { measureText, placeContent, turn } from './geometry';
import { newId, type PageItem } from './model';
import { sampleColors, type TextRun } from './sources';

export async function textFromRun(p: PageItem, run: TextRun): Promise<TextAnnot> {
  const f = matchFont(run.fontName, run);
  await loadFont(f.font, f);
  const { bg, fg } = await sampleColors(p, run.box);
  const size = Math.round(run.size * 10) / 10;
  const pad = Math.max(0.5, size * 0.06);
  const blank: TextAnnot = {
    id: newId('a'),
    kind: 'text',
    x: 0,
    y: 0,
    w: 0,
    h: 0,
    angle: run.angle,
    text: run.str,
    size,
    color: fg,
    font: f.font,
    bold: f.bold,
    italic: f.italic,
    cover: { x: run.box.x - pad, y: run.box.y - pad, w: run.box.w + pad * 2, h: run.box.h + pad * 2, color: bg },
  };
  // Put the new first baseline exactly on the old one.
  const up = turn(0, -baselineOf(f.font, f) * size, run.angle);
  const m = measureText(run.str, size, f.font, f.bold, f.italic);
  return placeContent(blank, { x: run.x + up.x, y: run.y + up.y }, m.w, m.h);
}
