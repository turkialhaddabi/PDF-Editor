/** Saves bytes as a file through the browser's normal download. */
export function saveFile(data: Uint8Array | Blob, filename: string, type = 'application/pdf') {
  const blob = data instanceof Blob ? data : new Blob([data as BlobPart], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Makes a name safe to use as a file name on Windows, macOS and Linux. */
export function safeName(name: string, fallback = 'document') {
  const cleaned = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').trim();
  return cleaned || fallback;
}
