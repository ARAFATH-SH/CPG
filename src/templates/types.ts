/** Shape of src/templates/generated.json, written by scripts/extract-templates.ts. */

export type CoverType = 'theory' | 'labPerformance' | 'labReport' | 'labFinal';

export type FontFamily = 'Times New Roman' | 'Calibri' | 'Arial';

export interface TemplateCell {
  /** Text of the cell, one entry per paragraph, trailing spaces trimmed. */
  paragraphs: string[];
  gridSpan: number;
  bold: boolean;
  font: FontFamily;
  /** Font size in half-points (24 = 12pt). */
  sizeHalfPts: number;
  align: 'left' | 'center' | 'right';
  vAlign: 'top' | 'center' | 'bottom';
  /** Paragraph indents inside the cell, in twips. */
  indLeftTwips: number;
  indRightTwips: number;
}

export interface TemplateRow {
  /** Minimum height in twips (0 = auto). */
  heightTwips: number;
  heightRule: 'atLeast' | 'exact' | 'auto';
  cells: TemplateCell[];
}

export interface TemplateTable {
  gridTwips: number[];
  widthTwips: number;
  indentTwips: number;
  /** Border width in eighths of a point (4 = 0.5pt). */
  borderEighthPts: number;
  cellMarginTwips: { top: number; left: number; bottom: number; right: number };
  /** Line spacing of cell paragraphs, in 240ths of a line (276 = 1.15). */
  lineTwips: number;
  rows: TemplateRow[];
}

export interface CoverTemplate {
  type: CoverType;
  title: string;
  /** Title font size in half-points. */
  titleSizeHalfPts: number;
  /**
   * The cleaned top part (logo paragraph → blank paragraph after the table),
   * one self-contained XML string per top-level element, each with its own xmlns declarations.
   */
  topXml: string[];
  /** Same as topXml but without the logo drawing (used when INCLUDE_LOGO_ON_COVER is false). */
  topXmlNoLogo: string[];
  table: TemplateTable;
  /** Criteria rows as plain data (label, marks), for tests and documentation. */
  criteria: { label: string; marks: string }[];
  total: string;
}

/** One glyph of the precomputed Carlito outlines. */
export interface OutlineGlyph {
  /** Advance width in font units. */
  adv: number;
  /** SVG path data in font units, y axis already flipped for pdf-lib's drawSvgPath. */
  d: string;
}

/**
 * Carlito (metric-compatible with Calibri) is only used for fixed template text: the titles and
 * the table heading. Instead of shipping the 1.3 MB font to the browser, the build script stores
 * the outlines of just the characters needed.
 */
export interface OutlineFontData {
  unitsPerEm: number;
  regular: Record<string, OutlineGlyph>;
  bold: Record<string, OutlineGlyph>;
}

export interface GeneratedTemplates {
  version: 1;
  source: string;
  carlito: OutlineFontData;
  logo: { widthEmu: number; heightEmu: number; widthPx: number; heightPx: number; relId: string };
  covers: Record<CoverType, CoverTemplate>;
}
