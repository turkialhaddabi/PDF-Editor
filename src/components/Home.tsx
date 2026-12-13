import { useState } from 'react';
import { FileUp, Lock } from 'lucide-react';

/** The first screen: drop or choose PDFs. */
export function Home({ onFiles, busy }: { onFiles: (files: File[]) => void; busy: boolean }) {
  const [over, setOver] = useState(false);
  return (
    <main className="home">
      <div className="home-inner">
        <h1>Edit PDFs without the hassle</h1>
        <p className="lede">Merge, split, reorder, rotate and tidy up PDFs. No account, no fees, no uploads.</p>
        <label
          className={`drop${over ? ' over' : ''}${busy ? ' busy' : ''}`}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            onFiles([...e.dataTransfer.files]);
          }}
        >
          <input
            id="home-files"
            type="file"
            accept="application/pdf,.pdf,image/*"
            multiple
            onChange={(e) => {
              onFiles([...(e.target.files ?? [])]);
              e.target.value = '';
            }}
          />
          <FileUp size={40} strokeWidth={1.5} />
          <strong>{busy ? 'Opening…' : 'Choose PDFs or pictures'}</strong>
          <span>or drop them here. Pick several to merge them. Each picture becomes a page.</span>
        </label>
        <p className="private">
          <Lock size={16} />
          Your files never leave this device. Everything runs in your browser.
        </p>
      </div>
    </main>
  );
}
