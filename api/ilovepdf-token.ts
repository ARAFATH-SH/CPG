/**
 * Vercel Function: hands out short-lived iLovePDF (iLoveAPI) tokens so the browser can convert
 * DOCX → PDF without ever seeing the project keys.
 *
 *   GET  /api/ilovepdf-token  → { configured: boolean }            (no token, safe to call)
 *   POST /api/ilovepdf-token  → { token, expiresAt }               (Origin must be allowed)
 *
 * Env (server-side only, never VITE_*):
 *   ILOVEPDF_PUBLIC_KEY   project public key  (required)
 *   ILOVEPDF_SECRET_KEY   project secret key  (needed for ILOVEPDF_TOKEN_MODE=selfsigned)
 *   ALLOWED_ORIGINS       extra comma-separated origins, e.g. https://covers.example.com
 *                         (the site's own origin is always allowed; if this is empty,
 *                         http://localhost:* and http://127.0.0.1:* are allowed too)
 *   ILOVEPDF_TOKEN_MODE   "auth" (default: POST https://api.ilovepdf.com/v1/auth with the public key)
 *                         or "selfsigned" (HS256 JWT signed with the secret key, 10-minute expiry)
 */
import { createHmac } from 'node:crypto';

const AUTH_URL = 'https://api.ilovepdf.com/v1/auth';
const SELF_SIGNED_TTL_S = 10 * 60;
const AUTH_TOKEN_TTL_S = 60 * 60; // iLoveAPI: "all signed tokens expire after 1 hour"

// Best-effort, per-instance rate limit: 20 tokens per IP per 10 minutes.
const RATE_LIMIT = 20;
const RATE_WINDOW_MS = 10 * 60 * 1000;
const hits = new Map<string, number[]>();

function json(body: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store, max-age=0',
      Pragma: 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      Vary: 'Origin',
      ...extra,
    },
  });
}

function keys() {
  return {
    publicKey: process.env.ILOVEPDF_PUBLIC_KEY?.trim() ?? '',
    secretKey: process.env.ILOVEPDF_SECRET_KEY?.trim() ?? '',
    mode: (process.env.ILOVEPDF_TOKEN_MODE?.trim().toLowerCase() || 'auth') as
      'auth' | 'selfsigned',
  };
}

function isConfigured(): boolean {
  const k = keys();
  return k.mode === 'selfsigned' ? Boolean(k.publicKey && k.secretKey) : Boolean(k.publicKey);
}

export function isOriginAllowed(
  origin: string | null,
  allowedEnv = process.env.ALLOWED_ORIGINS ?? '',
): boolean {
  if (!origin) return false;
  const allowed = allowedEnv
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  if (allowed.length === 0) return /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
  return allowed.includes(origin.replace(/\/+$/, ''));
}

/** True when the page calling us is served from the same host as this function. */
export function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  if (!origin) return false;
  try {
    const host = request.headers.get('host') ?? new URL(request.url).host;
    return new URL(origin).host === host.toLowerCase();
  } catch {
    return false; // e.g. Origin: null
  }
}

function clientIp(req: Request): string {
  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) return fwd.split(',')[0]!.trim();
  return req.headers.get('x-real-ip') ?? 'unknown';
}

export function rateLimited(ip: string, now = Date.now()): boolean {
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < RATE_WINDOW_MS);
  if (recent.length >= RATE_LIMIT) {
    hits.set(ip, recent);
    return true;
  }
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 5000) {
    for (const [k, v] of hits) if (v.every((t) => now - t >= RATE_WINDOW_MS)) hits.delete(k);
  }
  return false;
}

export function resetRateLimit(): void {
  hits.clear();
}

const b64url = (b: Buffer | string) => Buffer.from(b).toString('base64url');

/** HS256 JWT signed with the project's secret key, identified by the public key in `jti`. */
export function selfSignedToken(
  publicKey: string,
  secretKey: string,
  now = Math.floor(Date.now() / 1000),
) {
  const header = { typ: 'JWT', alg: 'HS256' };
  const payload = {
    iss: 'api.ilovepdf.com',
    aud: '',
    iat: now - 5,
    nbf: now - 5,
    exp: now + SELF_SIGNED_TTL_S,
    jti: publicKey,
  };
  const data = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`;
  const sig = createHmac('sha256', secretKey).update(data).digest('base64url');
  return { token: `${data}.${sig}`, expiresAt: (now + SELF_SIGNED_TTL_S) * 1000 };
}

async function authToken(publicKey: string, fetchImpl: typeof fetch = fetch) {
  const res = await fetchImpl(AUTH_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ public_key: publicKey }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`iLovePDF auth failed (${res.status})`);
  const body = (await res.json()) as { token?: string };
  if (!body.token) throw new Error('iLovePDF auth returned no token');
  return { token: body.token, expiresAt: Date.now() + (AUTH_TOKEN_TTL_S - 60) * 1000 };
}

export async function GET(): Promise<Response> {
  return json({ configured: isConfigured() });
}

export async function POST(request: Request): Promise<Response> {
  if (!isSameOrigin(request) && !isOriginAllowed(request.headers.get('origin'))) {
    return json({ error: 'forbidden_origin' }, 403);
  }
  if (!isConfigured()) return json({ error: 'not_configured' }, 503);
  if (rateLimited(clientIp(request))) {
    return json({ error: 'rate_limited' }, 429, { 'Retry-After': '600' });
  }
  const { publicKey, secretKey, mode } = keys();
  try {
    const result =
      mode === 'selfsigned' ? selfSignedToken(publicKey, secretKey) : await authToken(publicKey);
    return json(result);
  } catch (e) {
    console.error('[ilovepdf-token]', (e as Error).message);
    return json({ error: 'upstream_error' }, 502);
  }
}

const notAllowed = () => json({ error: 'method_not_allowed' }, 405, { Allow: 'GET, POST' });
export const PUT = notAllowed;
export const PATCH = notAllowed;
export const DELETE = notAllowed;
