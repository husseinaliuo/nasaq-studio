import {
  PUSH_PLATFORMS,
  type PushErrorCode,
  type PushPlatform,
  type PushPreferences,
} from '@nasaq/api';
import { Hono, type Context } from 'hono';
import { sql } from '../budget';
import { MemoryOtpSender } from '../auth/otp-sender';
import { AuthService } from '../auth/service';
import { PushService, isPushToken } from '../push/service';
import { sessionToken, type AuthSecrets } from './auth';

const fail = (code: PushErrorCode | 'NOT_CONFIGURED' | 'SIGNED_OUT') => ({ error: { code } });

const isPlatform = (value: unknown): value is PushPlatform =>
  (PUSH_PLATFORMS as readonly unknown[]).includes(value);

/**
 * /api/push/token: the phone's Expo push token, so a finished video can tell the user. The app
 * saves it after it asks the phone's permission, and removes it on sign-out.
 * /api/push/preferences: whether the account also gets the team's offers (off until turned on).
 */
export function createPushRoutes(options: { now?: () => number } = {}) {
  const push = new Hono<{ Bindings: Env }>();

  async function session(c: Context) {
    const env = c.env as Env & AuthSecrets;
    c.header('Cache-Control', 'no-store');
    if (!env.AUTH_SECRET) return { error: c.json(fail('NOT_CONFIGURED'), 503) } as const;
    const db = sql(env);
    const auth = new AuthService({ db, sender: new MemoryOtpSender(), secret: env.AUTH_SECRET });
    const user = await auth.userOf(sessionToken(c));
    if (!user) return { error: c.json(fail('SIGNED_OUT'), 401) } as const;
    return { user, service: new PushService({ db, now: options.now }) } as const;
  }

  const bodyOf = async (c: Context) =>
    ((await c.req.json().catch(() => null)) ?? {}) as Record<string, unknown>;

  push.post('/token', async (c) => {
    const s = await session(c);
    if ('error' in s) return s.error;
    const { token, platform } = await bodyOf(c);
    if (!isPushToken(token) || !isPlatform(platform)) {
      return c.json(fail('INVALID_PUSH_TOKEN'), 400);
    }
    await s.service.save(s.user.id, token, platform);
    return c.json({ saved: true });
  });

  push.delete('/token', async (c) => {
    const s = await session(c);
    if ('error' in s) return s.error;
    const { token } = await bodyOf(c);
    if (!isPushToken(token)) return c.json(fail('INVALID_PUSH_TOKEN'), 400);
    await s.service.remove(s.user.id, token);
    return c.json({ removed: true });
  });

  push.get('/preferences', async (c) => {
    const s = await session(c);
    if ('error' in s) return s.error;
    return c.json<{ preferences: PushPreferences }>({
      preferences: await s.service.preferences(s.user.id),
    });
  });

  push.put('/preferences', async (c) => {
    const s = await session(c);
    if ('error' in s) return s.error;
    const { offers } = await bodyOf(c);
    if (typeof offers !== 'boolean') return c.json(fail('INVALID_PREFERENCES'), 400);
    return c.json<{ preferences: PushPreferences }>({
      preferences: await s.service.setPreferences(s.user.id, { offers }),
    });
  });

  return push;
}
