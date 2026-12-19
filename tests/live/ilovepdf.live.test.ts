/**
 * Opt-in live test against the real iLovePDF API. Spends 10 credits per run.
 * Run with: ILOVEPDF_PUBLIC_KEY=... [ILOVEPDF_SECRET_KEY=... ILOVEPDF_TOKEN_MODE=selfsigned] npm run test:live
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { DOMParser, XMLSerializer } from '@xmldom/xmldom';
import { POST } from '../../api/ilovepdf-token';
import { convertDocxToPdf } from '../../src/lib/ilovepdf';
import { buildDocxWithCover } from '../../src/lib/docxCover';
import type { XmlImpl } from '../../src/lib/ooxml';
import { diskAssets, ROOT, SAMPLE } from '../helpers';
import { pdfPagesText } from '../pdfText';

const enabled = process.env.ILOVEPDF_LIVE === '1' && Boolean(process.env.ILOVEPDF_PUBLIC_KEY);

describe.skipIf(!enabled)('iLovePDF live', () => {
  it('converts a DOCX with a cover to PDF', async () => {
    process.env.ALLOWED_ORIGINS = 'http://localhost:3000';
    const docx = await buildDocxWithCover(
      new Uint8Array(readFileSync(path.join(ROOT, 'tests/fixtures/files/word-header-footer.docx'))),
      SAMPLE,
      'theory',
      { xml: { DOMParser, XMLSerializer } as unknown as XmlImpl, logo: diskAssets().logo },
    );
    // Route the token request to the function handler in-process.
    const fetchImpl: typeof fetch = async (input, init) => {
      if (String(input) === '/api/ilovepdf-token') {
        return POST(
          new Request('http://localhost:3000/api/ilovepdf-token', {
            method: 'POST',
            headers: { origin: 'http://localhost:3000' },
            body: '{}',
          }),
        );
      }
      return fetch(input, init);
    };
    const pdf = await convertDocxToPdf(new Blob([docx as Uint8Array<ArrayBuffer>]), 'live.docx', {
      fetchImpl,
    });
    const pages = await pdfPagesText(new Uint8Array(await pdf.arrayBuffer()));
    expect(pages.length).toBeGreaterThanOrEqual(3);
    expect(pages[0]).toContain('221-15-1234');
  }, 120_000);
});
