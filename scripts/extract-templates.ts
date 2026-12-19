/**
 * Reads templates/All Required Cover pages.docx and writes
 *   src/templates/generated.json  (cleaned cover XML + table structure for the PDF renderer)
 *   src/templates/logo.png        (the DIU logo used on the cover pages)
 *
 * Run: npm run extract (also runs automatically before `npm run build`).
 * Fails loudly if the template's structure is not what the app expects.
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';
import fontkit from '@pdf-lib/fontkit';
import { DOMParser, XMLSerializer } from '@xmldom/xmldom';
import {
  NS,
  PPR_ORDER,
  RPR_ORDER,
  TBLPR_ORDER,
  elementChildren,
  ensureFirstWChild,
  ensureWChild,
  parseXml,
  setWAttr,
  wAttr,
  wChild,
  wChildren,
  wDescendants,
  wText,
  type XmlImpl,
} from '../src/lib/ooxml.ts';
import type {
  CoverTemplate,
  CoverType,
  FontFamily,
  GeneratedTemplates,
  OutlineFontData,
  OutlineGlyph,
  TemplateCell,
  TemplateRow,
  TemplateTable,
} from '../src/templates/types.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC_DOCX = path.join(ROOT, 'templates', 'All Required Cover pages.docx');
const OUT_JSON = path.join(ROOT, 'src', 'templates', 'generated.json');
const OUT_LOGO = path.join(ROOT, 'src', 'templates', 'logo.png');
const CARLITO = {
  regular: path.join(ROOT, 'templates', 'fonts', 'Carlito-Regular.ttf'),
  bold: path.join(ROOT, 'templates', 'fonts', 'Carlito-Bold.ttf'),
};

export const LOGO_REL_ID = 'rIdCoverLogo1';
const xml = { DOMParser, XMLSerializer } as unknown as XmlImpl;

const COVERS: { type: CoverType; title: string; criteria: [string, string][]; total: string }[] = [
  {
    type: 'theory',
    title: 'Theory Assignment Report',
    criteria: [
      ['Level of Content', '1'],
      ['Development', '2'],
      ['Spelling & Grammar', '1'],
      ['Organisation and Formatting', '1'],
    ],
    total: '5',
  },
  {
    type: 'labPerformance',
    title: 'Lab Performance Report',
    criteria: [
      ['Understanding', '3'],
      ['Analysis', '4'],
      ['Implementation', '8'],
      ['Report Writing', '10'],
    ],
    total: '10',
  },
  {
    type: 'labReport',
    title: 'Lab Report',
    criteria: [
      ['Understanding', '3'],
      ['Analysis', '4'],
      ['Implementation', '8'],
      ['Report Writing', '10'],
    ],
    total: '25',
  },
  {
    type: 'labFinal',
    title: 'Lab Final',
    criteria: [
      ['Understanding/Analysis', '10'],
      ['Implementation', '15'],
      ['Accuracy', '10'],
      ['Task Efficiency', '5'],
    ],
    total: '40',
  },
];

/** Namespaces allowed in the cleaned output. Anything else means the template changed. */
const ALLOWED_PREFIXES: Record<string, string> = {
  w: NS.w,
  r: NS.r,
  wp: NS.wp,
  a: NS.a,
  pic: NS.pic,
};

function fail(msg: string): never {
  throw new Error(`[extract-templates] ${msg}`);
}

function isEmptyParagraph(el: Element): boolean {
  return (
    el.localName === 'p' && wText(el).trim() === '' && wDescendants(el, 'drawing').length === 0
  );
}

/** Remove w14/wp14/rsid attributes, bookmarks, lastRenderedPageBreak, tblStyle, proofErr. */
function scrub(el: Element): void {
  const all = [el, ...Array.from(el.getElementsByTagName('*'))];
  for (const e of all) {
    for (const attr of Array.from(e.attributes)) {
      const name = attr.name;
      if (/^(w14|wp14|w15|w16[a-z]*):/.test(name) || /^w:rsid/.test(name)) {
        e.removeAttributeNode(attr);
      }
    }
  }
  const drop = ['bookmarkStart', 'bookmarkEnd', 'lastRenderedPageBreak', 'tblStyle', 'proofErr'];
  for (const local of drop) for (const e of wDescendants(el, local)) e.parentNode!.removeChild(e);
}

/** Make paragraph/run formatting explicit so the cover doesn't inherit the student's styles. */
function normalizeFormatting(el: Element): void {
  const paragraphs = el.localName === 'p' ? [el] : wDescendants(el, 'p');
  for (const p of paragraphs) {
    const pPr = ensureFirstWChild(p, 'pPr');
    const spacing = ensureWChild(pPr, 'spacing', PPR_ORDER);
    // Template defaults (docDefaults): before 0, after 0, line 276 auto.
    if (!wAttr(spacing, 'before')) setWAttr(spacing, 'before', '0');
    if (!wAttr(spacing, 'after')) setWAttr(spacing, 'after', '0');
    if (!wAttr(spacing, 'line')) setWAttr(spacing, 'line', '276');
    if (!wAttr(spacing, 'lineRule')) setWAttr(spacing, 'lineRule', 'auto');
    const ind = ensureWChild(pPr, 'ind', PPR_ORDER);
    if (!wAttr(ind, 'left')) setWAttr(ind, 'left', '0');
    if (!wAttr(ind, 'right')) setWAttr(ind, 'right', '0');
    if (!wAttr(ind, 'firstLine') && !wAttr(ind, 'hanging')) setWAttr(ind, 'firstLine', '0');
    const jc = ensureWChild(pPr, 'jc', PPR_ORDER);
    if (!wAttr(jc, 'val')) setWAttr(jc, 'val', 'left');
    const markRPr = ensureWChild(pPr, 'rPr', PPR_ORDER);
    normalizeRPr(markRPr);
    for (const r of wChildren(p, 'r')) normalizeRPr(ensureFirstWChild(r, 'rPr'));
  }
}

function normalizeRPr(rPr: Element): void {
  const fonts = ensureWChild(rPr, 'rFonts', RPR_ORDER);
  // Template default font is Arial.
  for (const a of ['ascii', 'hAnsi', 'eastAsia', 'cs'])
    if (!wAttr(fonts, a)) setWAttr(fonts, a, 'Arial');
  const color = ensureWChild(rPr, 'color', RPR_ORDER);
  if (!wAttr(color, 'val')) setWAttr(color, 'val', '000000');
  const sz = ensureWChild(rPr, 'sz', RPR_ORDER);
  if (!wAttr(sz, 'val')) setWAttr(sz, 'val', '22');
  const szCs = ensureWChild(rPr, 'szCs', RPR_ORDER);
  if (!wAttr(szCs, 'val')) setWAttr(szCs, 'val', wAttr(sz, 'val')!);
}

function fixLogo(p: Element, coverIndex: number): void {
  const anchors = Array.from(p.getElementsByTagNameNS(NS.wp, 'anchor'));
  if (anchors.length !== 1)
    fail(`cover ${coverIndex}: expected one anchored logo, found ${anchors.length}`);
  const anchor = anchors[0]!;
  const doc = p.ownerDocument!;
  const posH =
    anchor.getElementsByTagNameNS(NS.wp, 'positionH')[0] ?? fail('logo has no positionH');
  const newPosH = doc.createElementNS(NS.wp, 'wp:positionH');
  newPosH.setAttribute('relativeFrom', 'margin');
  const align = doc.createElementNS(NS.wp, 'wp:align');
  align.appendChild(doc.createTextNode('center'));
  newPosH.appendChild(align);
  anchor.replaceChild(newPosH, posH);
  const docPr = anchor.getElementsByTagNameNS(NS.wp, 'docPr')[0] ?? fail('logo has no docPr');
  docPr.setAttribute('id', String(90001 + coverIndex));
  docPr.setAttribute('name', `Cover logo ${coverIndex + 1}`);
  const blips = Array.from(p.getElementsByTagNameNS(NS.a, 'blip'));
  if (blips.length !== 1) fail(`cover ${coverIndex}: expected one a:blip`);
  const embed = blips[0]!.getAttributeNS(NS.r, 'embed');
  if (embed !== 'rId5') fail(`cover ${coverIndex}: logo relationship is ${embed}, expected rId5`);
  blips[0]!.setAttributeNS(NS.r, 'r:embed', LOGO_REL_ID);
}

/** Collect prefixes used in a subtree and declare them on the root element. */
function declareNamespaces(el: Element): void {
  const used = new Map<string, string>();
  const visit = (e: Element) => {
    if (e.prefix && e.namespaceURI) used.set(e.prefix, e.namespaceURI);
    for (const a of Array.from(e.attributes)) {
      if (a.prefix && a.prefix !== 'xmlns' && a.prefix !== 'xml' && a.namespaceURI) {
        used.set(a.prefix, a.namespaceURI);
      }
    }
    for (const c of elementChildren(e)) visit(c);
  };
  visit(el);
  // Drop nested xmlns declarations; everything is declared once on the root.
  for (const e of [el, ...Array.from(el.getElementsByTagName('*'))]) {
    for (const a of Array.from(e.attributes)) {
      if (a.prefix === 'xmlns' || a.name === 'xmlns') e.removeAttributeNode(a);
    }
  }
  for (const [prefix, uri] of [...used].sort()) {
    if (ALLOWED_PREFIXES[prefix] !== uri)
      fail(`unexpected namespace ${prefix}=${uri} in cover XML`);
    el.setAttributeNS(NS.xmlns, `xmlns:${prefix}`, uri);
  }
}

function serialize(el: Element): string {
  return new XMLSerializer().serializeToString(el as never);
}

function runProps(cell: Element): { bold: boolean; font: FontFamily; size: number } {
  const rPrs = wDescendants(cell, 'rPr');
  const pick = (local: string, attr: string): string | null => {
    for (const r of rPrs) {
      const v = wAttr(wChild(r, local), attr);
      if (v) return v;
    }
    return null;
  };
  const bold = rPrs.some((r) => wChild(r, 'b') && wAttr(wChild(r, 'b'), 'val') !== '0');
  const fontName = pick('rFonts', 'ascii') ?? 'Arial';
  const font: FontFamily =
    fontName === 'Calibri'
      ? 'Calibri'
      : fontName === 'Times New Roman'
        ? 'Times New Roman'
        : 'Arial';
  // Prefer the size of a run that has text; fall back to the paragraph mark.
  let size = 22;
  for (const r of wDescendants(cell, 'r')) {
    if (!wText(r).trim()) continue;
    const s = wAttr(wChild(wChild(r, 'rPr') ?? r, 'sz'), 'val');
    if (s) {
      size = Number(s);
      break;
    }
  }
  return { bold, font, size };
}

function extractTable(tbl: Element, cellMar: TemplateTable['cellMarginTwips']): TemplateTable {
  const tblPr = wChild(tbl, 'tblPr') ?? fail('table has no tblPr');
  const grid = wChildren(wChild(tbl, 'tblGrid') ?? fail('no tblGrid'), 'gridCol').map((g) =>
    Number(wAttr(g, 'w')),
  );
  const widthTwips = Number(wAttr(wChild(tblPr, 'tblW'), 'w'));
  const indentTwips = Number(wAttr(wChild(tblPr, 'tblInd'), 'w') ?? 0);
  const borders = wChild(tblPr, 'tblBorders');
  const borderEighthPts = Number(wAttr(wChild(borders ?? tblPr, 'top'), 'sz') ?? 4);
  const rows: TemplateRow[] = wChildren(tbl, 'tr').map((tr) => {
    const trH = wChild(wChild(tr, 'trPr') ?? tr, 'trHeight');
    const h = Number(wAttr(trH, 'val') ?? 0);
    const rule =
      (wAttr(trH, 'hRule') as TemplateRow['heightRule'] | null) ?? (h ? 'atLeast' : 'auto');
    const cells: TemplateCell[] = wChildren(tr, 'tc').map((tc) => {
      const tcPr = wChild(tc, 'tcPr');
      const paragraphs = wChildren(tc, 'p');
      const firstPPr = wChild(paragraphs[0] ?? tc, 'pPr');
      const ind = wChild(firstPPr ?? tc, 'ind');
      const jc = wAttr(wChild(firstPPr ?? tc, 'jc'), 'val');
      const { bold, font, size } = runProps(tc);
      return {
        paragraphs: paragraphs.map((p) => wText(p).replace(/\s+$/, '')),
        gridSpan: Number(wAttr(wChild(tcPr ?? tc, 'gridSpan'), 'val') ?? 1),
        bold,
        font,
        sizeHalfPts: size,
        align: jc === 'center' ? 'center' : jc === 'right' || jc === 'end' ? 'right' : 'left',
        vAlign:
          (wAttr(wChild(tcPr ?? tc, 'vAlign'), 'val') as TemplateCell['vAlign'] | null) ?? 'top',
        indLeftTwips: Number(wAttr(ind, 'left') ?? 0),
        indRightTwips: Number(wAttr(ind, 'right') ?? 0),
      };
    });
    return { heightTwips: h, heightRule: rule, cells };
  });
  return {
    gridTwips: grid,
    widthTwips,
    indentTwips,
    borderEighthPts,
    cellMarginTwips: cellMar,
    lineTwips: 276,
    rows,
  };
}

function tableNormalCellMargins(stylesXml: string): TemplateTable['cellMarginTwips'] {
  const doc = parseXml(xml, stylesXml, 'styles.xml');
  const styles = wDescendants(doc, 'style');
  const tn = styles.find((s) => wAttr(s, 'type') === 'table' && wAttr(s, 'default') === '1');
  const mar = tn ? wDescendants(tn, 'tblCellMar')[0] : undefined;
  const get = (side: string, alt: string, dflt: number) =>
    Number(
      wAttr(
        wChild(mar ?? doc.documentElement, side) ?? wChild(mar ?? doc.documentElement, alt),
        'w',
      ) ?? dflt,
    );
  return {
    top: mar ? get('top', 'top', 0) : 0,
    left: mar ? get('left', 'start', 108) : 108,
    bottom: mar ? get('bottom', 'bottom', 0) : 0,
    right: mar ? get('right', 'end', 108) : 108,
  };
}

function addCellMarginsAndPrune(tbl: Element, mar: TemplateTable['cellMarginTwips']): void {
  const tblPr = wChild(tbl, 'tblPr')!;
  if (!wChild(tblPr, 'tblCellMar')) {
    const el = ensureWChild(tblPr, 'tblCellMar', TBLPR_ORDER);
    for (const [side, v] of [
      ['top', mar.top],
      ['left', mar.left],
      ['bottom', mar.bottom],
      ['right', mar.right],
    ] as const) {
      const s = tbl.ownerDocument!.createElementNS(NS.w, `w:${side}`);
      setWAttr(s, 'w', String(v));
      setWAttr(s, 'type', 'dxa');
      el.appendChild(s);
    }
  }
}

type FkCommand = { command: string; args: number[] };

/** Outlines (font units, y flipped) and advances for every character of `texts`. */
async function outlineGlyphs(
  fontPath: string,
  texts: string[],
): Promise<{ upm: number; glyphs: Record<string, OutlineGlyph> }> {
  const font = fontkit.create(await readFile(fontPath)) as unknown as {
    unitsPerEm: number;
    glyphForCodePoint(cp: number): { advanceWidth: number; path: { commands: FkCommand[] } };
    hasGlyphForCodePoint(cp: number): boolean;
  };
  const chars = [...new Set(texts.join('') + ' ?')].sort();
  const glyphs: Record<string, OutlineGlyph> = {};
  const n = (v: number) => String(Math.round(v));
  for (const ch of chars) {
    const cp = ch.codePointAt(0)!;
    if (!font.hasGlyphForCodePoint(cp)) fail(`Carlito has no glyph for ${JSON.stringify(ch)}`);
    const g = font.glyphForCodePoint(cp);
    let d = '';
    for (const c of g.path.commands) {
      const a = c.args;
      const pt = (k: number) => `${n(a[k]!)} ${n(-a[k + 1]!)}`;
      if (c.command === 'moveTo') d += `M${pt(0)}`;
      else if (c.command === 'lineTo') d += `L${pt(0)}`;
      else if (c.command === 'quadraticCurveTo') d += `Q${pt(0)} ${pt(2)}`;
      else if (c.command === 'bezierCurveTo') d += `C${pt(0)} ${pt(2)} ${pt(4)}`;
      else if (c.command === 'closePath') d += 'Z';
    }
    glyphs[ch] = { adv: g.advanceWidth, d };
  }
  return { upm: font.unitsPerEm, glyphs };
}

async function carlitoOutlines(covers: Record<CoverType, CoverTemplate>): Promise<OutlineFontData> {
  const regular: string[] = [];
  const bold: string[] = [];
  for (const c of Object.values(covers)) {
    regular.push(c.title);
    for (const row of c.table.rows)
      for (const cell of row.cells)
        if (cell.font === 'Calibri') (cell.bold ? bold : regular).push(...cell.paragraphs);
  }
  for (const f of Object.values(CARLITO)) if (!existsSync(f)) fail(`font not found: ${f}`);
  const r = await outlineGlyphs(CARLITO.regular, regular);
  const b = await outlineGlyphs(CARLITO.bold, bold);
  if (r.upm !== b.upm) fail('Carlito regular/bold have different unitsPerEm');
  return { unitsPerEm: r.upm, regular: r.glyphs, bold: b.glyphs };
}

export async function extract(
  docxPath = SRC_DOCX,
): Promise<{ json: GeneratedTemplates; logo: Uint8Array }> {
  if (!existsSync(docxPath)) fail(`template not found at ${docxPath}`);
  const zip = await JSZip.loadAsync(await readFile(docxPath));
  const docXml =
    (await zip.file('word/document.xml')?.async('string')) ?? fail('no word/document.xml');
  const relsXml =
    (await zip.file('word/_rels/document.xml.rels')?.async('string')) ?? fail('no rels');
  const stylesXml = (await zip.file('word/styles.xml')?.async('string')) ?? fail('no styles.xml');

  const rels = parseXml(xml, relsXml, 'document.xml.rels');
  const logoRel = Array.from(rels.getElementsByTagName('Relationship')).find(
    (r) => r.getAttribute('Id') === 'rId5',
  );
  if (!logoRel || !/image$/.test(logoRel.getAttribute('Type') ?? ''))
    fail('rId5 is not an image relationship');
  const logoPath = 'word/' + (logoRel.getAttribute('Target') ?? '').replace(/^\/?word\//, '');
  const logo = (await zip.file(logoPath)?.async('uint8array')) ?? fail(`logo ${logoPath} missing`);
  const pngW = (logo[16]! << 24) | (logo[17]! << 16) | (logo[18]! << 8) | logo[19]!;
  const pngH = (logo[20]! << 24) | (logo[21]! << 16) | (logo[22]! << 8) | logo[23]!;

  const doc = parseXml(xml, docXml, 'document.xml');
  const body = wDescendants(doc, 'body')[0] ?? fail('no w:body');
  const kids = elementChildren(body);
  const cellMar = tableNormalCellMargins(stylesXml);

  const covers = {} as Record<CoverType, CoverTemplate>;
  let logoExtent: { cx: number; cy: number } | undefined;

  COVERS.forEach((spec, coverIndex) => {
    const titleIdx = kids.findIndex(
      (k) => k.localName === 'p' && wText(k).replace(/\s+/g, ' ').trim() === spec.title,
    );
    if (titleIdx < 0) fail(`title "${spec.title}" not found`);
    const logoP = kids[titleIdx - 3];
    const tbl = kids[titleIdx + 1];
    const blankAfter = kids[titleIdx + 2];
    const semester = kids[titleIdx + 3];
    if (!logoP || wDescendants(logoP, 'drawing').length !== 1)
      fail(`${spec.title}: logo paragraph not 3 above title`);
    if (!isEmptyParagraph(kids[titleIdx - 2]!) || !isEmptyParagraph(kids[titleIdx - 1]!))
      fail(`${spec.title}: expected two empty paragraphs before the title`);
    if (!tbl || tbl.localName !== 'tbl') fail(`${spec.title}: no table after title`);
    if (!blankAfter || !isEmptyParagraph(blankAfter))
      fail(`${spec.title}: no empty paragraph after table`);
    if (!semester || !wText(semester).trim().startsWith('Semester:'))
      fail(`${spec.title}: info block does not start with "Semester:"`);
    const dateLine = kids[titleIdx + 10];
    if (!dateLine || !wText(dateLine).trim().startsWith('Submission Date:'))
      fail(`${spec.title}: info block does not end with "Submission Date:"`);

    const titleP = kids[titleIdx]!;
    const titleSize = Number(wAttr(wDescendants(titleP, 'sz')[0], 'val') ?? 0);
    if (titleSize !== 54) fail(`${spec.title}: title size ${titleSize}, expected 54 (27pt)`);

    const top = kids.slice(titleIdx - 3, titleIdx + 3).map((k) => k.cloneNode(true) as Element);
    const ext = top[0]!.getElementsByTagNameNS(NS.wp, 'extent')[0]!;
    logoExtent = { cx: Number(ext.getAttribute('cx')), cy: Number(ext.getAttribute('cy')) };

    // Table structure (before normalisation, from the original).
    const table = extractTable(tbl, cellMar);
    if (table.gridTwips.join(',') !== '2760,615,1740,1575,1365,1320,1065')
      fail(`${spec.title}: unexpected grid ${table.gridTwips.join(',')}`);
    const criteriaRows = table.rows.slice(3, 7);
    const criteria = criteriaRows.map((r) => ({
      label: (r.cells[0]?.paragraphs.join(' ') ?? '').trim(),
      marks: (r.cells[1]?.paragraphs.join(' ') ?? '').trim(),
    }));
    const expected = spec.criteria.map(([label, marks]) => `${label}=${marks}`).join('|');
    const got = criteria.map((c) => `${c.label}=${c.marks}`).join('|');
    if (expected !== got)
      fail(`${spec.title}: criteria mismatch\n expected ${expected}\n got      ${got}`);
    const total = (table.rows[2]?.cells.at(-1)?.paragraphs.join('') ?? '').trim();
    if (total !== spec.total) fail(`${spec.title}: total ${total}, expected ${spec.total}`);

    for (const el of top) scrub(el);
    fixLogo(top[0]!, coverIndex);
    addCellMarginsAndPrune(
      top.find((e) => e.localName === 'tbl')!,
      cellMar,
    );
    for (const el of top) normalizeFormatting(el);
    for (const el of top) declareNamespaces(el);
    const topXml = top.map(serialize);

    // No-logo variant: same paragraph without the drawing run.
    const noLogo = top[0]!.cloneNode(true) as Element;
    for (const r of wChildren(noLogo, 'r')) noLogo.removeChild(r);
    declareNamespaces(noLogo);
    const topXmlNoLogo = [serialize(noLogo), ...topXml.slice(1)];

    for (const s of topXml) {
      if (/w14:|wp14:|w:rsid|tblStyle|bookmark|lastRenderedPageBreak|rId5"/.test(s))
        fail(`${spec.title}: cleanup incomplete`);
      parseXml(xml, s, `${spec.title} fragment`);
    }

    covers[spec.type] = {
      type: spec.type,
      title: spec.title,
      titleSizeHalfPts: titleSize,
      topXml,
      topXmlNoLogo,
      table,
      criteria,
      total,
    };
  });

  if (!logoExtent) fail('no logo found');
  return {
    json: {
      version: 1,
      source: 'templates/All Required Cover pages.docx',
      carlito: await carlitoOutlines(covers),
      logo: {
        widthEmu: logoExtent.cx,
        heightEmu: logoExtent.cy,
        widthPx: pngW,
        heightPx: pngH,
        relId: LOGO_REL_ID,
      },
      covers,
    },
    logo,
  };
}

async function main() {
  const { json, logo } = await extract();
  await mkdir(path.dirname(OUT_JSON), { recursive: true });
  await writeFile(OUT_JSON, JSON.stringify(json, null, 2) + '\n');
  await writeFile(OUT_LOGO, logo);
  console.log(
    `[extract-templates] wrote ${path.relative(ROOT, OUT_JSON)} (${Object.keys(json.covers).length} covers) and ${path.relative(ROOT, OUT_LOGO)}`,
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e: unknown) => {
    console.error((e as Error).message);
    process.exit(1);
  });
}
