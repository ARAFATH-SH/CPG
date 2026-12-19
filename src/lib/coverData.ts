import { z } from 'zod';
import type { CoverType } from '../templates/types';

export type { CoverType } from '../templates/types';

export const COVER_TYPES: CoverType[] = ['theory', 'labPerformance', 'labReport', 'labFinal'];

/** Exact titles as they appear in the template. */
export const COVER_TITLES: Record<CoverType, string> = {
  theory: 'Theory Assignment Report',
  labPerformance: 'Lab Performance Report',
  labReport: 'Lab Report',
  labFinal: 'Lab Final',
};

export const SEASONS = ['Spring', 'Summer', 'Fall'] as const;
export type Season = (typeof SEASONS)[number];

export const DESIGNATIONS = [
  'Lecturer',
  'Senior Lecturer',
  'Assistant Professor',
  'Associate Professor',
  'Professor',
];

/** The blank that the template prints when no date is given. */
export const BLANK_DATE = '……. /……/…….';

const req = (label: string) =>
  z.string().trim().min(1, `${label} is required`).max(300, `${label} is too long`);

export const coverDataSchema = z.object({
  season: z.enum(SEASONS),
  year: z.coerce
    .number({ message: 'Enter a 4-digit year' })
    .int('Enter a 4-digit year')
    .min(1990, 'Enter a 4-digit year')
    .max(2200, 'Enter a 4-digit year'),
  studentName: req('Student name'),
  studentId: req('Student ID'),
  batch: req('Batch'),
  section: req('Section'),
  courseCode: req('Course code'),
  courseName: req('Course name'),
  teacherName: req('Course teacher name'),
  designation: req('Designation'),
  submissionDate: z
    .string()
    .trim()
    .regex(/^(\d{4}-\d{2}-\d{2})?$/, 'Use a valid date')
    .nullable()
    .transform((v) => (v ? v : null)),
});

export type CoverDataInput = z.input<typeof coverDataSchema>;
export type CoverData = z.output<typeof coverDataSchema>;

export function todayIso(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function emptyCoverData(now = new Date()): CoverData {
  return {
    season: 'Fall',
    year: now.getFullYear(),
    studentName: '',
    studentId: '',
    batch: '',
    section: '',
    courseCode: '',
    courseName: '',
    teacherName: '',
    designation: '',
    submissionDate: todayIso(now),
  };
}

export function formatSemester(d: Pick<CoverData, 'season' | 'year'>): string {
  return `${d.season} ${d.year}`;
}

/** yyyy-mm-dd → DD/MM/YYYY, or the template's dotted blank. */
export function formatDate(iso: string | null | undefined): string {
  if (!iso) return BLANK_DATE;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!m) return BLANK_DATE;
  return `${m[3]}/${m[2]}/${m[1]}`;
}

/** Collapse whitespace (incl. newlines) so every value prints on one logical line. */
export function clean(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

export interface InfoSegment {
  label: string;
  value: string;
  /** Whether the value is printed bold too (only the Semester line). */
  valueBold: boolean;
}

export interface InfoLine {
  /** One segment, or two separated by a tab stop (Batch/Section, Course Code/Course Name). */
  segments: InfoSegment[];
  /** Font size in points. */
  size: 18 | 14;
}

/** Tab stop for two-segment lines, in twips from the left margin (2.5"). Matches the template. */
export const INFO_TAB_TWIPS = 3600;

/** The student info block, shared by the PDF and DOCX renderers. */
export function infoBlockLines(d: CoverData): InfoLine[] {
  const seg = (label: string, value: string, valueBold = false): InfoSegment => ({
    label,
    value: clean(value),
    valueBold,
  });
  return [
    { size: 18, segments: [seg('Semester: ', formatSemester(d), true)] },
    { size: 14, segments: [seg('Student Name: ', d.studentName)] },
    { size: 14, segments: [seg('Student ID: ', d.studentId)] },
    { size: 14, segments: [seg('Batch: ', d.batch), seg('Section: ', d.section)] },
    {
      size: 14,
      segments: [seg('Course Code: ', d.courseCode), seg('Course Name: ', d.courseName)],
    },
    { size: 14, segments: [seg('Course Teacher Name: ', d.teacherName)] },
    { size: 14, segments: [seg('Designation: ', d.designation)] },
    { size: 14, segments: [seg('Submission Date: ', formatDate(d.submissionDate))] },
  ];
}

const FILE_TYPE_NAMES: Record<CoverType, string> = {
  theory: 'Theory_Assignment_Report',
  labPerformance: 'Lab_Performance_Report',
  labReport: 'Lab_Report',
  labFinal: 'Lab_Final',
};

function sanitizePart(s: string): string {
  return clean(s)
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
}

/** `<StudentID>_<CourseCode>_<CoverType>.<ext>`, sanitised. */
export function outputFileName(
  d: Pick<CoverData, 'studentId' | 'courseCode'>,
  type: CoverType,
  ext: 'pdf' | 'docx' | 'zip',
  suffix = '',
): string {
  const parts = [sanitizePart(d.studentId), sanitizePart(d.courseCode), FILE_TYPE_NAMES[type]]
    .filter(Boolean)
    .join('_');
  return `${parts.slice(0, 120)}${suffix}.${ext}`;
}

/**
 * The student's own file name, without an extension. Spaces and any script (e.g. Bangla) are kept;
 * only what Windows, macOS or Linux can't store is removed. Empty means "use the automatic name".
 */
export function customFileName(input: string): string {
  const name = input
    .normalize('NFC')
    .replace(/[\p{Cc}\\/:*?"<>|]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/(\s*\.(pdf|docx?|zip))+$/i, '')
    .replace(/^[.\s]+/, '');
  return Array.from(name)
    .slice(0, 80)
    .join('')
    .replace(/[.\s]+$/, '');
}

export function pdfTitle(d: Pick<CoverData, 'studentId' | 'courseCode'>, type: CoverType): string {
  return `${clean(d.courseCode)} - ${COVER_TITLES[type]} - ${clean(d.studentId)}`;
}
