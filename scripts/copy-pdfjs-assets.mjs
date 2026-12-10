// Copies the font, character-map and decoder files pdf.js needs at runtime
// into public/pdfjs, so they are served next to the app (no CDN, works offline).
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const root = dirname(require.resolve('pdfjs-dist/package.json'));
const out = join(process.cwd(), 'public', 'pdfjs');

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const dir of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
  cpSync(join(root, dir), join(out, dir), { recursive: true });
}
console.log('pdf.js assets copied to public/pdfjs');
