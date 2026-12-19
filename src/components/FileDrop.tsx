import { useId, useRef, useState } from 'react';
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
        <span className="step-num" aria-hidden="true">
          3
        </span>
        Your assignment or lab report
      </legend>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          void take(e.dataTransfer.files);
        }}
        className={`rounded-lg border-2 border-dashed p-5 text-center transition-colors ${
          dragging ? 'border-accent bg-accent-soft' : 'border-line'
        }`}
      >
        {upload ? (
          <div className="flex flex-wrap items-center justify-between gap-3 text-left">
            <div className="min-w-0">
              <p className="truncate font-medium" title={upload.file.name}>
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
            <p className="mb-3 text-muted">Drag and drop a file here, or</p>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => inputRef.current?.click()}
            >
              Choose file
            </button>
            <p className="mt-3 text-sm text-muted">PDF or Word (.docx), up to 50 MB</p>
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
