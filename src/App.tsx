import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, FilePlus, Redo2, Undo2, X, LayoutGrid, BookOpen, PencilLine, LayoutTemplate, ChevronDown, Share, GitCompare } from 'lucide-react';
import { ExportView } from './components/ExportView';
import { CompareView } from './components/CompareView';
import { SaveMenu, loadSaveSettings, storeSaveSettings, type SaveSettings } from './components/SaveMenu';
import { useStore } from './state/store';
import { Home } from './components/Home';
import { PagesView, type PageOps } from './components/PagesView';
import { Viewer } from './components/Viewer';
import { SplitDialog } from './components/SplitDialog';
import { Editor } from './components/Editor';
import { LayoutView } from './components/LayoutView';
import { StampProvider } from './components/StampLayer';
import { measureText } from './lib/geometry';
import { frameOf } from './lib/layout';
import { textBaseline } from './lib/fontFaces';
import { addImage, assetInfo, getAsset, rasterizeText } from './lib/assets';
import * as M from './lib/model';
import { baseSize, closeAll, getSource, openPdf, OpenError } from './lib/sources';
import { buildPdf, buildZip, ProtectedFileError } from './lib/exportPdf';
import { saveFile, safeName } from './lib/download';
import { formatRanges } from './lib/ranges';

type Tab = 'pages' | 'edit' | 'layout' | 'export' | 'view';

/** What every export needs to draw added images and non-Latin text. */
const exportOpts = {
  getAsset,
  rasterizeText,
  baseline: textBaseline,
  measure: (a: { text: string; size: number; font: string; bold: boolean; italic?: boolean }) => measureText(a.text, a.size, a.font, a.bold, a.italic).w - a.size * 0.15,
};

const isPdf = (f: File) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
const isImage = (f: File) => f.type.startsWith('image/') || /\.(jpe?g|png|gif|webp|bmp|svg|avif)$/i.test(f.name);

/** A picture on its own A4 page (turned to suit the picture), filling it. */
async function imagePage(file: File): Promise<M.PageItem> {
  const asset = await addImage(file);
  const info = assetInfo(asset)!;
  const landscape = info.width > info.height;
  const size = landscape ? { w: 841.89, h: 595.28 } : { w: 595.28, h: 841.89 };
  const k = Math.min(size.w / info.width, size.h / info.height);
  const w = info.width * k;
  const h = info.height * k;
  return {
    id: M.newId(),
    src: null,
    index: 0,
    rot: 0,
    size,
    annots: [{ id: M.newId('a'), kind: 'image', asset, x: (size.w - w) / 2, y: (size.h - h) / 2, w, h, angle: 0 }],
  };
}

export default function App() {
  const [state, dispatch] = useStore();
  const { pages, selected, sources, name, stamps, meta } = state;
  const [tab, setTab] = useState<Tab>('pages');
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ msg: string; error?: boolean } | null>(null);
  const [splitOpen, setSplitOpen] = useState(false);
  const [comparing, setComparing] = useState(false);
  const [saveMenu, setSaveMenu] = useState(false);
  const [saveSettings, setSaveSettings] = useState<SaveSettings>(loadSaveSettings);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const notify = useCallback((msg: string, error = false) => {
    clearTimeout(toastTimer.current);
    setToast({ msg, error });
    toastTimer.current = setTimeout(() => setToast(null), error ? 7000 : 3500);
  }, []);

  const addFiles = useCallback(
    async (files: File[]) => {
      const pdfs = files.filter(isPdf);
      const images = files.filter((f) => !isPdf(f) && isImage(f));
      const skipped = files.length - pdfs.length - images.length;
      if (skipped) notify(`${skipped} file${skipped === 1 ? ' was' : 's were'} skipped. Only PDFs and pictures can be opened.`, true);
      if (!pdfs.length && !images.length) return;
      setBusy(true);
      let added = 0;
      // Files are added in the order they were chosen.
      for (const f of files) {
        if (isPdf(f)) {
          try {
            const { meta, pages } = await openPdf(f);
            dispatch({ type: 'addSource', meta, pages });
            added += pages.length;
          } catch (e) {
            notify(e instanceof OpenError ? e.message : `"${f.name}" couldn't be opened.`, true);
          }
        } else if (isImage(f)) {
          try {
            dispatch({ type: 'addPages', pages: [await imagePage(f)], name: f.name.replace(/\.[^.]+$/, '') });
            added++;
          } catch {
            notify(`"${f.name}" couldn't be read as a picture.`, true);
          }
        }
      }
      setBusy(false);
      if (added && pages.length) notify(`Added ${added} page${added === 1 ? '' : 's'} at the end`);
    },
    [dispatch, notify, pages.length],
  );

  const fileName = safeName(name);
  /** Options for every save: images, fonts, and the stamps with the file name they show. */
  const sizes = useRef<{ before: number; after: number } | null>(null);
  const saveOpts = {
    ...exportOpts,
    stamps,
    fileName: `${fileName}.pdf`,
    removeHidden: saveSettings.removeHidden,
    meta,
    finish: { quality: saveSettings.quality, flatten: saveSettings.flatten },
    onSize: (before: number, after: number) => {
      sizes.current = { before, after };
    },
  };
  // The document as it will be downloaded (without the final size step), for
  // pictures, text and captures. Kept until something changes.
  const built = useRef<{ key: unknown[]; bytes: Promise<Uint8Array> } | null>(null);
  const buildCurrent = useCallback(() => {
    const key = [pages, stamps, meta, name, saveSettings.removeHidden];
    const c = built.current;
    if (c && c.key.every((k, i) => k === key[i])) return c.bytes;
    const bytes = buildPdf(pages, getSource, { ...exportOpts, stamps, meta, title: name, fileName: `${safeName(name)}.pdf`, removeHidden: saveSettings.removeHidden });
    built.current = { key, bytes };
    bytes.catch(() => {
      if (built.current?.bytes === bytes) built.current = null;
    });
    return bytes;
  }, [pages, stamps, meta, name, saveSettings.removeHidden]);
  const redactions = pages.reduce((n, p) => n + (p.annots ?? []).filter((a) => a.kind === 'redact').length, 0);

  const run = useCallback(
    async (job: () => Promise<void>) => {
      setBusy(true);
      try {
        await job();
      } catch (e) {
        console.error(e);
        notify(e instanceof ProtectedFileError ? e.message : 'Something went wrong while saving. Please try again.', true);
      } finally {
        setBusy(false);
      }
    },
    [notify],
  );

  const download = () =>
    run(async () => {
      sizes.current = null;
      saveFile(await buildPdf(pages, getSource, { ...saveOpts, title: name }), `${fileName}.pdf`);
      const s = sizes.current as { before: number; after: number } | null;
      if (s && saveSettings.quality !== 'original') {
        const mb = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`);
        notify(s.after < s.before * 0.97 ? `Saved at ${mb(s.after)} instead of ${mb(s.before)} (${Math.round((1 - s.after / s.before) * 100)}% smaller)` : `Saved. At ${mb(s.after)} this file was already about as small as it gets.`);
      }
    });

  const ops: PageOps = useMemo(() => {
    const set = (next: M.PageItem[], select?: string[]) => dispatch({ type: 'setPages', pages: next, select });
    return {
      select: (ids) => dispatch({ type: 'select', ids }),
      notify,
      rotate: (ids, delta) => set(M.rotatePages(pages, new Set(ids), delta)),
      duplicate: (ids) => {
        const r = M.duplicatePages(pages, new Set(ids));
        set(r.pages, r.added);
      },
      remove: (ids) => {
        if (ids.length >= pages.length) {
          notify('A PDF needs at least one page, so the last page stays.', true);
          return;
        }
        set(M.removePages(pages, new Set(ids)), []);
        notify(`Deleted ${ids.length} page${ids.length === 1 ? '' : 's'}. Press Undo to bring ${ids.length === 1 ? 'it' : 'them'} back.`);
      },
      move: (from, to) => set(M.movePage(pages, from, to)),
      moveToEdge: (ids, edge) => set(M.moveToEdge(pages, new Set(ids), edge)),
      insertBlank: async (afterId) => {
        const ref = pages.find((p) => p.id === afterId) ?? pages.at(-1);
        let size = { w: 595.28, h: 841.89 };
        if (ref) {
          const f = frameOf(await baseSize(ref), ref.layout);
          size = { w: f.W, h: f.H };
        }
        const blank: M.PageItem = { id: M.newId(), src: null, index: 0, rot: ref?.rot ?? 0, size };
        set(M.insertAfter(pages, afterId, blank), [blank.id]);
      },
      extract: (ids) =>
        run(async () => {
          const chosen = pages.filter((p) => ids.includes(p.id));
          const numbers = chosen.map((p) => pages.indexOf(p));
          saveFile(await buildPdf(chosen, getSource, { ...saveOpts, title: name }), `${fileName} (pages ${formatRanges(numbers)}).pdf`);
        }),
      openSplit: () => setSplitOpen(true),
    };
  }, [pages, dispatch, notify, run, name, fileName, stamps, saveSettings]);

  const split = async (groups: number[][]) => {
    const files = groups.map((g) => ({
      name: `${fileName} (pages ${formatRanges(g)}).pdf`,
      pages: g.map((i) => pages[i]),
    }));
    await run(async () => {
      if (files.length === 1) saveFile(await buildPdf(files[0].pages, getSource, saveOpts), files[0].name);
      else saveFile(await buildZip(files, getSource, saveOpts), `${fileName} (split).zip`, 'application/zip');
    });
  };

  const close = () => {
    closeAll();
    dispatch({ type: 'reset' });
    setTab('pages');
  };

  // Keyboard shortcuts, ignored while typing in a field.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).closest('input, textarea, [contenteditable], dialog');
      if (typing || !pages.length) return;
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (mod && key === 'z') {
        e.preventDefault();
        dispatch({ type: e.shiftKey ? 'redo' : 'undo' });
      } else if (mod && key === 'y') {
        e.preventDefault();
        dispatch({ type: 'redo' });
      } else if (mod && key === 's') {
        e.preventDefault();
        download();
      } else if (tab === 'pages' && mod && key === 'a') {
        e.preventDefault();
        ops.select(pages.map((p) => p.id));
      } else if (tab === 'pages' && selected.length && (e.key === 'Delete' || e.key === 'Backspace')) {
        e.preventDefault();
        ops.remove(selected);
      } else if (tab === 'pages' && selected.length && key === 'r' && !mod) {
        ops.rotate(selected, e.shiftKey ? -90 : 90);
      } else if (e.key === 'Escape') {
        ops.select([]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Dropping files anywhere on the workspace adds them.
  const dropProps = {
    onDragOver: (e: React.DragEvent) => {
      if (![...e.dataTransfer.types].includes('Files')) return;
      e.preventDefault();
      setDragging(true);
    },
    onDragLeave: (e: React.DragEvent) => {
      if (e.currentTarget === e.target) setDragging(false);
    },
    onDrop: (e: React.DragEvent) => {
      if (!e.dataTransfer.files.length) return;
      e.preventDefault();
      setDragging(false);
      addFiles([...e.dataTransfer.files]);
    },
  };

  const toastEl = toast && (
    <div className={`toast${toast.error ? ' error' : ''}`} role={toast.error ? 'alert' : 'status'}>
      {toast.msg}
      <button aria-label="Dismiss" onClick={() => setToast(null)}>
        <X size={16} />
      </button>
    </div>
  );

  if (!pages.length) {
    return (
      <>
        <Home onFiles={addFiles} busy={busy} />
        {toastEl}
      </>
    );
  }

  return (
    <div className={`app${dragging ? ' dropping' : ''}`} {...dropProps}>
      <header className="top">
        <div className="brand" aria-hidden>
          <span className="mark">P</span>
        </div>
        <label className="name">
          <span className="sr-only">File name</span>
          <input id="file-name" value={name} size={Math.max(6, Math.min(40, name.length + 1))} onChange={(e) => dispatch({ type: 'rename', name: e.target.value })} spellCheck={false} />
          <span className="ext">.pdf</span>
        </label>
        <nav className="tabs" aria-label="Mode">
          <button className={tab === 'pages' ? 'on' : ''} onClick={() => setTab('pages')} aria-pressed={tab === 'pages'}>
            <LayoutGrid size={18} />
            Pages
          </button>
          <button className={tab === 'edit' ? 'on' : ''} onClick={() => setTab('edit')} aria-pressed={tab === 'edit'}>
            <PencilLine size={18} />
            Edit
          </button>
          <button className={tab === 'layout' ? 'on' : ''} onClick={() => setTab('layout')} aria-pressed={tab === 'layout'} title="Watermark, page numbers, stamps, crop and page size">
            <LayoutTemplate size={18} />
            Layout
          </button>
          <button className={tab === 'export' ? 'on' : ''} onClick={() => setTab('export')} aria-pressed={tab === 'export'} title="Pictures, text, captures and file info">
            <Share size={18} />
            Export
          </button>
          <button className={tab === 'view' ? 'on' : ''} onClick={() => setTab('view')} aria-pressed={tab === 'view'}>
            <BookOpen size={18} />
            View
          </button>
        </nav>
        <div className="actions">
          <button className="btn icon ghost" aria-label="Undo" title="Undo (Ctrl+Z)" disabled={!state.past.length} onClick={() => dispatch({ type: 'undo' })}>
            <Undo2 size={18} />
          </button>
          <button className="btn icon ghost" aria-label="Redo" title="Redo (Ctrl+Shift+Z)" disabled={!state.future.length} onClick={() => dispatch({ type: 'redo' })}>
            <Redo2 size={18} />
          </button>
          <button className="btn" onClick={() => fileInput.current?.click()} disabled={busy}>
            <FilePlus size={18} />
            <span className="wide-only">Add files</span>
          </button>
          <div className="save-split">
            <button className="btn primary" onClick={download} disabled={busy}>
              <Download size={18} />
              {busy ? 'Working…' : 'Download'}
            </button>
            <button className="btn primary split-arrow" aria-label="Download options" title="Download options: file size, flatten, redaction" aria-expanded={saveMenu} onClick={() => setSaveMenu((o) => !o)}>
              <ChevronDown size={18} />
            </button>
            {saveMenu && (
              <SaveMenu
                value={saveSettings}
                onChange={(v) => {
                  setSaveSettings(v);
                  storeSaveSettings(v);
                }}
                onDownload={download}
                onClose={() => setSaveMenu(false)}
                redactions={redactions}
                busy={busy}
              />
            )}
          </div>
          <button className="btn icon ghost" aria-label="Close file" title="Close and start over" onClick={close}>
            <X size={18} />
          </button>
        </div>
        <input
          ref={fileInput}
          type="file"
          accept="application/pdf,.pdf,image/*"
          multiple
          hidden
          onChange={(e) => {
            addFiles([...(e.target.files ?? [])]);
            e.target.value = '';
          }}
        />
      </header>

      <StampProvider stamps={stamps} pages={pages} file={`${fileName}.pdf`}>
        {tab === 'pages' && <PagesView pages={pages} sources={sources} selected={selected} ops={ops} />}
        {tab === 'edit' && <Editor pages={pages} setPages={(next) => dispatch({ type: 'setPages', pages: next })} notify={notify} />}
        {tab === 'layout' && (
          <LayoutView
            pages={pages}
            stamps={stamps}
            file={`${fileName}.pdf`}
            setPages={(next) => dispatch({ type: 'setPages', pages: next })}
            setStamps={(next, merge) => dispatch({ type: 'setStamps', stamps: next, merge })}
            notify={notify}
          />
        )}
        {tab === 'export' && (
          <ExportView pages={pages} sources={sources} build={buildCurrent} meta={meta} setMeta={(m) => dispatch({ type: 'setMeta', meta: m })} notify={notify} fileName={fileName} />
        )}
        {tab === 'view' &&
          (comparing ? (
            <CompareView sources={sources} build={buildCurrent} notify={notify} onClose={() => setComparing(false)} />
          ) : (
            <Viewer
              pages={pages}
              toolbar={
                <div className="tools" role="toolbar" aria-label="View tools">
                  <button className="tool" title="Compare two versions: side by side, overlay, blink or text" onClick={() => setComparing(true)}>
                    <GitCompare size={18} />
                    <span>Compare</span>
                  </button>
                </div>
              }
            />
          ))}
      </StampProvider>

      {splitOpen && <SplitDialog pages={pages} selected={selected} onClose={() => setSplitOpen(false)} onSplit={split} />}
      {dragging && <div className="drop-hint">Drop PDFs or pictures to add them at the end</div>}
      {toastEl}
    </div>
  );
}
