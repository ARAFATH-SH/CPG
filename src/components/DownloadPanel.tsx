import { Tick } from './StepTitle';
import { STAGE_TEXT, type ConversionStage } from '../lib/ilovepdf';
import type { UploadKind } from '../lib/generate';

interface Props {
  kind: UploadKind;
  pdfConfigured: boolean;
  converting: ConversionStage | null;
  conversionError: string | null;
  busy: boolean;
  onDocx: () => void;
  onPdf: () => void;
  onBoth: () => void;
  onBothZip: () => void;
  onCoverPdf: () => void;
  onCoverDocx: () => void;
}

export function DownloadPanel(p: Props) {
  const disabled = p.busy || p.converting !== null;
  return (
    <section
      aria-labelledby="dl-title"
      className="animate-rise rounded-2xl border border-done bg-surface p-5 sm:p-6"
    >
      <h2 id="dl-title" className="mb-4 flex items-center gap-2.5 text-lg font-semibold">
        <Tick />
        Your files are ready
      </h2>
      {p.kind === 'docx' ? (
        <>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-secondary" onClick={p.onDocx} disabled={disabled}>
              Download DOCX
            </button>
            {p.pdfConfigured && (
              <>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={p.onPdf}
                  disabled={disabled}
                >
                  Download PDF
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={p.onBoth}
                  disabled={disabled}
                >
                  Download both
                </button>
              </>
            )}
          </div>
          {p.pdfConfigured ? (
            <p className="mt-2 text-sm text-muted">
              The PDF is made by converting your Word file with iLovePDF.{' '}
              <button type="button" className="link" onClick={p.onBothZip} disabled={disabled}>
                Both as one ZIP
              </button>
            </p>
          ) : (
            <p className="mt-2 text-sm text-muted">PDF conversion not configured.</p>
          )}
        </>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className="btn-secondary" onClick={p.onPdf} disabled={disabled}>
            Download PDF
          </button>
          <button type="button" className="link" onClick={p.onCoverDocx} disabled={disabled}>
            Cover page only (DOCX)
          </button>
        </div>
      )}

      {p.converting && (
        <p role="status" className="mt-3 flex items-center gap-2 text-sm">
          <span className="spinner" aria-hidden="true" />
          {STAGE_TEXT[p.converting]}
        </p>
      )}
      {p.conversionError && (
        <p role="alert" className="field-error mt-3">
          {p.conversionError} You can still download the DOCX.
        </p>
      )}

      <p className="mt-4 border-t border-line pt-3 text-sm text-muted">
        Cover page only:{' '}
        <button type="button" className="link" onClick={p.onCoverPdf} disabled={disabled}>
          PDF
        </button>{' '}
        ·{' '}
        <button type="button" className="link" onClick={p.onCoverDocx} disabled={disabled}>
          DOCX
        </button>
      </p>
    </section>
  );
}
