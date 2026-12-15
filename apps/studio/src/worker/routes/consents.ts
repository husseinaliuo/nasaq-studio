import { AI_CONSENT_VERSION, type ConsentsResponse } from '@nasaq/api';
import { Hono, type Context } from 'hono';
import { sql } from '../budget';
import { MemoryOtpSender } from '../auth/otp-sender';
import { AuthService } from '../auth/service';
import { ConsentService } from '../consents/service';
import { sessionToken, type AuthSecrets } from './auth';

/** /api/consents: whether the user agreed to send their words to the AI providers. */
export function createConsentRoutes(options: { now?: () => number } = {}) {
  const consents = new Hono<{ Bindings: Env }>();

  async function session(c: Context) {
    const env = c.env as Env & AuthSecrets;
    c.header('Cache-Control', 'no-store');
    if (!env.AUTH_SECRET) return { error: c.json({ error: { code: 'NOT_CONFIGURED' } }, 503) };
    const db = sql(env);
    const auth = new AuthService({ db, sender: new MemoryOtpSender(), secret: env.AUTH_SECRET });
    const user = await auth.userOf(sessionToken(c));
    if (!user) return { error: c.json({ error: { code: 'SIGNED_OUT' } }, 401) };
    return { user, service: new ConsentService({ db, now: options.now }) };
  }

  const answer = async (c: Context, service: ConsentService, userId: string) =>
    c.json<ConsentsResponse>({
      aiProcessing: { granted: await service.hasAi(userId), version: AI_CONSENT_VERSION },
    });

  consents.get('/', async (c) => {
    const s = await session(c);
    if ('error' in s) return s.error;
    return answer(c, s.service, s.user.id);
  });

  consents.post('/ai', async (c) => {
    const s = await session(c);
    if ('error' in s) return s.error;
    const body = (await c.req.json().catch(() => null)) as { version?: unknown } | null;
    // An app showing an older text must show the new one first.
    if (body?.version !== AI_CONSENT_VERSION) {
      return c.json({ error: { code: 'CONSENT_OUTDATED' } }, 409);
    }
    await s.service.agreeToAi(s.user.id);
    return answer(c, s.service, s.user.id);
  });

  consents.delete('/ai', async (c) => {
    const s = await session(c);
    if ('error' in s) return s.error;
    await s.service.withdrawAi(s.user.id);
    return answer(c, s.service, s.user.id);
  });

  return consents;
}
