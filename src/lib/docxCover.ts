import JSZip from 'jszip';
import generated from '../templates/generated.json';
import type { GeneratedTemplates } from '../templates/types';
import { INCLUDE_LOGO_ON_COVER } from '../config';
import {
  COVER_TITLES,
  INFO_TAB_TWIPS,
  infoBlockLines,
  type CoverData,
  type CoverType,
} from './coverData';
import {
  IMAGE_REL_TYPE,
  NS,
  browserXml,
  elementChildren,
  ensureWChild,
  escapeXml,
  parseXml,
  setWAttr,
  wAttr,
  wChild,
  wDescendants,
  type XmlImpl,
} from './ooxml';

const T = generated as GeneratedTemplates;

export class DocxInvalidError extends Error {
  constructor(detail?: string) {
    super(
      `This file could not be read as a Word document (.docx)${detail ? `: ${detail}` : ''}. Open it in Word and save it again as .docx.`,
    );
    this.name = 'DocxInvalidError';
  }
}

const XML_DECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const LETTER_TWIPS = { w: 12240, h: 15840 };
const W_NS_DECL = `xmlns:w="${NS.w}"`;

export interface DocxOptions {
  includeLogo?: boolean;
  /** DOM implementation (defaults to the browser's). Tests pass @xmldom/xmldom. */
  xml?: XmlImpl;
}

// ---------- cover XML ----------

function runXml(text: string, size: number, bold: boolean): string {
  const half = size * 2;
  const rPr =
    `<w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="Times New Roman" w:cs="Times New Roman"/>` +
    (bold ? '<w:b/><w:bCs/>' : '<w:b w:val="0"/><w:bCs w:val="0"/>') +
    `<w:color w:val="000000"/><w:sz w:val="${half}"/><w:szCs w:val="${half}"/></w:rPr>`;
  if (text === '\t') return `<w:r>${rPr}<w:tab/></w:r>`;
  return `<w:r>${rPr}<w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r>`;
}

/** The student info block as WordprocessingML paragraphs. `sectPr` goes into the last one. */
export function infoParagraphsXml(data: CoverData, sectPrXml = ''): string[] {
  const lines = infoBlockLines(data);
  return lines.map((line, i) => {
    const tabs =
      line.segments.length > 1
        ? `<w:tabs><w:tab w:val="left" w:pos="${INFO_TAB_TWIPS}"/></w:tabs>`
        : '';
    const markRPr =
      `<w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="Times New Roman" w:cs="Times New Roman"/>` +
      `<w:b/><w:bCs/><w:color w:val="000000"/><w:sz w:val="${line.size * 2}"/><w:szCs w:val="${line.size * 2}"/></w:rPr>`;
    const pPr =
      `<w:pPr>${tabs}<w:spacing w:before="0" w:after="160" w:line="259" w:lineRule="auto"/>` +
      `<w:ind w:left="0" w:right="0" w:firstLine="0"/><w:jc w:val="left"/>${markRPr}` +
      `${i === lines.length - 1 ? sectPrXml : ''}</w:pPr>`;
    const runs = line.segments
      .map((seg, si) => {
        let s = si > 0 ? runXml('\t', line.size, true) : '';
        s += runXml(seg.label, line.size, true);
        if (seg.value) s += runXml(seg.value, line.size, seg.valueBold);
        return s;
      })
      .join('');
    return `<w:p ${W_NS_DECL}>${pPr}${runs}</w:p>`;
  });
}

/** Section properties for the cover: same paper as the student's document, table centred, no header/footer. */
export function coverSectPrXml(pageW: number, pageH: number): string {
  const tableW = T.covers.theory.table.widthTwips;
  const indent = T.covers.theory.table.indentTwips; // negative (−215)
  const side = Math.max(360, Math.round((pageW - tableW) / 2 - indent));
  return (
    `<w:sectPr><w:pgSz w:w="${pageW}" w:h="${pageH}"/>` +
    `<w:pgMar w:top="1440" w:right="${side}" w:bottom="1440" w:left="${side}" w:header="720" w:footer="720" w:gutter="0"/>` +
    `<w:cols w:space="720"/><w:docGrid w:linePitch="360"/></w:sectPr>`
  );
}

/** All top-level cover elements as XML strings (each self-contained with its xmlns declarations). */
export function coverXml(
  data: CoverData,
  type: CoverType,
  opts: {
    includeLogo: boolean;
    relId: string;
    docPrId: number;
    pageW: number;
    pageH: number;
    sectPrInBody: boolean;
  },
): string[] {
  const tpl = T.covers[type];
  const top = (opts.includeLogo ? tpl.topXml : tpl.topXmlNoLogo).map((x, i) => {
    if (i !== 0) return x;
    return x
      .replace(`r:embed="${T.logo.relId}"`, `r:embed="${opts.relId}"`)
      .replace(/<wp:docPr id="\d+"/, `<wp:docPr id="${opts.docPrId}"`);
  });
  const sect = coverSectPrXml(opts.pageW, opts.pageH);
  const info = infoParagraphsXml(data, opts.sectPrInBody ? '' : sect);
  return [...top, ...info];
}

// ---------- splicing into a .docx ----------

function partDir(partPath: string): string {
  const i = partPath.lastIndexOf('/');
  return i < 0 ? '' : partPath.slice(0, i + 1);
}

function relsPathFor(partPath: string): string {
  const dir = partDir(partPath);
  const name = partPath.slice(dir.length);
  return `${dir}_rels/${name}.rels`;
}

async function mainDocumentPath(zip: JSZip, xml: XmlImpl): Promise<string> {
  const rootRels = await zip.file('_rels/.rels')?.async('string');
  if (rootRels) {
    const doc = parseXml(xml, rootRels, '_rels/.rels');
    for (const r of Array.from(doc.getElementsByTagName('Relationship'))) {
      if (/\/officeDocument$/.test(r.getAttribute('Type') ?? '')) {
        const target = (r.getAttribute('Target') ?? '').replace(/^\//, '');
        if (zip.file(target)) return target;
      }
    }
  }
  if (zip.file('word/document.xml')) return 'word/document.xml';
  throw new DocxInvalidError('no main document part');
}

/** Page size of the first section, in portrait (the cover is always portrait). */
function firstSectionPage(body: Element): { w: number; h: number; sectPr: Element | null } {
  let sectPr: Element | null = null;
  for (const el of elementChildren(body)) {
    if (el.namespaceURI === NS.w && el.localName === 'p') {
      const s = wChild(wChild(el, 'pPr') ?? el, 'sectPr');
      if (s) {
        sectPr = s;
        break;
      }
    }
    if (el.namespaceURI === NS.w && el.localName === 'sectPr') {
      sectPr = el;
      break;
    }
  }
  sectPr ??= wChild(body, 'sectPr') ?? null;
  const pgSz = sectPr ? wChild(sectPr, 'pgSz') : undefined;
  const w = Number(wAttr(pgSz, 'w')) || LETTER_TWIPS.w;
  const h = Number(wAttr(pgSz, 'h')) || LETTER_TWIPS.h;
  return { w: Math.min(w, h), h: Math.max(w, h), sectPr };
}

const SECTPR_ORDER = [
  'headerReference',
  'footerReference',
  'footnotePr',
  'endnotePr',
  'type',
  'pgSz',
  'pgMar',
  'paperSrc',
  'pgBorders',
  'lnNumType',
  'pgNumType',
  'cols',
  'formProt',
  'vAlign',
  'noEndnote',
  'titlePg',
  'textDirection',
  'bidi',
  'rtlGutter',
  'docGrid',
  'printerSettings',
  'sectPrChange',
];

/**
 * The student's first section must start on a new page and keep its own page numbering
 * (their first page stays page 1), now that a cover section comes before it.
 */
function fixStudentSection(sectPr: Element | null): void {
  if (!sectPr) return;
  const type = wChild(sectPr, 'type');
  if (type && wAttr(type, 'val') === 'continuous') setWAttr(type, 'val', 'nextPage');
  const pgNum = ensureWChild(sectPr, 'pgNumType', SECTPR_ORDER);
  if (!wAttr(pgNum, 'start')) setWAttr(pgNum, 'start', '1');
}

function uniqueId(taken: Set<string>, base: string): string {
  if (!taken.has(base)) return base;
  for (let i = 2; ; i++)
    if (!taken.has(`${base.replace(/\d+$/, '')}${i}`)) return `${base.replace(/\d+$/, '')}${i}`;
}

async function maxDocPrId(zip: JSZip, xml: XmlImpl, docXml: Document): Promise<number> {
  let max = 0;
  const scan = (d: Document) => {
    for (const el of Array.from(d.getElementsByTagNameNS(NS.wp, 'docPr'))) {
      max = Math.max(max, Number(el.getAttribute('id')) || 0);
    }
  };
  scan(docXml);
  const others = Object.keys(zip.files).filter((n) => /^word\/(header|footer)\d*\.xml$/.test(n));
  for (const n of others) {
    try {
      scan(parseXml(xml, await zip.file(n)!.async('string'), n));
    } catch {
      /* a broken header is not our problem */
    }
  }
  return max;
}

function ensurePngContentType(ctXml: string, xml: XmlImpl): string {
  const doc = parseXml(xml, ctXml, '[Content_Types].xml');
  const root = doc.documentElement;
  const has = Array.from(root.getElementsByTagName('Default')).some(
    (d) => (d.getAttribute('Extension') ?? '').toLowerCase() === 'png',
  );
  if (has) return ctXml;
  const el = doc.createElementNS(NS.ct, 'Default');
  el.setAttribute('Extension', 'png');
  el.setAttribute('ContentType', 'image/png');
  const firstOverride = Array.from(root.childNodes).find(
    (n) => n.nodeType === 1 && (n as Element).localName === 'Override',
  );
  root.insertBefore(el, firstOverride ?? null);
  return withDecl(new xml.XMLSerializer().serializeToString(doc));
}

function withDecl(s: string): string {
  return s.startsWith('<?xml') ? s : XML_DECL + s;
}

/**
 * Insert the cover page at the start of the student's .docx and return the new file.
 * Only document.xml, its .rels, [Content_Types].xml and one new media file change;
 * every other part of the package is left as it is.
 */
export async function buildDocxWithCover(
  userDocx: ArrayBuffer | Uint8Array | Blob,
  data: CoverData,
  type: CoverType,
  opts: DocxOptions & { logo: Uint8Array },
): Promise<Uint8Array> {
  const xml = opts.xml ?? browserXml();
  const includeLogo = opts.includeLogo ?? INCLUDE_LOGO_ON_COVER;
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(userDocx);
  } catch {
    throw new DocxInvalidError('it is not a valid zip archive');
  }
  const docPath = await mainDocumentPath(zip, xml);
  const relsPath = relsPathFor(docPath);
  const docString = await zip.file(docPath)!.async('string');
  let doc: Document;
  try {
    doc = parseXml(xml, docString, docPath);
  } catch (e) {
    throw new DocxInvalidError((e as Error).message);
  }
  const body = wDescendants(doc, 'body')[0];
  if (!body) throw new DocxInvalidError('the document has no body');

  // Relationship for the logo, with an id and media name that don't clash.
  const relsString =
    (await zip.file(relsPath)?.async('string')) ??
    `${XML_DECL}<Relationships xmlns="${NS.rels}"></Relationships>`;
  const rels = parseXml(xml, relsString, relsPath);
  const relEls = Array.from(rels.getElementsByTagName('Relationship'));
  const relId = uniqueId(new Set(relEls.map((r) => r.getAttribute('Id') ?? '')), T.logo.relId);
  const mediaDir = `${partDir(docPath)}media/`;
  let mediaName = 'cover_logo.png';
  for (let i = 2; zip.file(mediaDir + mediaName); i++) mediaName = `cover_logo_${i}.png`;

  const page = firstSectionPage(body);
  const maxId = await maxDocPrId(zip, xml, doc);
  const docPrId = maxId < 90001 ? 90001 : maxId + 1;

  const parts = coverXml(data, type, {
    includeLogo,
    relId,
    docPrId,
    pageW: page.w,
    pageH: page.h,
    sectPrInBody: false,
  });
  const first = body.firstChild;
  for (const part of parts) {
    const frag = parseXml(xml, part, 'cover fragment').documentElement;
    body.insertBefore(doc.importNode(frag, true), first);
  }
  fixStudentSection(page.sectPr);

  zip.file(docPath, withDecl(new xml.XMLSerializer().serializeToString(doc)));

  if (includeLogo) {
    const rel = rels.createElementNS(NS.rels, 'Relationship');
    rel.setAttribute('Id', relId);
    rel.setAttribute('Type', IMAGE_REL_TYPE);
    rel.setAttribute('Target', `media/${mediaName}`);
    rels.documentElement.appendChild(rel);
    zip.file(relsPath, withDecl(new xml.XMLSerializer().serializeToString(rels)));
    zip.file(mediaDir + mediaName, opts.logo);
    const ct = await zip.file('[Content_Types].xml')?.async('string');
    if (!ct) throw new DocxInvalidError('[Content_Types].xml is missing');
    zip.file('[Content_Types].xml', ensurePngContentType(ct, xml));
  }

  return zip.generateAsync({
    type: 'uint8array',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
}

/** A one-page .docx with only the cover, for students who want to edit it in Word. */
export async function buildCoverOnlyDocx(
  data: CoverData,
  type: CoverType,
  opts: DocxOptions & { logo: Uint8Array; page?: { w: number; h: number } },
): Promise<Uint8Array> {
  const includeLogo = opts.includeLogo ?? INCLUDE_LOGO_ON_COVER;
  const page = opts.page ?? LETTER_TWIPS;
  const relId = T.logo.relId;
  const parts = coverXml(data, type, {
    includeLogo,
    relId,
    docPrId: 90001,
    pageW: page.w,
    pageH: page.h,
    sectPrInBody: true,
  });
  // Strip per-element namespace declarations; the root declares them once.
  const inner = parts
    .map((p) => p.replace(/^(<w:(?:p|tbl))((?:\s+xmlns:\w+="[^"]*")+)/, '$1'))
    .join('');
  const documentXml =
    XML_DECL +
    `<w:document xmlns:w="${NS.w}" xmlns:r="${NS.r}" xmlns:wp="${NS.wp}" xmlns:a="${NS.a}" xmlns:pic="${NS.pic}">` +
    `<w:body>${inner}${coverSectPrXml(page.w, page.h)}</w:body></w:document>`;

  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    XML_DECL +
      `<Types xmlns="${NS.ct}">` +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Default Extension="png" ContentType="image/png"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
      '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
      '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
      '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>' +
      '</Types>',
  );
  zip.file(
    '_rels/.rels',
    XML_DECL +
      `<Relationships xmlns="${NS.rels}">` +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
      '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>' +
      '</Relationships>',
  );
  zip.file('word/document.xml', documentXml);
  zip.file(
    'word/_rels/document.xml.rels',
    XML_DECL +
      `<Relationships xmlns="${NS.rels}">` +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
      (includeLogo
        ? `<Relationship Id="${relId}" Type="${IMAGE_REL_TYPE}" Target="media/cover_logo.png"/>`
        : '') +
      '</Relationships>',
  );
  zip.file(
    'word/styles.xml',
    XML_DECL +
      `<w:styles xmlns:w="${NS.w}"><w:docDefaults><w:rPrDefault><w:rPr>` +
      '<w:rFonts w:ascii="Arial" w:eastAsia="Arial" w:hAnsi="Arial" w:cs="Arial"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="en-US" w:eastAsia="en-US" w:bidi="ar-SA"/>' +
      '</w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>' +
      '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>' +
      '<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:uiPriority w:val="99"/><w:semiHidden/><w:unhideWhenUsed/>' +
      '<w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>' +
      '</w:styles>',
  );
  const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  zip.file(
    'docProps/core.xml',
    XML_DECL +
      '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
      `<dc:title>${escapeXml(`${data.courseCode} - ${COVER_TITLES[type]} - ${data.studentId}`)}</dc:title>` +
      `<dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified>` +
      '</cp:coreProperties>',
  );
  zip.file(
    'docProps/app.xml',
    XML_DECL +
      '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Cover Page Generator</Application></Properties>',
  );
  if (includeLogo) zip.file('word/media/cover_logo.png', opts.logo);
  return zip.generateAsync({
    type: 'uint8array',
    compression: 'DEFLATE',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
}
