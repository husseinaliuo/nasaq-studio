import { Hono } from 'hono';
import { sql } from '../budget';
import { safeEqual, type Secrets } from '../security';
import { addressOf, noteEvent } from '../security-log/note';
import type { AuthSecrets } from './auth';

/*
 * Links to files in R2, so a phone can play them without logging in. A link holds an HMAC
 * signature of the file and an expiry time, so it opens only that file, for a while. Two kinds:
 * - tests/: the owner's test files, staging only, keyed with STAGING_RUN_TOKEN, for a few days;
 * - videos/: users' videos (task 1.4), every server, keyed with AUTH_SECRET, for a day. The app
 *   asks for a fresh link each time it shows a video, and only the video's owner gets one.
 * - photos/: character photos, keyed with AUTH_SECRET. Only the image model gets a link, for a few
 *   hours, when a video is made from the photo.
 * Range requests are served, which phones need to play video.
 */

export const LINK_HOURS = 72;
export const VIDEO_LINK_HOURS = 24;
/** Long enough for the first frame to be drawn, even after a wait in the model's queue. */
export const PHOTO_LINK_HOURS = 6;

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

/** A link that opens one stored file for some hours (LINK_HOURS unless given). */
export async function mediaLink(
  origin: string,
  key: string,
  secret: string,
  nowMs = Date.now(),
  hours = LINK_HOURS,
): Promise<string> {
  const expires = Math.floor(nowMs / 1000) + hours * 3600;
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

/** The key that signs links to this file, or none when it is not served here. */
function secretFor(env: Env & Secrets & AuthSecrets, key: string): string | undefined {
  if (key.startsWith('videos/') || key.startsWith('photos/')) return env.AUTH_SECRET;
  if (key.startsWith('tests/') && env.APP_ENV !== 'production') return env.STAGING_RUN_TOKEN;
  return undefined;
}

media.get('/*', async (c) => {
  const env = c.env as Env & Secrets & AuthSecrets;
  const notFound = () => c.json({ error: { code: 'NOT_FOUND' } }, 404);
  let key: string;
  try {
    key = c.req.path
      .replace(/^\/api\/media\//, '')
      .split('/')
      .map(decodeURIComponent)
      .join('/');
  } catch {
    // A broken %-escape (URIError): no file has such a name, and it is not a server failure.
    return notFound();
  }
  if (key.split('/').some((part) => part === '..' || part === '')) return notFound();
  const secret = secretFor(env, key);
  if (!secret) return notFound();
  const expires = Number(c.req.query('e'));
  const given = c.req.query('s') ?? '';
  if (!Number.isInteger(expires) || expires * 1000 < Date.now()) {
    return c.json({ error: { code: 'LINK_EXPIRED' } }, 403);
  }
  if (!safeEqual(given, await signature(secret, key, expires))) {
    // Only the server can sign a link: a wrong signature was edited or made up.
    await noteEvent(c, { kind: 'bad_media_link', address: addressOf(c) });
    return c.json({ error: { code: 'UNAUTHORIZED' } }, 403);
  }

  // A video a moderator hid stops playing at once, even from a link given before.
  // The key names its generation: videos/<id>.mp4, or videos/<id>/part-<n>.mp4 for a part.
  if (key.startsWith('videos/')) {
    const id = /^videos\/([^/]+?)(?:\.mp4|\/)/.exec(key)?.[1];
    const row = await sql(env)
      .prepare('SELECT hidden_at FROM generations WHERE id = ?1')
      .bind(id ?? '')
      .first<{ hidden_at: string | null }>();
    if (row?.hidden_at) return notFound();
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
