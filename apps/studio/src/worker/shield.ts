import type { MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { getCookie } from 'hono/cookie';
import { allowed, type LimiterName } from './limits';
import { SESSION_COOKIE, sessionToken } from './routes/auth';
import { addressOf, noteEvent } from './security-log/note';

/*
 * Checks every /api request passes before its route (the owner's security review, 19 Dec 2026).
 * Each answers with a plain error code and changes nothing for the apps as they are.
 */

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * Plain HTTP would carry the session and the sign-in code in clear, so it is refused, except on
 * this computer (development and tests). Cloudflare says how the visitor came in cf-visitor.
 */
export const httpsOnly: MiddlewareHandler = async (c, next) => {
  const url = new URL(c.req.url);
  const visitor = c.req.header('cf-visitor') ?? '';
  const plain = url.protocol === 'http:' && !visitor.includes('"https"');
  if (plain && !LOCAL_HOSTS.has(url.hostname)) {
    return c.json({ error: { code: 'HTTPS_REQUIRED' } }, 403);
  }
  await next();
};

const CHANGES_DATA = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
/** Apple's and Google's servers post here with their own proof. They are not browsers. */
const STORE_WEBHOOKS = '/api/iap/webhooks/';

/**
 * A browser sends our session cookie with every request to us, even one that a page on another
 * website makes. So a request that changes data and carries the cookie must come from our own
 * pages: its Origin header says where it came from (or, without one, Sec-Fetch-Site). The apps
 * send their token in a header, which no other website can do, so they pass as before.
 */
export const sameOrigin: MiddlewareHandler = async (c, next) => {
  if (!CHANGES_DATA.has(c.req.method) || c.req.path.startsWith(STORE_WEBHOOKS)) return next();
  if (getCookie(c, SESSION_COOKIE) === undefined) return next();
  const origin = c.req.header('origin');
  const site = c.req.header('sec-fetch-site');
  const elsewhere = origin
    ? origin !== new URL(c.req.url).origin
    : site === 'cross-site' || site === 'same-site';
  if (elsewhere) {
    await noteEvent(c, { kind: 'bad_origin', address: addressOf(c), token: sessionToken(c) });
    return c.json({ error: { code: 'FORBIDDEN_ORIGIN' } }, 403);
  }
  await next();
};

/**
 * Not limited here: file links are signed and a video plays in many small ranges; the stores
 * retry their webhooks on 429; the staging test tools need STAGING_RUN_TOKEN anyway.
 */
const UNLIMITED = ['/api/media/', STORE_WEBHOOKS, '/api/internal/'];

/** The session token, hashed: the limiter's key, so the token itself is never sent to it. */
async function tokenKey(token: string): Promise<string> {
  const digest = new Uint8Array(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)),
  );
  return [...digest.slice(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Requests a minute, per network address and per signed-in account (REQUEST_LIMITS). Over the
 * limit, the answer is 429 RATE_LIMITED and the apps say to wait a minute.
 */
export const rateLimit: MiddlewareHandler = async (c, next) => {
  if (UNLIMITED.some((prefix) => c.req.path.startsWith(prefix))) return next();
  const address = addressOf(c);
  const token = sessionToken(c);
  const checks: Array<[LimiterName, string]> = [];
  if (address) checks.push(['ADDRESS_LIMIT', address]);
  if (token) checks.push(['ACCOUNT_LIMIT', await tokenKey(token)]);
  for (const [name, key] of checks) {
    if (await allowed(c.env as Env, name, key)) continue;
    await noteEvent(c, {
      kind: 'rate_limited',
      address,
      token: name === 'ACCOUNT_LIMIT' ? token : undefined,
      subject: `${name}:${key}`,
    });
    c.header('Retry-After', '60');
    return c.json({ error: { code: 'RATE_LIMITED' } }, 429);
  }
  await next();
};

/** The largest request body but a photo's: far above any form or purchase the apps send. */
export const BODY_MAX_BYTES = 1024 * 1024;

const capped = bodyLimit({
  maxSize: BODY_MAX_BYTES,
  onError: (c) => c.json({ error: { code: 'TOO_LARGE' } }, 413),
});

/**
 * A huge body would fill the Worker's memory before any check reads it, so every body stops at
 * BODY_MAX_BYTES. A photo has its own, larger limit, checked while it is read (routes/photos.ts).
 */
export const bodyCap: MiddlewareHandler = (c, next) =>
  c.req.path === '/api/photos' || c.req.path.startsWith('/api/photos/') ? next() : capped(c, next);
