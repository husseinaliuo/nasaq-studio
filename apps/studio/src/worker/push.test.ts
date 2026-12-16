import { AI_CONSENT_VERSION } from '@nasaq/api';
import type { SqlDatabase } from '@nasaq/gateway';
import { appMigrations, sqliteDatabase } from '@nasaq/gateway/testing';
import { Hono } from 'hono';
import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryOtpSender } from './auth/otp-sender';
import { EXPO_PUSH_URL, PushService, isPushToken } from './push/service';
import { createAuthRoutes } from './routes/auth';
import { createConsentRoutes } from './routes/consents';
import { createPushRoutes } from './routes/push';

// Mocks only: Expo's push service is a fake. Nothing reaches a phone.

const SECRET = 'test-auth-secret-0123456789abcdef';
const PHONE_A = 'ExponentPushToken[aaaaaaaaaaaaaaaaaaaaaa]';
const PHONE_B = 'ExponentPushToken[bbbbbbbbbbbbbbbbbbbbbb]';

let db: SqlDatabase;

beforeEach(async () => {
  db = await sqliteDatabase(await appMigrations());
});

const env = () => ({ DB: db, APP_ENV: 'staging', AUTH_SECRET: SECRET }) as unknown as Env;
const sender = new MemoryOtpSender();

function app() {
  return new Hono()
    .route(
      '/api/auth',
      createAuthRoutes(() => sender),
    )
    .route('/api/consents', createConsentRoutes())
    .route('/api/push', createPushRoutes());
}

const json = { 'content-type': 'application/json', 'x-nasaq-client': 'native' };

async function signIn(a: Hono, phone = '07701234567') {
  await a.request(
    'https://x/api/auth/code',
    { method: 'POST', headers: json, body: JSON.stringify({ phone }) },
    env(),
  );
  const res = await a.request(
    'https://x/api/auth/verify',
    {
      method: 'POST',
      headers: json,
      body: JSON.stringify({ phone, code: sender.sent.get(`964${phone.slice(1)}`) }),
    },
    env(),
  );
  const token = ((await res.json()) as { token: string }).token;
  await ask(a, token, '/consents/ai', 'POST', { version: AI_CONSENT_VERSION });
  return token;
}

const ask = (a: Hono, token: string | null, path: string, method = 'GET', body?: unknown) =>
  a.request(
    `https://x/api${path}`,
    {
      method,
      headers: {
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        'content-type': 'application/json',
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    },
    env(),
  );

const owners = async () =>
  (
    await db
      .prepare('SELECT token, user_id, platform FROM push_tokens ORDER BY token')
      .all<{ token: string; user_id: string; platform: string }>()
  ).results;

describe('saving a phone', () => {
  it('keeps the phone of the signed-in user, once', async () => {
    const a = app();
    const token = await signIn(a);
    const body = { token: PHONE_A, platform: 'android' };
    expect((await ask(a, token, '/push/token', 'POST', body)).status).toBe(200);
    expect((await ask(a, token, '/push/token', 'POST', body)).status).toBe(200);
    expect(await owners()).toEqual([
      expect.objectContaining({ token: PHONE_A, platform: 'android' }),
    ]);
  });

  it('refuses what is not an Expo push token, and anyone signed out', async () => {
    const a = app();
    const token = await signIn(a);
    for (const body of [
      { token: 'hello', platform: 'android' },
      { token: PHONE_A, platform: 'windows' },
      { token: `ExponentPushToken[${'x'.repeat(300)}]`, platform: 'ios' },
      {},
    ]) {
      const res = await ask(a, token, '/push/token', 'POST', body);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: { code: 'INVALID_PUSH_TOKEN' } });
    }
    const out = await ask(a, null, '/push/token', 'POST', { token: PHONE_A, platform: 'ios' });
    expect(out.status).toBe(401);
    expect(await owners()).toEqual([]);
  });

  it('moves a phone to the account that signed in on it last', async () => {
    const a = app();
    const first = await signIn(a, '07701234567');
    const second = await signIn(a, '07809876543');
    await ask(a, first, '/push/token', 'POST', { token: PHONE_A, platform: 'ios' });
    await ask(a, second, '/push/token', 'POST', { token: PHONE_A, platform: 'ios' });
    const rows = await owners();
    expect(rows).toHaveLength(1);
    const push = new PushService({ db });
    const users = await db
      .prepare('SELECT id FROM users ORDER BY created_at')
      .all<{ id: string }>();
    expect(await push.tokensOf(users.results[0]!.id)).toEqual([]);
  });

  it('forgets the phone on sign-out, and only for its own user', async () => {
    const a = app();
    const mine = await signIn(a, '07701234567');
    const theirs = await signIn(a, '07809876543');
    await ask(a, mine, '/push/token', 'POST', { token: PHONE_A, platform: 'android' });
    await ask(a, theirs, '/push/token', 'DELETE', { token: PHONE_A });
    expect(await owners()).toHaveLength(1);
    expect((await ask(a, mine, '/push/token', 'DELETE', { token: PHONE_A })).status).toBe(200);
    expect(await owners()).toEqual([]);
  });

  it('forgets every phone when the account is deleted', async () => {
    const a = app();
    const token = await signIn(a);
    await ask(a, token, '/push/token', 'POST', { token: PHONE_A, platform: 'android' });
    expect((await ask(a, token, '/auth/account', 'DELETE')).status).toBeLessThan(300);
    expect(await owners()).toEqual([]);
  });
});

describe('choosing offers', () => {
  it('keeps offers off until the user turns them on, and lets them turn them off', async () => {
    const a = app();
    const token = await signIn(a);
    const read = async () => (await (await ask(a, token, '/push/preferences')).json()) as unknown;
    expect(await read()).toEqual({ preferences: { offers: false } });
    expect((await ask(a, token, '/push/preferences', 'PUT', { offers: true })).status).toBe(200);
    expect(await read()).toEqual({ preferences: { offers: true } });
    await ask(a, token, '/push/preferences', 'PUT', { offers: false });
    expect(await read()).toEqual({ preferences: { offers: false } });
  });

  it('refuses anything but on or off, and anyone signed out', async () => {
    const a = app();
    const token = await signIn(a);
    for (const body of [{ offers: 'yes' }, { offers: 1 }, {}]) {
      const res = await ask(a, token, '/push/preferences', 'PUT', body);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: { code: 'INVALID_PREFERENCES' } });
    }
    expect((await ask(a, null, '/push/preferences')).status).toBe(401);
    expect((await ask(a, null, '/push/preferences', 'PUT', { offers: true })).status).toBe(401);
  });
});

describe('sending', () => {
  const message = { title: 'جاهز', body: 'اضغط', data: { kind: 'generation', projectId: 'p' } };

  it('sends one message to each phone, and forgets a phone that left', async () => {
    const a = app();
    const token = await signIn(a);
    await ask(a, token, '/push/token', 'POST', { token: PHONE_A, platform: 'android' });
    await ask(a, token, '/push/token', 'POST', { token: PHONE_B, platform: 'ios' });
    const calls: Array<{ url: string; body: Array<{ to: string; title: string }> }> = [];
    const fetch = (async (url: string, init: RequestInit) => {
      const body = JSON.parse(init.body as string) as Array<{ to: string; title: string }>;
      calls.push({ url, body });
      return Response.json({
        data: body.map((m) =>
          m.to === PHONE_B
            ? { status: 'error', details: { error: 'DeviceNotRegistered' } }
            : { status: 'ok', id: 'x' },
        ),
      });
    }) as unknown as typeof globalThis.fetch;
    const user = (await owners())[0]!.user_id;
    const push = new PushService({ db, fetch });
    expect(await push.send(user, message)).toBe(1);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(EXPO_PUSH_URL);
    expect(calls[0]!.body.map((m) => m.to).sort()).toEqual([PHONE_A, PHONE_B]);
    expect(calls[0]!.body[0]).toMatchObject({
      title: 'جاهز',
      sound: 'default',
      channelId: 'videos',
    });
    expect((await owners()).map((r) => r.token)).toEqual([PHONE_A]);
  });

  it('sends nothing to a user without phones, and survives Expo saying no', async () => {
    let called = 0;
    const down = (async () => {
      called += 1;
      return new Response('no', { status: 500 });
    }) as unknown as typeof globalThis.fetch;
    const push = new PushService({ db, fetch: down });
    expect(await push.send('nobody', message)).toBe(0);
    expect(called).toBe(0);

    const a = app();
    const token = await signIn(a);
    await ask(a, token, '/push/token', 'POST', { token: PHONE_A, platform: 'android' });
    expect(await push.send((await owners())[0]!.user_id, message)).toBe(0);
    expect(called).toBe(1);
    expect(await owners()).toHaveLength(1);
  });

  it('knows an Expo push token', () => {
    expect(isPushToken(PHONE_A)).toBe(true);
    expect(isPushToken('ExpoPushToken[abc_DEF-123]')).toBe(true);
    expect(isPushToken('ExponentPushToken[]')).toBe(false);
    expect(isPushToken('https://evil.example')).toBe(false);
    expect(isPushToken(42)).toBe(false);
  });
});
