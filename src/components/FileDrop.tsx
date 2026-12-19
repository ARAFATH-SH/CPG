import { useId, useRef, useState } from 'react';
import { StepTitle } from './StepTitle';
import type { Upload } from '../lib/generate';
import { formatBytes, readUpload } from '../lib/upload';

export function FileDrop({
  upload,
  onUpload,
  onClear,
}: {
  upload: Upload | null;
  onUpload: (u: Upload) => void;
  onClear: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const id = useId();

  const take = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    const res = await readUpload(file);
    if (typeof res === 'string') {
      setError(res);
      return;
    }
    setError(null);
    onUpload(res);
  };

  return (
    <fieldset>
      <legend className="step-title">
        <StepTitle
          n={3}
          label="Upload"
          title="Add your assignment or lab report"
          done={upload !== null}
        />
      </legend>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={(e) => {
          // Moving over a child element also fires dragleave; only react to really leaving.
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          void take(e.dataTransfer.files);
        }}
        className={`rounded-2xl border border-dashed p-6 text-center transition duration-200 sm:p-8 ${
          dragging
            ? 'scale-[1.01] border-accent bg-accent-soft'
            : 'border-field hover:border-accent'
        }`}
      >
        {upload ? (
          <div className="flex animate-pop flex-wrap items-center justify-between gap-4 text-left">
            <div className="min-w-0">
              <p className="truncate font-semibold" title={upload.file.name}>
                {upload.file.name}
              </p>
              <p className="text-sm text-muted">
                {upload.kind === 'pdf' ? 'PDF' : 'Word document'} · {formatBytes(upload.file.size)}
              </p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => inputRef.current?.click()}
              >
                Change
              </button>
              <button
                type="button"
                className="btn-quiet"
                onClick={() => {
                  if (inputRef.current) inputRef.current.value = '';
                  onClear();
                }}
              >
                Remove
              </button>
            </div>
          </div>
        ) : (
          <>
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              aria-hidden="true"
              className={`mx-auto mb-4 size-8 text-accent transition-transform duration-300 ${dragging ? 'translate-y-1.5' : ''}`}
            >
              <path d="M12 3v12m0 0 4.5-4.5M12 15l-4.5-4.5M4 16v4h16v-4" />
            </svg>
            <p className="mb-4 text-body">
              {dragging ? 'Drop it to add it' : 'Drag and drop a file here, or'}
            </p>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => inputRef.current?.click()}
            >
              Choose file
            </button>
            <p className="mt-4 text-sm text-muted">PDF or Word (.docx), up to 50 MB</p>
          </>
        )}
        <input
          ref={inputRef}
          id={id}
          type="file"
          accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          className="sr-only"
          aria-label="Choose a PDF or Word file"
          data-testid="file-input"
          onChange={(e) => void take(e.target.files)}
        />
      </div>
      {error && (
        <p role="alert" className="field-error mt-2">
          {error}
        </p>
      )}
    </fieldset>
  );
}
