import { Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { sql } from '../budget';
import { MemoryOtpSender, otpiqSender, type OtpSender } from '../auth/otp-sender';
import { displayPhone, normalizeIraqiMobile } from '../auth/phone';
import { AuthError, AuthService, SESSION_DAYS, type User } from '../auth/service';

/** Secrets for sign-in, set by the owner in Cloudflare. */
export interface AuthSecrets {
  AUTH_SECRET?: string;
  OTPIQ_API_KEY?: string;
}

export const SESSION_COOKIE = '__Host-nasaq_session';

/** OTPIQ when its key is set. Without it, only a local run (development) may go on, by printing the code. */
export function defaultSender(env: Env & AuthSecrets): OtpSender | null {
  if (env.OTPIQ_API_KEY) return otpiqSender(env.OTPIQ_API_KEY);
  if (env.APP_ENV === 'development') {
    return {
      async send(phone, code) {
        console.log(`[dev] sign-in code for ${phone}: ${code}`);
      },
    };
  }
  return null;
}

export function createAuthRoutes(
  senderFor: (env: Env & AuthSecrets) => OtpSender | null = defaultSender,
) {
  const auth = new Hono<{ Bindings: Env }>();
  const fail = (code: string) => ({ error: { code } });

  const service = (env: Env & AuthSecrets, sender: OtpSender = new MemoryOtpSender()) =>
    env.AUTH_SECRET ? new AuthService({ db: sql(env), sender, secret: env.AUTH_SECRET }) : null;

  const userView = (u: User) => ({ id: u.id, phone: displayPhone(u.phone), name: u.name });

  auth.onError((err, c) => {
    if (err instanceof AuthError) return c.json(fail(err.code), err.status);
    throw err;
  });

  auth.post('/code', async (c) => {
    const env = c.env as Env & AuthSecrets;
    const sender = senderFor(env);
    const s = sender && service(env, sender);
    if (!s) return c.json(fail('NOT_CONFIGURED'), 503);
    const body = (await c.req.json().catch(() => null)) as { phone?: unknown } | null;
    const phone = typeof body?.phone === 'string' ? normalizeIraqiMobile(body.phone) : null;
    if (!phone) return c.json(fail('INVALID_PHONE'), 400);
    await s.requestCode(phone, c.req.header('cf-connecting-ip') ?? 'unknown');
    return c.json({ sent: true, phone: displayPhone(phone) });
  });

  auth.post('/verify', async (c) => {
    const env = c.env as Env & AuthSecrets;
    const s = service(env);
    if (!s) return c.json(fail('NOT_CONFIGURED'), 503);
    const body = (await c.req.json().catch(() => null)) as {
      phone?: unknown;
      code?: unknown;
    } | null;
    const phone = typeof body?.phone === 'string' ? normalizeIraqiMobile(body.phone) : null;
    const code =
      typeof body?.code === 'string'
        ? body.code.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
        : '';
    if (!phone) return c.json(fail('INVALID_PHONE'), 400);
    if (!/^\d{6}$/.test(code.trim())) return c.json(fail('WRONG_CODE'), 400);
    const { user, token, isNew } = await s.verifyCode(phone, code);
    setCookie(c, SESSION_COOKIE, token, {
      httpOnly: true,
      secure: true,
      sameSite: 'Lax',
      path: '/',
      maxAge: SESSION_DAYS * 86_400,
    });
    return c.json({ user: userView(user), isNew });
  });

  auth.get('/me', async (c) => {
    const s = service(c.env as Env & AuthSecrets);
    const user = s ? await s.userOf(getCookie(c, SESSION_COOKIE)) : null;
    c.header('Cache-Control', 'no-store');
    return user ? c.json({ user: userView(user) }) : c.json(fail('SIGNED_OUT'), 401);
  });

  auth.post('/sign-out', async (c) => {
    const s = service(c.env as Env & AuthSecrets);
    const token = getCookie(c, SESSION_COOKIE);
    if (s && token) await s.signOut(token);
    deleteCookie(c, SESSION_COOKIE, { path: '/', secure: true });
    return c.json({ signedOut: true });
  });

  auth.post('/sign-out-everywhere', async (c) => {
    const s = service(c.env as Env & AuthSecrets);
    const user = s ? await s.userOf(getCookie(c, SESSION_COOKIE)) : null;
    if (!s || !user) return c.json(fail('SIGNED_OUT'), 401);
    await s.signOutEverywhere(user.id);
    deleteCookie(c, SESSION_COOKIE, { path: '/', secure: true });
    return c.json({ signedOut: true });
  });

  auth.delete('/account', async (c) => {
    const s = service(c.env as Env & AuthSecrets);
    const user = s ? await s.userOf(getCookie(c, SESSION_COOKIE)) : null;
    if (!s || !user) return c.json(fail('SIGNED_OUT'), 401);
    await s.deleteAccount(user);
    deleteCookie(c, SESSION_COOKIE, { path: '/', secure: true });
    return c.json({ deleted: true });
  });

  return auth;
}
