import { describe, expect, it } from 'vitest';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { PDFName, PDFDocument } from 'pdf-lib';
import { buildPdfCover, LETTER } from '../../src/lib/pdfCover';
import {
  mergeCoverWithPdf,
  retitlePdf,
  PdfEncryptedError,
  PdfInvalidError,
  firstPageSize,
} from '../../src/lib/mergePdf';
import { COVER_TYPES, pdfTitle } from '../../src/lib/coverData';
import { diskAssets, ROOT, SAMPLE } from '../helpers';
import { pdfPagesText } from '../pdfText';

const assets = diskAssets();
const fixture = (n: string) =>
  new Uint8Array(readFileSync(path.join(ROOT, 'tests/fixtures/files', n)));
const OUT = path.join(ROOT, 'tests/output');
mkdirSync(OUT, { recursive: true });

describe('buildPdfCover', () => {
  it.each(COVER_TYPES)(
    'draws the %s cover on one Letter page with the entered text',
    async (type) => {
      const bytes = await buildPdfCover(SAMPLE, type, assets);
      writeFileSync(path.join(OUT, `cover-${type}.pdf`), bytes);
      const doc = await PDFDocument.load(bytes);
      expect(doc.getPageCount()).toBe(1);
      expect(doc.getPage(0).getSize()).toEqual({ width: 612, height: 792 });
      const [text] = await pdfPagesText(bytes);
      for (const s of [
        'Semester: Fall 2025',
        'Ayesha Rahman',
        '221-15-1234',
        'CSE221',
        'Algorithms',
        'Dr. Jane Doe',
        'Assistant Professor',
        '03/11/2025',
        'Total obtained mark',
        'Comments',
      ]) {
        expect(text).toContain(s);
      }
      expect(bytes.length).toBeLessThan(250_000);
    },
  );

  it('keeps very long values on one page by wrapping and shrinking', async () => {
    const long = 'Nadim Mahmud Rishan, '.repeat(14);
    const bytes = await buildPdfCover(
      {
        ...SAMPLE,
        studentName: long,
        courseName: 'Object Oriented Analysis and Design Laboratory '.repeat(4),
        teacherName: 'Professor '.repeat(20),
      },
      'labFinal',
      assets,
    );
    writeFileSync(path.join(OUT, 'cover-long.pdf'), bytes);
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(1);
    const [text] = await pdfPagesText(bytes);
    expect(text).toContain('Submission Date:');
  });

  it('handles non-ASCII names without crashing', async () => {
    const bytes = await buildPdfCover(
      { ...SAMPLE, studentName: 'Zoë Ångström, José Núñez, আরাফাত' },
      'theory',
      assets,
    );
    const [text] = await pdfPagesText(bytes);
    expect(text).toContain('Zoë Ångström, José Núñez');
  });

  it('can leave the logo out', async () => {
    const withLogo = await buildPdfCover(SAMPLE, 'theory', assets);
    const without = await buildPdfCover(SAMPLE, 'theory', assets, { includeLogo: false });
    expect(without.length).toBeLessThan(withLogo.length - 10_000);
  });
});

describe('mergeCoverWithPdf', () => {
  it('puts the cover in front of a Letter PDF and keeps the pages', async () => {
    const cover = await buildPdfCover(SAMPLE, 'theory', assets);
    const user = fixture('letter.pdf');
    const merged = await mergeCoverWithPdf(cover, user, { title: pdfTitle(SAMPLE, 'theory') });
    writeFileSync(path.join(OUT, 'merged-letter.pdf'), merged);
    const doc = await PDFDocument.load(merged);
    expect(doc.getPageCount()).toBe(4);
    expect(doc.getTitle()).toBe('CSE221 - Theory Assignment Report - 221-15-1234');
    const pages = await pdfPagesText(merged);
    expect(pages[0]).toContain('Ayesha Rahman');
    expect(pages[1]).toContain('Student report page 1');
    expect(pages[3]).toContain('Student report page 3');
  });

  it('scales the cover to an A4 document', async () => {
    const cover = await buildPdfCover(SAMPLE, 'labReport', assets);
    const user = fixture('a4.pdf');
    expect(await firstPageSize(user)).toEqual({ width: 595.28, height: 841.89 });
    const merged = await mergeCoverWithPdf(cover, user, { title: 't' });
    writeFileSync(path.join(OUT, 'merged-a4.pdf'), merged);
    const doc = await PDFDocument.load(merged);
    expect(doc.getPageCount()).toBe(3);
    const size = doc.getPage(0).getSize();
    expect(size.width).toBeCloseTo(595.28, 1);
    expect(size.height).toBeCloseTo(841.89, 1);
    const pages = await pdfPagesText(merged);
    expect(pages[0]).toContain('221-15-1234');
    expect(pages[0]).toContain('Lab Report');
  });

  it('rejects encrypted PDFs with a clear error', async () => {
    const cover = await buildPdfCover(SAMPLE, 'theory', assets);
    await expect(mergeCoverWithPdf(cover, encryptedPdf(), { title: 't' })).rejects.toBeInstanceOf(
      PdfEncryptedError,
    );
  });

  it('rejects files that are not PDFs', async () => {
    const cover = await buildPdfCover(SAMPLE, 'theory', assets);
    await expect(
      mergeCoverWithPdf(cover, new TextEncoder().encode('hello'), { title: 't' }),
    ).rejects.toBeInstanceOf(PdfInvalidError);
  });

  it('designs the cover on Letter', () => {
    expect(LETTER).toEqual({ width: 612, height: 792 });
  });
});

/** A minimal PDF whose trailer has an /Encrypt dictionary. */
function encryptedPdf(): Uint8Array {
  const objs = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >> endobj',
    '4 0 obj << /Filter /Standard /V 2 /R 3 /Length 128 /P -4 /O (aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa) /U (bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb) >> endobj',
  ];
  let body = '%PDF-1.7\n';
  const offsets: number[] = [];
  for (const o of objs) {
    offsets.push(body.length);
    body += o + '\n';
  }
  const xref = body.length;
  body += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) body += `${String(off).padStart(10, '0')} 00000 n \n`;
  body += `trailer << /Size ${objs.length + 1} /Root 1 0 R /Encrypt 4 0 R /ID [<00> <00>] >>\nstartxref\n${xref}\n%%EOF`;
  return new TextEncoder().encode(body);
}

describe('retitlePdf', () => {
  it('changes the viewer title, drops the old XMP copy and keeps the pages', async () => {
    const src = await PDFDocument.create();
    src.addPage();
    src.addPage();
    src.setTitle('Old title');
    const xmp = src.context.stream('<dc:title>Old title</dc:title>', { Type: 'Metadata' });
    src.catalog.set(PDFName.of('Metadata'), src.context.register(xmp));

    const out = await PDFDocument.load(await retitlePdf(await src.save(), 'ল্যাব রিপোর্ট ৩'));
    expect(out.getTitle()).toBe('ল্যাব রিপোর্ট ৩');
    expect(out.catalog.has(PDFName.of('Metadata'))).toBe(false);
    expect(out.getPageCount()).toBe(2);
  });
});
