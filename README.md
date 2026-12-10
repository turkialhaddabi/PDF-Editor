# PDF Editor

A free PDF editor that runs entirely in your browser. No account, no fees, no uploads: your files never leave your device.

## What it does today

- **Merge**: open several PDFs at once, or add more at any time. Pages are tagged by file.
- **Organize pages**: drag to reorder, rotate, duplicate, delete, move to start or end, add blank pages.
- **Pick pages by range**: type `3-7, 12` (or `10-` for 10 to the end) to select or remove pages.
- **Split**: every N pages, by ranges, after selected pages, or one file per page (saved as a .zip).
- **Save selected pages** as a new PDF.
- **View**: read the document with page thumbnails and zoom.
- **Undo and redo** for every change.

Shortcuts: `Ctrl/Cmd+Z` undo, `Ctrl/Cmd+Shift+Z` redo, `Ctrl/Cmd+S` download, `Ctrl/Cmd+A` select all, `Delete` delete selected, `R` / `Shift+R` rotate selected, `Esc` clear the selection.

## Planned

1. ~~Workspace, viewer and page tools~~
2. Edit and sign: text, images, drawing, highlight, underline, comments, signatures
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
- [pdf-lib](https://pdf-lib.js.org/) writes the new PDF. Pages are copied as they are, so text stays selectable.
- The document is a list of page references (`src/lib/model.ts`); the original files are never changed.

Code map:

- `src/lib/model.ts`: page list and the pure page operations
- `src/lib/ranges.ts`: page-range parsing (`3-7, 12`)
- `src/lib/exportPdf.ts`: building PDFs and split .zip files
- `src/lib/sources.ts`: opened files, page rendering and thumbnails
- `src/state/store.ts`: app state with undo and redo
- `src/components/`: the screens

## Limits for now

- Password-protected PDFs can't be opened or saved yet.
- Links on pages are kept. Fillable form fields may stop working after saving, and the bookmarks panel (outline) is not carried over yet.

## License

[AGPL-3.0](LICENSE). Free to use, change and share; if you publish a changed version, share its source too.
