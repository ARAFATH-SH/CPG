# Agent.md: orchestration plan for the DIU Cover Page Generator

This file explains how to split the work in `master-prompt.md` between agents and run it. `master-prompt.md` is the spec. This file covers **who builds what, in what order, through which shared contracts, and what has to pass before each handoff.** If the two files disagree about product behaviour, `master-prompt.md` is right. Fix this file.

---

## 0. Hard rules (every agent, every phase)

1. **Never deploy.** Do not run `vercel deploy`, `vercel --prod`, `vercel promote`, `netlify deploy`, `gh-pages` or any other publish command. `vercel dev` for local testing is allowed.
2. **Never expose iLovePDF keys.** They are only read in `api/ilovepdf-token.ts` from `process.env`. Never use `VITE_*` for them, never log them, never commit `.env*` (except `.env.example`).
3. **Don't spend iLovePDF credits by accident.** Normal `npm test` uses a mocked `fetch`. The live test runs only when `ILOVEPDF_PUBLIC_KEY` is set **and** `ILOVEPDF_LIVE=1`.
4. **No DIU logo or branding in the site UI.** The logo appears only on the generated cover pages, behind `INCLUDE_LOGO_ON_COVER` in `src/config.ts`.
5. **Never copy the sample student data** in the Theory template ("Fall 2025", "S. M. Redwan…"). The info block is always regenerated from the form.
6. **Stay inside your files** (see §3). If you need a change in a file another agent owns, or in a shared contract, ask the orchestrator. Don't edit it yourself.
7. **Use XML parsers, not regex,** on DOCX XML in app code (`DOMParser` in the browser, `@xmldom/xmldom` in Node/tests). The extraction script may use string cleanup only after it has parsed and located the elements.
8. **Check facts before relying on them:** latest stable package versions (`npm view <pkg> version`), the iLoveAPI docs (https://www.iloveapi.com/docs/api-reference.md) and pricing (https://iloveapi.com/pricing). If they differ from the master prompt, say so in your handoff report.
9. Don't say something is done until its gate (§5) passes. Report failures with the real output.

---

## 1. Prerequisites (orchestrator checks these before Phase 1)

- [ ] `templates/All Required Cover pages.docx` exists. **If it's missing, stop and ask the user.** Nothing in Phases 2–6 can be checked without it.
- [ ] Node ≥ 22 and npm are available.
- [ ] Optional: `soffice` (LibreOffice) for DOCX → PDF checks, and the `vercel` CLI for `vercel dev`. If either is missing, note it and skip the checks that need it. Don't fail the run.
- [ ] Optional: `ILOVEPDF_PUBLIC_KEY` / `ILOVEPDF_SECRET_KEY` in a local `.env` for the opt-in live test.

---

## 2. Agents

| # | Agent | What it does | Reads first |
|---|---|---|---|
| O | **Orchestrator** | Owns this plan, the shared contracts (§4), phase gates and integration. Starts the other agents, reviews their handoffs, settles conflicts. Writes no feature code except the contract files. | Everything |
| A | **Scaffold** | Vite + React + TS strict, Tailwind v4, ESLint + Prettier, Vitest, Playwright, `tsx`, scripts, `.gitignore`, `.env.example`, fonts in `public/fonts/`, `src/config.ts`. | Master prompt: Tech stack |
| B | **Template extractor** | `scripts/extract-templates.ts` → `src/templates/generated.json` + `logo.png`. Wires up `prebuild`. | Master prompt: The templates, Build-time template extraction |
| C | **PDF engine** | `src/lib/pdfCover.ts`, `src/lib/mergePdf.ts`: draws the cover with pdf-lib + fontkit, wraps/shrinks text, scales to the page size, merges, sets metadata, handles encrypted PDFs. | Master prompt: PDF upload → PDF download |
| D | **DOCX engine** | `src/lib/docxCover.ts`: cover XML, info-block paragraphs, section break, rels/content types/media splice, cover-only DOCX. | Master prompt: DOCX upload → DOCX download |
| E | **iLovePDF** | `api/ilovepdf-token.ts` (token, origin check, rate limit, no-store) and `src/lib/ilovepdf.ts` (start → upload → process → download → delete, timeout, progress, errors). | iLoveAPI docs, Master prompt: iLovePDF integration |
| F | **UI** | `src/components/*`, `src/App.tsx`: type picker, form (react-hook-form + zod), file drop, live preview, download buttons, localStorage, dark mode, accessibility. | Master prompt: Site design, Form fields, Download options |
| G | **QA** | Fixtures, unit/integration tests across modules, pdf.js text checks, LibreOffice render checks, visual comparison with the template, Playwright smoke test. | Master prompt: Testing |
| H | **Docs** | `README.md`: run, test, update templates, iLovePDF setup and credits, Vercel deploy steps **for the user to follow**, Netlify/GH Pages caveat. | Whole repo once built |

Agents C, D, E and F can run **in parallel** once the contracts (§4) and Phase 2 are done.

---

## 3. File ownership

| Path | Owner |
|---|---|
| `package.json`, configs (`vite`, `tsconfig*`, `eslint`, `prettier`, `vitest`, `playwright`), `.gitignore`, `.env.example`, `public/fonts/`, `src/config.ts`, `index.html`, `src/main.tsx`, `src/index.css` | A (O may add deps when asked) |
| `src/lib/coverData.ts`, `src/templates/types.ts` (**shared contracts**) | O |
| `scripts/extract-templates.ts`, `src/templates/generated.json`, `src/templates/logo.png` | B |
| `src/lib/pdfCover.ts`, `src/lib/mergePdf.ts`, `src/lib/fonts.ts` | C |
| `src/lib/docxCover.ts`, `src/lib/xml.ts` | D |
| `api/ilovepdf-token.ts`, `src/lib/ilovepdf.ts` | E |
| `src/App.tsx`, `src/components/**`, `src/lib/storage.ts`, `src/lib/download.ts`, `src/lib/fileName.ts` | F |
| `tests/**`, `tests/fixtures/**`, `e2e/**` | G (C/D/E/F write unit tests for their own modules under `tests/unit/<module>.test.ts`) |
| `README.md` | H |
| `templates/All Required Cover pages.docx` | Read-only. Nobody edits it. |

---

## 4. Shared contracts (orchestrator writes these before Phase 3)

Write these as real TypeScript in `src/lib/coverData.ts` and `src/templates/types.ts` so parallel agents compile against the same shapes. Change them only through the orchestrator, and tell every affected agent.

```ts
// src/lib/coverData.ts
export type CoverType = 'theory' | 'labPerformance' | 'labReport' | 'labFinal';
export const COVER_TITLES: Record<CoverType, string>; // exact template titles
export type Season = 'Spring' | 'Summer' | 'Fall';

export interface CoverData {
  season: Season;
  year: number;              // 4 digits
  studentName: string;       // may contain commas (group work)
  studentId: string;
  batch: string;
  section: string;
  courseCode: string;
  courseName: string;
  teacherName: string;
  designation: string;
  submissionDate: string | null; // ISO yyyy-mm-dd, or null → dotted blank
}

export const coverDataSchema: ZodType<CoverData>;
export function formatSemester(d: CoverData): string;          // "Fall 2025"
export function formatDate(iso: string | null): string;        // "DD/MM/YYYY" | "……. /……/……."
export interface InfoLine { segments: { label?: string; value: string }[]; size: 18 | 14; tab?: boolean }
export function infoBlockLines(d: CoverData): InfoLine[];      // one source of truth for PDF + DOCX
```

```ts
// src/templates/types.ts: the shape of generated.json
export interface TemplateCell { text: string; gridSpan: number; vMerge?: 'restart' | 'continue'; bold: boolean; sizeHalfPts: number; align: 'left' | 'center' | 'right' }
export interface TemplateRow { heightTwips: number; heightRule: 'atLeast' | 'exact' | 'auto'; cells: TemplateCell[] }
export interface TemplateTable { gridTwips: number[]; indentTwips: number; borderEighthPts: number; rows: TemplateRow[] }
export interface CoverTemplate {
  type: CoverType;
  title: string;
  titleFont: { family: 'Calibri'; sizeHalfPts: number };
  topXml: string;            // cleaned, self-contained namespaced XML (logo para → blank para after table)
  table: TemplateTable;
  spacing: { beforeTitleParas: number; afterTableParas: number }; // for PDF layout
}
export interface GeneratedTemplates { version: 1; logo: { widthEmu: number; heightEmu: number; relId: 'rIdCoverLogo1' }; covers: Record<CoverType, CoverTemplate> }
```

Module APIs (the owners implement exactly these signatures):

```ts
// C
buildPdfCover(data: CoverData, type: CoverType, pageSize?: { width: number; height: number }): Promise<Uint8Array>
mergeCoverWithPdf(coverPdf: Uint8Array, userPdf: ArrayBuffer, meta: { title: string }): Promise<Uint8Array>
  // throws PdfEncryptedError | PdfInvalidError
// D
buildDocxWithCover(userDocx: ArrayBuffer, data: CoverData, type: CoverType): Promise<Blob>
buildCoverOnlyDocx(data: CoverData, type: CoverType): Promise<Blob>
  // throws DocxInvalidError
// E
isPdfConversionConfigured(): Promise<boolean>   // probes the token endpoint once, caches the result
convertDocxToPdf(file: Blob, filename: string, opts: { onProgress?: (s: 'uploading'|'converting'|'downloading') => void; signal?: AbortSignal }): Promise<Blob>
  // throws IlovepdfError { kind: 'network'|'credits'|'tooLarge'|'timeout'|'notConfigured'|'unknown' }
// F
outputFileName(data: CoverData, type: CoverType, ext: 'pdf'|'docx'|'zip'): string
```

---

## 5. Phases and gates

```
P0 Research ─► P1 Scaffold ─► P2 Extract ─► P3 ┬ C PDF engine ─┐
                                               ├ D DOCX engine ┼─► P4 Integrate ─► P5 QA ─► P6 Docs ─► P7 Final gate
                                               ├ E iLovePDF    ┤
                                               └ F UI shell ───┘
```

### P0: Research (O, or one short research agent)
- Read the iLoveAPI reference (auth, `start/officepdf`, upload, process, download, delete task, error codes, `remaining_credits`) and pricing. Write the facts down in `docs/notes/ilovepdf.md`.
- Get the current stable versions of every package in the stack.
- Open the template DOCX (unzip it) and check the body element ranges and titles against the master prompt.
- **Gate:** notes written. Any mismatch with the master prompt has been flagged to the user if it changes behaviour (e.g. pricing or credit cost).

### P1: Scaffold (A)
- **Gate:** `npm install`, `npm run dev`, `npm run build`, `npm test` (one placeholder test), `npm run lint` all succeed. Fonts are present (Tinos and Carlito, regular and bold) with their licence files. `src/config.ts` exports `INCLUDE_LOGO_ON_COVER = true`.

### P2: Template extraction (B) — blocks C and D
- Find covers by title text. Check the ranges. **Throw a descriptive error** if the structure doesn't match.
- Apply every cleanup rule (tblStyle, w14/wp14, rsid, bookmarks, lastRenderedPageBreak, `rId5 → rIdCoverLogo1`, `docPr id` 90001+, centred `positionH`, per-element `xmlns:*`). Drop the stray paragraphs 42–43.
- **Gate:** the script runs from `prebuild`. `generated.json` matches `GeneratedTemplates`. A test confirms that every `topXml` parses on its own, has no `w14:`/`wp14:`/`w:rsid`/`tblStyle`/bookmark, references only `rIdCoverLogo1`, and that the criteria and totals for all 4 covers match the master prompt's table. Generated files are committed.

### P3: Parallel build (C, D, E, F)
Start all four at once, each with: the master prompt section, §0, its row in §3, and the §4 contracts.

- **C, PDF engine. Gate:** unit tests for wrap/shrink (minimum 11pt, always one page), scaling Letter → A4, non-ASCII names, the encrypted-PDF error, title metadata, page count = original + 1.
- **D, DOCX engine. Gate:** unit tests for XML escaping (`&`, `<`, `>`, `"`, `'`), rels id uniqueness when `rIdCoverLogo1` already exists, png Default added only once, namespaces declared, `sectPr` margins `(pageWidth − 10440)/2 + 215`, no header/footer refs in the cover section, untouched zip entries are byte-identical.
- **E, iLovePDF. Gate:** mocked-`fetch` tests for the happy path and for network, 401, out of credits, too large, timeout (90 s, using fake timers) and delete-in-`finally`. Function tests: rejects non-POST, rejects a bad Origin, rate limit kicks in, `Cache-Control: no-store`, keys never appear in the response. The opt-in live test is skipped by default.
- **F, UI shell. Gate:** all steps render using stub engine functions. Zod validation messages work. localStorage save, restore and Clear work. `.doc` is rejected with the exact friendly message, and files over 50 MB are rejected. Dark mode works, 44px tap targets, labels and focus rings visible. No logo in the UI.

### P4: Integration (O + F)
- Replace the stubs with the real C/D/E modules. Hook up the live preview (debounced `buildPdfCover` → blob URL, revoking the old URLs). Hook up the download matrix: DOCX → DOCX / PDF (converted from the **merged** DOCX) / both (zip fallback). PDF → PDF + cover-only DOCX. "Cover page only" PDF + DOCX for every upload type. If the PDF conversion fails, the DOCX can still be downloaded. "PDF conversion not configured" shows when there are no keys.
- **Gate:** `npm run build` with no errors or type errors. Manual run through all 4 cover types × both upload types in `npm run dev`. `vercel dev` works if the CLI is installed.

### P5: QA (G)
- Fixtures: Letter PDF, A4 PDF, Word-style DOCX with header/footer and page numbers, Google Docs-exported DOCX, DOCX with images. Make them with scripts in `tests/fixtures/make-*.ts` where you can, and commit both the outputs and the scripts.
- Checks: pdf.js text extraction finds the entered values on page 1. Page counts are right. The DOCX output unzips and its XML is well-formed. `soffice --headless --convert-to pdf` succeeds (skip if not installed). Render page 1 to PNG for each of the 4 types for both the PDF and DOCX paths, put them next to the template renders, and **look at them**. Send spacing differences back to C or D with screenshots and coordinates, then check again.
- Playwright: fill the form → upload a fixture → a download happens, with the right file name.
- **Gate:** `npm test` and `npx playwright test` pass. Visual-diff notes saved in `docs/notes/visual-qa.md` with the remaining differences, if any.

### P6: Docs (H)
- README covering everything listed in the master prompt's Deliverables, plus: the iLovePDF domain filter, credits maths (from the P0 notes), rate-limit caveat, the privacy statement, and how to run the live test on purpose.
- **Gate:** every command in the README has been run and works. No deploy command is written as something the agent ran.

### P7: Final gate (O)
- [ ] `npm run lint`, `npm run build`, `npm test`, `npx playwright test` all pass from a clean checkout (`rm -rf node_modules dist && npm ci`).
- [ ] `git grep -nE "ILOVEPDF_(PUBLIC|SECRET)_KEY" -- src` returns nothing (keys are only referenced under `api/`).
- [ ] No `.env` committed. `.env.example` has the 3 variables.
- [ ] No deploy was run. Nothing was published.
- [ ] Final report to the user: what was built, test results (real output), skipped checks and why, known visual differences, and anything that differed from the master prompt.

---

## 6. Handoff report format (every agent, at the end of its task)

```
Agent: <letter/name>   Phase: <P#>
Files changed: <list>
Contract changes requested: <none | details>
Gate checks: <each check → pass/fail + command + key output>
Skipped: <what and why>
Deviations from master-prompt.md: <none | details + reason>
Open issues for other agents: <agent → issue>
```

The orchestrator does not move to the next phase while any gate check says fail or a contract change is still open.

---

## 7. When to escalate to the user

- The template DOCX is missing, or its structure doesn't match and can't be resolved by matching titles.
- iLoveAPI behaviour or pricing differs from the master prompt in a way that changes the product (e.g. no `officepdf`, a different credit cost, CORS blocks uploads straight from the browser).
- A requirement can't be met as written (e.g. Word shows a repair prompt that can't be fixed without changing the cover layout).
- Anything that would need deploying, real credentials, or spending iLovePDF credits outside the opt-in live test.
