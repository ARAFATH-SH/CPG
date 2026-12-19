import { MAX_UPLOAD_BYTES } from '../config';
import type { Upload } from './generate';

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/** Checks the extension, size and the first bytes of the file. Returns an error message or the upload. */
export async function readUpload(file: File): Promise<Upload | string> {
  const name = file.name.toLowerCase();
  if (name.endsWith('.doc')) {
    return 'Old Word files (.doc) are not supported. Save it as .docx in Word first (File → Save As → Word Document).';
  }
  const kind = name.endsWith('.pdf') ? 'pdf' : name.endsWith('.docx') ? 'docx' : null;
  if (!kind) return 'Please choose a PDF (.pdf) or Word (.docx) file.';
  if (file.size === 0) return 'This file is empty.';
  if (file.size > MAX_UPLOAD_BYTES) {
    return `This file is ${formatBytes(file.size)}. The limit is ${formatBytes(MAX_UPLOAD_BYTES)}.`;
  }
  const bytes = await file.arrayBuffer();
  const head = new TextDecoder('latin1').decode(
    new Uint8Array(bytes, 0, Math.min(1024, bytes.byteLength)),
  );
  if (kind === 'pdf' && !head.includes('%PDF-')) return 'This file does not look like a PDF.';
  if (kind === 'docx' && !head.startsWith('PK')) {
    return 'This file does not look like a .docx document. Open it in Word and save it again as .docx.';
  }
  return { file, kind, bytes };
}
