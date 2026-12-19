import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  convertDocxToPdf,
  IlovepdfError,
  isPdfConversionConfigured,
  resetConfiguredCache,
  type ConversionStage,
} from '../../src/lib/ilovepdf';

const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]); // %PDF-1.7

type Handler = (url: string, init: RequestInit) => Response | Promise<Response>;

function jsonRes(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

/** A fake iLovePDF: routes by URL; records every call. */
function fakeApi(
  overrides: Partial<
    Record<'token' | 'start' | 'upload' | 'process' | 'download' | 'delete', Handler>
  > = {},
) {
  const calls: { step: string; url: string; init: RequestInit }[] = [];
  const route = (url: string, init: RequestInit): string => {
    if (url === '/api/ilovepdf-token') return 'token';
    if (url.endsWith('/v1/start/officepdf')) return 'start';
    if (url.endsWith('/v1/upload')) return 'upload';
    if (url.endsWith('/v1/process')) return 'process';
    if (url.includes('/v1/download/')) return 'download';
    if (url.includes('/v1/task/') && init.method === 'DELETE') return 'delete';
    throw new Error(`unexpected ${url}`);
  };
  const defaults: Record<string, Handler> = {
    token: () => jsonRes({ token: 'tok', expiresAt: Date.now() + 1000 }),
    start: () =>
      jsonRes({ server: 'api11.ilovepdf.com', task: 'task123', remaining_credits: 2490 }),
    upload: () => jsonRes({ server_filename: 'srv.docx' }),
    process: () => jsonRes({ download_filename: 'x.pdf', status: 'TaskSuccess' }),
    download: () => new Response(PDF, { headers: { 'content-type': 'application/octet-stream' } }),
    delete: () => jsonRes({ status: 'TaskDeleted' }),
  };
  const fetchImpl = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input);
    const step = route(url, init);
    calls.push({ step, url, init });
    if (init.signal?.aborted) throw new DOMException('aborted', 'AbortError');
    return (overrides[step as keyof typeof overrides] ?? defaults[step]!)(url, init);
  });
  return { fetchImpl: fetchImpl as unknown as typeof fetch, calls };
}

const docx = new Blob(['PK fake'], {
  type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('convertDocxToPdf', () => {
  it('runs token → start → upload → process → download → delete', async () => {
    const { fetchImpl, calls } = fakeApi();
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    const stages: ConversionStage[] = [];
    const pdf = await convertDocxToPdf(docx, 'a.docx', {
      fetchImpl,
      onProgress: (s) => stages.push(s),
    });
    expect(pdf.type).toBe('application/pdf');
    expect(new Uint8Array(await pdf.arrayBuffer())).toEqual(PDF);
    expect(calls.map((c) => c.step)).toEqual([
      'token',
      'start',
      'upload',
      'process',
      'download',
      'delete',
    ]);
    expect(stages).toEqual(['starting', 'uploading', 'converting', 'downloading']);
    expect(info).toHaveBeenCalledWith('[iLovePDF] remaining credits: 2490');

    const start = calls[1]!;
    expect(start.url).toBe('https://api.ilovepdf.com/v1/start/officepdf');
    expect((start.init.headers as Record<string, string>).Authorization).toBe('Bearer tok');
    const upload = calls[2]!;
    expect(upload.url).toBe('https://api11.ilovepdf.com/v1/upload');
    const form = upload.init.body as FormData;
    expect(form.get('task')).toBe('task123');
    expect((form.get('file') as File).name).toBe('a.docx');
    const proc = JSON.parse(calls[3]!.init.body as string);
    expect(proc).toEqual({
      task: 'task123',
      tool: 'officepdf',
      files: [{ server_filename: 'srv.docx', filename: 'a.docx' }],
    });
    expect(calls[4]!.url).toBe('https://api11.ilovepdf.com/v1/download/task123');
    expect(calls[5]!.url).toBe('https://api11.ilovepdf.com/v1/task/task123');
  });

  it('reports a missing token function as not configured and makes no iLovePDF calls', async () => {
    const { fetchImpl, calls } = fakeApi({
      token: () =>
        new Response('<!doctype html>', { status: 200, headers: { 'content-type': 'text/html' } }),
    });
    await expect(convertDocxToPdf(docx, 'a.docx', { fetchImpl })).rejects.toMatchObject({
      kind: 'notConfigured',
    });
    expect(calls.map((c) => c.step)).toEqual(['token']);
  });

  it('maps a network failure', async () => {
    const { fetchImpl, calls } = fakeApi({
      upload: () => {
        throw new TypeError('Failed to fetch');
      },
    });
    await expect(convertDocxToPdf(docx, 'a.docx', { fetchImpl })).rejects.toMatchObject({
      kind: 'network',
    });
    expect(calls.at(-1)!.step).toBe('delete');
  });

  it('maps running out of credits', async () => {
    const { fetchImpl, calls } = fakeApi({
      process: () =>
        jsonRes({ error: { type: 'ProcessingError', message: 'Not enough credits' } }, 400),
    });
    const err = (await convertDocxToPdf(docx, 'a.docx', { fetchImpl }).catch(
      (e) => e,
    )) as IlovepdfError;
    expect(err).toBeInstanceOf(IlovepdfError);
    expect(err.kind).toBe('credits');
    expect(err.message).toMatch(/run out of credits/);
    expect(calls.at(-1)!.step).toBe('delete');
  });

  it('maps a file that is too large', async () => {
    const { fetchImpl } = fakeApi({
      upload: () => new Response('Request Entity Too Large', { status: 413 }),
    });
    await expect(convertDocxToPdf(docx, 'a.docx', { fetchImpl })).rejects.toMatchObject({
      kind: 'tooLarge',
    });
  });

  it('maps an unauthorised start', async () => {
    const { fetchImpl, calls } = fakeApi({
      start: () => jsonRes({ name: 'Unauthorized', message: 'Invalid token' }, 401),
    });
    await expect(convertDocxToPdf(docx, 'a.docx', { fetchImpl })).rejects.toMatchObject({
      kind: 'auth',
    });
    // No task was created, so there is nothing to delete.
    expect(calls.map((c) => c.step)).toEqual(['token', 'start']);
  });

  it('maps our rate limit', async () => {
    const { fetchImpl } = fakeApi({ token: () => jsonRes({ error: 'rate_limited' }, 429) });
    await expect(convertDocxToPdf(docx, 'a.docx', { fetchImpl })).rejects.toMatchObject({
      kind: 'rateLimited',
    });
  });

  it('rejects a download that is not a PDF', async () => {
    const { fetchImpl } = fakeApi({ download: () => new Response('PK zip', { status: 200 }) });
    await expect(convertDocxToPdf(docx, 'a.docx', { fetchImpl })).rejects.toMatchObject({
      kind: 'unknown',
    });
  });

  it('times out after 90 seconds and still deletes the task', async () => {
    vi.useFakeTimers();
    const { fetchImpl, calls } = fakeApi({
      process: (_url, init) =>
        new Promise((_resolve, reject) => {
          init.signal!.addEventListener('abort', () =>
            reject(new DOMException('aborted', 'AbortError')),
          );
        }),
    });
    const p = convertDocxToPdf(docx, 'a.docx', { fetchImpl }).catch((e) => e);
    await vi.advanceTimersByTimeAsync(90_001);
    const err = (await p) as IlovepdfError;
    expect(err.kind).toBe('timeout');
    expect(calls.at(-1)!.step).toBe('delete');
  });

  it('can be cancelled by the caller', async () => {
    const ac = new AbortController();
    const { fetchImpl, calls } = fakeApi({
      upload: (_url, init) => {
        ac.abort();
        if (init.signal?.aborted) throw new DOMException('aborted', 'AbortError');
        return jsonRes({ server_filename: 'x' });
      },
    });
    await expect(
      convertDocxToPdf(docx, 'a.docx', { fetchImpl, signal: ac.signal }),
    ).rejects.toMatchObject({ kind: 'aborted' });
    expect(calls.at(-1)!.step).toBe('delete');
  });

  it('refuses an unexpected server host from /start', async () => {
    const { fetchImpl } = fakeApi({
      start: () => jsonRes({ server: 'evil.example.com', task: 't' }),
    });
    await expect(convertDocxToPdf(docx, 'a.docx', { fetchImpl })).rejects.toMatchObject({
      kind: 'unknown',
    });
  });
});

describe('isPdfConversionConfigured', () => {
  afterEach(() => resetConfiguredCache());
  it('is true only when the function says so', async () => {
    const yes = vi.fn(async () => jsonRes({ configured: true })) as unknown as typeof fetch;
    expect(await isPdfConversionConfigured(yes)).toBe(true);
    resetConfiguredCache();
    const html = vi.fn(
      async () => new Response('<html>', { headers: { 'content-type': 'text/html' } }),
    ) as unknown as typeof fetch;
    expect(await isPdfConversionConfigured(html)).toBe(false);
    resetConfiguredCache();
    const down = vi.fn(async () => {
      throw new TypeError('offline');
    }) as unknown as typeof fetch;
    expect(await isPdfConversionConfigured(down)).toBe(false);
  });
});
