import { SECURITY_ALERT_EVENTS_PER_HOUR, type AdminSecurity } from '@nasaq/api';
import type { SqlDatabase } from '@nasaq/gateway';
import { appMigrations, sqliteDatabase } from '@nasaq/gateway/testing';
import { t } from '@nasaq/i18n';
import { Hono } from 'hono';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryOtpSender } from './auth/otp-sender';
import { LIMITS } from './auth/service';
import { EXPO_PUSH_URL, type PushMessage, type PushService } from './push/service';
import { createAdminRoutes } from './routes/admin';
import { createAuthRoutes } from './routes/auth';
import { internal } from './routes/internal';
import { media } from './routes/media';
import { SecurityLog } from './security-log/service';

/*
 * The security log (the owner's security review, 19 Dec 2026): what it keeps, when it alerts the
 * admins, and what the routes note. Mocks only: Expo is a fake, no phone gets anything.
 */

const SECRET = 'test-auth-secret-0123456789abcdef';
const STAGING_KEY = 'staging-run-token-0123456789abcdef';
const ADDRESS = '203.0.113.9';
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

let db: SqlDatabase;
let now: number;
let sender: MemoryOtpSender;
/** What reached the fake Expo, message by message. */
let pushed: Array<{ to: string; title: string; body: string; data: Record<string, string> }>;

beforeEach(async () => {
  db = await sqliteDatabase(await appMigrations());
  now = Date.parse('2026-12-19T09:00:00.000Z');
  sender = new MemoryOtpSender();
  pushed = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    expect(url).toBe(EXPO_PUSH_URL);
    const messages = JSON.parse(init.body as string) as typeof pushed;
    pushed.push(...messages);
    return Response.json({ data: messages.map(() => ({ status: 'ok' })) });
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** A fake push service that keeps what it was asked to send. */
function fakePush() {
  const sent: Array<{ tokens: string[]; message: PushMessage }> = [];
  const push = {
    async deliver(tokens: readonly string[], message: PushMessage) {
      sent.push({ tokens: [...tokens], message });
      return { accepted: tokens.length, failed: 0 };
    },
  } as unknown as PushService;
  return { sent, push };
}

async function addUser(phone: string, role = 'user', status = 'active') {
  const id = crypto.randomUUID();
  const at = new Date(now).toISOString();
  await db
    .prepare(
      'INSERT INTO users (id, phone, role, status, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?5)',
    )
    .bind(id, phone, role, status, at)
    .run();
  return id;
}

async function addPhone(userId: string, token: string) {
  const at = new Date(now).toISOString();
  await db
    .prepare(
      "INSERT INTO push_tokens (token, user_id, platform, created_at, updated_at) VALUES (?1, ?2, 'android', ?3, ?3)",
    )
    .bind(token, userId, at)
    .run();
}

const phoneToken = (name: string) => `ExponentPushToken[${name.padEnd(22, 'x')}]`;

const rows = async () =>
  (
    await db
      .prepare(
        'SELECT kind, address, user_id, phone_tail FROM security_events ORDER BY created_at, id',
      )
      .all<{ kind: string; address: string | null; user_id: string | null; phone_tail: string }>()
  ).results;

describe('the security log', () => {
  it('keeps the kind and the address, and of a number only its last 4 digits', async () => {
    const log = new SecurityLog({ db, now: () => now });
    await log.record({ kind: 'code_limit', phone: '9647701234567', address: ADDRESS });
    const row = await db.prepare('SELECT * FROM security_events').first<Record<string, unknown>>();
    expect(row).toMatchObject({
      kind: 'code_limit',
      address: ADDRESS,
      phone_tail: '4567',
      user_id: null,
      created_at: new Date(now).toISOString(),
    });
    expect(JSON.stringify(row)).not.toContain('770123');
  });

  it('alerts every active admin’s phones once, when an hour holds too many events', async () => {
    const admin = await addUser('9647803333333', 'admin');
    await addPhone(admin, phoneToken('admin-one'));
    await addPhone(admin, phoneToken('admin-two'));
    await addPhone(await addUser('9647701234567'), phoneToken('user'));
    await addPhone(await addUser('9647505555555', 'admin', 'suspended'), phoneToken('stopped'));
    const { sent, push } = fakePush();
    const log = new SecurityLog({ db, push, now: () => now });

    for (let i = 1; i < SECURITY_ALERT_EVENTS_PER_HOUR; i++) {
      await log.record({ kind: 'rate_limited', address: ADDRESS });
    }
    expect(sent).toEqual([]);
    await log.record({ kind: 'rate_limited', address: ADDRESS });
    expect(sent).toHaveLength(1);
    expect(sent[0]!.tokens.sort()).toEqual([phoneToken('admin-one'), phoneToken('admin-two')]);
    expect(sent[0]!.message).toEqual({
      title: t('push.securityAlert.title'),
      body: t('push.securityAlert.body', { count: SECURITY_ALERT_EVENTS_PER_HOUR }),
      data: { kind: 'announcement', id: expect.any(String), screen: 'home' },
    });

    // More in the same hour: no second alert.
    now += 30 * MINUTE;
    await log.record({ kind: 'bad_origin', address: ADDRESS });
    expect(sent).toHaveLength(1);

    // A new pile, more than an hour after the alert: a new one.
    now += 31 * MINUTE;
    for (let i = 0; i < SECURITY_ALERT_EVENTS_PER_HOUR; i++) {
      await log.record({ kind: 'admin_forbidden', address: ADDRESS });
    }
    expect(sent).toHaveLength(2);
    const alerts = await db
      .prepare('SELECT events, phones FROM security_alerts ORDER BY created_at')
      .all<{ events: number; phones: number }>();
    expect(alerts.results).toEqual([
      { events: SECURITY_ALERT_EVENTS_PER_HOUR, phones: 2 },
      { events: SECURITY_ALERT_EVENTS_PER_HOUR, phones: 2 },
    ]);
  });

  it('alerts at once when the sign-in codes reach their ceiling, and only once', async () => {
    await addPhone(await addUser('9647803333333', 'admin'), phoneToken('admin'));
    const { sent, push } = fakePush();
    const log = new SecurityLog({ db, push, now: () => now });
    const both = await Promise.all([log.alertIfNeeded('sms_cap'), log.alertIfNeeded('sms_cap')]);
    expect(both.sort()).toEqual([false, true]);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.message.body).toBe(t('push.securityAlert.smsBody'));
  });

  it('sends nothing without push, and nothing when no admin has the app', async () => {
    await new SecurityLog({ db, now: () => now }).record({ kind: 'sms_cap' });
    const { sent, push } = fakePush();
    expect(await new SecurityLog({ db, push, now: () => now }).alertIfNeeded('sms_cap')).toBe(true);
    expect(sent).toEqual([]);
  });

  it('shows counts, kinds and the newest events, naming the account', async () => {
    const userId = await addUser('9647701234567');
    const at = (ms: number) => new SecurityLog({ db, now: () => now - ms });
    await at(8 * DAY).record({ kind: 'bad_origin', address: ADDRESS });
    await at(3 * DAY).record({ kind: 'bad_media_link', address: ADDRESS });
    await at(2 * HOUR).record({ kind: 'code_limit', phone: '9647709876543', address: ADDRESS });
    await at(30 * MINUTE).record({ kind: 'admin_forbidden', userId, address: ADDRESS });
    // A kind this server no longer knows is left out.
    await db
      .prepare(
        "INSERT INTO security_events (id, kind, created_at) VALUES ('old', 'retired_kind', ?1)",
      )
      .bind(new Date(now - MINUTE).toISOString())
      .run();

    const summary = await new SecurityLog({ db, now: () => now }).summary();
    expect(summary.counts).toEqual({ hour: 2, day: 3, week: 4 });
    expect(summary.byKind).toEqual([
      { kind: 'admin_forbidden', day: 1, week: 1 },
      { kind: 'bad_media_link', day: 0, week: 1 },
      { kind: 'code_limit', day: 1, week: 1 },
    ]);
    expect(summary.events.map((e) => [e.kind, e.phone, e.phoneTail])).toEqual([
      ['admin_forbidden', '0770 123 4567', undefined],
      ['code_limit', undefined, '6543'],
      ['bad_media_link', undefined, undefined],
      ['bad_origin', undefined, undefined],
    ]);
    expect(summary.events[0]!.address).toBe(ADDRESS);
    expect(summary.lastAlertAt).toBeUndefined();
  });

  it('forgets events and alerts after 30 days', async () => {
    await new SecurityLog({ db, now: () => now - 31 * DAY }).record({ kind: 'bad_origin' });
    await new SecurityLog({ db, now: () => now - DAY }).record({ kind: 'bad_origin' });
    expect(await new SecurityLog({ db, now: () => now }).sweep()).toBe(1);
    expect(await rows()).toHaveLength(1);
  });
});

describe('what the routes note', () => {
  const env = (extra: Record<string, unknown> = {}) =>
    ({
      DB: db,
      APP_ENV: 'staging',
      AUTH_SECRET: SECRET,
      STAGING_RUN_TOKEN: STAGING_KEY,
      ...extra,
    }) as unknown as Env;

  function app() {
    return new Hono()
      .route(
        '/api/auth',
        createAuthRoutes(() => sender),
      )
      .route('/api/admin', createAdminRoutes())
      .route('/api/media', media)
      .route('/api/internal', internal);
  }

  const post = (a: Hono, path: string, body: unknown, address = ADDRESS) =>
    a.request(
      `https://x/api${path}`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-nasaq-client': 'native',
          'cf-connecting-ip': address,
        },
        body: JSON.stringify(body),
      },
      env(),
    );

  const code = async (res: Response) =>
    ((await res.json()) as { error?: { code?: string } }).error?.code;

  async function signIn(a: Hono, phone: string, address: string) {
    expect((await post(a, '/auth/code', { phone }, address)).status).toBe(200);
    const res = await post(
      a,
      '/auth/verify',
      { phone, code: sender.sent.get(`964${phone.slice(1)}`) },
      address,
    );
    return ((await res.json()) as { token: string }).token;
  }

  it('notes codes asked too often and a code locked by wrong guesses', async () => {
    const a = app();
    for (let i = 0; i < LIMITS.perPhone10Min; i++) {
      expect((await post(a, '/auth/code', { phone: '07701234567' })).status).toBe(200);
    }
    const tooMany = await post(a, '/auth/code', { phone: '07701234567' });
    expect(tooMany.status).toBe(429);
    expect(await code(tooMany)).toBe('TOO_MANY_REQUESTS');

    expect((await post(a, '/auth/code', { phone: '07709876543' })).status).toBe(200);
    const right = sender.sent.get('9647709876543')!;
    const wrong = right === '000000' ? '111111' : '000000';
    let last: Response | undefined;
    for (let i = 0; i < LIMITS.wrongGuesses; i++) {
      last = await post(a, '/auth/verify', { phone: '07709876543', code: wrong });
    }
    expect(await code(last!)).toBe('TOO_MANY_GUESSES');
    // The right code no longer opens it.
    const late = await post(a, '/auth/verify', { phone: '07709876543', code: right });
    expect(await code(late)).toBe('TOO_MANY_GUESSES');

    expect(await rows()).toEqual([
      { kind: 'code_limit', address: ADDRESS, user_id: null, phone_tail: '4567' },
      { kind: 'code_locked', address: ADDRESS, user_id: null, phone_tail: '6543' },
      { kind: 'code_locked', address: ADDRESS, user_id: null, phone_tail: '6543' },
    ]);
  });

  it('stops every code at the hourly ceiling, as the apps already know, and alerts the admins', async () => {
    const a = app();
    const admin = await signIn(a, '07803333333', '198.51.100.1');
    expect(admin).toBeTruthy();
    await db.prepare("UPDATE users SET role = 'admin' WHERE phone = '9647803333333'").run();
    const adminId = (await db
      .prepare("SELECT id FROM users WHERE phone = '9647803333333'")
      .first<{ id: string }>())!.id;
    await addPhone(adminId, phoneToken('admin'));

    // Codes for other numbers from other addresses, until the hour holds the ceiling.
    const recent = new Date(Date.now() - 10 * MINUTE).toISOString();
    const later = new Date(Date.now() + HOUR).toISOString();
    const have = (await db.prepare('SELECT COUNT(*) AS n FROM otp_codes').first<{ n: number }>())!
      .n;
    for (let i = have; i < LIMITS.allPerHour; i++) {
      await db
        .prepare(
          "INSERT INTO otp_codes (id, phone, code_hash, ip, attempts, expires_at, created_at) VALUES (?1, ?2, 'x', ?3, 0, ?4, ?5)",
        )
        .bind(
          crypto.randomUUID(),
          `96477000${String(i).padStart(5, '0')}`,
          `10.0.${i}.1`,
          later,
          recent,
        )
        .run();
    }

    const stopped = await post(a, '/auth/code', { phone: '07501112222' }, '192.0.2.44');
    expect(stopped.status).toBe(429);
    expect(await code(stopped)).toBe('TOO_MANY_REQUESTS');
    expect(sender.sent.has('9647501112222')).toBe(false);
    expect((await rows()).map((r) => [r.kind, r.address, r.phone_tail])).toEqual([
      ['sms_cap', '192.0.2.44', '2222'],
    ]);
    expect(pushed).toEqual([
      expect.objectContaining({
        to: phoneToken('admin'),
        title: t('push.securityAlert.title'),
        body: t('push.securityAlert.smsBody'),
      }),
    ]);
  });

  it('notes an account trying the panel without the role, and shows the log to admins only', async () => {
    const a = app();
    const user = await signIn(a, '07701234567', '198.51.100.2');
    const support = await signIn(a, '07709876543', '198.51.100.3');
    const admin = await signIn(a, '07803333333', '198.51.100.4');
    await db.prepare("UPDATE users SET role = 'support' WHERE phone = '9647709876543'").run();
    await db.prepare("UPDATE users SET role = 'admin' WHERE phone = '9647803333333'").run();
    const get = (token: string, path: string) =>
      a.request(
        `https://x/api/admin${path}`,
        { headers: { authorization: `Bearer ${token}`, 'cf-connecting-ip': ADDRESS } },
        env(),
      );

    for (const token of [user, support]) {
      const res = await get(token, '/security');
      expect(res.status).toBe(403);
      expect(await code(res)).toBe('FORBIDDEN');
    }
    // A role opening what it may: nothing to note.
    expect((await get(support, '/jobs')).status).toBe(200);
    expect((await get(admin, '/audit')).status).toBe(200);

    const res = await get(admin, '/security');
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const { security } = (await res.json()) as { security: AdminSecurity };
    expect(security.counts.hour).toBe(2);
    // Both came in the same millisecond here, so in either order.
    expect(security.events.map((e) => [e.kind, e.phone, e.address]).sort()).toEqual([
      ['admin_forbidden', '0770 123 4567', ADDRESS],
      ['admin_forbidden', '0770 987 6543', ADDRESS],
    ]);
  });

  it('notes a forged file link, and answers a broken one with not found', async () => {
    const a = app();
    const expires = Math.floor(Date.now() / 1000) + HOUR / 1000;
    const forged = await a.request(
      `https://x/api/media/videos/abc.mp4?e=${expires}&s=made-up`,
      { headers: { 'cf-connecting-ip': ADDRESS } },
      env(),
    );
    expect(forged.status).toBe(403);
    expect(await code(forged)).toBe('UNAUTHORIZED');
    const broken = await a.request(
      `https://x/api/media/videos/%E0%A4%A.mp4?e=${expires}&s=x`,
      {},
      env(),
    );
    expect(broken.status).toBe(404);
    expect((await rows()).map((r) => [r.kind, r.address])).toEqual([['bad_media_link', ADDRESS]]);
  });

  it('notes a wrong key on the staging tools, which production does not have', async () => {
    const a = app();
    const ask = (key: string, appEnv = 'staging') =>
      a.request(
        'https://x/api/internal/spend',
        { headers: { authorization: `Bearer ${key}`, 'cf-connecting-ip': ADDRESS } },
        env({ APP_ENV: appEnv }),
      );
    expect((await ask('wrong-key-0123456789')).status).toBe(401);
    expect((await ask('wrong-key-0123456789', 'production')).status).toBe(404);
    expect((await rows()).map((r) => [r.kind, r.address])).toEqual([['bad_staging_key', ADDRESS]]);
  });

  it('keeps one event a minute for the same kind and subject', async () => {
    const seen = new Set<string>();
    const eventLimit = {
      async limit({ key }: { key: string }) {
        const first = !seen.has(key);
        seen.add(key);
        return { success: first };
      },
    };
    const a = app();
    for (let i = 0; i < 3; i++) {
      await a.request(
        'https://x/api/internal/spend',
        { headers: { authorization: 'Bearer wrong-key-0123456789', 'cf-connecting-ip': ADDRESS } },
        env({ EVENT_LIMIT: eventLimit }),
      );
    }
    expect(await rows()).toHaveLength(1);
    expect([...seen]).toEqual([`bad_staging_key:${ADDRESS}`]);
  });
});
