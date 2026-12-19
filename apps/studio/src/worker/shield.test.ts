import type { SqlDatabase } from '@nasaq/gateway';
import { appMigrations, sqliteDatabase } from '@nasaq/gateway/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { app } from './app';
import { MemoryOtpSender } from './auth/otp-sender';
import { AuthService } from './auth/service';
import { SESSION_COOKIE } from './routes/auth';
import { BODY_MAX_BYTES } from './shield';

/*
 * The checks every /api request passes (the owner's security review, 19 Dec 2026), on the whole
 * app as Cloudflare runs it. Mocks only: the limiters are fakes, nothing leaves the test.
 */

const SECRET = 'test-auth-secret-0123456789abcdef';
const SITE = 'https://utu.example';
const ADDRESS = '203.0.113.9';

let db: SqlDatabase;

beforeEach(async () => {
  db = await sqliteDatabase(await appMigrations());
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** A fake Cloudflare limiter: says no to the keys `blocked` names, and keeps every key asked. */
function fakeLimiter(blocked: (key: string) => boolean = () => false) {
  const keys: string[] = [];
  return {
    keys,
    binding: {
      async limit({ key }: { key: string }) {
        keys.push(key);
        return { success: !blocked(key) };
      },
    },
  };
}

/** Like EVENT_LIMIT: once a minute per key, here once per test. */
function oncePerKey() {
  const seen = new Set<string>();
  return fakeLimiter((key) => {
    if (seen.has(key)) return true;
    seen.add(key);
    return false;
  });
}

const env = (extra: Record<string, unknown> = {}) =>
  ({
    DB: db,
    MEDIA: { head: async () => null, get: async () => null },
    APP_ENV: 'staging',
    AUTH_SECRET: SECRET,
    ...extra,
  }) as unknown as Env;

/** A signed-in account, straight from the sign-in service. */
async function account(phone = '9647701234567') {
  const sender = new MemoryOtpSender();
  const auth = new AuthService({ db, sender, secret: SECRET });
  await auth.requestCode(phone, ADDRESS);
  return auth.verifyCode(phone, sender.sent.get(phone)!);
}

const events = async () =>
  (
    await db
      .prepare('SELECT kind, address, user_id FROM security_events ORDER BY created_at, id')
      .all<{ kind: string; address: string | null; user_id: string | null }>()
  ).results;

const codeOf = async (res: Response) =>
  ((await res.json()) as { error?: { code?: string } }).error?.code;

describe('HTTPS only', () => {
  it('refuses plain HTTP from the internet, and lets HTTPS and this computer through', async () => {
    const plain = await app.request('http://utu.example/api/health', {}, env());
    expect(plain.status).toBe(403);
    expect(await codeOf(plain)).toBe('HTTPS_REQUIRED');

    expect((await app.request(`${SITE}/api/health`, {}, env())).status).toBe(200);
    // Cloudflare says how the visitor came in: HTTPS, even if the URL it hands on says http.
    const viaCloudflare = await app.request(
      'http://utu.example/api/health',
      { headers: { 'cf-visitor': '{"scheme":"https"}' } },
      env(),
    );
    expect(viaCloudflare.status).toBe(200);
    expect((await app.request('http://localhost/api/health', {}, env())).status).toBe(200);
  });
});

describe('security headers', () => {
  it('tells the browser on every answer: HTTPS for a year, never in a frame, no page', async () => {
    for (const url of [`${SITE}/api/health`, 'http://utu.example/api/health']) {
      const res = await app.request(url, {}, env());
      expect(res.headers.get('strict-transport-security')).toBe(
        'max-age=31536000; includeSubDomains',
      );
      expect(res.headers.get('x-frame-options')).toBe('DENY');
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
      const csp = res.headers.get('content-security-policy') ?? '';
      expect(csp).toContain("default-src 'none'");
      expect(csp).toContain("frame-ancestors 'none'");
    }
  });
});

describe('changes asked from another website', () => {
  const withCookie = (token: string, headers: Record<string, string> = {}) => ({
    method: 'POST',
    headers: { cookie: `${SESSION_COOKIE}=${token}`, 'cf-connecting-ip': ADDRESS, ...headers },
  });

  it('refuses a change that carries the session cookie from another site, and notes it', async () => {
    const { token, user } = await account();
    const forged = await app.request(
      `${SITE}/api/auth/sign-out`,
      withCookie(token, { origin: 'https://evil.example' }),
      env(),
    );
    expect(forged.status).toBe(403);
    expect(await codeOf(forged)).toBe('FORBIDDEN_ORIGIN');
    // A browser that sends no Origin still says where the request came from.
    const noOrigin = await app.request(
      `${SITE}/api/auth/sign-out`,
      withCookie(token, { 'sec-fetch-site': 'cross-site' }),
      env(),
    );
    expect(noOrigin.status).toBe(403);
    // Nothing changed: the session still works.
    const me = await app.request(
      `${SITE}/api/auth/me`,
      { headers: { cookie: `${SESSION_COOKIE}=${token}` } },
      env(),
    );
    expect(me.status).toBe(200);
    expect(await events()).toEqual([
      { kind: 'bad_origin', address: ADDRESS, user_id: user.id },
      { kind: 'bad_origin', address: ADDRESS, user_id: user.id },
    ]);
  });

  it('lets our own pages, the apps, reads and the stores’ webhooks through', async () => {
    const { token } = await account();
    const ours = await app.request(
      `${SITE}/api/auth/sign-out`,
      withCookie(token, { origin: SITE, 'sec-fetch-site': 'same-origin' }),
      env(),
    );
    expect(ours.status).toBe(200);

    const other = await account('9647709876543');
    // The apps send their token in a header, which no other website can do.
    const native = await app.request(
      `${SITE}/api/auth/sign-out-everywhere`,
      {
        method: 'POST',
        headers: { authorization: `Bearer ${other.token}`, origin: 'https://evil.example' },
      },
      env(),
    );
    expect(native.status).toBe(200);

    const third = await account('9647801112222');
    const read = await app.request(
      `${SITE}/api/auth/me`,
      { headers: { cookie: `${SESSION_COOKIE}=${third.token}`, origin: 'https://evil.example' } },
      env(),
    );
    expect(read.status).toBe(200);

    const webhook = await app.request(
      `${SITE}/api/iap/webhooks/apple`,
      withCookie(third.token, { origin: 'https://evil.example' }),
      env(),
    );
    expect(await codeOf(webhook)).not.toBe('FORBIDDEN_ORIGIN');
    expect(await events()).toEqual([]);
  });
});

describe('request limits', () => {
  it('answers 429 past the limit per address, says when to come back, and notes it once', async () => {
    const address = fakeLimiter((key) => key === ADDRESS);
    const limits = {
      ADDRESS_LIMIT: address.binding,
      ACCOUNT_LIMIT: fakeLimiter().binding,
      EVENT_LIMIT: oncePerKey().binding,
    };
    for (let i = 0; i < 2; i++) {
      const res = await app.request(
        `${SITE}/api/health`,
        { headers: { 'cf-connecting-ip': ADDRESS } },
        env(limits),
      );
      expect(res.status).toBe(429);
      expect(res.headers.get('retry-after')).toBe('60');
      expect(await codeOf(res)).toBe('RATE_LIMITED');
    }
    expect(await events()).toEqual([{ kind: 'rate_limited', address: ADDRESS, user_id: null }]);

    const elsewhere = await app.request(
      `${SITE}/api/health`,
      { headers: { 'cf-connecting-ip': '198.51.100.7' } },
      env(limits),
    );
    expect(elsewhere.status).toBe(200);
    expect(address.keys).toEqual([ADDRESS, ADDRESS, '198.51.100.7']);
  });

  it('counts an account by a hash of its token, never the token itself', async () => {
    const { token, user } = await account();
    const second = await account('9647709876543');
    const accountLimit = fakeLimiter();
    const ask = (t: string) =>
      app.request(
        `${SITE}/api/auth/me`,
        { headers: { authorization: `Bearer ${t}` } },
        env({ ACCOUNT_LIMIT: accountLimit.binding }),
      );
    await ask(token);
    await ask(token);
    await ask(second.token);
    const [one, again, two] = accountLimit.keys;
    expect(one).toMatch(/^[0-9a-f]{32}$/);
    expect(one).toBe(again);
    expect(two).not.toBe(one);
    expect(accountLimit.keys.join()).not.toContain(token);

    const blocked = fakeLimiter(() => true);
    const res = await app.request(
      `${SITE}/api/auth/me`,
      { headers: { authorization: `Bearer ${token}` } },
      env({ ACCOUNT_LIMIT: blocked.binding }),
    );
    expect(res.status).toBe(429);
    expect(await events()).toEqual([{ kind: 'rate_limited', address: null, user_id: user.id }]);
  });

  it('never stops the service when a limiter is missing or fails', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const broken = {
      async limit() {
        throw new Error('limiter down');
      },
    };
    const res = await app.request(
      `${SITE}/api/health`,
      { headers: { 'cf-connecting-ip': ADDRESS } },
      env({ ADDRESS_LIMIT: broken }),
    );
    expect(res.status).toBe(200);
    expect(error).toHaveBeenCalledWith('Rate limiter failed', 'ADDRESS_LIMIT', expect.any(Error));
  });

  it('leaves out file links, the stores’ webhooks and the staging tools', async () => {
    const everyone = fakeLimiter(() => true);
    const limits = { ADDRESS_LIMIT: everyone.binding, ACCOUNT_LIMIT: everyone.binding };
    for (const [path, method] of [
      ['/api/media/videos/x.mp4?e=1&s=x', 'GET'],
      ['/api/iap/webhooks/google', 'POST'],
      ['/api/internal/spend', 'GET'],
    ] as const) {
      const res = await app.request(
        `${SITE}${path}`,
        { method, headers: { 'cf-connecting-ip': ADDRESS } },
        env(limits),
      );
      expect(res.status).not.toBe(429);
    }
    expect(everyone.keys).toEqual([]);
  });
});

describe('request size', () => {
  it('refuses a body over 1 MB before any route reads it', async () => {
    const big = JSON.stringify({ phone: '07701234567', padding: 'x'.repeat(BODY_MAX_BYTES) });
    const res = await app.request(
      `${SITE}/api/auth/verify`,
      { method: 'POST', headers: { 'content-type': 'application/json' }, body: big },
      env(),
    );
    expect(res.status).toBe(413);
    expect(await codeOf(res)).toBe('TOO_LARGE');

    const small = await app.request(
      `${SITE}/api/auth/verify`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ phone: '123' }),
      },
      env(),
    );
    expect(small.status).toBe(400);
    expect(await codeOf(small)).toBe('INVALID_PHONE');
  });
});
