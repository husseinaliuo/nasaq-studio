import { PRICING, type CreditsResponse } from '@nasaq/api';
import type { SqlDatabase } from '@nasaq/gateway';
import { appMigrations, sqliteDatabase } from '@nasaq/gateway/testing';
import { Hono } from 'hono';
import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryOtpSender } from './auth/otp-sender';
import { AuthService } from './auth/service';
import { CreditService } from './credits/service';
import { createAuthRoutes } from './routes/auth';
import { createCreditRoutes } from './routes/credits';

const SECRET = 'test-auth-secret-0123456789abcdef';
const PHONE = '9647701234567';
let db: SqlDatabase;
let now: number;

beforeEach(async () => {
  db = await sqliteDatabase(await appMigrations());
  now = Date.parse('2026-12-15T10:00:00Z');
});

const credits = () => new CreditService({ db, secret: SECRET, now: () => now });

async function makeUser(phone = PHONE) {
  const id = crypto.randomUUID();
  await db
    .prepare('INSERT INTO users (id, phone, created_at, updated_at) VALUES (?1, ?2, ?3, ?3)')
    .bind(id, phone, new Date(now).toISOString())
    .run();
  return { id, phone };
}

describe('the free trial', () => {
  it('gives the trial credits once, from the pricing file', async () => {
    const user = await makeUser();
    const s = credits();
    expect(PRICING.trialCredits).toBeGreaterThan(0);
    expect(await s.grantTrial(user)).toBe(true);
    expect(await s.grantTrial(user)).toBe(false);
    expect(await s.balance(user.id)).toBe(PRICING.trialCredits);
    expect(await s.history(user.id)).toEqual([
      expect.objectContaining({ reason: 'trial', delta: PRICING.trialCredits }),
    ]);
  });

  it('is once per number, even after the account is deleted and made again', async () => {
    const first = await makeUser();
    await credits().grantTrial(first);
    const auth = new AuthService({ db, sender: new MemoryOtpSender(), secret: SECRET });
    await auth.deleteAccount({ ...first, name: null, role: 'user', status: 'active' });
    expect(await db.prepare('SELECT COUNT(*) AS n FROM credit_ledger').first()).toEqual({ n: 0 });

    const again = await makeUser();
    expect(await credits().grantTrial(again)).toBe(false);
    expect(await credits().balance(again.id)).toBe(0);
    // Another number still gets its own.
    const other = await makeUser('9647801234567');
    expect(await credits().grantTrial(other)).toBe(true);
  });

  it('keeps no phone number in clear for the trial record', async () => {
    await credits().grantTrial(await makeUser());
    const row = await db
      .prepare('SELECT phone_hash FROM trial_grants')
      .first<{ phone_hash: string }>();
    expect(row!.phone_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(row!.phone_hash).not.toContain('7701234567');
  });

  it('gives nothing when the trial is set to 0', async () => {
    const user = await makeUser();
    const s = new CreditService({ db, secret: SECRET, trialCredits: 0 });
    expect(await s.grantTrial(user)).toBe(false);
    expect(await s.balance(user.id)).toBe(0);
  });
});

describe('holds', () => {
  async function userWith(credit = 16) {
    const user = await makeUser();
    await new CreditService({ db, secret: SECRET, trialCredits: credit }).grantTrial(user);
    return user;
  }

  it('holds, then charges the real cost and gives the rest back', async () => {
    const user = await userWith(16);
    const s = credits();
    const hold = await s.hold(user.id, 10);
    expect(await s.balance(user.id)).toBe(6);
    await s.settle(hold.id, 7);
    expect(await s.balance(user.id)).toBe(9);
    expect((await s.history(user.id)).map((e) => [e.reason, e.delta, e.balanceAfter])).toEqual([
      ['settle', 3, 9],
      ['hold', -10, 6],
      ['trial', 16, 16],
    ]);
  });

  it('gives every held credit back when the job fails', async () => {
    const user = await userWith(16);
    const s = credits();
    const hold = await s.hold(user.id, 12);
    await s.release(hold.id);
    expect(await s.balance(user.id)).toBe(16);
  });

  it('never goes below zero', async () => {
    const user = await userWith(16);
    const s = credits();
    await expect(s.hold(user.id, 17)).rejects.toMatchObject({ code: 'INSUFFICIENT_CREDITS' });
    await s.hold(user.id, 16);
    await expect(s.hold(user.id, 1)).rejects.toMatchObject({ code: 'INSUFFICIENT_CREDITS' });
    expect(await s.balance(user.id)).toBe(0);
  });

  it('lets only as many jobs start together as the balance pays for', async () => {
    const user = await userWith(16);
    const s = credits();
    const tries = await Promise.allSettled(Array.from({ length: 6 }, () => s.hold(user.id, 5)));
    expect(tries.filter((t) => t.status === 'fulfilled')).toHaveLength(3);
    expect(await s.balance(user.id)).toBe(1);
  });

  it('holds once per id, so a retried request is not charged twice', async () => {
    const user = await userWith(16);
    const s = credits();
    const a = await s.hold(user.id, 5, 'job-1');
    const b = await s.hold(user.id, 5, 'job-1');
    expect(b).toEqual(a);
    expect(await s.balance(user.id)).toBe(11);
    await expect(s.hold(user.id, 6, 'job-1')).rejects.toMatchObject({ code: 'INVALID_AMOUNT' });
  });

  it('closes a hold once: no second settle or release', async () => {
    const user = await userWith(16);
    const s = credits();
    const hold = await s.hold(user.id, 8);
    await s.settle(hold.id, 8);
    await expect(s.release(hold.id)).rejects.toMatchObject({ code: 'HOLD_CLOSED' });
    await expect(s.settle(hold.id, 0)).rejects.toMatchObject({ code: 'HOLD_CLOSED' });
    expect(await s.balance(user.id)).toBe(8);
  });

  it('never charges more than was held, and refuses odd amounts', async () => {
    const user = await userWith(16);
    const s = credits();
    const hold = await s.hold(user.id, 4);
    await expect(s.settle(hold.id, 5)).rejects.toMatchObject({ code: 'INVALID_AMOUNT' });
    await expect(s.settle(hold.id, 1.5)).rejects.toMatchObject({ code: 'INVALID_AMOUNT' });
    await expect(s.hold(user.id, 0)).rejects.toMatchObject({ code: 'INVALID_AMOUNT' });
    await expect(s.hold(user.id, -3)).rejects.toMatchObject({ code: 'INVALID_AMOUNT' });
    await expect(s.release('no-such-hold')).rejects.toMatchObject({ code: 'HOLD_NOT_FOUND' });
  });

  it('keeps the ledger append-only', async () => {
    const user = await userWith(16);
    await expect(
      db.prepare('UPDATE credit_ledger SET delta = 1000 WHERE user_id = ?1').bind(user.id).run(),
    ).rejects.toThrow(/append-only/);
  });
});

describe('the credit routes', () => {
  const sender = new MemoryOtpSender();
  const env = () => ({ DB: db, APP_ENV: 'staging', AUTH_SECRET: SECRET }) as unknown as Env;
  const app = () =>
    new Hono()
      .route(
        '/api/auth',
        createAuthRoutes(() => sender),
      )
      .route('/api/credits', createCreditRoutes());

  async function signIn() {
    const json = { 'content-type': 'application/json', 'x-nasaq-client': 'native' };
    await app().request(
      'https://x/api/auth/code',
      { method: 'POST', headers: json, body: JSON.stringify({ phone: '07701234567' }) },
      env(),
    );
    const res = await app().request(
      'https://x/api/auth/verify',
      {
        method: 'POST',
        headers: json,
        body: JSON.stringify({ phone: '07701234567', code: sender.sent.get(PHONE) }),
      },
      env(),
    );
    return ((await res.json()) as { token: string }).token;
  }

  const get = (token?: string) =>
    app().request(
      'https://x/api/credits',
      { headers: token ? { authorization: `Bearer ${token}` } : {} },
      env(),
    );

  it('shows the trial right after the first sign-in', async () => {
    const res = await get(await signIn());
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = (await res.json()) as CreditsResponse;
    expect(body.balance).toBe(PRICING.trialCredits);
    expect(body.history).toEqual([
      expect.objectContaining({ reason: 'trial', delta: PRICING.trialCredits }),
    ]);
  });

  it('does not give the trial again on a second sign-in', async () => {
    await signIn();
    const res = await get(await signIn());
    expect(((await res.json()) as CreditsResponse).balance).toBe(PRICING.trialCredits);
  });

  it('needs a session', async () => {
    expect((await get()).status).toBe(401);
    expect(await (await get('x'.repeat(43))).json()).toEqual({ error: { code: 'SIGNED_OUT' } });
  });
});

describe('credits added by the team', () => {
  it('adds to the balance once per grant id, and keeps the ledger append-only', async () => {
    const user = await makeUser();
    const s = credits();
    await s.grantTrial(user);
    expect(await s.grant(user.id, 40, 'g1')).toBe(PRICING.trialCredits + 40);
    // The same id again adds nothing.
    expect(await s.grant(user.id, 40, 'g1')).toBe(PRICING.trialCredits + 40);
    await expect(s.grant(user.id, 0)).rejects.toThrow('INVALID_AMOUNT');
    await expect(s.grant(user.id, 1.5)).rejects.toThrow('INVALID_AMOUNT');
    expect((await s.history(user.id))[0]).toMatchObject({ reason: 'grant', delta: 40 });
    await expect(db.prepare('UPDATE credit_ledger SET delta = 1').run()).rejects.toThrow(
      'append-only',
    );
  });
});

describe('migration 0017', () => {
  it('keeps every ledger line as it was', async () => {
    // Loaded by name, as in @nasaq/gateway/testing: the worker's types have no Node modules.
    const fs = (await import(/* @vite-ignore */ `node:${'fs'}`)) as {
      readdirSync(path: URL): string[];
      readFileSync(path: URL, encoding: 'utf8'): string;
    };
    const { DatabaseSync } = (await import(/* @vite-ignore */ `node:${'sqlite'}`)) as {
      DatabaseSync: new (path: string) => {
        exec(sql: string): void;
        prepare(sql: string): { all(): Record<string, unknown>[] };
      };
    };
    const here = (import.meta as unknown as { url: string }).url;
    const dir = new URL('../../migrations/', here);
    const files = fs
      .readdirSync(dir)
      .filter((n) => n.endsWith('.sql'))
      .sort();
    const read = (names: string[]) =>
      names.map((n) => fs.readFileSync(new URL(n, dir), 'utf8')).join('\n');
    const at = files.indexOf('0017_credit_grants.sql');
    const raw = new DatabaseSync(':memory:');
    raw.exec(read(files.slice(0, at)));
    raw.exec(`
      INSERT INTO users (id, phone, created_at, updated_at) VALUES ('u', '9647701234567', 't', 't');
      INSERT INTO credit_ledger (id, user_id, delta, reason, balance_after, created_at)
        VALUES ('l1', 'u', 16, 'trial', 16, 't');
      INSERT INTO credit_ledger (id, user_id, delta, reason, ref_type, ref_id, balance_after, created_at)
        VALUES ('l2', 'u', -5, 'hold', 'hold', 'h', 11, 't');
      INSERT INTO credit_ledger (id, user_id, delta, reason, ref_type, ref_id, balance_after, created_at)
        VALUES ('l3', 'u', 2, 'settle', 'hold', 'h', 13, 't');
    `);
    const lines = () => raw.prepare('SELECT * FROM credit_ledger ORDER BY seq').all();
    const before = lines();
    raw.exec(read(files.slice(at)));
    expect(lines()).toEqual(before);
    raw.exec(`INSERT INTO credit_ledger (id, user_id, delta, reason, ref_type, ref_id, balance_after, created_at)
      VALUES ('l4', 'u', 10, 'grant', 'grant', 'g', 23, 't')`);
    expect(lines().map((l) => l.seq)).toEqual([1, 2, 3, 4]);
    // A grant needs its id, and the ledger stays append-only.
    expect(() =>
      raw.exec(`INSERT INTO credit_ledger (id, user_id, delta, reason, balance_after, created_at)
        VALUES ('l5', 'u', 10, 'grant', 33, 't')`),
    ).toThrow();
    expect(() => raw.exec('UPDATE credit_ledger SET delta = 1')).toThrow('append-only');
  });
});
