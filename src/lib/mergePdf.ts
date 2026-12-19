import { PDFDocument, PDFName, degrees } from 'pdf-lib';
import { LETTER } from './pdfCover';

export class PdfEncryptedError extends Error {
  constructor() {
    super(
      'This PDF is password-protected or encrypted. Remove the protection (for example, print it to a new PDF) and try again.',
    );
    this.name = 'PdfEncryptedError';
  }
}

export class PdfInvalidError extends Error {
  constructor(detail?: string) {
    super(`This file could not be read as a PDF${detail ? ` (${detail})` : ''}.`);
    this.name = 'PdfInvalidError';
  }
}

export interface PageSize {
  width: number;
  height: number;
}

/** Visible size of a page as the reader sees it (crop box, rotation applied). */
function visibleSize(page: ReturnType<PDFDocument['getPage']>): PageSize {
  const box = page.getCropBox();
  const rot = ((page.getRotation().angle % 360) + 360) % 360;
  return rot === 90 || rot === 270
    ? { width: box.height, height: box.width }
    : { width: box.width, height: box.height };
}

export async function loadUserPdf(bytes: ArrayBuffer | Uint8Array): Promise<PDFDocument> {
  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(bytes, { updateMetadata: false });
  } catch (e) {
    const msg = (e as Error).message ?? '';
    if (/encrypt/i.test(msg)) throw new PdfEncryptedError();
    throw new PdfInvalidError(msg.slice(0, 120));
  }
  if (doc.isEncrypted) throw new PdfEncryptedError();
  if (doc.getPageCount() === 0) throw new PdfInvalidError('it has no pages');
  return doc;
}

/** Size of the first page of the student's PDF, for the preview and for scaling the cover. */
export async function firstPageSize(bytes: ArrayBuffer | Uint8Array): Promise<PageSize> {
  const doc = await loadUserPdf(bytes);
  return visibleSize(doc.getPage(0));
}

/**
 * Set the title that PDF viewers show in their tab or title bar instead of the file name.
 * Word and others also store a title in an XMP stream, which some viewers prefer, so that old
 * copy is dropped.
 */
function setViewerTitle(doc: PDFDocument, title: string): void {
  doc.setTitle(title, { showInWindowTitleBar: true });
  doc.catalog.delete(PDFName.of('Metadata'));
  doc.setModificationDate(new Date());
}

/** The same PDF with a different viewer title. */
export async function retitlePdf(
  bytes: ArrayBuffer | Uint8Array,
  title: string,
): Promise<Uint8Array> {
  const doc = await loadUserPdf(bytes);
  setViewerTitle(doc, title);
  return doc.save();
}

/**
 * Put the cover page (Letter, from buildPdfCover) in front of the student's PDF.
 * The student's pages, outline, links and forms are kept as they are: the cover is copied
 * into their document with copyPages and inserted at index 0. If their first page is not
 * Letter, the cover is scaled to fit and centred on a page of the same size.
 */
export async function mergeCoverWithPdf(
  coverPdf: Uint8Array,
  userPdf: ArrayBuffer | Uint8Array,
  meta: { title: string },
): Promise<Uint8Array> {
  const user = await loadUserPdf(userPdf);
  const cover = await PDFDocument.load(coverPdf);
  const target = visibleSize(user.getPage(0));
  const sameSize =
    Math.abs(target.width - LETTER.width) < 1 && Math.abs(target.height - LETTER.height) < 1;

  if (sameSize) {
    const [copied] = await user.copyPages(cover, [0]);
    user.insertPage(0, copied!);
  } else {
    const [embedded] = await user.embedPdf(cover, [0]);
    const scale = Math.min(target.width / LETTER.width, target.height / LETTER.height);
    const w = LETTER.width * scale;
    const h = LETTER.height * scale;
    const page = user.insertPage(0, [target.width, target.height]);
    page.setRotation(degrees(0));
    page.drawPage(embedded!, {
      x: (target.width - w) / 2,
      y: (target.height - h) / 2,
      xScale: scale,
      yScale: scale,
    });
  }
  setViewerTitle(user, meta.title);
  return user.save();
}

/** The cover alone, on a page the size of the student's first page (Letter stays as is). */
export async function coverAtSize(
  coverPdf: Uint8Array,
  userPdf: ArrayBuffer | Uint8Array,
  title: string,
): Promise<Uint8Array> {
  let target: PageSize;
  try {
    target = await firstPageSize(userPdf);
  } catch {
    return coverPdf;
  }
  if (Math.abs(target.width - LETTER.width) < 1 && Math.abs(target.height - LETTER.height) < 1) {
    return coverPdf;
  }
  const out = await PDFDocument.create();
  const [embedded] = await out.embedPdf(coverPdf, [0]);
  const scale = Math.min(target.width / LETTER.width, target.height / LETTER.height);
  const page = out.addPage([target.width, target.height]);
  page.drawPage(embedded!, {
    x: (target.width - LETTER.width * scale) / 2,
    y: (target.height - LETTER.height * scale) / 2,
    xScale: scale,
    yScale: scale,
  });
  out.setTitle(title);
  return out.save();
}
