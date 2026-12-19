import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { DOMParser } from '@xmldom/xmldom';
import { extract } from '../../scripts/extract-templates';
import type { GeneratedTemplates } from '../../src/templates/types';
import { ROOT } from '../helpers';

const committed = JSON.parse(
  readFileSync(path.join(ROOT, 'src/templates/generated.json'), 'utf8'),
) as GeneratedTemplates;

describe('generated templates', () => {
  it('match a fresh extraction of the template DOCX', async () => {
    const { json, logo } = await extract();
    expect(json).toEqual(committed);
    expect(Buffer.from(logo).equals(readFileSync(path.join(ROOT, 'src/templates/logo.png')))).toBe(
      true,
    );
  });

  it('have the four covers with the expected criteria and totals', () => {
    const c = committed.covers;
    expect(Object.keys(c)).toEqual(['theory', 'labPerformance', 'labReport', 'labFinal']);
    expect(c.theory.criteria.map((x) => `${x.label} ${x.marks}`)).toEqual([
      'Level of Content 1',
      'Development 2',
      'Spelling & Grammar 1',
      'Organisation and Formatting 1',
    ]);
    expect([c.theory.total, c.labPerformance.total, c.labReport.total, c.labFinal.total]).toEqual([
      '5',
      '10',
      '25',
      '40',
    ]);
    expect(c.labFinal.criteria.map((x) => x.label)).toEqual([
      'Understanding/Analysis',
      'Implementation',
      'Accuracy',
      'Task Efficiency',
    ]);
  });

  it('contain clean, self-contained XML fragments', () => {
    for (const cover of Object.values(committed.covers)) {
      expect(cover.topXml).toHaveLength(6);
      for (const frag of [...cover.topXml, ...cover.topXmlNoLogo]) {
        expect(frag).not.toMatch(
          /w14:|wp14:|w:rsid|tblStyle|bookmark|lastRenderedPageBreak|proofErr/,
        );
        expect(frag).not.toMatch(/r:embed="rId5"/);
        const doc = new DOMParser().parseFromString(frag, 'application/xml');
        expect(doc.documentElement!.namespaceURI).toBe(
          'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
        );
      }
      expect(cover.topXml[0]).toContain('r:embed="rIdCoverLogo1"');
      expect(cover.topXml[0]).toContain(
        '<wp:positionH relativeFrom="margin"><wp:align>center</wp:align></wp:positionH>',
      );
      expect(cover.topXml[0]).toMatch(/<wp:docPr id="9000\d"/);
      expect(cover.topXmlNoLogo[0]).not.toContain('<w:drawing');
      // Never the sample student data from the Theory template.
      expect(cover.topXml.join('')).not.toMatch(/Redwan|Fall 2025/);
    }
  });
});
