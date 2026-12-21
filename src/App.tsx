import { useEffect, useMemo, useRef, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { CoverTypePicker } from './components/CoverTypePicker';
import { DetailsForm } from './components/DetailsForm';
import { FileDrop } from './components/FileDrop';
import { Header } from './components/Header';
import { Hero } from './components/Hero';
import { Preview } from './components/Preview';
import { Logo } from './components/Logo';
import { StepTitle } from './components/StepTitle';
import { DownloadPanel } from './components/DownloadPanel';
import { InAppBrowserNote, SaveLinks } from './components/SaveLinks';
import {
  coverDataSchema,
  customFileName,
  emptyCoverData,
  outputFileName,
  pdfTitle,
  type CoverData,
  type CoverDataInput,
  type CoverType,
} from './lib/coverData';
import { clearSaved, loadSaved, save } from './lib/storage';
import type { Upload } from './lib/generate';
import {
  downloadBlob,
  downloadBoth,
  isInAppBrowser,
  revokeSaved,
  zipBlobs,
  type SavedFile,
} from './lib/download';
import {
  convertDocxToPdf,
  isPdfConversionConfigured,
  IlovepdfError,
  STAGE_TEXT,
  type ConversionStage,
} from './lib/ilovepdf';

const engine = () => import('./lib/generate');
const USER_FACING_ERRORS = ['PdfEncryptedError', 'PdfInvalidError', 'DocxInvalidError'];

type DocxFormat = 'docx' | 'pdf' | 'both';

interface Result {
  /** The inputs the files were made from; results are only shown while they still match. */
  key: string;
  docx?: Blob;
  pdf?: Blob;
}

/** Best-effort CoverData from whatever is typed so far, for the live preview. */
function previewData(v: Partial<CoverDataInput>): CoverData {
  const base = emptyCoverData();
  const year = Number(v.year);
  return {
    ...base,
    ...v,
    season: v.season ?? base.season,
    year: Number.isFinite(year) && year > 0 ? year : base.year,
    submissionDate: v.submissionDate ? String(v.submissionDate) : null,
  } as CoverData;
}

function friendlyError(e: unknown): string {
  if (e instanceof Error && USER_FACING_ERRORS.includes(e.name)) return e.message;
  if (e instanceof IlovepdfError) return e.message;
  console.error(e);
  return 'Something went wrong while making your file. Please try again.';
}

export default function App() {
  const saved = useMemo(() => loadSaved(), []);
  const [type, setType] = useState<CoverType | null>(saved.type);
  const [upload, setUploadState] = useState<Upload | null>(null);
  const [uploadId, setUploadId] = useState(0);
  const setUpload = (u: Upload | null) => {
    setUploadState(u);
    setUploadId((i) => i + 1);
  };
  const [pdfConfigured, setPdfConfigured] = useState(false);
  const [docxFormat, setDocxFormat] = useState<DocxFormat>('docx');
  const [fileName, setFileName] = useState('');
  const [storedResult, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [converting, setConverting] = useState<ConversionStage | null>(null);
  const [storedConversionError, setConversionError] = useState<{
    key: string;
    message: string;
  } | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const [lastSaved, setLastSaved] = useState<{ key: string; files: SavedFile[] } | null>(null);
  const inAppBrowser = useMemo(() => isInAppBrowser(), []);
  // Free the previous files' URLs when new ones replace them, and on unmount.
  useEffect(() => {
    const files = lastSaved?.files ?? [];
    return () => revokeSaved(files);
  }, [lastSaved]);

  const {
    register,
    handleSubmit,
    reset,
    control,
    formState: { errors },
  } = useForm<CoverDataInput, unknown, CoverData>({
    resolver: zodResolver(coverDataSchema),
    defaultValues: saved.values,
    mode: 'onTouched',
  });
  const values = useWatch({ control }) as Partial<CoverDataInput>;
  const valuesKey = JSON.stringify(values);

  useEffect(() => {
    void isPdfConversionConfigured().then((ok) => {
      setPdfConfigured(ok);
      if (ok) setDocxFormat('pdf');
    });
  }, []);

  // Remember the form (never the file).
  useEffect(() => {
    const t = setTimeout(() => save({ type, values: values as CoverDataInput }), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [valuesKey, type]);

  // Files made from older inputs are hidden as soon as anything changes.
  const currentKey = JSON.stringify([valuesKey, type, uploadId]);
  const result = storedResult?.key === currentKey ? storedResult : null;
  const conversionError =
    storedConversionError?.key === currentKey ? storedConversionError.message : null;
  const savedFiles = lastSaved?.key === currentKey ? lastSaved.files : [];

  /** Keeps the files just downloaded as tap-to-save links, for phones that drop the download. */
  const offer = (files: SavedFile[]) => {
    setLastSaved({ key: currentKey, files });
  };

  const preview = useMemo(() => previewData(values), [valuesKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const detailsDone = useMemo(() => coverDataSchema.safeParse(values).success, [valuesKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const clearForm = () => {
    clearSaved();
    reset(emptyCoverData());
    setType(null);
    setFileName('');
    setResult(null);
    setError(null);
  };

  const ownName = customFileName(fileName);
  const names = (data: CoverData, t: CoverType) => {
    const name = (ext: 'pdf' | 'docx' | 'zip', suffix = '') =>
      ownName ? `${ownName}${suffix}.${ext}` : outputFileName(data, t, ext, suffix);
    // With a report added, mark cover-only files so they can't be mistaken for the full document.
    const coverSuffix = ownName && !upload ? '' : '_cover';
    return {
      pdf: name('pdf'),
      docx: name('docx'),
      zip: name('zip'),
      coverPdf: name('pdf', coverSuffix),
      coverDocx: name('docx', coverSuffix),
    };
  };

  /** PDF viewers show the title inside the file, so a name the student typed goes there too. */
  const named = async (pdf: Blob, name: string): Promise<Blob> =>
    ownName ? (await engine()).withPdfTitle(pdf, name.replace(/\.pdf$/, '')) : pdf;

  /** Convert the merged DOCX with iLovePDF (cached in `result`). */
  const getPdfOfDocx = async (docx: Blob, data: CoverData, t: CoverType): Promise<Blob | null> => {
    setConversionError(null);
    setConverting('starting');
    try {
      const converted = await convertDocxToPdf(docx, outputFileName(data, t, 'docx'), {
        onProgress: setConverting,
      });
      const pdf = await (await engine()).withPdfTitle(converted, pdfTitle(data, t));
      setResult((r) => ({ ...r, key: currentKey, docx, pdf }));
      return pdf;
    } catch (e) {
      setConversionError({ key: currentKey, message: friendlyError(e) });
      return null;
    } finally {
      setConverting(null);
    }
  };

  const requireType = (): CoverType | null => {
    if (!type) {
      setError('Choose a cover type first.');
      document.getElementById('cover-type')?.scrollIntoView({ block: 'start' });
      return null;
    }
    return type;
  };

  const generate = handleSubmit(async (data) => {
    setError(null);
    const t = requireType();
    if (!t) return;
    if (!upload) {
      setError('Add your assignment or lab report (PDF or DOCX) in step 3.');
      return;
    }
    const n = names(data, t);
    setBusy(upload.kind === 'pdf' ? 'Making your PDF…' : 'Making your Word file…');
    try {
      if (upload.kind === 'pdf') {
        const pdf = await (await engine()).pdfWithCover(data, t, upload);
        setResult({ key: currentKey, pdf });
        offer([downloadBlob(await named(pdf, n.pdf), n.pdf)]);
        return;
      }
      const docx = await (await engine()).docxWithCover(data, t, upload);
      setResult({ key: currentKey, docx });
      const format = pdfConfigured ? docxFormat : 'docx';
      if (format === 'docx') {
        offer([downloadBlob(docx, n.docx)]);
        return;
      }
      setBusy(null);
      const pdf = await getPdfOfDocx(docx, data, t);
      if (format === 'pdf') {
        if (pdf) offer([downloadBlob(await named(pdf, n.pdf), n.pdf)]);
      } else if (pdf) {
        offer(
          await downloadBoth(
            [
              { blob: docx, name: n.docx },
              { blob: await named(pdf, n.pdf), name: n.pdf },
            ],
            n.zip,
          ),
        );
      } else {
        offer([downloadBlob(docx, n.docx)]);
      }
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(null);
    }
  });

  /** Runs `fn` with validated data, for the download panel and cover-only links. */
  const withData = (fn: (data: CoverData, t: CoverType) => Promise<void>) =>
    handleSubmit(async (data) => {
      const t = requireType();
      if (!t) return;
      setError(null);
      try {
        await fn(data, t);
      } catch (e) {
        setError(friendlyError(e));
      }
    });

  const actions = {
    onDocx: withData(async (d, t) => {
      if (result?.docx) offer([downloadBlob(result.docx, names(d, t).docx)]);
    }),
    onPdf: withData(async (d, t) => {
      const pdf = result?.pdf ?? (result?.docx ? await getPdfOfDocx(result.docx, d, t) : undefined);
      if (!pdf) return;
      const n = names(d, t);
      offer([downloadBlob(await named(pdf, n.pdf), n.pdf)]);
    }),
    onBoth: withData(async (d, t) => {
      if (!result?.docx) return;
      const pdf = result.pdf ?? (await getPdfOfDocx(result.docx, d, t));
      if (!pdf) return;
      const n = names(d, t);
      offer(
        await downloadBoth(
          [
            { blob: result.docx, name: n.docx },
            { blob: await named(pdf, n.pdf), name: n.pdf },
          ],
          n.zip,
        ),
      );
    }),
    onBothZip: withData(async (d, t) => {
      if (!result?.docx) return;
      const pdf = result.pdf ?? (await getPdfOfDocx(result.docx, d, t));
      if (!pdf) return;
      const n = names(d, t);
      offer([
        downloadBlob(
          await zipBlobs([
            { blob: result.docx, name: n.docx },
            { blob: await named(pdf, n.pdf), name: n.pdf },
          ]),
          n.zip,
        ),
      ]);
    }),
    onCoverPdf: withData(async (d, t) => {
      setBusy('Making your cover page…');
      try {
        const pdf = await (await engine()).coverOnlyPdf(d, t, upload);
        const n = names(d, t);
        offer([downloadBlob(await named(pdf, n.coverPdf), n.coverPdf)]);
      } finally {
        setBusy(null);
      }
    }),
    onCoverDocx: withData(async (d, t) => {
      setBusy('Making your cover page…');
      try {
        offer([downloadBlob(await (await engine()).coverOnlyDocx(d, t), names(d, t).coverDocx)]);
      } finally {
        setBusy(null);
      }
    }),
  };

  /** What "Generate & Download" (or the cover-only links) will save, shown under the name field. */
  const savedAs = (() => {
    if (!type) return null;
    const n = names(preview, type);
    if (!upload) return `${n.coverPdf} or .docx`;
    if (upload.kind === 'pdf') return n.pdf;
    if (!pdfConfigured || docxFormat === 'docx') return n.docx;
    return docxFormat === 'pdf' ? n.pdf : `${n.pdf} and .docx`;
  })();

  const working = busy !== null || converting !== null;

  const steps = [
    { id: 'cover-type', label: 'Cover type', done: type !== null },
    { id: 'details', label: 'Details', done: detailsDone },
    { id: 'upload', label: 'Upload', done: upload !== null },
    { id: 'download', label: 'Download', done: result !== null },
  ];

  return (
    <div className="flex min-h-dvh flex-col">
      <Header steps={steps} />

      <main className="flex-1">
        <Hero />
        <form
          ref={formRef}
          onSubmit={generate}
          noValidate
          className="wrap grid gap-x-16 gap-y-16 py-14 sm:py-20 lg:grid-cols-[minmax(0,1fr)_340px]"
        >
          <div className="min-w-0 space-y-16">
            <div id="cover-type" className="reveal">
              <CoverTypePicker
                value={type}
                onChange={(t) => {
                  setType(t);
                  setError(null);
                }}
              />
            </div>
            <div id="details" className="reveal border-t border-line pt-12">
              <DetailsForm
                register={register}
                errors={errors}
                done={detailsDone}
                onClear={clearForm}
              />
            </div>
          </div>

          {/* Beside the steps on wide screens; between the details and the upload on phones. */}
          <aside
            aria-label="Preview"
            className={`lg:col-start-2 lg:row-span-2 lg:row-start-1 ${type ? '' : 'hidden lg:block'}`}
          >
            <div className="lg:sticky lg:top-24">
              {type ? (
                <Preview data={preview} type={type} />
              ) : (
                <div className="grid aspect-[612/792] place-items-center rounded-lg border border-dashed border-field p-8 text-center text-sm text-muted">
                  Choose a cover type to see your page here.
                </div>
              )}
            </div>
          </aside>

          <div className="min-w-0 space-y-16">
            <div id="upload" className="reveal border-t border-line pt-12">
              <FileDrop upload={upload} onUpload={setUpload} onClear={() => setUpload(null)} />
            </div>
            <section
              id="download"
              aria-labelledby="download-title"
              className="space-y-6 border-t border-line pt-12"
            >
              <h2 id="download-title" className="step-title">
                <StepTitle n={4} label="Download" title="Get your file" done={result !== null} />
              </h2>
              {upload?.kind === 'docx' && (
                <fieldset>
                  <legend className="field-label">Download as</legend>
                  {pdfConfigured ? (
                    <div className="flex flex-wrap gap-2">
                      {(
                        [
                          ['pdf', 'PDF'],
                          ['docx', 'Word (.docx)'],
                          ['both', 'Both'],
                        ] as const
                      ).map(([v, label]) => (
                        <label key={v} className="chip">
                          <input
                            type="radio"
                            name="docxFormat"
                            value={v}
                            checked={docxFormat === v}
                            onChange={() => setDocxFormat(v)}
                            className="sr-only"
                          />
                          {label}
                        </label>
                      ))}
                    </div>
                  ) : (
                    <p className="text-sm text-muted">
                      Word (.docx). PDF conversion not configured.
                    </p>
                  )}
                </fieldset>
              )}

              <div>
                <label htmlFor="file-name" className="field-label">
                  File name <span className="font-normal text-muted">(optional)</span>
                </label>
                <input
                  id="file-name"
                  type="text"
                  className="field"
                  value={fileName}
                  onChange={(e) => setFileName(e.target.value)}
                  placeholder="My lab report"
                  autoComplete="off"
                  spellCheck={false}
                  aria-describedby="file-name-hint"
                />
                <p id="file-name-hint" className="mt-1.5 text-sm break-words text-muted">
                  {savedAs ? (
                    <>
                      Saves as <span className="font-medium text-ink">{savedAs}</span>
                    </>
                  ) : (
                    'Leave empty to name it from your student ID, course code and cover type.'
                  )}
                </p>
              </div>

              <div className="space-y-3">
                <button
                  type="submit"
                  className="btn-primary min-h-14 w-full text-lg"
                  disabled={working}
                >
                  {busy ? (
                    <>
                      <span className="spinner" aria-hidden="true" /> {busy}
                    </>
                  ) : converting ? (
                    <>
                      <span className="spinner" aria-hidden="true" /> {STAGE_TEXT[converting]}
                    </>
                  ) : (
                    <>
                      Generate & Download
                      <span aria-hidden="true" className="arrow">
                        →
                      </span>
                    </>
                  )}
                </button>
                {error && (
                  <p role="alert" className="field-error">
                    {error}
                  </p>
                )}
                <SaveLinks files={savedFiles} />
                {inAppBrowser && <InAppBrowserNote />}
                {!upload && (
                  <p className="text-center text-sm text-muted">
                    Only need the cover page?{' '}
                    <button
                      type="button"
                      className="link"
                      onClick={actions.onCoverPdf}
                      disabled={working}
                    >
                      PDF
                    </button>{' '}
                    ·{' '}
                    <button
                      type="button"
                      className="link"
                      onClick={actions.onCoverDocx}
                      disabled={working}
                    >
                      DOCX
                    </button>
                  </p>
                )}
              </div>

              {result && upload && (
                <DownloadPanel
                  kind={upload.kind}
                  pdfConfigured={pdfConfigured}
                  converting={converting}
                  conversionError={conversionError}
                  busy={busy !== null}
                  {...actions}
                />
              )}
              {!result && conversionError && (
                <p role="alert" className="field-error">
                  {conversionError}
                </p>
              )}
            </section>
          </div>
        </form>
      </main>

      <footer className="border-t border-line">
        <div className="wrap flex flex-col gap-4 py-8 md:flex-row md:items-center md:gap-12">
          <Logo oneColor />
          <p className="max-w-[72ch] text-sm leading-relaxed text-muted">
            Cover pages are made in your browser. Word files are sent to iLovePDF only when you ask
            for a PDF, and are deleted from iLovePDF right after conversion.
          </p>
        </div>
      </footer>
    </div>
  );
}
