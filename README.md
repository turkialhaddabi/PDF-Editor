# PDF Editor

A free PDF editor that runs entirely in your browser. No account, no fees, no uploads: your files never leave your device.

## What it does today

- **Merge**: open several PDFs at once, or add more at any time. Pages are tagged by file.
- **Organize pages**: drag to reorder, rotate, duplicate, delete, move to start or end, add blank pages.
- **Pick pages by range**: type `3-7, 12` (or `10-` for 10 to the end) to select or remove pages.
- **Split**: every N pages, by ranges, after selected pages, or one file per page (saved as a .zip).
- **Save selected pages** as a new PDF.
- **Edit** what's on the pages:
  - **Text**: click and type, any size, colour, font, bold. Arabic and other scripts work too.
  - **Draw** freehand with a pen of any colour and thickness, and erase strokes with the eraser.
  - **Highlight, underline, strike out**: drag across text; marks snap to the lines.
  - **White-out**: cover something up, then type a correction on top.
  - **Comments**: pinned notes that show up as real comments in other PDF readers.
  - **Images**: add a picture or logo, move and resize it.
  - **Signatures**: draw, type or upload one (the white background can be removed). Saved signatures stay on your device for next time.
  - Everything stays movable, resizable and deletable until you download.
- **View**: read the document with page thumbnails and zoom.
- **Undo and redo** for every change.

Shortcuts: `Ctrl/Cmd+Z` undo, `Ctrl/Cmd+Shift+Z` redo, `Ctrl/Cmd+S` download, `Esc` clear the selection.

- Pages tab: `Ctrl/Cmd+A` select all, `Delete` delete selected pages, `R` / `Shift+R` rotate them.
- Edit tab: `V` select, `T` text, `D` draw, `E` eraser, `H` highlight, `U` underline, `S` strike out, `W` white-out, `N` comment; `Delete` removes the selected item; arrow keys nudge it (`Shift` for bigger steps).

## Planned

1. ~~Workspace, viewer and page tools~~
2. ~~Edit and sign: text, images, drawing, highlight, underline, comments, signatures~~
3. Stamps and layout: watermark, page numbers, file name, date; crop, margins, resize
4. Secure redaction, compression, flattening
5. Export: pages to PNG/JPG, images to PDF, capture an area, extract text, file info
6. Compare two PDFs: side by side, overlay, blink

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
- `src/lib/sources.ts`: opened files, page rendering and thumbnails
- `src/state/store.ts`: app state with undo and redo
- `src/components/`: the screens

## Limits for now

- The PDF's own text can't be changed in place yet. Cover it with white-out and type over it.
- Text in scripts the standard PDF fonts don't cover (Arabic, Chinese, emoji...) is saved as a sharp image of the text, so it can't be selected or searched in the saved file.

- Password-protected PDFs can't be opened or saved yet.
- Links on pages are kept. Fillable form fields may stop working after saving, and the bookmarks panel (outline) is not carried over yet.

## License

[AGPL-3.0](LICENSE). Free to use, change and share; if you publish a changed version, share its source too.
