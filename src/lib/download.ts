export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** iOS and iPadOS browsers only keep the first of several programmatic downloads. */
export function multipleDownloadsUnreliable(): boolean {
  const ua = navigator.userAgent;
  return /iPad|iPhone|iPod/.test(ua) || (ua.includes('Macintosh') && navigator.maxTouchPoints > 1);
}

export async function zipBlobs(files: { blob: Blob; name: string }[]): Promise<Blob> {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  for (const f of files) zip.file(f.name, f.blob);
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
}

/** Two separate downloads, or one ZIP where browsers block multiple downloads. */
export async function downloadBoth(
  files: { blob: Blob; name: string }[],
  zipName: string,
): Promise<'separate' | 'zip'> {
  if (multipleDownloadsUnreliable()) {
    downloadBlob(await zipBlobs(files), zipName);
    return 'zip';
  }
  for (const [i, f] of files.entries()) {
    if (i > 0) await new Promise((r) => setTimeout(r, 400));
    downloadBlob(f.blob, f.name);
  }
  return 'separate';
}
