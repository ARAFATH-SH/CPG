# Cover Page Generator

A small web app for Daffodil International University (DIU) students. Pick a cover type, fill in your details, add your assignment or lab report (PDF or DOCX), and download it with the filled cover page as page 1. The rest of the document is unchanged.

- **Cover types:** Theory Assignment Report, Lab Performance Report, Lab Report, Lab Final. They are taken from `templates/All Required Cover pages.docx`.
- **Runs in the browser.** Cover pages are drawn and merged on the student's computer.
- **One small server part.** `api/ilovepdf-token.ts` hands out short-lived iLovePDF tokens, so a Word file can be converted to PDF. A file is sent to iLovePDF **only** when the student asks for a PDF of a Word document. The task is deleted from iLovePDF right after the conversion.
- No database, no accounts, no analytics. Form values are kept in `localStorage` (the file never is), and the **Clear** button removes them.

| Uploaded | Downloads |
|---|---|
| PDF | **PDF** with the cover in front. The cover is scaled to the size of the first page (A4, Letter, …). There is also a *Cover page only (DOCX)* link. |
| DOCX | **DOCX** (made in the browser), **PDF** (the merged DOCX converted by iLovePDF), or **both** (two files, or one ZIP on iPhone/iPad). |
| Any | *Cover page only*: PDF or DOCX. |

Output files are named `<StudentID>_<CourseCode>_<CoverType>.pdf|.docx`, unless the student types their own name in **File name** (step 4).

## Run it

Requires Node 22.12 or newer.

```bash
npm install
npm run dev        # UI only, at http://localhost:5173 (PDF conversion of Word files shows "not configured")
npm test           # unit tests (Vitest), no network, no iLovePDF credits used
npm run test:e2e   # Playwright smoke tests (builds and serves the app). First time: npx playwright install chromium
npm run build      # extracts the templates, type-checks and builds to dist/
npm run lint
```

To test the token function locally as well, use the Vercel CLI (`npm i -g vercel`):

```bash
cp .env.example .env.local     # fill in the keys; set ALLOWED_ORIGINS=http://localhost:3000
vercel dev                     # UI + /api/ilovepdf-token at http://localhost:3000
```

`vercel dev` is for local testing only. It does not deploy anything.

## Updating the templates

The cover pages come from `templates/All Required Cover pages.docx`. To change them:

1. Replace that file. Keep the same structure: for each cover, the logo paragraph, two empty paragraphs, the title, the marks table, an empty paragraph, then the 8 info lines from `Semester:` to `Submission Date:`.
2. Run `npm run extract`. This writes `src/templates/generated.json` and `src/templates/logo.png`, and also runs automatically before every `npm run build`.
3. Run `npm test`, then commit the regenerated files. They are committed, so the app builds even without the script.

The script finds each cover **by its title**, checks the criteria and totals, and stops with a clear error if the structure doesn't match. It also cleans the XML (removes `tblStyle`, `w14`/`wp14`/`rsid` attributes, bookmarks; renames the logo relationship to `rIdCoverLogo1`; centres the logo). It then sets spacing, indents, fonts, sizes and colour explicitly, so the cover looks the same whatever styles the student's document uses. If you add a cover type, also add it to `COVERS` in `scripts/extract-templates.ts` and `src/lib/coverData.ts`.

`INCLUDE_LOGO_ON_COVER` in `src/config.ts` turns the DIU logo on the cover pages on or off. The website itself never shows the logo.

### Fonts

- **Inter** and **JetBrains Mono** (both OFL 1.1) are the website's own fonts, bundled from the `@fontsource-variable` packages (no CDN). They are never used on the cover pages.
- **Tinos** (metric-compatible with Times New Roman), in `public/fonts/`. It is embedded, subset, in every PDF for the text the student types. Tinos is now under the SIL Open Font License 1.1 (it used to be Apache 2.0), and the licence is next to the files.
- **Carlito** (metric-compatible with Calibri, OFL 1.1), in `templates/fonts/`. It is used only for fixed template text: the titles and the table heading. At build time the extract script stores the outlines of just those characters in `generated.json`, so the browser never downloads the 1.3 MB font. pdf-lib's own subsetting also garbled this Carlito build. The PDF draws these outlines, plus an invisible text layer so the words can still be searched.

## iLovePDF (DOCX → PDF)

Conversion uses the iLoveAPI REST API, tool `officepdf` ([API reference](https://www.iloveapi.com/docs/api-reference)). The browser does the work, so big files never pass through Vercel's ~4.5 MB request-body limit:

1. `POST /api/ilovepdf-token` (our function) → `{ token }`
2. `GET https://api.ilovepdf.com/v1/start/officepdf` → `{ server, task, remaining_credits }`
3. `POST https://{server}/v1/upload` → `{ server_filename }`
4. `POST https://{server}/v1/process` with `tool: "officepdf"`
5. `GET https://{server}/v1/download/{task}` → the PDF
6. `DELETE https://{server}/v1/task/{task}`, always, in a `finally`

Steps 2–6 have a 90-second timeout, progress messages ("Uploading… Converting… Downloading…") and clear errors (network, out of credits, file too large, timeout). If the conversion fails, the DOCX can still be downloaded. The remaining credits are printed **in the browser console only**.

**Credits.** The free plan gives **2,500 credits a month**, and Office → PDF costs **10 credits per file**, so you get about **250 conversions a month**. When credits run out, iLovePDF rejects requests until they renew, and the site tells students to download the DOCX instead. These numbers come from https://iloveapi.com/pricing (checked December 2026), and you should check again before relying on them.

**The token function** (`api/ilovepdf-token.ts`):

- `GET` returns `{ configured: true|false }` and no token. The page uses it to hide the PDF option when the keys aren't set.
- `POST` only answers requests from the site's own origin (same host as the function, so preview URLs and new domains work without setup) or from an `Origin` listed in `ALLOWED_ORIGINS`. If `ALLOWED_ORIGINS` is empty, `http://localhost:*` and `http://127.0.0.1:*` are allowed too. Responses are always `Cache-Control: no-store`.
- Rate limit: 20 tokens per IP per 10 minutes, kept **in memory per function instance**. This is a best-effort brake, not a guarantee, because each Vercel instance has its own counter and IPs can be shared or rotated. The iLovePDF domain filter (below) is the real protection.
- **Token mode.** By default (`ILOVEPDF_TOKEN_MODE=auth`) the function calls the documented `POST https://api.ilovepdf.com/v1/auth` with the public key. `ILOVEPDF_TOKEN_MODE=selfsigned` makes an HS256 JWT signed with the secret key (10-minute expiry, public key in `jti`) without calling iLovePDF. The iLoveAPI docs don't spell out the claims, so this mode copies the layout of the official libraries and is **not verified**. Use it only if `npm run test:live` passes with it, for example if the domain filter blocks the server-side `/auth` call.
- The keys are only read from server-side env vars. Never put them in `VITE_*` variables.

**Live test (opt-in, spends 10 credits):**

```bash
ILOVEPDF_PUBLIC_KEY=project_public_... ILOVEPDF_SECRET_KEY=secret_key_... npm run test:live
```

Normal `npm test` runs never call iLovePDF; they use a mocked `fetch`.

## Deploy to Vercel (steps for you to follow)

1. Push this repository to GitHub, GitLab or Bitbucket.
2. In Vercel: **Add New… → Project**, import the repository. Framework preset: **Vite**. Build command `npm run build`, output directory `dist` (already in `vercel.json`).
3. Under **Settings → Environment Variables**, add:
   - `ILOVEPDF_PUBLIC_KEY`: your iLovePDF project public key
   - `ILOVEPDF_SECRET_KEY`: your iLovePDF project secret key
   - `ALLOWED_ORIGINS` (optional): extra origins allowed to request tokens; the site's own domain always works, e.g. `https://your-project.vercel.app,https://covers.example.com`
4. Deploy from the Vercel dashboard.
5. Once the domain is known, open the iLovePDF developer console (https://developer.ilovepdf.com), go to your project's settings, and **turn on the domain filter** for your site's domain(s). Without it, anyone holding a token could use your credits from anywhere. If conversions then fail with an authorisation error, set `ILOVEPDF_TOKEN_MODE=selfsigned` (see above), redeploy, and test again.
6. Open the site, convert one Word file to PDF, and check the browser console for the remaining credits.

**Netlify or GitHub Pages** also work for the static site (`npm run build`, publish `dist/`). Without the function, PDF conversion of Word files is turned off ("PDF conversion not configured") until `api/ilovepdf-token.ts` is ported, for example to a Netlify Function. Everything else works.

## Project layout

```
templates/All Required Cover pages.docx   source of the cover pages
templates/fonts/                           Carlito (build-time only)
scripts/extract-templates.ts               DOCX → src/templates/generated.json + logo.png
api/ilovepdf-token.ts                      Vercel Function (tokens)
src/config.ts                              INCLUDE_LOGO_ON_COVER, upload limit
src/lib/coverData.ts                       types, validation, formatting, info block, file names
src/lib/pdfCover.ts                        draws the cover with pdf-lib
src/lib/mergePdf.ts                        cover + student PDF, scaling, encrypted-PDF errors
src/lib/docxCover.ts                       cover XML, splice into the student's DOCX, cover-only DOCX
src/lib/ilovepdf.ts                        browser client for iLovePDF
src/components/                            CoverTypePicker, DetailsForm, FileDrop, Preview, DownloadPanel
public/fonts/                              Tinos
tests/                                     unit tests, fixtures (npm run fixtures), live test
e2e/                                       Playwright smoke test
```

## Testing notes

- `tests/unit/docx.test.ts` adds the cover to four documents. Three are generated fixtures (Word-style with header/footer and page numbers, a Google-Docs-style document, and one with images whose ids clash on purpose). The fourth is the real template, which was exported from Google Docs. The tests check that the XML is well-formed, relationship and `docPr` ids are unique, there's one `png` content type, namespaces are declared, untouched parts are byte-identical, the section margins are right, and the student's section keeps its numbering.
- If LibreOffice **Writer** is installed (`sudo apt install libreoffice-writer`), the same test also converts each result with `soffice --headless` and checks page 1. Without Writer these 4 tests are skipped.
- Generated outputs go to `tests/output/` (git-ignored) so you can open them in Word.
