// The fonts text can be written in.
//
// The first three are the fonts every PDF reader has built in, so they add
// nothing to the file. The rest are free fonts shipped with the app (Latin
// letters) and embedded in the PDF, only the letters used, when you save.

import { StandardFonts } from 'pdf-lib';

export type FontGroup = 'basic' | 'lookalike' | 'more';

export type FontDef = {
  id: string;
  label: string;
  group: FontGroup;
  /** CSS font-family list for the screen. */
  css: string;
  /** Built-in PDF fonts: regular, bold, italic, bold italic. */
  std?: [StandardFonts, StandardFonts, StandardFonts, StandardFonts];
  /** Folder name in @fontsource, for fonts shipped with the app. */
  pkg?: string;
  /** Whether the font has italic letters. */
  italic: boolean;
};

const shipped = (id: string, label: string, group: FontGroup, fallback: string, italic = true): FontDef => ({
  id,
  label,
  group,
  css: `"${label.replace(/ \(.*/, '')}", ${fallback}`,
  pkg: id,
  italic,
});

export const FONTS: FontDef[] = [
  {
    id: 'sans',
    label: 'Sans (Arial, Helvetica)',
    group: 'basic',
    css: 'Helvetica, Arial, "Liberation Sans", Arimo, sans-serif',
    std: [StandardFonts.Helvetica, StandardFonts.HelveticaBold, StandardFonts.HelveticaOblique, StandardFonts.HelveticaBoldOblique],
    italic: true,
  },
  {
    id: 'serif',
    label: 'Serif (Times)',
    group: 'basic',
    css: '"Times New Roman", Times, "Liberation Serif", Tinos, serif',
    std: [StandardFonts.TimesRoman, StandardFonts.TimesRomanBold, StandardFonts.TimesRomanItalic, StandardFonts.TimesRomanBoldItalic],
    italic: true,
  },
  {
    id: 'mono',
    label: 'Mono (Courier)',
    group: 'basic',
    css: '"Courier New", Courier, "Liberation Mono", Cousine, monospace',
    std: [StandardFonts.Courier, StandardFonts.CourierBold, StandardFonts.CourierOblique, StandardFonts.CourierBoldOblique],
    italic: true,
  },
  shipped('carlito', 'Carlito (like Calibri)', 'lookalike', 'Calibri, sans-serif'),
  shipped('caladea', 'Caladea (like Cambria)', 'lookalike', 'Cambria, serif'),
  shipped('gelasio', 'Gelasio (like Georgia)', 'lookalike', 'Georgia, serif'),
  shipped('roboto', 'Roboto', 'more', 'sans-serif'),
  shipped('open-sans', 'Open Sans', 'more', 'sans-serif'),
  shipped('lato', 'Lato', 'more', 'sans-serif'),
  shipped('montserrat', 'Montserrat', 'more', 'sans-serif'),
  shipped('merriweather', 'Merriweather', 'more', 'serif'),
  shipped('lora', 'Lora', 'more', 'serif'),
  shipped('playfair-display', 'Playfair Display', 'more', 'serif'),
  shipped('caveat', 'Caveat (handwriting)', 'more', 'cursive', false),
];

export const GROUP_LABELS: Record<FontGroup, string> = {
  basic: 'Built into every PDF reader',
  lookalike: 'Look like Office fonts',
  more: 'More fonts',
};

export const fontDef = (id: string): FontDef => FONTS.find((f) => f.id === id) ?? FONTS[0];

/** Short name for buttons and lists. */
export const fontName = (id: string) => fontDef(id).label.replace(/ \(.*/, '');

// URLs of the shipped font files (Latin letters, regular and bold, upright and italic).
const FILES = import.meta.glob('/node_modules/@fontsource/*/files/*-latin-{400,700}-{normal,italic}.woff', {
  query: '?url',
  import: 'default',
  eager: true,
}) as Record<string, string>;

export type Variant = { bold: boolean; italic?: boolean };

/** Whether this font can be written in italics (falls back to upright otherwise). */
export const italicOf = (id: string, italic?: boolean) => !!italic && fontDef(id).italic;

/** URL of a shipped font's file, or undefined for the built-in PDF fonts. */
export function fontUrl(id: string, v: Variant): string | undefined {
  const d = fontDef(id);
  if (!d.pkg) return undefined;
  const file = `/node_modules/@fontsource/${d.pkg}/files/${d.pkg}-latin-${v.bold ? 700 : 400}-${italicOf(id, v.italic) ? 'italic' : 'normal'}.woff`;
  return FILES[file];
}

export const stdFont = (id: string, v: Variant) => {
  const d = fontDef(id);
  return d.std?.[(v.bold ? 1 : 0) + (italicOf(id, v.italic) ? 2 : 0)];
};

/**
 * Picks the closest font we have for a font name found in a PDF, such as
 * "ABCDEF+Calibri-BoldItalic" or "TimesNewRomanPSMT".
 */
export function matchFont(pdfName: string, hints: { serif?: boolean; mono?: boolean; bold?: boolean; italic?: boolean } = {}) {
  const raw = pdfName.replace(/^[A-Z]{6}\+/, '');
  const n = raw.toLowerCase().replace(/[\s_-]/g, '');
  const rules: [RegExp, string][] = [
    [/calibri|carlito/, 'carlito'],
    [/cambria|caladea/, 'caladea'],
    [/georgia|gelasio/, 'gelasio'],
    [/roboto/, 'roboto'],
    [/opensans|segoe|verdana|tahoma/, 'open-sans'],
    [/lato/, 'lato'],
    [/montserrat|gotham/, 'montserrat'],
    [/merriweather/, 'merriweather'],
    [/lora/, 'lora'],
    [/playfair/, 'playfair-display'],
    [/caveat/, 'caveat'],
    [/courier|consolas|menlo|monaco|cousine|mono/, 'mono'],
    [/times|tinos|liberationserif|nimbusrom|garamond|palatino|bookantiqua|minion/, 'serif'],
    [/arial|helvetica|arimo|liberationsans|nimbussans/, 'sans'],
  ];
  const font = rules.find(([re]) => re.test(n))?.[1] ?? (hints.mono ? 'mono' : hints.serif ? 'serif' : 'sans');
  const bold = /bold|black|heavy|semibold|demi|[,-]bi?$/.test(raw.toLowerCase()) || !!hints.bold;
  const italic = /italic|oblique|[,-]b?i$/.test(raw.toLowerCase()) || !!hints.italic;
  return { font, bold, italic };
}

/** Family name the browser knows a shipped font by. */
export const familyOf = (id: string) => fontDef(id).label.replace(/ \(.*/, '');

/** CSS `font` shorthand, as used by canvas. */
export const cssFont = (id: string, v: Variant, px: number) =>
  `${italicOf(id, v.italic) ? 'italic ' : ''}${v.bold ? 'bold ' : ''}${px}px ${fontDef(id).css}`;
