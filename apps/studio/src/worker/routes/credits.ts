import type { CreditsResponse } from '@nasaq/api';
import { Hono } from 'hono';
import { sql } from '../budget';
import { AuthService } from '../auth/service';
import { MemoryOtpSender } from '../auth/otp-sender';
import { CreditService } from '../credits/service';
import { sessionToken, type AuthSecrets } from './auth';

/** /api/credits: the signed-in user's balance and newest history lines. */
export function createCreditRoutes() {
  const credits = new Hono<{ Bindings: Env }>();

  credits.get('/', async (c) => {
    const env = c.env as Env & AuthSecrets;
    c.header('Cache-Control', 'no-store');
    if (!env.AUTH_SECRET) return c.json({ error: { code: 'NOT_CONFIGURED' } }, 503);
    const db = sql(env);
    const auth = new AuthService({ db, sender: new MemoryOtpSender(), secret: env.AUTH_SECRET });
    const user = await auth.userOf(sessionToken(c));
    if (!user) return c.json({ error: { code: 'SIGNED_OUT' } }, 401);
    const service = new CreditService({ db, secret: env.AUTH_SECRET });
    const [balance, history] = await Promise.all([
      service.balance(user.id),
      service.history(user.id),
    ]);
    return c.json<CreditsResponse>({ balance, history });
  });

  return credits;
}
