import { useEffect, useRef, useState } from 'react';
import { renderFirstPage } from '../lib/pdfPreview';
import type { CoverData, CoverType } from '../lib/coverData';

/** Live thumbnail of the cover page, re-rendered (debounced) as the form changes. */
export function Preview({ data, type }: { data: CoverData; type: CoverType }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const key = JSON.stringify([data, type]);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const { previewCover } = await import('../lib/generate');
        const bytes = await previewCover(data, type);
        if (cancelled || !canvasRef.current) return;
        const width = canvasRef.current.parentElement?.clientWidth ?? 300;
        await renderFirstPage(bytes, canvasRef.current, width);
        if (!cancelled) setState('ready');
      } catch (e) {
        console.error(e);
        if (!cancelled) setState('error');
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // `key` captures data and type.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return (
    <figure className="mx-auto w-full max-w-[340px] animate-pop">
      <div className="relative aspect-[612/792] overflow-hidden rounded-lg border border-line bg-white shadow-[0_24px_48px_-28px_rgb(0_0_0/0.4)]">
        <canvas
          ref={canvasRef}
          role="img"
          aria-label="Preview of the cover page"
          className={`block h-auto! w-full! transition-opacity duration-500 ${state === 'ready' ? 'opacity-100' : 'opacity-0'}`}
        />
        {state !== 'ready' && (
          <p className="absolute inset-0 grid place-items-center p-4 text-center text-sm text-neutral-500">
            {state === 'error' ? 'Preview unavailable' : 'Loading preview…'}
          </p>
        )}
      </div>
      <figcaption className="mt-4 flex items-center justify-center gap-2 text-sm text-muted">
        <span aria-hidden="true" className="size-1.5 animate-pulse rounded-full bg-done" />
        Live preview of page 1
      </figcaption>
    </figure>
  );
}
