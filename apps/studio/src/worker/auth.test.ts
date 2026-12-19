import { AI_CONSENT_VERSION } from '@nasaq/api';
import type { SqlDatabase } from '@nasaq/gateway';
import { appMigrations, sqliteDatabase } from '@nasaq/gateway/testing';
import { Hono } from 'hono';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryOtpSender, otpiqSender } from './auth/otp-sender';
import { normalizeIraqiMobile } from './auth/phone';
import { AuthService, LIMITS, newCode } from './auth/service';
import { SESSION_COOKIE, createAuthRoutes } from './routes/auth';

const SECRET = 'test-auth-secret-0123456789abcdef';
let db: SqlDatabase;
let sender: MemoryOtpSender;
let now: number;

beforeEach(async () => {
  db = await sqliteDatabase(await appMigrations());
  sender = new MemoryOtpSender();
  now = Date.parse('2026-12-15T10:00:00Z');
});

const service = () => new AuthService({ db, sender, secret: SECRET, now: () => now });

describe('Iraqi mobile numbers', () => {
  it.each([
    ['07701234567', '9647701234567'],
    ['7701234567', '9647701234567'],
    ['+964 770 123 4567', '9647701234567'],
    ['00964-780-123-4567', '9647801234567'],
    ['٠٧٧٠١٢٣٤٥٦٧', '9647701234567'],
  ])('reads %s', (input, phone) => expect(normalizeIraqiMobile(input)).toBe(phone));

  it.each(['0770123456', '06701234567', '+1 202 555 0100', 'abc', ''])('refuses %s', (input) =>
    expect(normalizeIraqiMobile(input)).toBeNull(),
  );
});

describe('sign-in codes', () => {
  it('makes 6-digit codes', () => {
    for (let i = 0; i < 50; i += 1) expect(newCode()).toMatch(/^\d{6}$/);
  });

  it('signs in with the code once, makes the account, and keeps only hashes', async () => {
    const s = service();
    await s.requestCode('9647701234567', '1.2.3.4');
    const code = sender.sent.get('9647701234567')!;
    const stored = await db
      .prepare('SELECT code_hash FROM otp_codes')
      .first<{ code_hash: string }>();
    expect(stored!.code_hash).not.toContain(code);
    const first = await s.verifyCode('9647701234567', code);
    expect(first.isNew).toBe(true);
    expect(await s.userOf(first.token)).toMatchObject({ phone: '9647701234567' });
    await expect(s.verifyCode('9647701234567', code)).rejects.toMatchObject({
      code: 'CODE_EXPIRED',
    });
  });

  it('expires after 5 minutes', async () => {
    const s = service();
    await s.requestCode('9647701234567', '1.2.3.4');
    now += 5 * 60_000 + 1;
    await expect(
      s.verifyCode('9647701234567', sender.sent.get('9647701234567')!),
    ).rejects.toMatchObject({ code: 'CODE_EXPIRED' });
  });

  it('stops after 5 wrong guesses, even for the right code', async () => {
    const s = service();
    await s.requestCode('9647701234567', '1.2.3.4');
    const code = sender.sent.get('9647701234567')!;
    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < LIMITS.wrongGuesses - 1; i += 1) {
      await expect(s.verifyCode('9647701234567', wrong)).rejects.toMatchObject({
        code: 'WRONG_CODE',
      });
    }
    await expect(s.verifyCode('9647701234567', wrong)).rejects.toMatchObject({
      code: 'TOO_MANY_GUESSES',
    });
    await expect(s.verifyCode('9647701234567', code)).rejects.toMatchObject({
      code: 'TOO_MANY_GUESSES',
    });
  });

  it('limits codes per number, and a new code replaces the old one', async () => {
    const s = service();
    await s.requestCode('9647701234567', '1.2.3.4');
    const old = sender.sent.get('9647701234567')!;
    await s.requestCode('9647701234567', '1.2.3.4');
    await s.requestCode('9647701234567', '1.2.3.4');
    await expect(s.requestCode('9647701234567', '1.2.3.4')).rejects.toMatchObject({
      code: 'TOO_MANY_REQUESTS',
    });
    const latest = sender.sent.get('9647701234567')!;
    if (latest !== old)
      await expect(s.verifyCode('9647701234567', old)).rejects.toMatchObject({
        code: 'WRONG_CODE',
      });
    now += 11 * 60_000;
    await expect(s.requestCode('9647701234567', '1.2.3.4')).resolves.toBeUndefined();
  });

  it('limits codes per IP across numbers', async () => {
    const s = service();
    for (let i = 0; i < LIMITS.perIpHour; i += 1)
      await s.requestCode(`96477012345${String(i).padStart(2, '0')}`, '9.9.9.9');
    await expect(s.requestCode('9647801234567', '9.9.9.9')).rejects.toMatchObject({
      code: 'TOO_MANY_REQUESTS',
    });
  });
});

describe('OTPIQ', () => {
  it('sends one verification request with our code', async () => {
    const fetchMock = vi.fn(async () => Response.json({ smsId: 'x', remainingCredit: 10 }));
    await otpiqSender('sk_test_key', fetchMock as unknown as typeof fetch).send(
      '9647701234567',
      '123456',
    );
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.otpiq.com/api/sms');
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer sk_test_key');
    expect(JSON.parse(String(init.body))).toEqual({
      phoneNumber: '9647701234567',
      smsType: 'verification',
      verificationCode: '123456',
      provider: 'auto',
    });
  });
});

describe('a refused send', () => {
  it("keeps OTPIQ's reason without the number or the code, and says SEND_FAILED", async () => {
    const fetchMock = vi.fn(async () =>
      Response.json({ message: 'Insufficient credit for 9647701234567' }, { status: 402 }),
    );
    const s = new AuthService({
      db,
      sender: otpiqSender('sk_live_x', fetchMock as unknown as typeof fetch),
      secret: SECRET,
    });
    await expect(s.requestCode('9647701234567', '1.2.3.4')).rejects.toMatchObject({
      code: 'SEND_FAILED',
    });
    const row = await db
      .prepare('SELECT status, message FROM otp_send_failures')
      .first<{ status: number; message: string }>();
    expect(row).toEqual({ status: 402, message: 'Insufficient credit for …' });
  });

  it('records a provider that does not answer', async () => {
    const fetchMock = vi.fn(async () => {
      throw new TypeError('fetch failed');
    });
    const s = new AuthService({
      db,
      sender: otpiqSender('sk_live_x', fetchMock as unknown as typeof fetch),
      secret: SECRET,
    });
    await expect(s.requestCode('9647701234567', '1.2.3.4')).rejects.toMatchObject({
      code: 'SEND_FAILED',
    });
    const row = await db.prepare('SELECT status, message FROM otp_send_failures').first();
    expect(row).toEqual({ status: 0, message: 'fetch failed' });
  });
});

describe('the sign-in routes', () => {
  const env = (o: Record<string, unknown> = {}) =>
    ({ DB: db, APP_ENV: 'staging', AUTH_SECRET: SECRET, ...o }) as unknown as Env;
  const app = () =>
    new Hono().route(
      '/api/auth',
      createAuthRoutes(() => sender),
    );
  const post = (path: string, body: unknown, e = env(), cookie?: string) =>
    app().request(
      `https://x/api/auth${path}`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
        body: JSON.stringify(body),
      },
      e,
    );

  it('signs in, knows who you are, and deletes the account', async () => {
    expect((await post('/code', { phone: '0770 123 4567' })).status).toBe(200);
    const res = await post('/verify', {
      phone: '07701234567',
      code: sender.sent.get('9647701234567'),
    });
    expect(res.status).toBe(200);
    const setCookie = res.headers.get('set-cookie')!;
    expect(setCookie).toContain(`${SESSION_COOKIE}=`);
    expect(setCookie).toMatch(/HttpOnly/i);
    // Never sent with a request that another website starts (the owner's review, 19 Dec 2026).
    expect(setCookie).toMatch(/SameSite=Strict/i);
    expect(setCookie).toMatch(/Secure/i);
    const cookie = setCookie.split(';')[0]!;
    const me = await app().request('https://x/api/auth/me', { headers: { cookie } }, env());
    expect(await me.json()).toMatchObject({ user: { phone: '0770 123 4567' } });
    const del = await app().request(
      'https://x/api/auth/account',
      { method: 'DELETE', headers: { cookie } },
      env(),
    );
    expect(del.status).toBe(200);
    expect(await db.prepare('SELECT COUNT(*) AS n FROM users').first<{ n: number }>()).toEqual({
      n: 0,
    });
    expect(
      (await app().request('https://x/api/auth/me', { headers: { cookie } }, env())).status,
    ).toBe(401);
  });

  it('refuses a bad number, and says when sign-in is not set up', async () => {
    expect(await (await post('/code', { phone: '123' })).json()).toEqual({
      error: { code: 'INVALID_PHONE' },
    });
    expect(
      (await post('/code', { phone: '07701234567' }, env({ AUTH_SECRET: undefined }))).status,
    ).toBe(503);
  });

  const nativeVerify = async (extra: Record<string, unknown> = {}) => {
    await post('/code', { phone: '07701234567' });
    return app().request(
      'https://x/api/auth/verify',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-nasaq-client': 'native' },
        body: JSON.stringify({
          phone: '07701234567',
          code: sender.sent.get('9647701234567'),
          ...extra,
        }),
      },
      env(),
    );
  };
  const aiConsents = async () =>
    (
      await db
        .prepare("SELECT version FROM consents WHERE kind = 'ai_processing' AND revoked_at IS NULL")
        .all<{ version: number }>()
    ).results;

  it('keeps the AI consent ticked on the sign-in screen, only for the current text', async () => {
    expect((await nativeVerify({ aiConsentVersion: AI_CONSENT_VERSION - 1 })).status).toBe(200);
    expect(await aiConsents()).toEqual([]);
    now += 60_000;
    expect((await nativeVerify({ aiConsentVersion: AI_CONSENT_VERSION })).status).toBe(200);
    expect(await aiConsents()).toEqual([{ version: AI_CONSENT_VERSION }]);
    // Signing in again changes nothing.
    now += 60_000;
    await nativeVerify({ aiConsentVersion: AI_CONSENT_VERSION });
    expect(await aiConsents()).toHaveLength(1);
  });
  const withBearer = (path: string, token: string, method = 'GET') =>
    app().request(
      `https://x/api/auth${path}`,
      { method, headers: { authorization: `Bearer ${token}` } },
      env(),
    );

  it('gives native apps the token in the body, not a cookie', async () => {
    const res = await nativeVerify();
    expect(res.status).toBe(200);
    expect(res.headers.get('set-cookie')).toBeNull();
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = (await res.json()) as { token: string; isNew: boolean };
    expect(body.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(body.isNew).toBe(true);
    const me = await withBearer('/me', body.token);
    expect(await me.json()).toMatchObject({ user: { phone: '0770 123 4567' } });
  });

  it('signs a native app out with its token, and refuses a malformed one', async () => {
    const { token } = (await (await nativeVerify()).json()) as { token: string };
    expect((await withBearer('/me', 'short')).status).toBe(401);
    expect((await withBearer('/me', `${token}!`)).status).toBe(401);
    expect((await withBearer('/sign-out', token, 'POST')).status).toBe(200);
    expect((await withBearer('/me', token)).status).toBe(401);
  });

  it('signs every device out, and deletes the account, from a native app', async () => {
    const first = ((await (await nativeVerify()).json()) as { token: string }).token;
    now += 60_000;
    const second = ((await (await nativeVerify()).json()) as { token: string }).token;
    expect((await withBearer('/sign-out-everywhere', second, 'POST')).status).toBe(200);
    expect((await withBearer('/me', first)).status).toBe(401);

    now += 60_000;
    const third = ((await (await nativeVerify()).json()) as { token: string }).token;
    expect((await withBearer('/account', third, 'DELETE')).status).toBe(200);
    expect(await db.prepare('SELECT COUNT(*) AS n FROM users').first<{ n: number }>()).toEqual({
      n: 0,
    });
  });

  it('accepts the code in Arabic digits and with spaces, and refuses 7 digits', async () => {
    await post('/code', { phone: '07701234567' });
    const code = sender.sent.get('9647701234567')!;
    const arabic = code.replace(/\d/g, (d) => String.fromCharCode(0x0660 + Number(d)));
    expect((await post('/verify', { phone: '07701234567', code: `${code}1` })).status).toBe(400);
    const res = await post('/verify', {
      phone: '07701234567',
      code: `${arabic.slice(0, 3)} ${arabic.slice(3)}`,
    });
    expect(res.status).toBe(200);
  });
});
