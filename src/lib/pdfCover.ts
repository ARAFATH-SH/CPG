import { PDFDocument, rgb, type PDFFont, type PDFImage, type PDFPage } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import generated from '../templates/generated.json';
import type { GeneratedTemplates, OutlineFontData, TemplateCell } from '../templates/types';
import { INCLUDE_LOGO_ON_COVER } from '../config';
import {
  COVER_TITLES,
  INFO_TAB_TWIPS,
  infoBlockLines,
  type CoverData,
  type CoverType,
} from './coverData';
import type { CoverAssets } from './assets';

const T = generated as GeneratedTemplates;

/** US Letter in points. The cover is designed on Letter and scaled to other sizes when merged. */
export const LETTER = { width: 612, height: 792 } as const;

const twip = (v: number) => v / 20;
const EMU_PER_PT = 12700;

/** Word line heights use the fonts' Windows ascent + descent (Tinos ≙ Times New Roman, Carlito ≙ Calibri). */
const METRICS = {
  tinos: { ascent: 0.8911, descent: 0.2163 },
  carlito: { ascent: 0.9521, descent: 0.2686 },
} as const;

type Family = keyof typeof METRICS;

/** Height of one line in Word with "auto" (multiple) line spacing. `line` is in 240ths. */
function lineHeight(family: Family, size: number, line: number): number {
  const m = METRICS[family];
  return size * (m.ascent + m.descent) * (line / 240);
}

/** Word puts the extra leading of multiple line spacing above the text. */
function baselineOffset(family: Family, size: number, line: number): number {
  return lineHeight(family, size, line) - size * METRICS[family].descent;
}

/** A font we can measure and draw with. */
interface TextFont {
  width(text: string, size: number): number;
  supports(codePoint: number): boolean;
  /** Draw at a baseline in PDF (bottom-up) coordinates. */
  draw(page: PDFPage, text: string, x: number, y: number, size: number): void;
}

interface Fonts {
  tinos: TextFont;
  tinosBold: TextFont;
  carlito: TextFont;
  carlitoBold: TextFont;
}

function pick(fonts: Fonts, family: Family, bold: boolean): TextFont {
  if (family === 'carlito') return bold ? fonts.carlitoBold : fonts.carlito;
  return bold ? fonts.tinosBold : fonts.tinos;
}

/** Embedded (subset) font: real, selectable text. Used for everything the student types. */
function embeddedFont(font: PDFFont): TextFont {
  const set = new Set(font.getCharacterSet());
  return {
    width: (t, size) => font.widthOfTextAtSize(t, size),
    supports: (cp) => set.has(cp),
    draw: (page, t, x, y, size) => page.drawText(t, { x, y, size, font, color: rgb(0, 0, 0) }),
  };
}

/**
 * Carlito drawn from outlines precomputed at build time (see scripts/extract-templates.ts).
 * Carlito is only used for fixed template text (the title and the table heading), so the browser
 * never downloads the font. pdf-lib's subsetting also garbles this Carlito build. An invisible
 * text layer (in Tinos) keeps the words searchable and copyable.
 */
function outlineFont(data: OutlineFontData, bold: boolean, searchable: PDFFont): TextFont {
  const glyphs = bold ? data.bold : data.regular;
  const upm = data.unitsPerEm;
  const glyph = (ch: string) => glyphs[ch] ?? glyphs['?']!;
  const advance = (t: string) => [...t].reduce((s, ch) => s + glyph(ch).adv, 0);
  return {
    width: (t, size) => (advance(t) * size) / upm,
    supports: (cp) => String.fromCodePoint(cp) in glyphs,
    draw: (page, t, x, y, size) => {
      const scale = size / upm;
      let pen = 0;
      for (const ch of t) {
        const g = glyph(ch);
        if (g.d) page.drawSvgPath(g.d, { x: x + pen * scale, y, scale, color: rgb(0, 0, 0) });
        pen += g.adv;
      }
      const sw = searchable.widthOfTextAtSize(t, size);
      const target = pen * scale;
      page.drawText(t, {
        x,
        y,
        size: sw > 0 ? (size * target) / sw : size,
        font: searchable,
        opacity: 0,
      });
    },
  };
}

/** Characters the fonts can't draw are replaced so rendering never throws. */
function safeText(font: TextFont, text: string): string {
  let out = '';
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    out += font.supports(cp) || ch === ' ' ? ch : '?';
  }
  return out;
}

function width(font: TextFont, text: string, size: number): number {
  return font.width(text, size);
}

/** Greedy word wrap. Very long words are broken by character. */
function wrap(
  font: TextFont,
  text: string,
  size: number,
  maxWidth: number,
  firstLineWidth = maxWidth,
): string[] {
  const words = text.split(/ +/).filter(Boolean);
  const lines: string[] = [];
  let cur = '';
  let limit = firstLineWidth;
  const push = () => {
    lines.push(cur);
    cur = '';
    limit = maxWidth;
  };
  for (let word of words) {
    const candidate = cur ? `${cur} ${word}` : word;
    if (width(font, candidate, size) <= limit) {
      cur = candidate;
      continue;
    }
    if (cur) push();
    while (width(font, word, size) > limit) {
      let i = word.length - 1;
      while (i > 1 && width(font, word.slice(0, i), size) > limit) i--;
      lines.push(word.slice(0, i));
      word = word.slice(i);
      limit = maxWidth;
    }
    cur = word;
  }
  if (cur || lines.length === 0) lines.push(cur);
  return lines;
}

/** A positioned piece of text, in top-down page coordinates. */
interface Placed {
  text: string;
  x: number;
  baseline: number;
  font: TextFont;
  size: number;
}

// ---------- info block layout ----------

interface InfoLayout {
  placed: Placed[];
  height: number;
}

function layoutInfo(
  data: CoverData,
  fonts: Fonts,
  left: number,
  colWidth: number,
  top: number,
  scale: number,
): InfoLayout {
  const LINE = 259;
  const AFTER = 8;
  const tab = twip(INFO_TAB_TWIPS);
  const placed: Placed[] = [];
  let y = top;
  const lines = infoBlockLines(data);
  lines.forEach((line, li) => {
    const size = Math.max(11, line.size * scale);
    const lh = lineHeight('tinos', size, LINE);
    const base = baselineOffset('tinos', size, LINE);
    let x = 0;
    let row = 0;
    const newRow = () => {
      row++;
      x = 0;
    };
    line.segments.forEach((seg, si) => {
      if (si > 0) {
        // Tab to 2.5"; if already past it, the next default 0.5" stop; if that doesn't fit, wrap.
        const next = x < tab - 2 ? tab : Math.ceil((x + 2) / 36) * 36;
        const labelW = width(fonts.tinosBold, seg.label.trimEnd(), size);
        if (next + labelW > colWidth) newRow();
        else x = next;
      }
      const pieces: { text: string; bold: boolean }[] = [
        { text: seg.label, bold: true },
        { text: seg.value, bold: seg.valueBold },
      ];
      for (const piece of pieces) {
        const font = piece.bold ? fonts.tinosBold : fonts.tinos;
        const text = safeText(font, piece.text);
        if (!text.trim()) {
          x += width(font, text, size);
          continue;
        }
        const leading = text.startsWith(' ') ? width(font, ' ', size) : 0;
        const trailing = text.endsWith(' ') ? width(font, ' ', size) : 0;
        const wrapped = wrap(font, text.trim(), size, colWidth, colWidth - x - leading);
        wrapped.forEach((t, i) => {
          if (i > 0) newRow();
          const px = i === 0 ? x + leading : x;
          if (t) placed.push({ text: t, x: left + px, baseline: y + row * lh + base, font, size });
          x = px + width(font, t, size);
        });
        x += trailing;
      }
    });
    y += (row + 1) * lh + (li < lines.length - 1 ? AFTER : 0);
  });
  return { placed, height: y - top };
}

// ---------- table layout ----------

interface CellBox {
  cell: TemplateCell;
  x: number;
  w: number;
  lines: { text: string; font: TextFont; size: number }[][];
  contentH: number;
}

function cellFamily(cell: TemplateCell): Family {
  return cell.font === 'Calibri' ? 'carlito' : 'tinos';
}

// ---------- public API ----------

export interface BuildCoverOptions {
  /** Draw the logo (defaults to INCLUDE_LOGO_ON_COVER). */
  includeLogo?: boolean;
}

/**
 * Draw the cover page on a single US Letter page and return the PDF bytes.
 * Use mergeCoverWithPdf() to put it in front of the student's document (scaled to its page size).
 */
export async function buildPdfCover(
  data: CoverData,
  type: CoverType,
  assets: CoverAssets,
  opts: BuildCoverOptions = {},
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const tinos = await doc.embedFont(assets.tinos, { subset: true });
  const tinosBold = await doc.embedFont(assets.tinosBold, { subset: true });
  const fonts: Fonts = {
    tinos: embeddedFont(tinos),
    tinosBold: embeddedFont(tinosBold),
    carlito: outlineFont(T.carlito, false, tinos),
    carlitoBold: outlineFont(T.carlito, true, tinosBold),
  };
  const includeLogo = opts.includeLogo ?? INCLUDE_LOGO_ON_COVER;
  const logo = includeLogo ? await doc.embedPng(assets.logo) : null;
  const page = doc.addPage([LETTER.width, LETTER.height]);
  drawCover(page, fonts, data, type, logo);
  doc.setTitle(`${data.courseCode} - ${COVER_TITLES[type]} - ${data.studentId}`);
  doc.setCreator('Cover Page Generator');
  doc.setProducer('Cover Page Generator (pdf-lib)');
  return doc.save();
}

function drawCover(
  page: PDFPage,
  fonts: Fonts,
  data: CoverData,
  type: CoverType,
  logo: PDFImage | null,
): void {
  const tpl = T.covers[type];
  const table = tpl.table;
  const PH = LETTER.height;
  const black = rgb(0, 0, 0);
  // Margins as in the generated DOCX: the 10440-twip table is centred on the page.
  const marginX = (LETTER.width - twip(table.widthTwips)) / 2 - twip(table.indentTwips);
  const colW = LETTER.width - 2 * marginX;
  const TOP = 72;
  const BOTTOM = PH - 72;

  const text = (p: Placed) => p.font.draw(page, p.text, p.x, PH - p.baseline, p.size);

  let y = TOP;

  // 1. Logo paragraph + two empty paragraphs (Calibri 11pt, line 259, after 160).
  if (logo) {
    const w = T.logo.widthEmu / EMU_PER_PT;
    const h = T.logo.heightEmu / EMU_PER_PT;
    page.drawImage(logo, { x: (LETTER.width - w) / 2, y: PH - y - h, width: w, height: h });
  }
  const blank11 = lineHeight('carlito', 11, 259) + 8;
  y += blank11 * 3;

  // 2. Title (Calibri 27pt, centred).
  const titleSize = tpl.titleSizeHalfPts / 2;
  const title = tpl.title;
  const tw = width(fonts.carlito, title, titleSize);
  text({
    text: title,
    x: marginX + (colW - tw) / 2,
    baseline: y + baselineOffset('carlito', titleSize, 259),
    font: fonts.carlito,
    size: titleSize,
  });
  y += lineHeight('carlito', titleSize, 259) + 8;

  // 3. Marks table.
  const tableX = marginX + twip(table.indentTwips);
  const colX: number[] = [tableX];
  for (const g of table.gridTwips) colX.push(colX.at(-1)! + twip(g));
  const mar = table.cellMarginTwips;
  const rowTops: number[] = [];
  const rowsBoxes: { boxes: CellBox[]; h: number }[] = [];
  for (const row of table.rows) {
    let gi = 0;
    const boxes: CellBox[] = row.cells.map((cell) => {
      const x = colX[gi]!;
      gi += cell.gridSpan;
      const w = colX[gi]! - x;
      const size = cell.sizeHalfPts / 2;
      const font = pick(fonts, cellFamily(cell), cell.bold);
      const inner = w - twip(mar.left + mar.right + cell.indLeftTwips + cell.indRightTwips);
      const lines = cell.paragraphs.map((p) =>
        wrap(font, p.trim(), size, inner).map((t) => ({ text: t, font, size })),
      );
      const lh = lineHeight(cellFamily(cell), size, table.lineTwips);
      const contentH = lines.reduce((s, l) => s + l.length * lh, 0) + twip(mar.top + mar.bottom);
      return { cell, x, w, lines, contentH };
    });
    const minH = twip(row.heightTwips);
    const contentH = Math.max(...boxes.map((b) => b.contentH));
    const h = row.heightRule === 'exact' ? minH : Math.max(minH, contentH);
    rowsBoxes.push({ boxes, h });
  }
  for (const { boxes, h } of rowsBoxes) {
    rowTops.push(y);
    for (const b of boxes) {
      const family = cellFamily(b.cell);
      const size = b.cell.sizeHalfPts / 2;
      const lh = lineHeight(family, size, table.lineTwips);
      const base = baselineOffset(family, size, table.lineTwips);
      const innerL = b.x + twip(mar.left + b.cell.indLeftTwips);
      const innerW = b.w - twip(mar.left + mar.right + b.cell.indLeftTwips + b.cell.indRightTwips);
      let ty = y + twip(mar.top);
      if (b.cell.vAlign === 'center') ty = y + (h - b.contentH) / 2 + twip(mar.top);
      if (b.cell.vAlign === 'bottom') ty = y + h - b.contentH + twip(mar.top);
      for (const para of b.lines) {
        for (const ln of para) {
          if (ln.text) {
            const t = safeText(ln.font, ln.text);
            const lw = width(ln.font, t, size);
            const x =
              b.cell.align === 'center'
                ? innerL + (innerW - lw) / 2
                : b.cell.align === 'right'
                  ? innerL + innerW - lw
                  : innerL;
            text({ text: t, x, baseline: ty + base, font: ln.font, size });
          }
          ty += lh;
        }
      }
    }
    y += h;
  }
  const tableBottom = y;
  // Borders: outer box, every row line, and the vertical lines of each row's cells.
  const bw = table.borderEighthPts / 8;
  const hLine = (x1: number, x2: number, yy: number) =>
    page.drawLine({
      start: { x: x1, y: PH - yy },
      end: { x: x2, y: PH - yy },
      thickness: bw,
      color: black,
    });
  const vLine = (xx: number, y1: number, y2: number) =>
    page.drawLine({
      start: { x: xx, y: PH - y1 },
      end: { x: xx, y: PH - y2 },
      thickness: bw,
      color: black,
    });
  const tableRight = colX.at(-1)!;
  hLine(tableX, tableRight, rowTops[0]!);
  rowsBoxes.forEach(({ boxes, h }, i) => {
    const top = rowTops[i]!;
    hLine(tableX, tableRight, top + h);
    vLine(tableX, top, top + h);
    for (const b of boxes) vLine(b.x + b.w, top, top + h);
  });

  // 4. Empty paragraph after the table (Times New Roman 18pt, line 259, after 160).
  y = tableBottom + lineHeight('tinos', 18, 259) + 8;

  // 5. Info block: wrap long values; shrink (to 11pt at the least) until it fits on the page.
  let layout = layoutInfo(data, fonts, marginX, colW, y, 1);
  for (let scale = 0.97; y + layout.height > BOTTOM && scale >= 0.5; scale -= 0.03) {
    layout = layoutInfo(data, fonts, marginX, colW, y, scale);
  }
  // Still too tall at 11pt (extremely long values): drop lines that would fall off the page.
  const pageLimit = PH - 18;
  for (const p of layout.placed) if (p.baseline <= pageLimit) text(p);
}
