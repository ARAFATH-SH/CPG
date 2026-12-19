import { describe, expect, it } from 'vitest';
import { readFileSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import JSZip from 'jszip';
import { DOMParser, XMLSerializer } from '@xmldom/xmldom';
import {
  buildCoverOnlyDocx,
  buildDocxWithCover,
  coverSectPrXml,
  DocxInvalidError,
  infoParagraphsXml,
} from '../../src/lib/docxCover';
import { COVER_TYPES, type CoverData } from '../../src/lib/coverData';
import { NS, type XmlImpl } from '../../src/lib/ooxml';
import { diskAssets, ROOT, SAMPLE } from '../helpers';

const xml = { DOMParser, XMLSerializer } as unknown as XmlImpl;
const logo = diskAssets().logo;
const OUT = path.join(ROOT, 'tests/output');
mkdirSync(OUT, { recursive: true });

const FIXTURES: Record<string, string> = {
  'word-header-footer': 'tests/fixtures/files/word-header-footer.docx',
  'gdocs-style': 'tests/fixtures/files/gdocs-style.docx',
  'with-images': 'tests/fixtures/files/with-images.docx',
  'template (Google Docs export with images)': 'templates/All Required Cover pages.docx',
};
const load = (p: string) => new Uint8Array(readFileSync(path.join(ROOT, p)));

function parse(s: string): Document {
  const errors: string[] = [];
  const doc = new DOMParser({
    onError: (level, msg) => {
      if (level !== 'warning') errors.push(msg);
    },
  }).parseFromString(s, 'application/xml') as unknown as Document;
  if (errors.length) throw new Error(errors.join('\n'));
  return doc;
}

async function unzip(bytes: Uint8Array) {
  const zip = await JSZip.loadAsync(bytes);
  const text = async (n: string) => (await zip.file(n)?.async('string')) ?? '';
  return { zip, text };
}

const tricky: CoverData = {
  ...SAMPLE,
  studentName: `Tom & Jerry <"O'Neil">, Zoë`,
  courseName: 'Data & <Structures>',
};

describe('buildDocxWithCover', () => {
  for (const [label, file] of Object.entries(FIXTURES)) {
    it(`splices the cover into ${label}`, async () => {
      const input = load(file);
      const out = await buildDocxWithCover(input, tricky, 'labReport', { xml, logo });
      writeFileSync(path.join(OUT, `${label.split(' ')[0]}-with-cover.docx`), out);
      const before = await unzip(input);
      const after = await unzip(out);

      // Every XML part is well-formed.
      for (const name of Object.keys(after.zip.files)) {
        if (/\.(xml|rels)$/.test(name)) parse(await after.text(name));
      }

      // Untouched parts are byte-identical (as uncompressed content).
      const changed = new Set([
        'word/document.xml',
        'word/_rels/document.xml.rels',
        '[Content_Types].xml',
      ]);
      for (const name of Object.keys(before.zip.files)) {
        if (changed.has(name) || before.zip.files[name]!.dir) continue;
        const a = await before.zip.file(name)!.async('uint8array');
        const b = await after.zip.file(name)!.async('uint8array');
        expect(Buffer.from(b).equals(Buffer.from(a)), name).toBe(true);
      }

      const doc = parse(await after.text('word/document.xml'));
      const body = doc.getElementsByTagNameNS(NS.w, 'body')[0]!;
      const firstText = Array.from(body.getElementsByTagNameNS(NS.w, 't'))
        .slice(0, 3)
        .map((t) => t.textContent)
        .join('');
      expect(firstText).toContain('Lab Report');
      const allText = Array.from(body.getElementsByTagNameNS(NS.w, 't'))
        .map((t) => t.textContent)
        .join('');
      expect(allText).toContain(`Tom & Jerry <"O'Neil">, Zoë`);
      expect(allText).toContain('Data & <Structures>');
      const kids = Array.from(body.childNodes).filter((n) => n.nodeType === 1) as Element[];
      const endIdx = kids.findIndex((k) => k.getElementsByTagNameNS(NS.w, 'sectPr').length > 0);
      expect(endIdx).toBe(13); // 6 template elements + 8 info lines, sectPr in the last
      const coverText = kids
        .slice(0, endIdx + 1)
        .map((k) => k.textContent)
        .join('');
      expect(coverText).not.toContain('Redwan');

      // Namespaces used by the cover are declared.
      const raw = await after.text('word/document.xml');
      expect(raw.startsWith('<?xml')).toBe(true);
      for (const p of ['w', 'r', 'wp', 'a', 'pic']) expect(raw).toMatch(new RegExp(`xmlns:${p}="`));

      // The cover ends with its own section: same paper, centred table margins, no header/footer refs.
      const sects = Array.from(doc.getElementsByTagNameNS(NS.w, 'sectPr'));
      const coverSect = sects[0]!;
      expect((coverSect.parentNode as Element).localName).toBe('pPr');
      expect(coverSect.getElementsByTagNameNS(NS.w, 'headerReference')).toHaveLength(0);
      expect(coverSect.getElementsByTagNameNS(NS.w, 'footerReference')).toHaveLength(0);
      const pgSz = coverSect.getElementsByTagNameNS(NS.w, 'pgSz')[0]!;
      const pgMar = coverSect.getElementsByTagNameNS(NS.w, 'pgMar')[0]!;
      const w = Number(pgSz.getAttributeNS(NS.w, 'w'));
      expect(Number(pgMar.getAttributeNS(NS.w, 'left'))).toBe(Math.round((w - 10440) / 2 + 215));
      expect(pgMar.getAttributeNS(NS.w, 'left')).toBe(pgMar.getAttributeNS(NS.w, 'right'));
      expect(pgMar.getAttributeNS(NS.w, 'top')).toBe('1440');

      // The student's section starts a new page and keeps its own numbering.
      const studentSect = sects.at(-1)!;
      const type = studentSect.getElementsByTagNameNS(NS.w, 'type')[0];
      if (type) expect(type.getAttributeNS(NS.w, 'val')).not.toBe('continuous');
      expect(
        studentSect.getElementsByTagNameNS(NS.w, 'pgNumType')[0]?.getAttributeNS(NS.w, 'start'),
      ).toBeTruthy();

      // Relationship ids are unique and the logo relationship points to a real file.
      const rels = parse(await after.text('word/_rels/document.xml.rels'));
      const relEls = Array.from(rels.getElementsByTagName('Relationship'));
      const ids = relEls.map((r) => r.getAttribute('Id'));
      expect(new Set(ids).size).toBe(ids.length);
      const blips = Array.from(doc.getElementsByTagNameNS(NS.a, 'blip')).map((b) =>
        b.getAttributeNS(NS.r, 'embed'),
      );
      const coverRelId = blips[0]!;
      const coverRel = relEls.find((r) => r.getAttribute('Id') === coverRelId)!;
      expect(coverRel.getAttribute('Type')).toMatch(/\/image$/);
      const target = 'word/' + coverRel.getAttribute('Target');
      expect(after.zip.file(target)).toBeTruthy();
      expect(
        Buffer.from(await after.zip.file(target)!.async('uint8array')).equals(Buffer.from(logo)),
      ).toBe(true);

      // docPr ids are unique.
      const docPrIds = Array.from(doc.getElementsByTagNameNS(NS.wp, 'docPr')).map((d) =>
        d.getAttribute('id'),
      );
      expect(new Set(docPrIds).size).toBe(docPrIds.length);

      // Exactly one png Default in the content types.
      const ct = parse(await after.text('[Content_Types].xml'));
      const png = Array.from(ct.getElementsByTagName('Default')).filter(
        (d) => d.getAttribute('Extension')!.toLowerCase() === 'png',
      );
      expect(png).toHaveLength(1);
    });
  }

  it('avoids clashing ids and media names', async () => {
    const out = await buildDocxWithCover(load(FIXTURES['with-images']!), SAMPLE, 'theory', {
      xml,
      logo,
    });
    const { zip, text } = await unzip(out);
    const rels = await text('word/_rels/document.xml.rels');
    expect(rels).toContain(
      'Id="rIdCoverLogo1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/cover_logo.png"',
    );
    expect(rels).toContain('Id="rIdCoverLogo2"');
    expect(rels).toContain('Target="media/cover_logo_2.png"');
    expect(zip.file('word/media/cover_logo_2.png')).toBeTruthy();
    const doc = await text('word/document.xml');
    expect(doc).toContain('r:embed="rIdCoverLogo2"');
    expect(doc).toContain('<wp:docPr id="90002"');
    expect(doc).toContain('w:val="nextPage"');
  });

  it('works without the logo', async () => {
    const out = await buildDocxWithCover(load(FIXTURES['gdocs-style']!), SAMPLE, 'theory', {
      xml,
      logo,
      includeLogo: false,
    });
    const { zip, text } = await unzip(out);
    expect(await text('word/document.xml')).not.toContain('<w:drawing');
    expect(Object.keys(zip.files).some((n) => n.includes('cover_logo'))).toBe(false);
  });

  it('rejects files that are not .docx', async () => {
    await expect(
      buildDocxWithCover(new TextEncoder().encode('nope'), SAMPLE, 'theory', { xml, logo }),
    ).rejects.toBeInstanceOf(DocxInvalidError);
    const zip = new JSZip();
    zip.file('hello.txt', 'hi');
    const bytes = await zip.generateAsync({ type: 'uint8array' });
    await expect(buildDocxWithCover(bytes, SAMPLE, 'theory', { xml, logo })).rejects.toBeInstanceOf(
      DocxInvalidError,
    );
  });
});

describe('cover XML pieces', () => {
  it('escapes values in the info paragraphs', () => {
    const xmlStr = infoParagraphsXml(tricky).join('');
    expect(xmlStr).toContain('Tom &amp; Jerry &lt;&quot;O&apos;Neil&quot;&gt;, Zoë');
    for (const p of infoParagraphsXml(tricky)) parse(p);
  });

  it('uses one explicit tab stop on the two-column lines', () => {
    const paras = infoParagraphsXml(SAMPLE);
    expect(paras[3]).toContain('<w:tabs><w:tab w:val="left" w:pos="3600"/></w:tabs>');
    expect(paras[3]!.match(/<w:tab\/>/g)).toHaveLength(1);
    expect(paras[4]!.match(/<w:tab\/>/g)).toHaveLength(1);
  });

  it('centres the table with the section margins', () => {
    expect(coverSectPrXml(12240, 15840)).toContain('w:left="1115"');
    expect(coverSectPrXml(11906, 16838)).toContain('w:left="948"');
  });
});

describe('buildCoverOnlyDocx', () => {
  it.each(COVER_TYPES)('makes a one-page %s cover document', async (type) => {
    const out = await buildCoverOnlyDocx(SAMPLE, type, { xml, logo });
    writeFileSync(path.join(OUT, `cover-only-${type}.docx`), out);
    const { zip, text } = await unzip(out);
    for (const name of Object.keys(zip.files))
      if (/\.(xml|rels)$/.test(name)) parse(await text(name));
    const doc = await text('word/document.xml');
    expect(doc.match(/<w:sectPr>/g)).toHaveLength(1);
    expect(zip.file('word/media/cover_logo.png')).toBeTruthy();
  });
});

// Optional: convert with LibreOffice when Writer is installed, and check the text.
const sofficeWorks = (() => {
  try {
    const dir = path.join(os.tmpdir(), `cpg-lo-${process.pid}`);
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'probe.txt'), 'probe');
    execFileSync(
      'soffice',
      ['--headless', '--convert-to', 'pdf', '--outdir', dir, path.join(dir, 'probe.txt')],
      { timeout: 60_000, stdio: 'ignore' },
    );
    return existsSync(path.join(dir, 'probe.pdf'));
  } catch {
    return false;
  }
})();

describe.skipIf(!sofficeWorks)('LibreOffice conversion', () => {
  it.each(Object.keys(FIXTURES))('converts %s with cover to PDF', async (label) => {
    const file = path.join(OUT, `${label.split(' ')[0]}-with-cover.docx`);
    execFileSync('soffice', ['--headless', '--convert-to', 'pdf', '--outdir', OUT, file], {
      timeout: 120_000,
      stdio: 'ignore',
    });
    const pdf = file.replace(/\.docx$/, '.pdf');
    expect(existsSync(pdf)).toBe(true);
    const { pdfPagesText } = await import('../pdfText');
    const pages = await pdfPagesText(new Uint8Array(readFileSync(pdf)));
    expect(pages[0]).toContain('Lab Report');
    expect(pages[0]).toContain('221-15-1234');
  });
});
