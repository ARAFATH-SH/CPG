/** A file the page tried to save, kept so it can be offered again as a link the user taps. */
export interface SavedFile {
  name: string;
  blob: Blob;
  /** Object URL; whoever keeps the SavedFile revokes it (see `revokeSaved`). */
  url: string;
}

/**
 * Starts a download with a scripted click. Mobile browsers (iOS Safari, many Android browsers)
 * ignore such clicks when the user's tap was too long ago, e.g. after a slow conversion, so the
 * caller should also show the returned file as a real link.
 */
export function downloadBlob(blob: Blob, filename: string): SavedFile {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  return { name: filename, blob, url };
}

export function revokeSaved(files: SavedFile[]): void {
  for (const f of files) URL.revokeObjectURL(f.url);
}

/** iOS and iPadOS browsers only keep the first of several programmatic downloads. */
export function multipleDownloadsUnreliable(): boolean {
  const ua = navigator.userAgent;
  return /iPad|iPhone|iPod/.test(ua) || (ua.includes('Macintosh') && navigator.maxTouchPoints > 1);
}

/** Facebook, Messenger, Instagram and other in-app browsers usually can't save files. */
export function isInAppBrowser(): boolean {
  return /FBAN|FBAV|FB_IAB|FBIOS|Instagram|Messenger|MicroMessenger|Line\/|Snapchat|TikTok|; wv\)/i.test(
    navigator.userAgent,
  );
}

export function canShareFile(f: SavedFile): boolean {
  if (typeof navigator.canShare !== 'function') return false;
  try {
    return navigator.canShare({ files: [asFile(f)] });
  } catch {
    return false;
  }
}

/** Opens the system share sheet (which has "Save to Files" on iOS). Call from a tap. */
export async function shareFile(f: SavedFile): Promise<void> {
  try {
    await navigator.share({ files: [asFile(f)], title: f.name });
  } catch (e) {
    if (e instanceof Error && e.name === 'AbortError') return;
    throw e;
  }
}

function asFile(f: SavedFile): File {
  return new File([f.blob], f.name, { type: f.blob.type || 'application/octet-stream' });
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
): Promise<SavedFile[]> {
  if (multipleDownloadsUnreliable()) {
    return [downloadBlob(await zipBlobs(files), zipName)];
  }
  const saved: SavedFile[] = [];
  for (const [i, f] of files.entries()) {
    if (i > 0) await new Promise((r) => setTimeout(r, 400));
    saved.push(downloadBlob(f.blob, f.name));
  }
  return saved;
}
