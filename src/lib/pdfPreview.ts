/** Renders page 1 of a PDF to a canvas with pdf.js (loaded lazily, only for the preview). */
let pdfjsPromise: Promise<typeof import('pdfjs-dist')> | null = null;

function pdfjs() {
  pdfjsPromise ??= Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]).then(([lib, worker]) => {
    lib.GlobalWorkerOptions.workerSrc = worker.default;
    return lib;
  });
  return pdfjsPromise;
}

export async function renderFirstPage(
  bytes: Uint8Array,
  canvas: HTMLCanvasElement,
  cssWidth: number,
): Promise<void> {
  const lib = await pdfjs();
  const task = lib.getDocument({ data: bytes.slice() });
  try {
    const doc = await task.promise;
    const page = await doc.getPage(1);
    const base = page.getViewport({ scale: 1 });
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const viewport = page.getViewport({ scale: (cssWidth / base.width) * dpr });
    const off = document.createElement('canvas');
    off.width = Math.floor(viewport.width);
    off.height = Math.floor(viewport.height);
    await page.render({ canvas: off, viewport }).promise;
    canvas.width = off.width;
    canvas.height = off.height;
    canvas.style.width = `${cssWidth}px`;
    canvas.style.height = `${Math.round(cssWidth * (base.height / base.width))}px`;
    canvas.getContext('2d')!.drawImage(off, 0, 0);
  } finally {
    await task.destroy();
  }
}
