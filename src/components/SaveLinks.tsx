import { useState } from 'react';
import { canShareFile, shareFile, type SavedFile } from '../lib/download';

/**
 * Real links to the files just made. Phones often drop the automatic download when making the
 * file took a while; a fresh tap on a link always counts.
 */
export function SaveLinks({ files }: { files: SavedFile[] }) {
  const [shareError, setShareError] = useState(false);
  if (files.length === 0) return null;
  return (
    <div role="status" className="rounded-xl border border-line bg-surface p-4 text-sm">
      <p className="text-muted">Download didn't start? Tap to save:</p>
      <ul className="mt-2 space-y-2">
        {files.map((f) => (
          <li key={f.url} className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <a href={f.url} download={f.name} className="link font-medium break-all">
              {f.name}
            </a>
            {canShareFile(f) && (
              <button
                type="button"
                className="link"
                onClick={() => {
                  setShareError(false);
                  shareFile(f).catch(() => setShareError(true));
                }}
              >
                Share / Save to Files
              </button>
            )}
          </li>
        ))}
      </ul>
      {shareError && (
        <p className="field-error mt-2">Couldn't open the share menu. Use the link instead.</p>
      )}
    </div>
  );
}

export function InAppBrowserNote() {
  return (
    <p role="note" className="rounded-xl border border-line bg-surface p-4 text-sm">
      You seem to be in an in-app browser (Messenger, Facebook…), which often can't save files. If
      nothing downloads, open this page in <strong>Chrome</strong> or <strong>Safari</strong> (menu{' '}
      <span aria-hidden="true">⋮</span> → “Open in browser”).
    </p>
  );
}
