# Master prompt: DIU Cover Page Generator

> Copy everything below this line into Claude Code. Put `All Required Cover pages.docx` in the project folder first, at `templates/All Required Cover pages.docx`.

---

## Goal

Build a small, minimal web app for Daffodil International University (DIU) students. A student:

1. Picks a cover page type.
2. Fills in their details.
3. Uploads their assignment or lab report (PDF or DOCX).
4. Downloads the result: the filled cover page as page 1, followed by their whole document, unchanged. They can download it as **PDF, DOCX, or both** (see "Download options").

Cover generation and merging run in the browser. The only server part is one small serverless function that hands out iLovePDF tokens, so DOCX files can be converted to PDF with the **iLovePDF API** (iLoveAPI). Files are only sent to iLovePDF when the student asks for a PDF of a Word document. Otherwise they never leave the computer. No database, no accounts, no analytics. The site is meant to be hosted on **Vercel** (static build + one Vercel Function), and I will deploy it myself. **Do not deploy anything, and do not run `vercel deploy`, `vercel --prod` or any other deploy command. `vercel dev` for local testing is fine.**

## Tech stack

- **Vite + React + TypeScript** (strict mode), built as a static SPA (`npm run build` → `dist/`).
- **Tailwind CSS v4** for styling.
- **pdf-lib** to build the PDF cover page and merge it with the uploaded PDF.
- **@pdf-lib/fontkit** to embed TTF fonts in the PDF, so non-ASCII characters in names don't crash it.
- **JSZip** to open and rewrite DOCX files, which are zip archives of XML.
- **react-hook-form + zod** for form state and validation.
- **Vitest** for unit tests. Use Playwright for one end-to-end smoke test.
- Fonts bundled in `public/fonts/` (no CDN): **Tinos** (metric-compatible with Times New Roman, Apache 2.0) and **Carlito** (metric-compatible with Calibri, OFL), both regular and bold.
- **iLovePDF REST API (iLoveAPI)**, tool `officepdf`, for DOCX → PDF. Docs: https://www.iloveapi.com/docs/api-reference (Markdown: https://www.iloveapi.com/docs/api-reference.md). Read them before writing this part.
- **One Vercel Function** `api/ilovepdf-token.ts` (Node runtime, TypeScript) that keeps the iLovePDF keys secret. Use `vercel dev` for local testing only, never `vercel deploy`.
- Node script `scripts/extract-templates.ts` (run with `tsx`) that reads the template DOCX at build time.
- Use the latest stable version of each package. Add ESLint + Prettier.

## Site design (minimal)

- **No DIU logo or university branding anywhere on the site UI.** Use a plain title like "Cover Page Generator" and one short line under it.
- One centred column, max width about 640px, white background, near-black text, one accent colour, system font stack. Dark mode through `prefers-color-scheme`.
- Step 1 is the cover type, shown as 4 simple selectable cards: Theory Assignment Report, Lab Performance Report, Lab Report, Lab Final.
- Step 2 is the form, then step 3 is the file drop zone, then one big "Generate & Download" button.
- Show a live preview of the cover page (a small rendered thumbnail of page 1 that updates as fields change). Render the PDF cover with pdf-lib and show it in an `<iframe>`/`<object>` with a blob URL, or render it to a canvas with pdf.js if that's simpler.
- Remember the last-used form values in `localStorage` (never the file), so students in the same course don't retype teacher info. Add a "Clear" button.
- Fully usable on a phone. Accessible labels, visible focus, 44px tap targets.
- Footer: one line saying covers are made in the browser, and Word files are sent to iLovePDF only when a PDF is requested. They are deleted from iLovePDF right after conversion.

## Form fields

All fields are plain text unless noted. All are required unless noted.

| Field | Notes |
|---|---|
| Semester | Select Spring / Summer / Fall plus a 4-digit year input (default: current year). Printed as e.g. `Fall 2025`. |
| Student Name | Single line. Allow several comma-separated names for group work. |
| Student ID | e.g. `221-15-xxxx` |
| Batch | |
| Section | |
| Course Code | e.g. `CSE221` |
| Course Name | |
| Course Teacher Name | |
| Designation | Free text with suggestions (datalist): Lecturer, Senior Lecturer, Assistant Professor, Associate Professor, Professor. |
| Submission Date | Optional date picker, default today. Printed as `DD/MM/YYYY`. If empty, print the template's dotted blank `……. /……/…….` |

Upload: accept `.pdf` and `.docx` only, max 50 MB. Reject `.doc` with a friendly message saying "Save it as .docx in Word first". Drag and drop plus click-to-browse.

## The templates (from the DOCX)

`templates/All Required Cover pages.docx` contains 4 cover pages, one after another in the body, on US Letter with 1" margins. Each cover is:

1. A paragraph with the DIU logo (`word/media/image1.png`, 1000×265 px, anchored picture, 2515870×666750 EMU, relationship `rId5`).
2. Two empty paragraphs, then the title paragraph (Calibri 27pt, centred).
3. A marks table "Only for (the) course Teacher" (fixed layout, 7 grid columns of `2760, 615, 1740, 1575, 1365, 1320, 1065` twips, total width 10440, indent −215, single black 0.5pt borders, text Times New Roman bold ~11pt). Rows: header row (merged), column-heading row (Needs Improvement / Developing / Sufficient / Above Average / Total Mark), "Allocate mark & Percentage" row (25% 50% 75% 100% then the total), 4 criteria rows, "Total obtained mark" row, and a tall "Comments" row (1770 twips).
4. An empty paragraph, then the student info block (Times New Roman: "Semester: …" bold 18pt, every other line has a bold 14pt label, and the value in regular 14pt). Batch + Section share one line, and so do Course Code + Course Name, separated by tabs.

Top-level body element ranges in `word/document.xml` (0-based children of `<w:body>`):

| Cover type | Logo…table…blank para | Info block |
|---|---|---|
| Theory Assignment Report | 0–5 | 6–13 |
| Lab Performance Report | 14–19 | 20–27 |
| Lab Report | 28–33 | 34–41 (42–43 are stray empty paragraphs, drop them) |
| Lab Final | 44–49 | 50–57 |

Locate them by title text in the script rather than trusting these indices blindly, and fail loudly if the structure doesn't match.

How the covers differ (only the title and the marks table):

| Cover | Criteria rows (label, marks) | Total |
|---|---|---|
| Theory Assignment Report | Level of Content 1, Development 2, Spelling & Grammar 1, Organisation and Formatting 1 | 5 |
| Lab Performance Report | Understanding 3, Analysis 4, Implementation 8, Report Writing 10 | 10 |
| Lab Report | Understanding 3, Analysis 4, Implementation 8, Report Writing 10 | 25 |
| Lab Final | Understanding/Analysis 10, Implementation 15, Accuracy 10, Task Efficiency 5 | 40 |

The Theory cover in the file has sample data typed in ("Fall 2025", "S. M. Redwan, Nadim Mahmud Rishan, Shab"). Never copy that. The info block is always regenerated from the form.

**The cover pages keep the DIU logo, title and marks table exactly like the template.** Only the website UI is logo-free. Put this behind a single constant `INCLUDE_LOGO_ON_COVER = true` in `src/config.ts`.

## Build-time template extraction (`scripts/extract-templates.ts`)

Runs before `vite build` (`prebuild` script) and writes `src/templates/generated.json` plus `src/templates/logo.png`:

- For each cover: the XML string of the "top" part (logo paragraph → blank paragraph after the table), cleaned:
  - Remove `w:tblStyle` (styles `a7`–`aa` are empty custom styles and won't exist in the student's document).
  - Remove all `w14:*` and `wp14:*` attributes, `w:rsid*` attributes, bookmarks and `w:lastRenderedPageBreak`.
  - Rename the image relationship `rId5` → `rIdCoverLogo1`. Give the `wp:docPr` a high, unique id (e.g. 90001).
  - Replace the logo's horizontal position with `<wp:positionH relativeFrom="margin"><wp:align>center</wp:align></wp:positionH>`.
  - Each top-level element must carry its own `xmlns:*` declarations so it's valid when pasted into any document.
- The table structure as JSON (column widths, row heights, cell texts, spans, font sizes, bold) for the PDF renderer.
- Commit the generated files too, so the app builds without the script.

## Output rules

### PDF upload → PDF download

- Draw the cover page with pdf-lib, matching the template visually: logo centred at the top, title in Carlito 27pt, the marks table drawn from the JSON (lines + text, converting twips to points: 1 pt = 20 twips), then the info block in Tinos.
- Long values must not overflow. Wrap onto the next line (pushing later lines down), and shrink the font down to 11pt at the very least if needed so it stays on one page.
- Page size: match the first page of the uploaded PDF (A4 or Letter). Design the cover on Letter and scale it to fit, centred, when the size differs.
- Merge with `PDFDocument.copyPages`. Keep the student's pages exactly as they are. Handle encrypted PDFs with a clear error message. Set the PDF title metadata to `"<Course Code> - <Cover type> - <Student ID>"`.

### DOCX upload → DOCX download

- Open the DOCX with JSZip, then build the cover XML: cleaned top part + generated info-block paragraphs (same fonts, sizes, bold labels, `spacing after=160 line=259`). Use one explicit tab stop for the Batch/Section and Course Code/Course Name lines instead of a run of default tabs. XML-escape every value.
- End the cover with a paragraph containing its own `w:sectPr` (a section break). Use the same `pgSz` as the student's document, with top/bottom margins of 1440. Set the left/right margins so the 10440-twip table is centred: `(pageWidth − 10440) / 2 + 215`. Don't add any header/footer references, so the cover page has no header, footer or page number. The student's own section keeps its headers, footers and numbering.
- Insert the cover right after `<w:body>` in `word/document.xml`.
- Add `word/media/cover_logo.png`, add the `rIdCoverLogo1` image relationship to `word/_rels/document.xml.rels` (don't clash with existing ids), and make sure `[Content_Types].xml` has a `png` Default.
- Use a real XML parser (DOMParser / `@xmldom/xmldom` in tests) for the document, not regex, and keep every other part of the zip untouched.
- The result must open in **Microsoft Word with no repair prompt**, and also in LibreOffice and Google Docs.

### Download options

After generating, show download buttons based on what was uploaded:

| Uploaded | Buttons |
|---|---|
| DOCX | **Download DOCX** (made in the browser, instant), **Download PDF** (the generated DOCX converted with iLovePDF), and **Download both** (two files, or one ZIP if the browser blocks two downloads) |
| PDF | **Download PDF** (made in the browser). iLovePDF's API has no PDF → Word tool, so there's no full-document DOCX here. Offer **Cover page only (DOCX)** as a secondary link, so the student can edit the cover in Word if they need to. |

Also offer a small "Cover page only" link with PDF and DOCX for every upload type.

The PDF of a Word document must come from converting the **merged DOCX** (cover + student document). Don't convert the student's DOCX and then stick on the pdf-lib cover, so the cover looks the same as in Word.

### iLovePDF integration (DOCX → PDF)

Flow, with the browser uploading straight to iLovePDF so big files don't hit Vercel's ~4.5 MB request body limit:

1. Browser → `POST /api/ilovepdf-token`. The function reads `ILOVEPDF_PUBLIC_KEY` and `ILOVEPDF_SECRET_KEY` from env vars. It gets a token (either `POST https://api.ilovepdf.com/v1/auth` with the public key, or a self-signed HS256 JWT made with the secret key exactly as the official `ilovepdf-nodejs` library does it, with a short `exp` of about 10 minutes). It returns `{ token }`. Never send either key to the browser, and never put them in `VITE_*` env vars.
2. Browser → `GET https://api.ilovepdf.com/v1/start/officepdf` with `Authorization: Bearer <token>` → `{ server, task }`.
3. Browser → `POST https://{server}/v1/upload` (multipart: `task`, `file`) → `{ server_filename }`.
4. Browser → `POST https://{server}/v1/process` with `{ task, tool: "officepdf", files: [{ server_filename, filename }] }`.
5. Browser → `GET https://{server}/v1/download/{task}` → PDF blob.
6. Browser → `DELETE https://{server}/v1/task/{task}` to remove the files right away, in a `finally` block.

Requirements:
- Put all of this in `src/lib/ilovepdf.ts` with typed responses, a 90-second timeout, progress states ("Uploading… Converting… Downloading…") and clear error messages (network error, out of credits, file too large). If conversion fails, still let them download the DOCX.
- The function only accepts `POST` from the site's own origin (check `Origin` against an `ALLOWED_ORIGINS` env var) and returns no-store headers. Add a simple best-effort per-IP rate limit in memory (e.g. 20 tokens per 10 min), and say in the README that it isn't a strong guarantee.
- The free plan gives 2,500 credits a month, and `officepdf` costs 10 credits per file. That's about 250 conversions a month. Show `remaining_credits` (from `/start`) in the browser console only, and say this in the README. Check these numbers in the current pricing page: https://iloveapi.com/pricing
- `.env.example` with `ILOVEPDF_PUBLIC_KEY=`, `ILOVEPDF_SECRET_KEY=`, `ALLOWED_ORIGINS=`. Add `.env*` (except the example) to `.gitignore`.
- README: tell me to turn on the domain filter in the iLovePDF developer console once the domain is known.
- If the keys are missing (local dev without env), hide the PDF button for DOCX uploads and show "PDF conversion not configured".

### File name

`<StudentID>_<CourseCode>_<CoverType>.pdf|.docx`, sanitised.

## Project structure (suggested)

```
templates/All Required Cover pages.docx
scripts/extract-templates.ts
src/config.ts
src/templates/generated.json, logo.png
src/lib/coverData.ts      // types + formatting (semester, date)
src/lib/pdfCover.ts       // draw cover page with pdf-lib
src/lib/mergePdf.ts
src/lib/docxCover.ts      // build cover XML + splice into DOCX
src/components/...        // CoverTypePicker, DetailsForm, FileDrop, Preview
public/fonts/             // Tinos + Carlito TTFs
tests/
```

## Testing (must pass before you say you're done)

- Unit tests for formatting, XML escaping (`&`, `<`, quotes in names), and the docx splice (rels id uniqueness, content types, namespaces present).
- Fixtures: a small Letter PDF, an A4 PDF, a DOCX made in Word style with header/footer and page numbers, a Google Docs-exported DOCX, and a DOCX with images. Generate each output and check:
  - PDF: page count = original + 1, page 1 contains the entered text (use pdf.js text extraction).
  - DOCX: the output unzips, the XML is well-formed, and converting it with LibreOffice headless (`soffice --headless --convert-to pdf`) works if it's installed. Render page 1 to PNG and look at it to compare with the template.
- Visually compare the generated PDF cover with the original template page for each of the 4 types, and fix any spacing differences.
- Playwright smoke test: fill the form, upload a fixture, and check that a download happens.
- iLovePDF: unit-test `src/lib/ilovepdf.ts` against a mocked `fetch` (start → upload → process → download → delete, plus error paths). Add one opt-in live test that runs only when `ILOVEPDF_PUBLIC_KEY` is set, and don't spend credits in normal test runs.

## Deliverables

- Working app, `npm run dev` (UI only), `vercel dev` (UI + token function, for local testing), `npm run build`, `npm test`.
- `README.md`: what it does, how to run it, how to update templates (replace the DOCX and run the extract script), and how to deploy to Vercel (import the repo, framework preset Vite, set the 3 env vars, then set the iLovePDF domain filter). Netlify or GitHub Pages also work, but without PDF conversion for Word files, unless the function is ported. **Write the deploy steps for me to follow myself. Don't deploy.**
