import logoUrl from '../templates/logo.png?url';

/** Raw bytes of everything the renderers need. Loaded once in the browser; read from disk in tests. */
export interface CoverAssets {
  tinos: Uint8Array;
  tinosBold: Uint8Array;
  logo: Uint8Array;
}

let cached: Promise<CoverAssets> | null = null;

async function get(url: string): Promise<Uint8Array> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not load ${url} (${res.status})`);
  return new Uint8Array(await res.arrayBuffer());
}

/** Browser loader: fonts from /fonts, logo bundled by Vite. */
export function loadAssets(): Promise<CoverAssets> {
  cached ??= (async () => {
    const base = import.meta.env.BASE_URL;
    const [tinos, tinosBold, logo] = await Promise.all([
      get(`${base}fonts/Tinos-Regular.ttf`),
      get(`${base}fonts/Tinos-Bold.ttf`),
      get(logoUrl),
    ]);
    return { tinos, tinosBold, logo };
  })().catch((e: unknown) => {
    cached = null;
    throw e;
  });
  return cached;
}
