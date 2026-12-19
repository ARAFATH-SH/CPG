import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CoverAssets } from '../src/lib/assets';
import type { CoverData } from '../src/lib/coverData';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function diskAssets(): CoverAssets {
  const f = (p: string) => new Uint8Array(readFileSync(path.join(ROOT, p)));
  return {
    tinos: f('public/fonts/Tinos-Regular.ttf'),
    tinosBold: f('public/fonts/Tinos-Bold.ttf'),
    logo: f('src/templates/logo.png'),
  };
}

export const SAMPLE: CoverData = {
  season: 'Fall',
  year: 2025,
  studentName: 'Ayesha Rahman',
  studentId: '221-15-1234',
  batch: '61',
  section: 'A',
  courseCode: 'CSE221',
  courseName: 'Algorithms',
  teacherName: 'Dr. Jane Doe',
  designation: 'Assistant Professor',
  submissionDate: '2025-11-03',
};
