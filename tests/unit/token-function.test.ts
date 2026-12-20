import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHmac } from 'node:crypto';
import {
  GET,
  POST,
  PUT,
  isOriginAllowed,
  rateLimited,
  resetRateLimit,
  selfSignedToken,
} from '../../api/ilovepdf-token';

const PUBLIC = 'project_public_TESTKEY';
const SECRET = 'secret_key_TESTSECRET';

function req(origin: string | null, ip = '1.2.3.4') {
  const headers: Record<string, string> = { 'x-forwarded-for': `${ip}, 10.0.0.1` };
  if (origin) headers.origin = origin;
  return new Request('https://covers.example.com/api/ilovepdf-token', {
    method: 'POST',
    headers,
    body: '{}',
  });
}

beforeEach(() => {
  resetRateLimit();
  vi.stubEnv('ILOVEPDF_PUBLIC_KEY', PUBLIC);
  vi.stubEnv('ILOVEPDF_SECRET_KEY', SECRET);
  vi.stubEnv('ALLOWED_ORIGINS', 'https://covers.example.com, http://localhost:3000');
  vi.stubEnv('ILOVEPDF_TOKEN_MODE', 'selfsigned');
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('token function', () => {
  it('returns a token to an allowed origin with no-store headers and no keys', async () => {
    const res = await POST(req('https://covers.example.com'));
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toContain('no-store');
    const text = await res.text();
    expect(text).not.toContain(SECRET);
    const body = JSON.parse(text) as { token: string; expiresAt: number };
    expect(body.token.split('.')).toHaveLength(3);
    expect(body.expiresAt).toBeGreaterThan(Date.now());
  });

  it('rejects other origins and missing Origin', async () => {
    expect((await POST(req('https://evil.example.com'))).status).toBe(403);
    expect((await POST(req(null))).status).toBe(403);
  });

  it("always allows the site's own origin, whatever ALLOWED_ORIGINS says", async () => {
    for (const allowed of ['', 'https://other.example.com']) {
      vi.stubEnv('ALLOWED_ORIGINS', allowed);
      expect((await POST(req('https://covers.example.com'))).status).toBe(200);
      expect((await POST(req('https://evil.example.com'))).status).toBe(403);
      expect((await POST(req('https://covers.example.com.evil.com'))).status).toBe(403);
      expect((await POST(req('null'))).status).toBe(403);
    }
  });

  it('compares with the Host header when there is one', async () => {
    vi.stubEnv('ALLOWED_ORIGINS', '');
    const r = req('https://preview.example.app');
    r.headers.set('host', 'preview.example.app');
    expect((await POST(r)).status).toBe(200);
  });

  it('allows only localhost when ALLOWED_ORIGINS is empty', () => {
    expect(isOriginAllowed('http://localhost:3000', '')).toBe(true);
    expect(isOriginAllowed('http://127.0.0.1:5173', '')).toBe(true);
    expect(isOriginAllowed('https://covers.example.com', '')).toBe(false);
    expect(isOriginAllowed('https://covers.example.com', 'https://covers.example.com/')).toBe(true);
  });

  it('rejects methods other than GET and POST', async () => {
    expect((await PUT()).status).toBe(405);
  });

  it('reports configuration on GET without handing out a token', async () => {
    const body = (await (await GET()).json()) as Record<string, unknown>;
    expect(body).toEqual({ configured: true });
    vi.stubEnv('ILOVEPDF_PUBLIC_KEY', '');
    expect(await (await GET()).json()).toEqual({ configured: false });
    expect((await POST(req('https://covers.example.com'))).status).toBe(503);
  });

  it('rate-limits to 20 tokens per IP per 10 minutes', async () => {
    for (let i = 0; i < 20; i++)
      expect((await POST(req('https://covers.example.com', '9.9.9.9'))).status).toBe(200);
    const blocked = await POST(req('https://covers.example.com', '9.9.9.9'));
    expect(blocked.status).toBe(429);
    expect((await POST(req('https://covers.example.com', '8.8.8.8'))).status).toBe(200);
    resetRateLimit();
    const t0 = 1_000_000;
    for (let i = 0; i < 20; i++) rateLimited('x', t0);
    expect(rateLimited('x', t0 + 1)).toBe(true);
    expect(rateLimited('x', t0 + 10 * 60 * 1000 + 1)).toBe(false);
  });

  it('signs an HS256 JWT with the secret key and a short expiry', () => {
    const now = 1_700_000_000;
    const { token } = selfSignedToken(PUBLIC, SECRET, now);
    const [h, p, sig] = token.split('.');
    expect(JSON.parse(Buffer.from(h!, 'base64url').toString())).toEqual({
      typ: 'JWT',
      alg: 'HS256',
    });
    const payload = JSON.parse(Buffer.from(p!, 'base64url').toString());
    expect(payload.jti).toBe(PUBLIC);
    expect(payload.exp - now).toBe(600);
    expect(sig).toBe(createHmac('sha256', SECRET).update(`${h}.${p}`).digest('base64url'));
  });

  it('uses POST /v1/auth with the public key in auth mode', async () => {
    vi.stubEnv('ILOVEPDF_TOKEN_MODE', '');
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ token: 'from-auth' }), {
          headers: { 'content-type': 'application/json' },
        }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const res = await POST(req('https://covers.example.com'));
    expect(((await res.json()) as { token: string }).token).toBe('from-auth');
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.ilovepdf.com/v1/auth');
    expect(JSON.parse(init.body as string)).toEqual({ public_key: PUBLIC });
  });

  it('hides upstream errors', async () => {
    vi.stubEnv('ILOVEPDF_TOKEN_MODE', 'auth');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('nope', { status: 500 })),
    );
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await POST(req('https://covers.example.com'));
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: 'upstream_error' });
  });
});
