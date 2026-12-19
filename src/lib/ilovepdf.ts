/**
 * DOCX → PDF through the iLovePDF REST API (iLoveAPI, tool "officepdf").
 * The browser talks to iLovePDF directly (so big files don't go through Vercel's 4.5 MB body limit);
 * our own function only hands out a short-lived token.
 *
 * token → start → upload → process → download, and always DELETE the task afterwards.
 */
import { TOKEN_ENDPOINT } from '../config';

export const API_BASE = 'https://api.ilovepdf.com/v1';
export const TIMEOUT_MS = 90_000;

export type ConversionStage = 'starting' | 'uploading' | 'converting' | 'downloading';

export const STAGE_TEXT: Record<ConversionStage, string> = {
  starting: 'Starting PDF conversion…',
  uploading: 'Uploading…',
  converting: 'Converting…',
  downloading: 'Downloading…',
};

export type IlovepdfErrorKind =
  | 'notConfigured'
  | 'network'
  | 'credits'
  | 'tooLarge'
  | 'timeout'
  | 'rateLimited'
  | 'auth'
  | 'aborted'
  | 'unknown';

const MESSAGES: Record<IlovepdfErrorKind, string> = {
  notConfigured: 'PDF conversion is not configured on this site.',
  network:
    'Could not reach the PDF conversion service. Check your internet connection and try again.',
  credits:
    'The PDF conversion service has run out of credits for this month. Download the DOCX instead, or try again later.',
  tooLarge: 'This file is too large for the PDF conversion service.',
  timeout:
    'PDF conversion took too long (over 90 seconds) and was stopped. Try again, or download the DOCX.',
  rateLimited:
    'Too many conversions from your network right now. Wait a few minutes and try again.',
  auth: 'The PDF conversion service refused the request (authorisation failed).',
  aborted: 'PDF conversion was cancelled.',
  unknown: 'PDF conversion failed.',
};

export class IlovepdfError extends Error {
  readonly kind: IlovepdfErrorKind;
  readonly status?: number;
  constructor(kind: IlovepdfErrorKind, detail?: string, status?: number) {
    super(detail ? `${MESSAGES[kind]} (${detail})` : MESSAGES[kind]);
    this.name = 'IlovepdfError';
    this.kind = kind;
    this.status = status;
  }
}

export interface StartResponse {
  server: string;
  task: string;
  remaining_credits?: number;
}
export interface UploadResponse {
  server_filename: string;
}
export interface ProcessResponse {
  download_filename?: string;
  filesize?: number;
  output_filesize?: number;
  output_filenumber?: number;
  status?: string;
  timer?: string;
}
interface ApiErrorBody {
  error?: { type?: string; message?: string; code?: string | number; param?: unknown };
  message?: string;
  name?: string;
}

export interface ConvertOptions {
  onProgress?: (stage: ConversionStage) => void;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  tokenEndpoint?: string;
  timeoutMs?: number;
}

async function readError(res: Response): Promise<string> {
  try {
    const text = await res.text();
    try {
      const body = JSON.parse(text) as ApiErrorBody;
      const e = body.error;
      const parts = [
        e?.type,
        e?.message,
        body.message,
        body.name,
        e?.param ? JSON.stringify(e.param) : '',
      ]
        .filter(Boolean)
        .join(': ');
      return parts || text.slice(0, 200);
    } catch {
      return text.slice(0, 200);
    }
  } catch {
    return '';
  }
}

async function classify(res: Response, step: string): Promise<IlovepdfError> {
  const detail = await readError(res);
  const s = res.status;
  const d = detail.toLowerCase();
  let kind: IlovepdfErrorKind = 'unknown';
  if (/credit|quota|limit reached|exceeded your/.test(d) || s === 402) kind = 'credits';
  else if (s === 413 || /too (big|large)|file size|max(imum)? size/.test(d)) kind = 'tooLarge';
  else if (s === 429) kind = 'rateLimited';
  else if (s === 401 || s === 403) kind = 'auth';
  return new IlovepdfError(kind, `${step} ${s}${detail ? `: ${detail}` : ''}`, s);
}

function isAbort(e: unknown): boolean {
  return e instanceof DOMException
    ? e.name === 'AbortError' || e.name === 'TimeoutError'
    : (e as Error)?.name === 'AbortError';
}

let configuredPromise: Promise<boolean> | null = null;

/** Asks our function whether keys are set. Cached; false in `npm run dev` (no /api). */
export function isPdfConversionConfigured(
  fetchImpl: typeof fetch = fetch,
  endpoint = TOKEN_ENDPOINT,
): Promise<boolean> {
  configuredPromise ??= (async () => {
    try {
      const res = await fetchImpl(endpoint, {
        method: 'GET',
        headers: { Accept: 'application/json' },
      });
      if (!res.ok || !(res.headers.get('content-type') ?? '').includes('json')) return false;
      const body = (await res.json()) as { configured?: boolean };
      return body.configured === true;
    } catch {
      return false;
    }
  })();
  return configuredPromise;
}

export function resetConfiguredCache(): void {
  configuredPromise = null;
}

async function getToken(
  fetchImpl: typeof fetch,
  endpoint: string,
  signal: AbortSignal,
): Promise<string> {
  let res: Response;
  try {
    res = await fetchImpl(endpoint, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: '{}',
      signal,
    });
  } catch (e) {
    if (isAbort(e)) throw e;
    throw new IlovepdfError('network', 'token');
  }
  const isJson = (res.headers.get('content-type') ?? '').includes('json');
  if (res.status === 404 || res.status === 503 || !isJson) throw new IlovepdfError('notConfigured');
  if (res.status === 429) throw new IlovepdfError('rateLimited');
  if (!res.ok)
    throw new IlovepdfError(
      res.status === 403 ? 'auth' : 'unknown',
      `token ${res.status}`,
      res.status,
    );
  const body = (await res.json()) as { token?: string };
  if (!body.token) throw new IlovepdfError('unknown', 'no token');
  return body.token;
}

/**
 * Convert a .docx (Blob) to PDF with iLovePDF. Resolves with the PDF Blob.
 * Throws IlovepdfError. The iLovePDF task is deleted in all cases once it was created.
 */
export async function convertDocxToPdf(
  file: Blob,
  filename: string,
  opts: ConvertOptions = {},
): Promise<Blob> {
  const fetchImpl = opts.fetchImpl ?? fetch.bind(globalThis);
  const endpoint = opts.tokenEndpoint ?? TOKEN_ENDPOINT;
  const timeoutMs = opts.timeoutMs ?? TIMEOUT_MS;
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const onUserAbort = () => controller.abort();
  if (opts.signal?.aborted) controller.abort();
  opts.signal?.addEventListener('abort', onUserAbort, { once: true });
  const signal = controller.signal;

  let started: { server: string; task: string; token: string } | null = null;

  const call = async (step: string, url: string, init: RequestInit): Promise<Response> => {
    let res: Response;
    try {
      res = await fetchImpl(url, { ...init, signal });
    } catch (e) {
      if (isAbort(e) || signal.aborted) throw e;
      throw new IlovepdfError('network', step);
    }
    if (!res.ok) throw await classify(res, step);
    return res;
  };

  try {
    opts.onProgress?.('starting');
    const token = await getToken(fetchImpl, endpoint, signal);
    const auth = { Authorization: `Bearer ${token}` };

    const startRes = await call('start', `${API_BASE}/start/officepdf`, {
      method: 'GET',
      headers: auth,
    });
    const start = (await startRes.json()) as StartResponse;
    if (!start.server || !start.task)
      throw new IlovepdfError('unknown', 'start: missing server/task');
    if (!/^[a-z0-9.-]+\.ilovepdf\.com$/i.test(start.server)) {
      throw new IlovepdfError('unknown', `start: unexpected server ${start.server}`);
    }
    started = { server: start.server, task: start.task, token };
    if (typeof start.remaining_credits === 'number') {
      console.info(`[iLovePDF] remaining credits: ${start.remaining_credits}`);
    }
    const base = `https://${start.server}/v1`;

    opts.onProgress?.('uploading');
    const form = new FormData();
    form.append('task', start.task);
    form.append('file', file, filename);
    const upRes = await call('upload', `${base}/upload`, {
      method: 'POST',
      headers: auth,
      body: form,
    });
    const up = (await upRes.json()) as UploadResponse;
    if (!up.server_filename) throw new IlovepdfError('unknown', 'upload: no server_filename');

    opts.onProgress?.('converting');
    const procRes = await call('process', `${base}/process`, {
      method: 'POST',
      headers: { ...auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        task: start.task,
        tool: 'officepdf',
        files: [{ server_filename: up.server_filename, filename }],
      }),
    });
    const proc = (await procRes.json()) as ProcessResponse;
    if (proc.status && proc.status !== 'TaskSuccess') {
      throw new IlovepdfError('unknown', `process: ${proc.status}`);
    }

    opts.onProgress?.('downloading');
    const dlRes = await call('download', `${base}/download/${encodeURIComponent(start.task)}`, {
      method: 'GET',
      headers: auth,
    });
    const blob = await dlRes.blob();
    const head = new Uint8Array(await blob.slice(0, 5).arrayBuffer());
    if (String.fromCharCode(...head) !== '%PDF-') {
      throw new IlovepdfError('unknown', 'download: result is not a PDF');
    }
    return new Blob([blob], { type: 'application/pdf' });
  } catch (e) {
    if (e instanceof IlovepdfError) throw e;
    if (timedOut) throw new IlovepdfError('timeout');
    if (isAbort(e) || signal.aborted) throw new IlovepdfError('aborted');
    throw new IlovepdfError('unknown', (e as Error)?.message);
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener('abort', onUserAbort);
    if (started) {
      // Remove the files from iLovePDF right away. Not tied to `signal`: it must run after a timeout too.
      try {
        await fetchImpl(`https://${started.server}/v1/task/${encodeURIComponent(started.task)}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${started.token}` },
          signal: AbortSignal.timeout(15_000),
        });
      } catch {
        /* best effort; iLovePDF also deletes files automatically after a few hours */
      }
    }
  }
}
