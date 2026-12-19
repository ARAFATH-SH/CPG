/**
 * Browser-side orchestration of the engines. Loaded with import() so pdf-lib, fontkit and JSZip
 * stay out of the first page load.
 */
import { loadAssets } from './assets';
import { buildPdfCover } from './pdfCover';
import { coverAtSize, mergeCoverWithPdf, retitlePdf } from './mergePdf';
import { buildCoverOnlyDocx, buildDocxWithCover } from './docxCover';
import { pdfTitle, type CoverData, type CoverType } from './coverData';

export type UploadKind = 'pdf' | 'docx';

export interface Upload {
  file: File;
  kind: UploadKind;
  bytes: ArrayBuffer;
}

export const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/** Cover page PDF bytes for the live preview. */
export async function previewCover(data: CoverData, type: CoverType): Promise<Uint8Array> {
  return buildPdfCover(data, type, await loadAssets());
}

const toBlob = (bytes: Uint8Array, type: string) =>
  new Blob([bytes as Uint8Array<ArrayBuffer>], { type });

export async function pdfWithCover(
  data: CoverData,
  type: CoverType,
  upload: Upload,
): Promise<Blob> {
  const assets = await loadAssets();
  const cover = await buildPdfCover(data, type, assets);
  const merged = await mergeCoverWithPdf(cover, upload.bytes, { title: pdfTitle(data, type) });
  return toBlob(merged, 'application/pdf');
}

/** Give a finished PDF a new viewer title. If that fails, the PDF is returned as it was. */
export async function withPdfTitle(pdf: Blob, title: string): Promise<Blob> {
  try {
    return toBlob(await retitlePdf(await pdf.arrayBuffer(), title), 'application/pdf');
  } catch (e) {
    console.error(e);
    return pdf;
  }
}

export async function docxWithCover(
  data: CoverData,
  type: CoverType,
  upload: Upload,
): Promise<Blob> {
  const assets = await loadAssets();
  const out = await buildDocxWithCover(upload.bytes, data, type, { logo: assets.logo });
  return toBlob(out, DOCX_MIME);
}

/** Cover page alone as PDF; sized like the uploaded PDF when there is one. */
export async function coverOnlyPdf(
  data: CoverData,
  type: CoverType,
  upload: Upload | null,
): Promise<Blob> {
  const assets = await loadAssets();
  const cover = await buildPdfCover(data, type, assets);
  const bytes =
    upload?.kind === 'pdf' ? await coverAtSize(cover, upload.bytes, pdfTitle(data, type)) : cover;
  return toBlob(bytes, 'application/pdf');
}

export async function coverOnlyDocx(data: CoverData, type: CoverType): Promise<Blob> {
  const assets = await loadAssets();
  return toBlob(await buildCoverOnlyDocx(data, type, { logo: assets.logo }), DOCX_MIME);
}
