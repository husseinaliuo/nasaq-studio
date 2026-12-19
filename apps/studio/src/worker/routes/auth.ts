import { AI_CONSENT_VERSION, CLIENT_HEADER, NATIVE_CLIENT, toWesternDigits } from '@nasaq/api';
import { Hono, type Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { sql } from '../budget';
import { GenerationService } from '../generations/service';
import { PhotoService } from '../photos/service';
import { MemoryOtpSender, otpiqSender, type OtpSender } from '../auth/otp-sender';
import { displayPhone, normalizeIraqiMobile } from '../auth/phone';
import { AuthError, AuthService, SESSION_DAYS, type User } from '../auth/service';
import { ConsentService } from '../consents/service';
import { CreditService } from '../credits/service';
import { addressOf, noteEvent } from '../security-log/note';

/** Secrets for sign-in, set by the owner in Cloudflare. */
export interface AuthSecrets {
  AUTH_SECRET?: string;
  OTPIQ_API_KEY?: string;
}

export const SESSION_COOKIE = '__Host-nasaq_session';

/**
 * The session token: the web app sends its HttpOnly cookie, the native apps send
 * `Authorization: Bearer <token>` from the device's secure store.
 */
export function sessionToken(c: Context): string | undefined {
  const header = c.req.header('authorization');
  const bearer = header?.match(/^Bearer\s+([A-Za-z0-9_-]{20,200})$/)?.[1];
  return bearer ?? getCookie(c, SESSION_COOKIE);
}

const isNative = (c: Context) => c.req.header(CLIENT_HEADER) === NATIVE_CLIENT;

/**
 * Sign-in failures that look like an attack go to the security log: codes asked too often, a
 * code locked after five wrong guesses, the hourly ceiling on all codes. The answer is unchanged.
 */
async function noteSignIn(c: Context, err: unknown, phone: string) {
  if (!(err instanceof AuthError)) return;
  const kind =
    err.reason === 'sms_cap'
      ? 'sms_cap'
      : err.code === 'TOO_MANY_GUESSES'
        ? 'code_locked'
        : err.code === 'TOO_MANY_REQUESTS'
          ? 'code_limit'
          : null;
  if (!kind) return;
  await noteEvent(c, {
    kind,
    address: addressOf(c),
    phone,
    subject: kind === 'sms_cap' ? 'all' : phone,
  });
}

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
    await s.requestCode(phone, c.req.header('cf-connecting-ip') ?? 'unknown').catch(async (err) => {
      await noteSignIn(c, err, phone);
      throw err;
    });
    return c.json({ sent: true, phone: displayPhone(phone) });
  });

  auth.post('/verify', async (c) => {
    const env = c.env as Env & AuthSecrets;
    const s = service(env);
    if (!s) return c.json(fail('NOT_CONFIGURED'), 503);
    const body = (await c.req.json().catch(() => null)) as {
      phone?: unknown;
      code?: unknown;
      aiConsentVersion?: unknown;
    } | null;
    const phone = typeof body?.phone === 'string' ? normalizeIraqiMobile(body.phone) : null;
    const code =
      typeof body?.code === 'string' ? toWesternDigits(body.code).replace(/\s/g, '') : '';
    if (!phone) return c.json(fail('INVALID_PHONE'), 400);
    if (!/^\d{6}$/.test(code)) return c.json(fail('WRONG_CODE'), 400);
    const { user, token, isNew } = await s.verifyCode(phone, code).catch(async (err) => {
      await noteSignIn(c, err, phone);
      throw err;
    });
    // The free trial, once per number. It never blocks signing in: a failure here is retried
    // at the next sign-in.
    await new CreditService({ db: sql(env), secret: env.AUTH_SECRET! })
      .grantTrial(user)
      .catch((err: unknown) => console.error('Trial credit failed', err));
    // The consent ticked on the sign-in screen, kept like one given from the account screen. Only
    // the current text counts; an app showing an older one asks again before the first scenario.
    if (body?.aiConsentVersion === AI_CONSENT_VERSION) {
      await new ConsentService({ db: sql(env) })
        .agreeToAi(user.id)
        .catch((err: unknown) => console.error('Consent at sign-in failed', err));
    }
    c.header('Cache-Control', 'no-store');
    // Native apps keep the token in the device's secure store; no cookie for them.
    if (isNative(c)) return c.json({ user: userView(user), isNew, token });
    // Strict: the browser sends it only with requests our own pages make, never with one that a
    // link or a form on another website starts (the owner's security review, 19 Dec 2026).
    setCookie(c, SESSION_COOKIE, token, {
      httpOnly: true,
      secure: true,
      sameSite: 'Strict',
      path: '/',
      maxAge: SESSION_DAYS * 86_400,
    });
    return c.json({ user: userView(user), isNew });
  });

  auth.get('/me', async (c) => {
    const s = service(c.env as Env & AuthSecrets);
    const user = s ? await s.userOf(sessionToken(c)) : null;
    c.header('Cache-Control', 'no-store');
    return user ? c.json({ user: userView(user) }) : c.json(fail('SIGNED_OUT'), 401);
  });

  auth.post('/sign-out', async (c) => {
    const s = service(c.env as Env & AuthSecrets);
    const token = sessionToken(c);
    if (s && token) await s.signOut(token);
    deleteCookie(c, SESSION_COOKIE, { path: '/', secure: true });
    return c.json({ signedOut: true });
  });

  auth.post('/sign-out-everywhere', async (c) => {
    const s = service(c.env as Env & AuthSecrets);
    const user = s ? await s.userOf(sessionToken(c)) : null;
    if (!s || !user) return c.json(fail('SIGNED_OUT'), 401);
    await s.signOutEverywhere(user.id);
    deleteCookie(c, SESSION_COOKIE, { path: '/', secure: true });
    return c.json({ signedOut: true });
  });

  auth.delete('/account', async (c) => {
    const s = service(c.env as Env & AuthSecrets);
    const user = s ? await s.userOf(sessionToken(c)) : null;
    if (!s || !user) return c.json(fail('SIGNED_OUT'), 401);
    // The video and photo files first: once the records are gone, nothing would point to them.
    const env = c.env as Env & AuthSecrets;
    const keys = await new GenerationService({
      db: sql(env),
      secret: env.AUTH_SECRET!,
    }).videoKeysOf(user.id);
    keys.push(...(await new PhotoService({ db: sql(env), store: env.MEDIA }).keysOf(user.id)));
    for (let i = 0; i < keys.length; i += 1000) await env.MEDIA.delete(keys.slice(i, i + 1000));
    await s.deleteAccount(user);
    deleteCookie(c, SESSION_COOKIE, { path: '/', secure: true });
    return c.json({ deleted: true });
  });

  return auth;
}
