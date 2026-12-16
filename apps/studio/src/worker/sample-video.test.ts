import { AI_CONSENT_VERSION } from '@nasaq/api';
import type { SqlDatabase } from '@nasaq/gateway';
import { appMigrations, sqliteDatabase } from '@nasaq/gateway/testing';
import type { TextClient } from '@nasaq/scenario';
import { Hono } from 'hono';
import { beforeEach, describe, expect, it } from 'vitest';
import { app as worker } from './app';
import { MemoryOtpSender } from './auth/otp-sender';
import { CreditService } from './credits/service';
import { createAuthRoutes } from './routes/auth';
import { createConsentRoutes } from './routes/consents';
import { createProjectRoutes } from './routes/projects';
import { createSampleVideoRoutes } from './routes/sample-video';

// Mocks only: the scenario model and the video launch are fakes. Nothing reaches a paid model.

const SECRET = 'test-auth-secret-0123456789abcdef';
let db: SqlDatabase;
let launched: string[];

beforeEach(async () => {
  db = await sqliteDatabase(await appMigrations());
  launched = [];
});

const TEXT =
  'صف ببغداد الصبح.\nالأستاذ: التفاحة تطيح لأن الأرض تجرها.\nعلي: يعني الأرض تحبها أستاذ؟';
const said = (speaker: string, line: string) => ({
  speaker,
  line,
  delivery: 'warm, joking',
  visual: 'The speaker looks at the class and smiles',
  camera: 'static',
});
const ANSWER = {
  decision: 'write',
  refusal_reason: 'none',
  title: 'الجاذبية',
  logline: 'أستاذ يشرح الجاذبية.',
  characters: ['الأستاذ', 'علي'].map((name) => ({
    name,
    look: 'photorealistic, an Iraqi person in a classroom',
    voice: 'a warm Baghdadi voice',
  })),
  scenes: [
    {
      setting: 'A bright Baghdad classroom in the morning',
      people: ['الأستاذ', 'علي'],
      shots: [
        said('الأستاذ', 'التفاحة تطيح لأن الأرض تجرها.'),
        said('علي', 'يعني الأرض تحبها أستاذ؟'),
      ],
    },
  ],
};

const structurer: TextClient = async () => ({
  text: JSON.stringify(ANSWER),
  stopReason: 'end_turn',
  usage: { input: 1, output: 1, cacheWrite: 0, cacheRead: 0 },
  modelId: 'anthropic-haiku-5.5',
  costUsd: 0.01,
  attempts: 1,
});

const env = () =>
  ({ DB: db, APP_ENV: 'staging', AUTH_SECRET: SECRET, GENERATION: 'live' }) as unknown as Env;

const sender = new MemoryOtpSender();
const projects = () =>
  createProjectRoutes(() => null, {
    structurerFor: () => structurer,
    launch: async (_env, id) => {
      launched.push(id);
    },
  }) as unknown as Hono;

function app() {
  return new Hono()
    .route(
      '/api/auth',
      createAuthRoutes(() => sender),
    )
    .route('/api/consents', createConsentRoutes())
    .route('/api/internal/sample-video', createSampleVideoRoutes(projects()));
}

const json = { 'content-type': 'application/json', 'x-nasaq-client': 'native' };

/** The owner: signed in on his phone, agreed to the AI terms, an admin with credit. */
async function owner(a: Hono, admin = true) {
  await a.request(
    'https://x/api/auth/code',
    { method: 'POST', headers: json, body: JSON.stringify({ phone: '07701234567' }) },
    env(),
  );
  const res = await a.request(
    'https://x/api/auth/verify',
    {
      method: 'POST',
      headers: json,
      body: JSON.stringify({ phone: '07701234567', code: sender.sent.get('9647701234567') }),
    },
    env(),
  );
  const { token, user } = (await res.json()) as { token: string; user: { id: string } };
  await a.request(
    'https://x/api/consents/ai',
    {
      method: 'POST',
      headers: { ...json, authorization: `Bearer ${token}` },
      body: JSON.stringify({ version: AI_CONSENT_VERSION }),
    },
    env(),
  );
  if (admin) await db.prepare("UPDATE users SET role = 'admin' WHERE id = ?1").bind(user.id).run();
  await new CreditService({ db, secret: SECRET }).grant(user.id, 300);
  return user.id;
}

const make = (a: Hono, body: unknown) =>
  a.request(
    'https://x/api/internal/sample-video',
    { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) },
    env(),
  );

const openSessions = async () =>
  (await db
    .prepare('SELECT COUNT(*) AS n FROM sessions WHERE revoked_at IS NULL')
    .first<{ n: number }>())!.n;

describe('sample videos for the template cards', () => {
  it('writes the scenario and starts a fast tall video as the owner, then ends its session', async () => {
    const a = app();
    const userId = await owner(a);
    const before = await openSessions();
    const res = await make(a, { userId, text: TEXT });
    expect(res.status).toBe(202);
    const body = (await res.json()) as {
      projectId: string;
      usd: number;
      generation: { id: string; tier: string; aspectRatio: string };
    };
    expect(body.usd).toBeGreaterThan(0);
    expect(body.usd).toBeLessThanOrEqual(0.95);
    expect(body.generation).toMatchObject({ tier: 'fast', aspectRatio: '9:16' });
    expect(launched).toEqual([body.generation.id]);
    expect(await openSessions()).toBe(before);

    const status = await a.request(
      `https://x/api/internal/sample-video/${body.generation.id}`,
      {},
      env(),
    );
    expect(await status.json()).toMatchObject({ status: 'queued', videoKey: null });
  });

  it('makes nothing when the video would cost more than asked', async () => {
    const a = app();
    const userId = await owner(a);
    const res = await make(a, { userId, text: TEXT, maxUsd: 0.0001 });
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ step: 'estimate' });
    expect(launched).toEqual([]);
  });

  it('acts only for an admin', async () => {
    const a = app();
    const userId = await owner(a, false);
    expect((await make(a, { userId, text: TEXT })).status).toBe(404);
    expect(launched).toEqual([]);
  });

  it('sits behind the staging run token', async () => {
    const res = await worker.request(
      'https://x/api/internal/sample-video',
      { method: 'POST', body: '{}' },
      { ...env(), STAGING_RUN_TOKEN: 'test-run-token-0123456789' } as Env,
    );
    expect(res.status).toBe(401);
  });
});
