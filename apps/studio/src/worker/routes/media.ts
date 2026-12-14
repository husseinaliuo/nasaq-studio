import { Hono } from 'hono';
import { safeEqual, type Secrets } from '../security';

/*
 * Links to the test files in R2, so the owner can watch them on a phone. Staging only. A link
 * holds an HMAC signature (keyed with STAGING_RUN_TOKEN) of the file and an expiry time, so it
 * opens without logging in, for a few days, and only for that file. Range requests are served,
 * which phones need to play video.
 */

export const LINK_HOURS = 72;

const encoder = new TextEncoder();

async function signature(secret: string, key: string, expires: number): Promise<string> {
  const hmacKey = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const mac = new Uint8Array(
    await crypto.subtle.sign('HMAC', hmacKey, encoder.encode(`${key}\n${expires}`)),
  );
  return btoa(String.fromCharCode(...mac))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
}

/** A link that opens one stored test file for LINK_HOURS hours. */
export async function mediaLink(
  origin: string,
  key: string,
  secret: string,
  nowMs = Date.now(),
): Promise<string> {
  const expires = Math.floor(nowMs / 1000) + LINK_HOURS * 3600;
  const path = key.split('/').map(encodeURIComponent).join('/');
  return `${origin}/api/media/${path}?e=${expires}&s=${await signature(secret, key, expires)}`;
}

/**
 * The Content-Range of a ranged answer. R2 returns its range with every field present, some of
 * them undefined (for example `suffix: undefined` on an offset range), so each field is checked
 * for a value, never only for its presence.
 */
export function contentRange(range: R2Range, size: number) {
  const r = range as { offset?: number; length?: number; suffix?: number };
  let offset: number;
  let length: number;
  if (typeof r.suffix === 'number') {
    length = Math.min(r.suffix, size);
    offset = size - length;
  } else {
    offset = r.offset ?? 0;
    length = Math.min(r.length ?? size - offset, size - offset);
  }
  return { length, header: `bytes ${offset}-${offset + length - 1}/${size}` };
}

export const media = new Hono<{ Bindings: Env }>();

media.get('/*', async (c) => {
  const env = c.env as Env & Secrets;
  const notFound = () => c.json({ error: { code: 'NOT_FOUND' } }, 404);
  if (env.APP_ENV === 'production' || !env.STAGING_RUN_TOKEN) return notFound();
  const key = c.req.path
    .replace(/^\/api\/media\//, '')
    .split('/')
    .map(decodeURIComponent)
    .join('/');
  if (!key.startsWith('tests/')) return notFound();
  const expires = Number(c.req.query('e'));
  const given = c.req.query('s') ?? '';
  if (!Number.isInteger(expires) || expires * 1000 < Date.now()) {
    return c.json({ error: { code: 'LINK_EXPIRED' } }, 403);
  }
  if (!safeEqual(given, await signature(env.STAGING_RUN_TOKEN, key, expires))) {
    return c.json({ error: { code: 'UNAUTHORIZED' } }, 403);
  }

  const asksRange = c.req.header('range') !== undefined;
  const object = await env.MEDIA.get(key, asksRange ? { range: c.req.raw.headers } : {});
  if (!object) return notFound();
  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set('etag', object.httpEtag);
  headers.set('accept-ranges', 'bytes');
  headers.set('cache-control', 'private, max-age=3600');
  if (asksRange && object.range) {
    const range = contentRange(object.range, object.size);
    headers.set('content-range', range.header);
    headers.set('content-length', String(range.length));
    return new Response(object.body, { status: 206, headers });
  }
  headers.set('content-length', String(object.size));
  return new Response(object.body, { status: 200, headers });
});
