import { expect, test, type Download, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument } from 'pdf-lib';
import JSZip from 'jszip';

const FIX = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'tests',
  'fixtures',
  'files',
);

async function fillForm(page: Page) {
  await page.getByText('Lab Report', { exact: true }).click();
  await page.getByLabel('Season').selectOption('Spring');
  await page.getByLabel('Year').fill('2026');
  await page.getByLabel('Student name').fill('Ayesha Rahman, Tom & Jerry');
  await page.getByLabel('Student ID').fill('221-15-1234');
  await page.getByLabel('Batch').fill('61');
  await page.getByLabel('Section').fill('A');
  await page.getByLabel('Course code').fill('CSE221');
  await page.getByLabel('Course name').fill('Algorithms');
  await page.getByLabel('Course teacher name').fill('Dr. Jane Doe');
  await page.getByLabel('Designation').fill('Lecturer');
}

test('PDF upload → merged PDF download', async ({ page }) => {
  await page.goto('/');
  await expect(
    page.getByRole('heading', { name: 'Put the right cover on your report' }),
  ).toBeVisible();
  await expect(page.locator('img[alt*="Daffodil" i]')).toHaveCount(0);
  await fillForm(page);
  await expect(page.getByRole('img', { name: 'Preview of the cover page' })).toHaveClass(
    /opacity-100/,
    {
      timeout: 20_000,
    },
  );
  await page.getByTestId('file-input').setInputFiles(path.join(FIX, 'letter.pdf'));
  await expect(page.getByText('letter.pdf')).toBeVisible();

  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Generate & Download' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('221-15-1234_CSE221_Lab_Report.pdf');
  const bytes = readFileSync(await download.path());
  const doc = await PDFDocument.load(bytes);
  expect(doc.getPageCount()).toBe(4);
  expect(doc.getTitle()).toBe('CSE221 - Lab Report - 221-15-1234');
  await expect(page.getByRole('heading', { name: 'Your files are ready' })).toBeVisible();
});

test('DOCX upload → DOCX download; PDF conversion shown as not configured without the function', async ({
  page,
}) => {
  await page.goto('/');
  await fillForm(page);
  await page.getByTestId('file-input').setInputFiles(path.join(FIX, 'word-header-footer.docx'));
  await expect(page.getByText('PDF conversion not configured').first()).toBeVisible();
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Generate & Download' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('221-15-1234_CSE221_Lab_Report.docx');
  const zip = await JSZip.loadAsync(readFileSync(await download.path()));
  const xml = await zip.file('word/document.xml')!.async('string');
  expect(xml).toContain('Ayesha Rahman, Tom &amp; Jerry');
  expect(xml).toContain('Spring 2026');
  await expect(page.getByRole('button', { name: 'Download PDF' })).toHaveCount(0);
});

test('rejects .doc files and remembers the form after a reload', async ({ page }) => {
  await page.goto('/');
  await fillForm(page);
  await page.getByTestId('file-input').setInputFiles({
    name: 'old.doc',
    mimeType: 'application/msword',
    buffer: Buffer.from('not really a doc'),
  });
  await expect(page.getByRole('alert')).toContainText('Save it as .docx in Word first');
  await page.waitForTimeout(500);
  await page.reload();
  await expect(page.getByLabel('Student ID')).toHaveValue('221-15-1234');
  await expect(page.getByLabel('Lab Report')).toBeChecked();
  await page.getByRole('button', { name: 'Clear' }).click();
  await expect(page.getByLabel('Student ID')).toHaveValue('');
});

test('shows validation errors and asks for a file', async ({ page }) => {
  await page.goto('/');
  await page.getByText('Theory Assignment Report', { exact: true }).click();
  await page.getByRole('button', { name: 'Generate & Download' }).click();
  await expect(page.getByText('Student ID is required')).toBeVisible();
  await fillForm(page);
  await page.getByRole('button', { name: 'Generate & Download' }).click();
  await expect(page.getByRole('alert')).toContainText('Add your assignment or lab report');
});

/** The file name, and the title PDF viewers show, which is the same unless given. */
async function expectNamed(download: Download, name: string, title = name) {
  expect(download.suggestedFilename()).toBe(`${name}.pdf`);
  const doc = await PDFDocument.load(readFileSync(await download.path()));
  expect(doc.getTitle()).toBe(title);
}

test('downloads use the file name the student typed, also when renamed afterwards', async ({
  page,
}) => {
  await page.goto('/');
  await fillForm(page);
  const name = page.getByLabel('File name');

  // Cover page only, before a report is added.
  await name.fill('Just the cover');
  let download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'PDF', exact: true }).click();
  await expectNamed(await download, 'Just the cover');

  await page.getByTestId('file-input').setInputFiles(path.join(FIX, 'letter.pdf'));
  await name.fill('My Lab Report 3.pdf');
  await expect(page.getByText('Saves as My Lab Report 3.pdf')).toBeVisible();
  download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Generate & Download' }).click();
  await expectNamed(await download, 'My Lab Report 3');

  // Renaming keeps the finished file, so it can be downloaded again straight away.
  await name.fill('Final version');
  download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download PDF' }).click();
  await expectNamed(await download, 'Final version');

  // Empty goes back to the automatic name.
  await name.fill('');
  download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download PDF' }).click();
  await expectNamed(
    await download,
    '221-15-1234_CSE221_Lab_Report',
    'CSE221 - Lab Report - 221-15-1234',
  );
});

test('offers a tap-to-save link in case a phone dropped the download', async ({ page }) => {
  await page.goto('/');
  await fillForm(page);
  await page.getByTestId('file-input').setInputFiles(path.join(FIX, 'letter.pdf'));
  const first = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Generate & Download' }).click();
  await first;
  const link = page.getByRole('link', { name: '221-15-1234_CSE221_Lab_Report.pdf' });
  await expect(link).toBeVisible();
  const again = page.waitForEvent('download');
  await link.click();
  expect((await again).suggestedFilename()).toBe('221-15-1234_CSE221_Lab_Report.pdf');
});
