import { AI_CONSENT_VERSION, type AdminAnnouncement } from '@nasaq/api';
import type { SqlDatabase } from '@nasaq/gateway';
import { appMigrations, sqliteDatabase } from '@nasaq/gateway/testing';
import { Hono } from 'hono';
import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryOtpSender } from './auth/otp-sender';
import { EXPO_PUSH_URL } from './push/service';
import { createAdminRoutes } from './routes/admin';
import { createAuthRoutes } from './routes/auth';
import { createConsentRoutes } from './routes/consents';
import { createPushRoutes } from './routes/push';

// Mocks only: Expo's push service is a fake. Nothing reaches a phone.

const SECRET = 'test-auth-secret-0123456789abcdef';
const phoneToken = (name: string) => `ExponentPushToken[${name.padEnd(22, 'x')}]`;

interface ExpoMessage {
  to: string;
  title: string;
  body: string;
  data: Record<string, string>;
  channelId: string;
  priority: string;
  sound: string;
}

let db: SqlDatabase;
let requests: ExpoMessage[][];
/** The Authorization header of each request to Expo. */
let authorizations: (string | null)[];
/** Worker secrets beyond sign-in, such as EXPO_ACCESS_TOKEN. */
let secrets: Record<string, string>;
/** What the fake Expo answers for one message; 'ok' unless a test says otherwise. */
let answer: (message: ExpoMessage) => { status: string; details?: { error: string } } | 'down';

beforeEach(async () => {
  db = await sqliteDatabase(await appMigrations());
  requests = [];
  authorizations = [];
  secrets = {};
  answer = () => ({ status: 'ok' });
});

const expo = (async (url: string, init: RequestInit) => {
  expect(url).toBe(EXPO_PUSH_URL);
  const body = JSON.parse(init.body as string) as ExpoMessage[];
  requests.push(body);
  authorizations.push(new Headers(init.headers).get('authorization'));
  const answers = body.map((m) => answer(m));
  if (answers.includes('down')) return new Response('down', { status: 503 });
  return Response.json({ data: answers });
}) as unknown as typeof fetch;

const env = () =>
  ({ DB: db, APP_ENV: 'staging', AUTH_SECRET: SECRET, ...secrets }) as unknown as Env;
const sender = new MemoryOtpSender();

function app() {
  return new Hono()
    .route(
      '/api/auth',
      createAuthRoutes(() => sender),
    )
    .route('/api/consents', createConsentRoutes())
    .route('/api/push', createPushRoutes())
    .route('/api/admin', createAdminRoutes({ fetch: expo }));
}

const json = { 'content-type': 'application/json', 'x-nasaq-client': 'native' };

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

/** Signs in on a phone that takes notifications. */
async function signIn(a: Hono, phone: string, push?: string) {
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
  if (push) await ask(a, token, '/push/token', 'POST', { token: push, platform: 'android' });
  return token;
}

/** The team's admin, two users, and a stopped account that still has a phone saved. */
async function team() {
  const a = app();
  const admin = await signIn(a, '07803333333');
  await db.prepare("UPDATE users SET role = 'admin' WHERE phone = '9647803333333'").run();
  const one = await signIn(a, '07701234567', phoneToken('one'));
  const two = await signIn(a, '07709876543', phoneToken('two'));
  await signIn(a, '07505555555', phoneToken('stopped'));
  await db.prepare("UPDATE users SET status = 'suspended' WHERE phone = '9647505555555'").run();
  return { a, admin, one, two };
}

const message = (extra: Record<string, unknown> = {}) => ({
  id: crypto.randomUUID(),
  kind: 'notice',
  audience: 'all',
  title: 'ميزة جديدة',
  body: 'هسه تكدر تختار شكل الفيديو قبل لا تصنعه.',
  screen: 'new',
  ...extra,
});

async function send(a: Hono, admin: string, body: Record<string, unknown>) {
  const res = await ask(a, admin, '/admin/announcements', 'POST', body);
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

const sentTo = () => requests.flat().map((m) => m.to);

describe('notifications from the team', () => {
  it('sends a notice to every active phone, once, and writes it down', async () => {
    const { a, admin } = await team();
    const reach = await ask(a, admin, '/admin/announcements/reach?kind=notice&audience=all');
    expect(await reach.json()).toEqual({ reach: { phones: 2, accounts: 2 } });

    const body = message();
    const first = await send(a, admin, body);
    expect(first.status).toBe(200);
    const announcement = first.body.announcement as AdminAnnouncement;
    expect(announcement).toMatchObject({
      id: body.id,
      kind: 'notice',
      audience: 'all',
      title: 'ميزة جديدة',
      status: 'sent',
      phones: 2,
      accepted: 2,
      failed: 0,
      senderPhone: '0780 333 3333',
    });
    expect(announcement.finishedAt).toBeTruthy();
    expect(sentTo().sort()).toEqual([phoneToken('one'), phoneToken('two')].sort());
    expect(requests[0]![0]).toMatchObject({
      title: 'ميزة جديدة',
      body: body.body,
      data: { kind: 'announcement', id: body.id, screen: 'new' },
      channelId: 'news',
      priority: 'high',
      sound: 'default',
    });

    // Pressed twice: the same message comes back, and nothing is sent again.
    const again = await send(a, admin, body);
    expect(again.body.announcement).toEqual(announcement);
    expect(requests).toHaveLength(1);

    const history = (await (await ask(a, admin, '/admin/announcements')).json()) as {
      announcements: AdminAnnouncement[];
    };
    expect(history.announcements).toEqual([announcement]);
    const audit = await db
      .prepare('SELECT action, target_type, target_id, after FROM audit_log')
      .all<{ action: string; target_type: string; target_id: string; after: string }>();
    expect(audit.results).toEqual([
      expect.objectContaining({
        action: 'announcement.send',
        target_type: 'announcement',
        target_id: body.id,
      }),
    ]);
    expect(JSON.parse(audit.results[0]!.after)).toEqual({
      kind: 'notice',
      audience: 'all',
      screen: 'new',
      phones: 2,
    });
  });

  it('sends an offer only to those who turned offers on', async () => {
    const { a, admin, one } = await team();
    expect(await (await ask(a, one, '/push/preferences')).json()).toEqual({
      preferences: { offers: false },
    });
    const on = await ask(a, one, '/push/preferences', 'PUT', { offers: true });
    expect(await on.json()).toEqual({ preferences: { offers: true } });

    const reach = await ask(a, admin, '/admin/announcements/reach?kind=offer&audience=all');
    expect(await reach.json()).toEqual({ reach: { phones: 1, accounts: 1 } });
    const sent = await send(a, admin, message({ kind: 'offer', screen: 'credits' }));
    expect(sent.body.announcement).toMatchObject({ status: 'sent', phones: 1, accepted: 1 });
    expect(sentTo()).toEqual([phoneToken('one')]);
    // An offer can wait for the phone's next quiet moment.
    expect(requests[0]![0]).toMatchObject({ priority: 'default', channelId: 'news' });

    // Turned off again: nobody is left to offer anything to.
    await ask(a, one, '/push/preferences', 'PUT', { offers: false });
    const none = await send(a, admin, message({ kind: 'offer' }));
    expect(none).toEqual({ status: 409, body: { error: { code: 'NO_PHONES' } } });
    const rows = await db.prepare('SELECT COUNT(*) AS n FROM announcements').first<{ n: number }>();
    expect(rows?.n).toBe(1);
  });

  it('sends to one account by its number, or to the sender to try it first', async () => {
    const { a, admin } = await team();
    const reach = await ask(
      a,
      admin,
      `/admin/announcements/reach?kind=notice&audience=user&phone=${encodeURIComponent('0770 123 4567')}`,
    );
    expect(await reach.json()).toEqual({ reach: { phones: 1, accounts: 1 } });
    const one = await send(a, admin, message({ audience: 'user', phone: '07701234567' }));
    expect(one.body.announcement).toMatchObject({
      audience: 'user',
      targetPhone: '0770 123 4567',
      accepted: 1,
    });
    expect(sentTo()).toEqual([phoneToken('one')]);

    const unknown = await send(a, admin, message({ audience: 'user', phone: '07711111111' }));
    expect(unknown).toEqual({ status: 404, body: { error: { code: 'USER_NOT_FOUND' } } });
    const wrong = await send(a, admin, message({ audience: 'user', phone: '12345' }));
    expect(wrong).toEqual({ status: 400, body: { error: { code: 'INVALID_ANNOUNCEMENT' } } });
    const stopped = await send(a, admin, message({ audience: 'user', phone: '07505555555' }));
    expect(stopped).toEqual({ status: 409, body: { error: { code: 'NO_PHONES' } } });

    // The admin's own phone, without phones the try has nowhere to go.
    const nowhere = await send(a, admin, message({ audience: 'self', kind: 'offer' }));
    expect(nowhere.status).toBe(409);
    await ask(a, admin, '/push/token', 'POST', { token: phoneToken('admin'), platform: 'ios' });
    requests = [];
    const tried = await send(a, admin, message({ audience: 'self', kind: 'offer' }));
    expect(tried.body.announcement).toMatchObject({ audience: 'self', accepted: 1 });
    expect(tried.body.announcement).not.toHaveProperty('targetPhone');
    expect(sentTo()).toEqual([phoneToken('admin')]);
    const actions = await db
      .prepare('SELECT action FROM audit_log ORDER BY created_at, action')
      .all<{ action: string }>();
    expect(actions.results.map((r) => r.action).sort()).toEqual([
      'announcement.send',
      'announcement.test',
    ]);
  });

  it('refuses what is not a message that fits a phone', async () => {
    const { a, admin } = await team();
    for (const body of [
      message({ title: 'ت'.repeat(61) }),
      message({ title: '   ' }),
      message({ body: '' }),
      message({ body: 'ك'.repeat(181) }),
      message({ body: 'سطر\u0007' }),
      message({ screen: 'settings' }),
      message({ kind: 'spam' }),
      message({ audience: 'everyone' }),
      message({ audience: 'user' }),
      message({ id: 'not-a-uuid' }),
      {},
    ]) {
      const res = await send(a, admin, body);
      expect(res).toEqual({ status: 400, body: { error: { code: 'INVALID_ANNOUNCEMENT' } } });
    }
    expect(requests).toHaveLength(0);
    const bad = await ask(a, admin, '/admin/announcements/reach?kind=notice');
    expect(bad.status).toBe(400);

    // A title is one line; the body keeps its lines, without the extra spaces.
    const tidy = await send(
      a,
      admin,
      message({ title: '  عرض\nالشتاء  ', body: '  أول سطر  \r\n\r\n\r\n\r\nثاني   سطر ' }),
    );
    expect(tidy.body.announcement).toMatchObject({
      title: 'عرض الشتاء',
      body: 'أول سطر\n\nثاني سطر',
    });
  });

  it('keeps how many phones took it when Expo refuses some, or all', async () => {
    const { a, admin } = await team();
    answer = (m) =>
      m.to === phoneToken('two')
        ? { status: 'error', details: { error: 'DeviceNotRegistered' } }
        : { status: 'ok' };
    const some = await send(a, admin, message());
    expect(some.body.announcement).toMatchObject({ status: 'sent', accepted: 1, failed: 1 });
    // The phone that left is forgotten.
    const left = await db.prepare('SELECT token FROM push_tokens').all<{ token: string }>();
    expect(left.results.map((r) => r.token).sort()).toEqual(
      [phoneToken('one'), phoneToken('stopped')].sort(),
    );

    answer = () => 'down';
    const none = await send(a, admin, message());
    expect(none.body.announcement).toMatchObject({
      status: 'failed',
      phones: 1,
      accepted: 0,
      failed: 1,
    });
  });

  it('sends a hundred phones at a time', async () => {
    const { a, admin } = await team();
    const user = await db
      .prepare("SELECT id FROM users WHERE phone = '9647701234567'")
      .first<{ id: string }>();
    for (let i = 0; i < 150; i += 1) {
      await db
        .prepare(
          "INSERT INTO push_tokens (token, user_id, platform, created_at, updated_at) VALUES (?1, ?2, 'ios', 'x', 'x')",
        )
        .bind(phoneToken(`many${i}`), user!.id)
        .run();
    }
    const sent = await send(a, admin, message());
    expect(sent.body.announcement).toMatchObject({ phones: 152, accepted: 152 });
    expect(requests.map((r) => r.length)).toEqual([100, 52]);
    // No EXPO_ACCESS_TOKEN set: the requests go without one.
    expect(authorizations).toEqual([null, null]);
  });

  it("sends the Expo robot's access token with every request when it is set", async () => {
    secrets = { EXPO_ACCESS_TOKEN: 'robot-token-0123456789' };
    const { a, admin } = await team();
    const user = await db
      .prepare("SELECT id FROM users WHERE phone = '9647701234567'")
      .first<{ id: string }>();
    for (let i = 0; i < 120; i += 1) {
      await db
        .prepare(
          "INSERT INTO push_tokens (token, user_id, platform, created_at, updated_at) VALUES (?1, ?2, 'android', 'x', 'x')",
        )
        .bind(phoneToken(`robot${i}`), user!.id)
        .run();
    }
    const sent = await send(a, admin, message());
    expect(sent.body.announcement).toMatchObject({ phones: 122, accepted: 122 });
    expect(authorizations).toEqual([
      'Bearer robot-token-0123456789',
      'Bearer robot-token-0123456789',
    ]);
  });
});
