import { useEffect, useMemo, useRef, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { CoverTypePicker } from './components/CoverTypePicker';
import { DetailsForm } from './components/DetailsForm';
import { FileDrop } from './components/FileDrop';
import { Preview } from './components/Preview';
import { DownloadPanel } from './components/DownloadPanel';
import {
  coverDataSchema,
  emptyCoverData,
  outputFileName,
  type CoverData,
  type CoverDataInput,
  type CoverType,
} from './lib/coverData';
import { clearSaved, loadSaved, save } from './lib/storage';
import type { Upload } from './lib/generate';
import { downloadBlob, downloadBoth, zipBlobs } from './lib/download';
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
  const [storedResult, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [converting, setConverting] = useState<ConversionStage | null>(null);
  const [storedConversionError, setConversionError] = useState<{
    key: string;
    message: string;
  } | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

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

  const preview = useMemo(() => previewData(values), [valuesKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const clearForm = () => {
    clearSaved();
    reset(emptyCoverData());
    setType(null);
    setResult(null);
    setError(null);
  };

  const names = (data: CoverData, t: CoverType) => ({
    pdf: outputFileName(data, t, 'pdf'),
    docx: outputFileName(data, t, 'docx'),
    zip: outputFileName(data, t, 'zip'),
    coverPdf: outputFileName(data, t, 'pdf', '_cover'),
    coverDocx: outputFileName(data, t, 'docx', '_cover'),
  });

  /** Convert the merged DOCX with iLovePDF (cached in `result`). */
  const getPdfOfDocx = async (docx: Blob, data: CoverData, t: CoverType): Promise<Blob | null> => {
    setConversionError(null);
    setConverting('starting');
    try {
      const pdf = await convertDocxToPdf(docx, names(data, t).docx, { onProgress: setConverting });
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
      document
        .getElementById('cover-type')
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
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
        downloadBlob(pdf, n.pdf);
        return;
      }
      const docx = await (await engine()).docxWithCover(data, t, upload);
      setResult({ key: currentKey, docx });
      const format = pdfConfigured ? docxFormat : 'docx';
      if (format === 'docx') {
        downloadBlob(docx, n.docx);
        return;
      }
      setBusy(null);
      const pdf = await getPdfOfDocx(docx, data, t);
      if (format === 'pdf') {
        if (pdf) downloadBlob(pdf, n.pdf);
      } else if (pdf) {
        await downloadBoth(
          [
            { blob: docx, name: n.docx },
            { blob: pdf, name: n.pdf },
          ],
          n.zip,
        );
      } else {
        downloadBlob(docx, n.docx);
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
      if (result?.docx) downloadBlob(result.docx, names(d, t).docx);
    }),
    onPdf: withData(async (d, t) => {
      if (result?.pdf) return downloadBlob(result.pdf, names(d, t).pdf);
      if (result?.docx) {
        const pdf = await getPdfOfDocx(result.docx, d, t);
        if (pdf) downloadBlob(pdf, names(d, t).pdf);
      }
    }),
    onBoth: withData(async (d, t) => {
      if (!result?.docx) return;
      const pdf = result.pdf ?? (await getPdfOfDocx(result.docx, d, t));
      if (!pdf) return;
      const n = names(d, t);
      await downloadBoth(
        [
          { blob: result.docx, name: n.docx },
          { blob: pdf, name: n.pdf },
        ],
        n.zip,
      );
    }),
    onBothZip: withData(async (d, t) => {
      if (!result?.docx) return;
      const pdf = result.pdf ?? (await getPdfOfDocx(result.docx, d, t));
      if (!pdf) return;
      const n = names(d, t);
      downloadBlob(
        await zipBlobs([
          { blob: result.docx, name: n.docx },
          { blob: pdf, name: n.pdf },
        ]),
        n.zip,
      );
    }),
    onCoverPdf: withData(async (d, t) =>
      downloadBlob(await (await engine()).coverOnlyPdf(d, t, upload), names(d, t).coverPdf),
    ),
    onCoverDocx: withData(async (d, t) =>
      downloadBlob(await (await engine()).coverOnlyDocx(d, t), names(d, t).coverDocx),
    ),
  };

  const working = busy !== null || converting !== null;

  return (
    <div className="mx-auto flex min-h-dvh max-w-[640px] flex-col px-4 pt-8 pb-6 sm:pt-12">
      <header className="mb-8">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Cover Page Generator</h1>
        <p className="mt-1 text-muted">
          Fill in your details, add your report, and download it with the cover page in front.
        </p>
      </header>

      <main className="flex-1">
        <form ref={formRef} onSubmit={generate} noValidate className="space-y-10">
          <div id="cover-type">
            <CoverTypePicker
              value={type}
              onChange={(t) => {
                setType(t);
                setError(null);
              }}
            />
          </div>

          <DetailsForm register={register} errors={errors} onClear={clearForm} />

          {type && (
            <section aria-label="Preview">
              <Preview data={preview} type={type} />
            </section>
          )}

          <FileDrop upload={upload} onUpload={setUpload} onClear={() => setUpload(null)} />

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
                <p className="text-sm text-muted">Word (.docx). PDF conversion not configured.</p>
              )}
            </fieldset>
          )}

          <div className="space-y-3">
            <button type="submit" className="btn-primary w-full" disabled={working}>
              {busy ? (
                <>
                  <span className="spinner" aria-hidden="true" /> {busy}
                </>
              ) : converting ? (
                <>
                  <span className="spinner" aria-hidden="true" /> {STAGE_TEXT[converting]}
                </>
              ) : (
                'Generate & Download'
              )}
            </button>
            {error && (
              <p role="alert" className="field-error">
                {error}
              </p>
            )}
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
        </form>
      </main>

      <footer className="mt-12 border-t border-line pt-4 text-sm text-muted">
        Cover pages are made in your browser. Word files are sent to iLovePDF only when you ask for
        a PDF, and are deleted from iLovePDF right after conversion.
      </footer>
    </div>
  );
}
