import {
  PHOTO_MAX_BYTES,
  PHOTO_RIGHTS_HEADER,
  PHOTO_TYPES,
  type PhotoErrorCode,
  type PhotoType,
  type PhotoView,
} from '@nasaq/api';
import { Hono, type Context } from 'hono';
import { sql } from '../budget';
import { MemoryOtpSender } from '../auth/otp-sender';
import { AuthService } from '../auth/service';
import { PhotoLimitError, PhotoService, photoView } from '../photos/service';
import { sessionToken, type AuthSecrets } from './auth';

const fail = (code: PhotoErrorCode | 'NOT_CONFIGURED' | 'SIGNED_OUT') => ({ error: { code } });

const isPhotoType = (type: string): type is PhotoType =>
  (PHOTO_TYPES as readonly string[]).includes(type);

/**
 * What the bytes really are, by the first bytes every such file starts with, whatever the request
 * claims: a JPEG, a PNG or a WebP, else undefined (the owner's security review, 19 Dec 2026).
 */
export function imageTypeOf(bytes: Uint8Array): PhotoType | undefined {
  const startsWith = (...signature: number[]) => signature.every((b, i) => bytes[i] === b);
  const text = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  if (startsWith(0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (startsWith(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png';
  if (bytes.length >= 12 && text(0, 4) === 'RIFF' && text(8, 12) === 'WEBP') return 'image/webp';
  return undefined;
}

/**
 * The body, read only up to max bytes: null as soon as it is longer, so a huge upload stops
 * there instead of filling the Worker's memory (a declared size can be left out).
 */
async function readCapped(request: Request, max: number): Promise<Uint8Array<ArrayBuffer> | null> {
  if (!request.body) return new Uint8Array(0);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    const chunk: Uint8Array = value instanceof Uint8Array ? value : new Uint8Array(value);
    size += chunk.byteLength;
    if (size > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(chunk);
  }
  const body = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    body.set(chunk, at);
    at += chunk.byteLength;
  }
  return body;
}

/**
 * /api/photos: a photo of a person in the user's scenario. The body is the image itself. The
 * user must confirm, in PHOTO_RIGHTS_HEADER, that they may use it and its people agreed. Nothing
 * is sent anywhere here: the photo reaches the image model only when a video is made from it.
 */
export function createPhotoRoutes(options: { now?: () => number } = {}) {
  const photos = new Hono<{ Bindings: Env }>();

  async function session(c: Context) {
    const env = c.env as Env & AuthSecrets;
    c.header('Cache-Control', 'no-store');
    if (!env.AUTH_SECRET) return { error: c.json(fail('NOT_CONFIGURED'), 503) } as const;
    const db = sql(env);
    const auth = new AuthService({ db, sender: new MemoryOtpSender(), secret: env.AUTH_SECRET });
    const user = await auth.userOf(sessionToken(c));
    if (!user) return { error: c.json(fail('SIGNED_OUT'), 401) } as const;
    return { user, service: new PhotoService({ db, store: env.MEDIA, now: options.now }) } as const;
  }

  photos.post('/', async (c) => {
    const s = await session(c);
    if ('error' in s) return s.error;
    if (c.req.header(PHOTO_RIGHTS_HEADER) !== 'yes') {
      return c.json(fail('PHOTO_RIGHTS_REQUIRED'), 400);
    }
    const type = (c.req.header('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
    if (!isPhotoType(type)) return c.json(fail('PHOTO_TYPE'), 415);
    const declared = Number(c.req.header('content-length'));
    if (Number.isFinite(declared) && declared > PHOTO_MAX_BYTES) {
      return c.json(fail('PHOTO_TOO_BIG'), 413);
    }
    const file = await readCapped(c.req.raw, PHOTO_MAX_BYTES);
    if (!file) return c.json(fail('PHOTO_TOO_BIG'), 413);
    // The bytes must be an image of one of our types; it is kept as what it really is.
    const real = imageTypeOf(file);
    if (!real) return c.json(fail('PHOTO_TYPE'), 415);
    try {
      const photo = await s.service.add(s.user.id, file.buffer, real);
      return c.json<{ photo: PhotoView }>({ photo: photoView(photo) }, 201);
    } catch (err) {
      if (err instanceof PhotoLimitError) return c.json(fail('TOO_MANY_PHOTOS'), 409);
      throw err;
    }
  });

  photos.delete('/:id', async (c) => {
    const s = await session(c);
    if ('error' in s) return s.error;
    if (!(await s.service.remove(s.user.id, c.req.param('id')))) {
      return c.json(fail('PHOTO_NOT_FOUND'), 404);
    }
    return c.json({ deleted: true });
  });

  return photos;
}
