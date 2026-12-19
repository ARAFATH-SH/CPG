import { describe, expect, it } from 'vitest';
import {
  BLANK_DATE,
  coverDataSchema,
  emptyCoverData,
  formatDate,
  formatSemester,
  infoBlockLines,
  customFileName,
  outputFileName,
  pdfTitle,
} from '../../src/lib/coverData';
import { escapeXml } from '../../src/lib/ooxml';
import { SAMPLE } from '../helpers';

describe('formatting', () => {
  it('formats the semester', () => {
    expect(formatSemester({ season: 'Fall', year: 2025 })).toBe('Fall 2025');
    expect(formatSemester({ season: 'Spring', year: 2026 })).toBe('Spring 2026');
  });

  it('formats dates as DD/MM/YYYY and falls back to the dotted blank', () => {
    expect(formatDate('2025-11-03')).toBe('03/11/2025');
    expect(formatDate(null)).toBe(BLANK_DATE);
    expect(formatDate('')).toBe(BLANK_DATE);
    expect(formatDate('not a date')).toBe(BLANK_DATE);
  });

  it('defaults year to the current year and date to today', () => {
    const d = emptyCoverData(new Date(2027, 0, 9));
    expect(d.year).toBe(2027);
    expect(d.submissionDate).toBe('2027-01-09');
  });

  it('builds the info block in template order', () => {
    const lines = infoBlockLines(SAMPLE);
    expect(lines.map((l) => l.segments.map((s) => s.label.trim()).join('|'))).toEqual([
      'Semester:',
      'Student Name:',
      'Student ID:',
      'Batch:|Section:',
      'Course Code:|Course Name:',
      'Course Teacher Name:',
      'Designation:',
      'Submission Date:',
    ]);
    expect(lines[0]!.size).toBe(18);
    expect(lines[0]!.segments[0]!.value).toBe('Fall 2025');
    expect(lines[7]!.segments[0]!.value).toBe('03/11/2025');
  });

  it('collapses whitespace and newlines in values', () => {
    const lines = infoBlockLines({ ...SAMPLE, studentName: '  A\n  B\tC ' });
    expect(lines[1]!.segments[0]!.value).toBe('A B C');
  });
});

describe('file names and titles', () => {
  it('sanitises the output file name', () => {
    expect(outputFileName(SAMPLE, 'theory', 'pdf')).toBe(
      '221-15-1234_CSE221_Theory_Assignment_Report.pdf',
    );
    expect(
      outputFileName({ studentId: '221/15 x?y', courseCode: 'CSE 221:Lab' }, 'labFinal', 'docx'),
    ).toBe('221_15_x_y_CSE_221_Lab_Lab_Final.docx');
    expect(outputFileName({ studentId: 'Ümit', courseCode: '' }, 'labReport', 'zip')).toBe(
      'Umit_Lab_Report.zip',
    );
  });

  it('keeps a custom file name, minus extensions and characters a disk cannot store', () => {
    expect(customFileName('  My Lab  Report 3 ')).toBe('My Lab Report 3');
    expect(customFileName('Report.pdf')).toBe('Report');
    expect(customFileName('Report v1.2.docx')).toBe('Report v1.2');
    expect(customFileName('a/b\\c:d*e?"f"<g>|h')).toBe('a b c d e f g h');
    expect(customFileName('ল্যাব রিপোর্ট')).toBe('ল্যাব রিপোর্ট'.normalize('NFC'));
    expect(customFileName('../..')).toBe('');
    expect(customFileName(' .pdf ')).toBe('');
    expect(Array.from(customFileName('😀'.repeat(200)))).toHaveLength(80);
  });

  it('makes the PDF title', () => {
    expect(pdfTitle(SAMPLE, 'labReport')).toBe('CSE221 - Lab Report - 221-15-1234');
  });
});

describe('validation', () => {
  it('accepts a complete form and an empty date', () => {
    expect(coverDataSchema.parse({ ...SAMPLE, submissionDate: '' }).submissionDate).toBeNull();
    expect(coverDataSchema.parse({ ...SAMPLE, year: '2025' }).year).toBe(2025);
  });

  it('rejects missing required fields and bad years', () => {
    const r = coverDataSchema.safeParse({ ...SAMPLE, studentId: '  ', year: 25 });
    expect(r.success).toBe(false);
    const paths = r.error!.issues.map((i) => i.path[0]);
    expect(paths).toContain('studentId');
    expect(paths).toContain('year');
  });
});

describe('escapeXml', () => {
  it('escapes markup characters and quotes', () => {
    expect(escapeXml(`Tom & Jerry <"O'Neil">`)).toBe(
      'Tom &amp; Jerry &lt;&quot;O&apos;Neil&quot;&gt;',
    );
  });
  it('removes characters that are illegal in XML', () => {
    expect(escapeXml('a\u0000b\u0008c\u000Bd')).toBe('abcd');
    expect(escapeXml('tab\tand\nnewline')).toBe('tab\tand\nnewline');
  });
});
