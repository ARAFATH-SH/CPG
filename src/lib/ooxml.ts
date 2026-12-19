/**
 * Small WordprocessingML helpers that work with any W3C DOM (the browser's DOMParser or @xmldom/xmldom).
 * Kept free of browser-only APIs so the build script and the tests can use it too.
 */

export const NS = {
  w: 'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
  r: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
  wp: 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing',
  a: 'http://schemas.openxmlformats.org/drawingml/2006/main',
  pic: 'http://schemas.openxmlformats.org/drawingml/2006/picture',
  xmlns: 'http://www.w3.org/2000/xmlns/',
  rels: 'http://schemas.openxmlformats.org/package/2006/relationships',
  ct: 'http://schemas.openxmlformats.org/package/2006/content-types',
} as const;

export const IMAGE_REL_TYPE =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image';

/** Minimal DOM surface we rely on, satisfied by both lib.dom and @xmldom/xmldom. */
export interface XmlImpl {
  DOMParser: new () => { parseFromString(s: string, type: string): Document };
  XMLSerializer: new () => { serializeToString(n: Node): string };
}

export function browserXml(): XmlImpl {
  return { DOMParser: globalThis.DOMParser, XMLSerializer: globalThis.XMLSerializer } as XmlImpl;
}

export function parseXml(impl: XmlImpl, xml: string, what = 'XML'): Document {
  let doc: Document;
  try {
    doc = new impl.DOMParser().parseFromString(xml, 'application/xml');
  } catch (e) {
    throw new Error(`${what} is not well-formed: ${(e as Error).message}`, { cause: e });
  }
  const err = doc.getElementsByTagName('parsererror')[0];
  if (err || !doc.documentElement) {
    throw new Error(`${what} is not well-formed: ${err?.textContent ?? 'empty document'}`);
  }
  return doc;
}

export function elementChildren(el: Element | Document): Element[] {
  const out: Element[] = [];
  for (let n = el.firstChild; n; n = n.nextSibling) if (n.nodeType === 1) out.push(n as Element);
  return out;
}

export function wChildren(el: Element, local?: string): Element[] {
  return elementChildren(el).filter(
    (c) => c.namespaceURI === NS.w && (!local || c.localName === local),
  );
}

export function wChild(el: Element, local: string): Element | undefined {
  return wChildren(el, local)[0];
}

export function wDescendants(el: Element | Document, local: string): Element[] {
  return Array.from(el.getElementsByTagNameNS(NS.w, local));
}

export function wAttr(el: Element | undefined, local: string): string | null {
  if (!el) return null;
  return el.getAttributeNS(NS.w, local) || el.getAttribute(`w:${local}`) || null;
}

export function setWAttr(el: Element, local: string, value: string): void {
  el.setAttributeNS(NS.w, `w:${local}`, value);
}

/** Text of a paragraph / cell / any element, joining w:t and turning w:tab into \t. */
export function wText(el: Element): string {
  let s = '';
  const walk = (n: Node) => {
    if (n.nodeType !== 1) return;
    const e = n as Element;
    if (e.namespaceURI === NS.w && e.localName === 't') s += e.textContent ?? '';
    else if (
      e.namespaceURI === NS.w &&
      e.localName === 'tab' &&
      (e.parentNode as Element | null)?.localName === 'r'
    )
      s += '\t';
    else for (let c = e.firstChild; c; c = c.nextSibling) walk(c);
  };
  walk(el);
  return s;
}

/** Schema order of w:pPr children (CT_PPr). Word rejects out-of-order children. */
export const PPR_ORDER = [
  'pStyle',
  'keepNext',
  'keepLines',
  'pageBreakBefore',
  'framePr',
  'widowControl',
  'numPr',
  'suppressLineNumbers',
  'pBdr',
  'shd',
  'tabs',
  'suppressAutoHyphens',
  'kinsoku',
  'wordWrap',
  'overflowPunct',
  'topLinePunct',
  'autoSpaceDE',
  'autoSpaceDN',
  'bidi',
  'adjustRightInd',
  'snapToGrid',
  'spacing',
  'ind',
  'contextualSpacing',
  'mirrorIndents',
  'suppressOverlap',
  'jc',
  'textDirection',
  'textAlignment',
  'textboxTightWrap',
  'outlineLvl',
  'divId',
  'cnfStyle',
  'rPr',
  'sectPr',
  'pPrChange',
];

/** Schema order of w:rPr children (CT_RPr). */
export const RPR_ORDER = [
  'rStyle',
  'rFonts',
  'b',
  'bCs',
  'i',
  'iCs',
  'caps',
  'smallCaps',
  'strike',
  'dstrike',
  'outline',
  'shadow',
  'emboss',
  'imprint',
  'noProof',
  'snapToGrid',
  'vanish',
  'webHidden',
  'color',
  'spacing',
  'w',
  'kern',
  'position',
  'sz',
  'szCs',
  'highlight',
  'u',
  'effect',
  'bdr',
  'shd',
  'fitText',
  'vertAlign',
  'rtl',
  'cs',
  'em',
  'lang',
  'eastAsianLayout',
  'specVanish',
  'oMath',
];

/** Schema order of w:tblPr children (CT_TblPr). */
export const TBLPR_ORDER = [
  'tblStyle',
  'tblpPr',
  'tblOverlap',
  'bidiVisual',
  'tblStyleRowBandSize',
  'tblStyleColBandSize',
  'tblW',
  'jc',
  'tblCellSpacing',
  'tblInd',
  'tblBorders',
  'shd',
  'tblLayout',
  'tblCellMar',
  'tblLook',
  'tblCaption',
  'tblDescription',
  'tblPrChange',
];

/** Get or create a w:* child, inserting it at the schema-correct position. */
export function ensureWChild(parent: Element, local: string, order: string[]): Element {
  const existing = wChild(parent, local);
  if (existing) return existing;
  const doc = parent.ownerDocument!;
  const el = doc.createElementNS(NS.w, `w:${local}`);
  const myIdx = order.indexOf(local);
  if (myIdx < 0) throw new Error(`unknown element w:${local}`);
  const before = elementChildren(parent).find((c) => {
    const i = order.indexOf(c.localName ?? '');
    return i > myIdx;
  });
  parent.insertBefore(el, before ?? null);
  return el;
}

/** Ensure an element (pPr/rPr/tblPr) is the first child of its parent. */
export function ensureFirstWChild(parent: Element, local: string): Element {
  const existing = wChild(parent, local);
  if (existing) return existing;
  const el = parent.ownerDocument!.createElementNS(NS.w, `w:${local}`);
  parent.insertBefore(el, parent.firstChild);
  return el;
}

const XML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&apos;',
};

/** Escape text for XML content and attribute values; strips characters illegal in XML 1.0. */
export function escapeXml(s: string): string {
  return (
    s
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
      .replace(/[&<>"']/g, (c) => XML_ESCAPES[c]!)
  );
}
