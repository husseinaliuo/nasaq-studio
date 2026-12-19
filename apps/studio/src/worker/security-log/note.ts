import type { Context } from 'hono';
import { MemoryOtpSender } from '../auth/otp-sender';
import { AuthService } from '../auth/service';
import { sql } from '../budget';
import { allowed } from '../limits';
import { PushService, type PushSecrets } from '../push/service';
import type { AuthSecrets } from '../routes/auth';
import { SecurityLog, type SecurityEvent } from './service';

export interface Noted extends SecurityEvent {
  /** What "one a minute" counts on. Defaults to the account, then the address. */
  subject?: string | undefined;
  /** A session token whose account the event should name, looked up only if it is kept. */
  token?: string | undefined;
}

/** The network address a request came from, as Cloudflare saw it. */
export const addressOf = (c: Context): string | undefined =>
  c.req.header('cf-connecting-ip') ?? undefined;

/**
 * Keeps a security event without holding up the answer, at most one a minute for the same kind
 * and subject, so an attack fills neither the log nor the database. Never throws.
 */
export async function noteEvent(c: Context, noted: Noted): Promise<void> {
  const env = c.env as Env & AuthSecrets & PushSecrets;
  const { subject, token, ...event } = noted;
  const key = `${event.kind}:${subject ?? event.userId ?? event.address ?? 'unknown'}`;
  if (!(await allowed(env, 'EVENT_LIMIT', key))) return;
  const work = (async () => {
    const db = sql(env);
    if (token && !event.userId && env.AUTH_SECRET) {
      const auth = new AuthService({ db, sender: new MemoryOtpSender(), secret: env.AUTH_SECRET });
      event.userId = (await auth.userOf(token))?.id;
    }
    const push = new PushService({ db, accessToken: env.EXPO_ACCESS_TOKEN });
    await new SecurityLog({ db, push }).record(event);
  })().catch((err: unknown) => console.error('Security event not kept', err));
  try {
    c.executionCtx.waitUntil(work);
  } catch {
    // No execution context (unit tests): keep it before answering.
    await work;
  }
}
