# PDF Editor

A free PDF editor that runs entirely in your browser. No account, no fees, no uploads: your files never leave your device.

## What it does today

- **Merge**: open several PDFs at once, or add more at any time. Pages are tagged by file.
- **Pictures to PDF**: open JPG, PNG and other pictures along with PDFs; each becomes an A4 page.
- **Organize pages**: drag to reorder, rotate, duplicate, delete, move to start or end, add blank pages.
- **Pick pages by range**: type `3-7, 12` (or `10-` for 10 to the end) to select or remove pages.
- **Split**: every N pages, by ranges, after selected pages, or one file per page (saved as a .zip).
- **Save selected pages** as a new PDF.
- **Edit** what's on the pages:
  - **Text**: click and type, any size and colour, bold and italic, in 14 fonts: the three built into every PDF reader, look-alikes of Calibri, Cambria and Georgia (Carlito, Caladea, Gelasio), and Roboto, Open Sans, Lato, Montserrat, Merriweather, Lora, Playfair Display and Caveat. Arabic and other scripts work too.
  - **Edit text**: click a line of the PDF's own text to retype it. The app reads its font, size and colour, hides the old line under a patch in the background colour, and puts the new text exactly on the same baseline. The font is the closest free match, so it's usually indistinguishable but not always identical. When you download, the old text is deleted from the file, not just covered (you can turn this off in the download options).
  - **Draw** freehand with a pen of any colour and thickness, and erase strokes with the eraser.
  - **Highlight, underline, strike out**: drag across text; marks snap to the lines.
  - **White-out**: cover something up, then type a correction on top. The text underneath is deleted when you download.
  - **Redact**: drag boxes over anything that must go, or find a word or number and mark every place it appears. When you download, the text, the covered part of pictures, and drawings underneath are removed from the file for good, not just hidden.
  - **Comments**: pinned notes that show up as real comments in other PDF readers.
  - **Images**: add a picture or logo, move and resize it.
  - **Signatures**: draw, type or upload one (the white background can be removed). Saved signatures stay on your device for next time.
  - Everything stays movable, resizable and deletable until you download.
- **Layout**:
  - **Watermark**: text or an image (such as a logo), any size, colour, angle and opacity, on all pages or a range.
  - **Page numbers**: `1`, `Page 1`, `Page 1 of 12`, `1 / 12` or your own wording, in any of nine positions; skip the first page or start from any number.
  - **Text stamps**: the file name, the date (in several formats) or any text, with page numbers mixed in if you like.
  - **Crop**: drag a box on a page, adjust it, copy it to every page, or trim white edges automatically. Nothing is cut away, so a crop can always be removed.
  - **Page size and margins**: put pages on A4, Letter, Legal, A3 or A5 (scaled to fit and centred) and add margins, for all pages or one.
  - Text stays real text and links keep working. Everything previews live and can be undone.
- **Export**:
  - **Images**: save pages as PNG or JPG at 72, 150 or 300 dpi; several pages come as a .zip.
  - **Text**: copy all the text or save it as a .txt file (redacted text is left out).
  - **Capture**: drag a box on a page to get a sharp PNG of just that part, to copy or download.
  - **File info**: page sizes, and for each file its PDF version, fonts (and whether they're included), pictures, form fields, bookmarks and dates. Set the title, author, subject and keywords saved into the file.
- **View**: read the document with page thumbnails and zoom.
- **Compare** (the Compare button in View): pick any two of the files you opened, your document with its changes, or another PDF.
  - **Side by side**, with every page marked Different or Same.
  - **Overlay**: one on top of the other, with a slider, and changed parts shown in red.
  - **Blink**: flips between the two so changes jump out.
  - **Text**: words taken out are struck through in red, words added are green.
- **Download options** (the arrow next to Download):
  - **File size**: original quality, smaller, or smallest. Large pictures are shrunk and re-saved as JPEG; the toast says how much smaller the file got.
  - **Flatten**: fill-in fields and comments become part of the page so they can't be changed.
  - **Delete covered text**: on by default.
- **Undo and redo** for every change.

Shortcuts: `Ctrl/Cmd+Z` undo, `Ctrl/Cmd+Shift+Z` redo, `Ctrl/Cmd+S` download, `Esc` clear the selection.

- Pages tab: `Ctrl/Cmd+A` select all, `Delete` delete selected pages, `R` / `Shift+R` rotate them.
- Edit tab: `V` select, `T` text, `R` edit text, `D` draw, `E` eraser, `H` highlight, `U` underline, `S` strike out, `W` white-out, `X` redact, `N` comment; `Delete` removes the selected item; arrow keys nudge it (`Shift` for bigger steps).

## Planned

1. ~~Workspace, viewer and page tools~~
2. ~~Edit and sign: text, images, drawing, highlight, underline, comments, signatures~~
3. ~~Stamps and layout: watermark, page numbers, file name, date; crop, margins, resize~~
4. ~~Secure redaction, compression, flattening~~
5. ~~Export: pages to PNG/JPG, images to PDF, capture an area, extract text, file info~~
6. ~~Compare two PDFs: side by side, overlay, blink~~

## Use it

Once GitHub Pages is switched on (Settings > Pages > Source: GitHub Actions), every change merged into `main` is published automatically to https://turkialhaddabi.github.io/pdf-editor/. Nothing to install.

## Run it on your computer (for development)

You need [Node.js](https://nodejs.org) 22 or newer.

```bash
npm install
npm run dev
```

Then open the address it prints (usually http://localhost:5173).

Other commands:

- `npm test`: run the unit tests
- `npm run build`: build the site into `dist/`; those files can be hosted anywhere as a static site
- `npm run preview`: serve the built site locally

## How it works

- [pdf.js](https://mozilla.github.io/pdf.js/) draws the pages; its fonts and decoders are copied into `public/pdfjs` by `scripts/copy-pdfjs-assets.mjs`, so nothing is loaded from a CDN.
- [pdf-lib](https://pdf-lib.js.org/) writes the new PDF. Pages are copied as they are, so text stays selectable; added text, drawings and highlights are written as real PDF content on top.
- The document is a list of page references (`src/lib/model.ts`); the original files are never changed.

Code map:

- `src/lib/model.ts`: page list and the pure page operations
- `src/lib/ranges.ts`: page-range parsing (`3-7, 12`)
- `src/lib/exportPdf.ts`: building PDFs and split .zip files
- `src/lib/annots.ts`: the things you can add to a page; `src/lib/drawAnnots.ts` writes them into the PDF
- `src/lib/geometry.ts`: rotation, text measuring and snapping highlights to text lines
- `src/lib/sources.ts`: opened files, page rendering and thumbnails, and reading the text already on a page
- `src/lib/layout.ts`: crop, margins and paper size of a page; `src/lib/layoutPdf.ts` applies them when saving
- `src/lib/stamps.ts`: watermarks, page numbers and text stamps; `src/components/LayoutView.tsx` is the Layout tab
- `src/lib/secure.ts`: redaction, finding text, flattening and compression with MuPDF (WebAssembly, loaded only when needed)
- `src/lib/exporters.ts`: pages to pictures, text, captures; `src/lib/fileInfo.ts`: file facts; `src/components/ExportView.tsx` is the Export tab
- `src/lib/compare.ts`: word and pixel differences; `src/components/CompareView.tsx` is the Compare screen
- `src/lib/fonts.ts`: the fonts and matching a PDF font name to them; `src/lib/fontFaces.ts` loads them in the browser; `src/lib/retype.ts` builds "Edit text" items
- `src/state/store.ts`: app state with undo and redo
- `src/components/`: the screens

## Limits for now

- Edit text retypes a line in the closest free font; it is usually indistinguishable, but not always identical.
- A crop hides the edges of a page; to remove something for good, redact it.
- Text in scripts the bundled fonts don't cover (Arabic, Chinese, emoji...) is saved as a sharp image of the text, so it can't be selected or searched in the saved file.
- Password-protected PDFs can't be opened or saved yet.
- Links on pages are kept. Fillable form fields may stop working after saving, and the bookmarks panel (outline) is not carried over yet.

## License

[AGPL-3.0](LICENSE). Free to use, change and share; if you publish a changed version, share its source too.

The bundled fonts come from [Fontsource](https://fontsource.org) and are under the SIL Open Font License 1.1, which allows embedding them in PDFs.
