import {
  AI_CONSENT_VERSION,
  type AdminStats,
  type GenerationResponse,
  type VideoListResponse,
  type ProjectResponse,
  type ProjectListResponse,
  type ProjectStreamEvent,
} from '@nasaq/api';
import {
  Gateway,
  MODELS,
  SqlJobStore,
  SqlSpendLedger,
  type JobRecord,
  type Provider,
  type ProviderState,
  type SqlDatabase,
} from '@nasaq/gateway';
import { appMigrations, sqliteDatabase } from '@nasaq/gateway/testing';
import { DIALECTS, SCENARIO_MODEL_ID, type TextClient } from '@nasaq/scenario';
import { SCENARIO_ANSWERS } from '@nasaq/scenario/testing';
import { t } from '@nasaq/i18n';
import { Hono } from 'hono';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryOtpSender } from './auth/otp-sender';
import { BUDGET } from './budget';
import { CreditService } from './credits/service';
import { planGeneration } from './generations/plan';
import { describe as describeMp4 } from './generations/join';
import {
  GenerationRunner,
  experimentOf,
  partKeyOf,
  videoKeyOf,
  type PushSender,
} from './generations/service';
import type { PushMessage } from './push/service';
import { runGeneration, type RunOptions, type Steps } from './generations/workflow';
import { createAdminRoutes } from './routes/admin';
import { createAuthRoutes } from './routes/auth';
import { createConsentRoutes } from './routes/consents';
import { createCreditRoutes } from './routes/credits';
import { createGenerationRoutes } from './routes/generations';
import { media } from './routes/media';
import { createProjectRoutes } from './routes/projects';

// Mocks only: the models, the storage and the downloads are fakes. Nothing reaches a paid model.

const SECRET = 'test-auth-secret-0123456789abcdef';
const FAST: RunOptions = { pollSeconds: 20, imageChecks: 3, videoChecks: 4 };

let db: SqlDatabase;
let now: number;
let stored: Map<string, ArrayBuffer>;

beforeEach(async () => {
  db = await sqliteDatabase(await appMigrations());
  now = Date.parse('2026-12-15T10:00:00Z');
  // The media route reads the real clock, so it has to agree with the test's clock,
  // or the video links signed at `now` look expired once that day has passed.
  vi.useFakeTimers({ toFake: ['Date'], now });
  stored = new Map();
});

afterEach(() => {
  vi.useRealTimers();
});

/** Fake R2: keeps what is put, answers get and delete. */
function fakeBucket() {
  return {
    put: async (key: string, value: ArrayBuffer) => {
      stored.set(key, value);
      return {};
    },
    head: async (key: string) => {
      const value = stored.get(key);
      return value ? { size: value.byteLength } : null;
    },
    get: async (
      key: string,
      options?: { range?: { offset: number; length: number } | Headers },
    ) => {
      const value = stored.get(key);
      if (!value) return null;
      const range = options?.range && !(options.range instanceof Headers) ? options.range : null;
      const part = range ? value.slice(range.offset, range.offset + range.length) : value;
      return {
        body: new Blob([part]).stream(),
        size: value.byteLength,
        httpEtag: '"e"',
        writeHttpMetadata: (h: Headers) => h.set('content-type', 'video/mp4'),
        arrayBuffer: async () => part,
      };
    },
    delete: async (keys: string | string[]) => {
      for (const key of [keys].flat()) stored.delete(key);
    },
  };
}

/**
 * A fake Higgsfield. Each model answers from its script, one state per status check; the last
 * one repeats. A finished image or video comes with a link.
 */
function fakeProvider(scripts: Record<string, Array<ProviderState['state']>> = {}) {
  const submitted: Array<{ path: string; body: Record<string, unknown>; key: string }> = [];
  const canceled: string[] = [];
  const checks = new Map<string, number>();
  const provider: Provider = {
    id: 'higgsfield',
    supportsIdempotencyKey: true,
    submit: async (path, body, key) => {
      submitted.push({ path, body, key });
      return { requestId: key };
    },
    status: async (job: JobRecord) => {
      const script = scripts[job.modelId] ?? ['completed'];
      const n = checks.get(job.id) ?? 0;
      checks.set(job.id, n + 1);
      const state = script[Math.min(n, script.length - 1)]!;
      const kind = job.modelId === 'hf-soul-2' ? 'image' : 'video';
      switch (state) {
        case 'completed':
          return {
            state,
            outputs: [{ kind, url: `https://cdn.example/${job.providerRequestId}.${kind}` }],
          };
        case 'pending':
          return { state, running: true };
        case 'failed':
        case 'blocked':
          return { state, message: 'no' };
        default:
          return { state: 'canceled' };
      }
    },
    cancel: async (job) => {
      canceled.push(job.modelId);
    },
  };
  return { provider, submitted, canceled };
}

function gatewayWith(provider: Provider) {
  return new Gateway({
    models: MODELS,
    providers: { higgsfield: provider },
    store: new SqlJobStore(db),
    budget: { ledger: new SqlSpendLedger(db), limits: BUDGET },
    sleep: async () => undefined,
  });
}

const videoBytes = new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112]).buffer;
const fakeFetch = (async () => new Response(videoBytes)) as unknown as typeof fetch;

function runnerWith(provider: Provider, push?: PushSender) {
  return new GenerationRunner({
    db,
    secret: SECRET,
    now: () => now,
    gateway: gatewayWith(provider),
    store: fakeBucket(),
    fetch: fakeFetch,
    ...(push ? { push } : {}),
  });
}

/** A fake phone service: keeps what would be sent. */
function fakePush(fails = false) {
  const sent: Array<{ userId: string; message: PushMessage }> = [];
  const push: PushSender = {
    send: async (userId, message) => {
      if (fails) throw new Error('Expo is down');
      sent.push({ userId, message });
      return 1;
    },
  };
  return { push, sent };
}

/** Steps as the Workflow runs them, without the waiting. */
function fakeSteps() {
  const names: string[] = [];
  const steps: Steps = {
    do: async (name, callback) => {
      names.push(name);
      return callback();
    },
    sleep: async (name) => {
      names.push(name);
      now += 20_000;
    },
  };
  return { steps, names };
}

const sender = new MemoryOtpSender();
const env = (extra: Record<string, unknown> = {}) =>
  ({
    DB: db,
    MEDIA: fakeBucket(),
    APP_ENV: 'staging',
    AUTH_SECRET: SECRET,
    GENERATION: 'off',
    ...extra,
  }) as unknown as Env;

const writer: TextClient = async (request) => {
  const text = JSON.stringify(SCENARIO_ANSWERS.wataniya);
  request.onText?.(text);
  return {
    text,
    stopReason: 'end_turn',
    usage: { input: 1, output: 1, cacheWrite: 0, cacheRead: 0 },
    modelId: SCENARIO_MODEL_ID,
    costUsd: 0.01,
    attempts: 1,
  };
};

function app(launched: string[], launch?: (id: string) => Promise<void>) {
  return new Hono()
    .route(
      '/api/auth',
      createAuthRoutes(() => sender),
    )
    .route(
      '/api/projects',
      createProjectRoutes(() => writer, {
        now: () => now,
        launch: async (_env, id) => {
          launched.push(id);
          await launch?.(id);
        },
      }),
    )
    .route('/api/credits', createCreditRoutes())
    .route('/api/consents', createConsentRoutes())
    .route('/api/generations', createGenerationRoutes({ now: () => now }))
    .route('/api/admin', createAdminRoutes({ now: () => now }))
    .route('/api/media', media);
}

const json = { 'content-type': 'application/json', 'x-nasaq-client': 'native' };

async function signIn(a: Hono, phone = '07701234567', e = env()) {
  await a.request(
    'https://x/api/auth/code',
    { method: 'POST', headers: json, body: JSON.stringify({ phone }) },
    e,
  );
  const full = `964${phone.slice(1)}`;
  const res = await a.request(
    'https://x/api/auth/verify',
    {
      method: 'POST',
      headers: json,
      body: JSON.stringify({ phone, code: sender.sent.get(full) }),
    },
    e,
  );
  const token = ((await res.json()) as { token: string }).token;
  await ask(a, token, '/consents/ai', 'POST', { version: AI_CONSENT_VERSION }, e);
  return token;
}

const ask = (a: Hono, token: string, path: string, method = 'GET', body?: unknown, e = env()) =>
  a.request(
    `https://x/api${path}`,
    {
      method,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    },
    e,
  );

/** A signed-in user with a draft scenario. */
async function draft(a: Hono) {
  const token = await signIn(a);
  const res = await ask(a, token, '/projects', 'POST', { idea: 'واحد ينتظر الوطنية' });
  const lines = (await res.text()).split('\n').filter(Boolean);
  const done = JSON.parse(lines.at(-1)!) as ProjectStreamEvent;
  if (done.type !== 'done') throw new Error('the draft was not written');
  return { token, project: done.project };
}

const live = () => env({ GENERATION: 'live' });
const balanceOf = async (token: string, a: Hono) =>
  ((await (await ask(a, token, '/credits')).json()) as { balance: number }).balance;

describe('starting a video', () => {
  it('is switched off until the owner turns it on', async () => {
    const launched: string[] = [];
    const a = app(launched);
    const { token, project } = await draft(a);
    const res = await ask(a, token, `/projects/${project.id}/generate`, 'POST', { tier: 'fast' });
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: { code: 'GENERATION_PAUSED' } });
    expect(launched).toEqual([]);
  });

  it('holds the credits the estimate showed and starts the run', async () => {
    const launched: string[] = [];
    const a = app(launched);
    const { token, project } = await draft(a);
    const fast = project.estimate!.tiers.find((t) => t.id === 'fast')!.credits;
    const before = project.estimate!.balance;
    const res = await ask(
      a,
      token,
      `/projects/${project.id}/generate`,
      'POST',
      { tier: 'fast' },
      live(),
    );
    expect(res.status).toBe(202);
    const { generation } = (await res.json()) as GenerationResponse;
    expect(generation).toMatchObject({
      projectId: project.id,
      tier: 'fast',
      status: 'queued',
      credits: fast,
    });
    expect(launched).toEqual([generation.id]);
    // The prompts and models stay on the server.
    expect(JSON.stringify(generation)).not.toMatch(/prompt|hf-/u);
    expect(await balanceOf(token, a)).toBe(before - fast);

    // The project shows its video in progress.
    const shown = (await (
      await ask(a, token, `/projects/${project.id}`)
    ).json()) as ProjectResponse;
    expect(shown.project.generation).toMatchObject({ id: generation.id, status: 'queued' });
  });

  const promptOf = async (projectId: string) =>
    (await db
      .prepare('SELECT video_prompt FROM generations WHERE project_id = ?1')
      .bind(projectId)
      .first<{ video_prompt: string }>())!.video_prompt;

  it('makes the video without music by default', async () => {
    const a = app([]);
    const { token, project } = await draft(a);
    const path = `/projects/${project.id}/generate`;
    expect((await ask(a, token, path, 'POST', { tier: 'fast' }, live())).status).toBe(202);
    expect(await promptOf(project.id)).toContain('No music, no subtitles');
  });

  it('adds quiet music when the user asks for it, still with no subtitles', async () => {
    const a = app([]);
    const { token, project } = await draft(a);
    const path = `/projects/${project.id}/generate`;
    const bad = await ask(a, token, path, 'POST', { tier: 'fast', music: 'yes' }, live());
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ error: { code: 'INVALID_INPUT' } });

    const res = await ask(a, token, path, 'POST', { tier: 'fast', music: true }, live());
    expect(res.status).toBe(202);
    const prompt = await promptOf(project.id);
    expect(prompt).toContain('Soft background music');
    expect(prompt).not.toContain('No music');
    expect(prompt).toContain('No subtitles');
  });

  it('makes a tall video unless the user picks a square or wide one', async () => {
    const a = app([]);
    const { token, project } = await draft(a);
    const path = `/projects/${project.id}/generate`;
    const bad = await ask(a, token, path, 'POST', { tier: 'fast', aspectRatio: '4:3' }, live());
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ error: { code: 'INVALID_INPUT' } });

    const res = await ask(a, token, path, 'POST', { tier: 'fast', aspectRatio: '16:9' }, live());
    expect(res.status).toBe(202);
    const { generation } = (await res.json()) as GenerationResponse;
    expect(generation.aspectRatio).toBe('16:9');
    const row = await db
      .prepare('SELECT aspect_ratio, image_prompt FROM generations WHERE id = ?1')
      .bind(generation.id)
      .first<{ aspect_ratio: string; image_prompt: string }>();
    expect(row).toMatchObject({ aspect_ratio: '16:9' });
    expect(row!.image_prompt).toContain('wide 16:9 frame');
    expect(row!.image_prompt).not.toContain('vertical');
  });

  it('refuses a second video of the same project while one is made', async () => {
    const a = app([]);
    const { token, project } = await draft(a);
    const path = `/projects/${project.id}/generate`;
    expect((await ask(a, token, path, 'POST', { tier: 'fast' }, live())).status).toBe(202);
    const again = await ask(a, token, path, 'POST', { tier: 'fast' }, live());
    expect(again.status).toBe(409);
    expect(await again.json()).toEqual({ error: { code: 'ALREADY_RUNNING' } });
  });

  it('checks the tier, the project and the balance', async () => {
    const a = app([]);
    const { token, project } = await draft(a);
    const path = `/projects/${project.id}/generate`;
    const bad = await ask(a, token, path, 'POST', { tier: 'ultra' }, live());
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ error: { code: 'INVALID_TIER' } });
    expect(
      (await ask(a, token, '/projects/nope/generate', 'POST', { tier: 'fast' }, live())).status,
    ).toBe(404);

    await db.prepare("UPDATE projects SET status = 'failed' WHERE id = ?1").bind(project.id).run();
    const notReady = await ask(a, token, path, 'POST', { tier: 'fast' }, live());
    expect(notReady.status).toBe(409);
    expect(await notReady.json()).toEqual({ error: { code: 'NOT_READY' } });

    await db.prepare("UPDATE projects SET status = 'draft' WHERE id = ?1").bind(project.id).run();
    const user = await db.prepare('SELECT id FROM users').first<{ id: string }>();
    const credits = new CreditService({ db, secret: SECRET, now: () => now });
    await credits.hold(user!.id, await credits.balance(user!.id), 'spent-elsewhere');
    const poor = await ask(a, token, path, 'POST', { tier: 'best' }, live());
    expect(poor.status).toBe(402);
    expect(await poor.json()).toEqual({ error: { code: 'INSUFFICIENT_CREDITS' } });
  });

  it('gives the credits back when the run cannot be started', async () => {
    const a = app([], async () => {
      throw new Error('workflows are down');
    });
    const { token, project } = await draft(a);
    const before = project.estimate!.balance;
    const res = await ask(
      a,
      token,
      `/projects/${project.id}/generate`,
      'POST',
      { tier: 'fast' },
      live(),
    );
    expect(res.status).toBe(500);
    expect(await balanceOf(token, a)).toBe(before);
    const shown = (await (
      await ask(a, token, `/projects/${project.id}`)
    ).json()) as ProjectResponse;
    expect(shown.project.generation).toMatchObject({ status: 'failed', failure: 'internal' });
  });
});

/** Starts a generation through the API and returns its id, the token and the app. */
async function started(extra: Record<string, unknown> = {}) {
  const a = app([]);
  const { token, project } = await draft(a);
  const res = await ask(
    a,
    token,
    `/projects/${project.id}/generate`,
    'POST',
    { tier: 'fast', ...extra },
    live(),
  );
  const { generation } = (await res.json()) as GenerationResponse;
  return { a, token, project, generation };
}

/** A tiny MP4 from the joiner's test files. */
async function fixture(name: string): Promise<ArrayBuffer> {
  // Loaded by name, as in @nasaq/gateway/testing: the worker's types have no Node modules.
  const fs = (await import(/* @vite-ignore */ `node:${'fs'}`)) as {
    readFileSync(path: URL): Uint8Array;
  };
  const here = (import.meta as unknown as { url: string }).url;
  const bytes = fs.readFileSync(new URL(`./generations/fixtures/${name}`, here));
  return bytes.slice().buffer as ArrayBuffer;
}

/** Splits the draft's scenario into parts, as a long scenario is, then starts a video. */
async function startedInParts(
  parts: Array<{ n: number; setting: string }>,
  partOf: (shot: number, count: number) => number,
  copies = 1,
) {
  const a = app([]);
  const { token, project } = await draft(a);
  const row = await db
    .prepare('SELECT scenario_json FROM projects WHERE id = ?1')
    .bind(project.id)
    .first<{ scenario_json: string }>();
  const scenario = JSON.parse(row!.scenario_json) as {
    shots: Array<{ n: number; part?: number; seconds: number }>;
    totalSeconds: number;
  };
  const shots = Array.from({ length: copies }, (_, copy) =>
    scenario.shots.map((shot, i) => ({
      ...shot,
      n: copy * scenario.shots.length + i + 1,
      part: partOf(copy * scenario.shots.length + i, scenario.shots.length * copies),
    })),
  ).flat();
  const long = {
    ...scenario,
    shots,
    totalSeconds: shots.reduce((sum, s) => sum + s.seconds, 0),
    parts,
  };
  await db
    .prepare('UPDATE projects SET scenario_json = ?2 WHERE id = ?1')
    .bind(project.id, JSON.stringify(long))
    .run();
  await new CreditService({ db, secret: SECRET, now: () => now }).grant(
    (await db.prepare('SELECT id FROM users LIMIT 1').first<{ id: string }>())!.id,
    500,
  );
  const res = await ask(
    a,
    token,
    `/projects/${project.id}/generate`,
    'POST',
    { tier: 'fast' },
    live(),
  );
  return { a, token, project, res };
}

/** A runner whose model files are the given MP4s, by part. */
function runnerWithFiles(provider: Provider, files: Record<number, string>) {
  return new GenerationRunner({
    db,
    secret: SECRET,
    now: () => now,
    gateway: gatewayWith(provider),
    store: fakeBucket(),
    fetch: (async (url: string) => {
      const n = Number(/:video:(\d+)\.video$/.exec(String(url))?.[1] ?? 1);
      return new Response(await fixture(files[n]!));
    }) as unknown as typeof fetch,
  });
}

describe('a long scenario', () => {
  const sameRoom = [
    { n: 1, setting: 'A living room at night.' },
    { n: 2, setting: 'A living room at night.' },
  ];
  const half = (i: number, count: number) => (i < count / 2 ? 1 : 2);

  it('is made part by part and joined into one video', async () => {
    const { a, token, res } = await startedInParts(sameRoom, half);
    expect(res.status).toBe(202);
    const { generation } = (await res.json()) as GenerationResponse;
    const before = await balanceOf(token, a);
    const fake = fakeProvider();
    const runner = runnerWithFiles(fake.provider, { 1: 'part1.mp4', 2: 'part2.mp4' });
    const { steps, names } = fakeSteps();

    expect(await runGeneration(generation.id, runner, steps, FAST)).toBe('done');
    expect(names).toEqual(expect.arrayContaining(['save part 1', 'save part 2', 'save']));
    // One first frame for both parts (same room, same people), then one video per part.
    const keys = fake.submitted.map((r) => r.key);
    expect(keys).toEqual([
      `${generation.id}:image:1`,
      `${generation.id}:video:1`,
      `${generation.id}:video:2`,
    ]);

    // One file, both parts in it; the part files are gone.
    const joined = new Uint8Array(stored.get(videoKeyOf(generation.id))!);
    const [p1, p2] = await Promise.all([fixture('part1.mp4'), fixture('part2.mp4')]);
    const read = (b: ArrayBuffer | Uint8Array) => {
      const bytes = new Uint8Array(b);
      return describeMp4({
        size: bytes.length,
        read: async (o, l) => bytes.subarray(o, o + l),
      });
    };
    const [whole, one, two] = await Promise.all([read(joined), read(p1), read(p2)]);
    expect(whole[0]!.samples).toBe(one[0]!.samples + two[0]!.samples);
    expect(stored.has(partKeyOf(generation.id, 1))).toBe(false);
    expect(await balanceOf(token, a)).toBe(before);

    const shown = (await (
      await ask(a, token, `/generations/${generation.id}`)
    ).json()) as GenerationResponse;
    expect(shown.generation.status).toBe('done');
    expect(shown.generation.videoUrl).toBeDefined();
    expect(shown.generation.partUrls).toBeUndefined();
  });

  it('keeps the parts apart, to play in order, when they cannot be joined', async () => {
    const { a, token, res } = await startedInParts(sameRoom, half);
    const { generation } = (await res.json()) as GenerationResponse;
    const runner = runnerWithFiles(fakeProvider().provider, { 1: 'part1.mp4', 2: 'other.mp4' });
    expect(await runGeneration(generation.id, runner, fakeSteps().steps, FAST)).toBe('done');
    expect(stored.has(videoKeyOf(generation.id))).toBe(false);
    const shown = (await (
      await ask(a, token, `/generations/${generation.id}`)
    ).json()) as GenerationResponse;
    expect(shown.generation.partUrls).toHaveLength(2);
    expect(shown.generation.videoUrl).toBe(shown.generation.partUrls![0]);
    const second = new URL(shown.generation.partUrls![1]!);
    const played = await a.request(`${second.pathname}${second.search}`, {}, env());
    expect(played.status).toBe(200);
  });

  it('draws a new first frame for a part in another place', async () => {
    const { res } = await startedInParts(
      [
        { n: 1, setting: 'A living room at night.' },
        { n: 2, setting: 'A busy street at noon.' },
      ],
      half,
    );
    const { generation } = (await res.json()) as GenerationResponse;
    const fake = fakeProvider();
    const runner = runnerWithFiles(fake.provider, { 1: 'part1.mp4', 2: 'part2.mp4' });
    expect(await runGeneration(generation.id, runner, fakeSteps().steps, FAST)).toBe('done');
    const images = fake.submitted.filter((r) => r.key.includes(':image:'));
    expect(images.map((r) => r.key)).toEqual([
      `${generation.id}:image:1`,
      `${generation.id}:image:2`,
    ]);
    expect(JSON.stringify(images[1]!.body)).toContain('A busy street at noon.');
  });

  it('refuses a video over the most one video may spend, before holding anything', async () => {
    const four = [1, 2, 3, 4].map((n) => ({ n, setting: `Room ${n}.` }));
    const { a, token, project, res } = await startedInParts(
      four,
      (i, count) => Math.floor((i * 4) / count) + 1,
      4,
    );
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ error: { code: 'OVER_LIMIT' } });
    const shown = (await (
      await ask(a, token, `/projects/${project.id}`)
    ).json()) as ProjectResponse;
    expect(shown.project.estimate!.tiers.every((t) => t.overLimit)).toBe(true);
    expect(shown.project.generation).toBeUndefined();
    expect(await balanceOf(token, a)).toBe(shown.project.estimate!.balance);
  });
});

describe('making the video', () => {
  it('draws the first frame and makes the video at the shape the user picked', async () => {
    const { generation } = await started({ aspectRatio: '1:1' });
    const fake = fakeProvider({
      'hf-soul-2': ['completed'],
      'hf-kling-4.5-preview-i2v': ['completed'],
    });
    const { steps } = fakeSteps();
    expect(await runGeneration(generation.id, runnerWith(fake.provider), steps, FAST)).toBe('done');
    const [image] = fake.submitted;
    expect(image!.body).toMatchObject({ aspect_ratio: '1:1' });
  });

  it('draws the first frame, makes the scene from it, saves it and charges the hold', async () => {
    const { a, token, project, generation } = await started();
    const before = await balanceOf(token, a);
    const fake = fakeProvider({
      'hf-soul-2': ['pending', 'completed'],
      'hf-kling-4.5-preview-i2v': ['pending', 'pending', 'completed'],
    });
    const runner = runnerWith(fake.provider);
    const { steps, names } = fakeSteps();

    expect(await runGeneration(generation.id, runner, steps, FAST)).toBe('done');
    expect(names[0]).toBe('start image');
    expect(names).toContain('save');

    const [image, video] = fake.submitted;
    expect(image!.path).toBe('higgsfield-ai/soul/v2/standard');
    expect(image!.key).toBe(`${generation.id}:image:1`);
    expect(video!.path).toBe('kling-video/v4.5-preview/image-to-video');
    expect(video!.body).toMatchObject({ resolution: '480p' });
    expect(JSON.stringify(video!.body)).toContain(
      `https://cdn.example/${generation.id}:image:1.image`,
    );

    // Saved in our storage, and the hold is charged: the balance does not move again.
    expect(stored.has(videoKeyOf(generation.id))).toBe(true);
    expect(await balanceOf(token, a)).toBe(before);
    const row = await db
      .prepare(
        "SELECT reason, delta FROM credit_ledger WHERE reason LIKE 'generation%' OR reason = 'settle' ORDER BY seq",
      )
      .all();
    expect(row.results.length).toBeGreaterThan(0);

    // The spend is grouped under this generation, inside the per-test budget.
    const spend = await new SqlSpendLedger(db).summary();
    expect(JSON.stringify(spend)).toContain(experimentOf(generation.id));

    // The app gets a working link to it.
    const res = await ask(a, token, `/generations/${generation.id}`);
    const { generation: done } = (await res.json()) as GenerationResponse;
    expect(done).toMatchObject({ status: 'done', projectId: project.id });
    const link = new URL(done.videoUrl!);
    const played = await a.request(`${link.pathname}${link.search}`, {}, env());
    expect(played.status).toBe(200);
    expect(played.headers.get('content-type')).toBe('video/mp4');
  });

  it('runs again safely: a retried step sends nothing twice and charges once', async () => {
    const { generation, a, token } = await started();
    const before = await balanceOf(token, a);
    const fake = fakeProvider();
    const runner = runnerWith(fake.provider);
    await runner.startImage(generation.id);
    await runner.startImage(generation.id);
    expect(await runner.check(generation.id, 'image')).toBe('done');
    await runner.startVideo(generation.id);
    await runner.startVideo(generation.id);
    expect(await runner.check(generation.id, 'video')).toBe('done');
    await runner.save(generation.id);
    await runner.save(generation.id);
    await runner.fail(generation.id, 'internal');
    expect(fake.submitted).toHaveLength(2);
    expect((await runner.byId(generation.id))!.status).toBe('done');
    expect(await balanceOf(token, a)).toBe(before);
  });

  it('gives every credit back when the model fails', async () => {
    const { a, token, generation } = await started();
    const held = await balanceOf(token, a);
    const fake = fakeProvider({ 'hf-kling-4.5-preview-i2v': ['pending', 'failed'] });
    const { steps } = fakeSteps();
    expect(await runGeneration(generation.id, runnerWith(fake.provider), steps, FAST)).toBe(
      'failed',
    );
    const g = (await (
      await ask(a, token, `/generations/${generation.id}`)
    ).json()) as GenerationResponse;
    expect(g.generation).toMatchObject({ status: 'failed', failure: 'provider_failed' });
    expect(g.generation.videoUrl).toBeUndefined();
    expect(await balanceOf(token, a)).toBe(held + generation.credits);
  });

  it('says when the safety check stopped it', async () => {
    const { a, token, generation } = await started();
    const fake = fakeProvider({ 'hf-soul-2': ['blocked'] });
    const { steps } = fakeSteps();
    await runGeneration(generation.id, runnerWith(fake.provider), steps, FAST);
    const g = (await (
      await ask(a, token, `/generations/${generation.id}`)
    ).json()) as GenerationResponse;
    expect(g.generation).toMatchObject({ status: 'failed', failure: 'blocked' });
    expect(fake.submitted).toHaveLength(1);
  });

  it('stops a video that takes too long, and gives the credits back', async () => {
    const { a, token, generation } = await started();
    const held = await balanceOf(token, a);
    const fake = fakeProvider({ 'hf-kling-4.5-preview-i2v': ['pending'] });
    const { steps, names } = fakeSteps();
    expect(await runGeneration(generation.id, runnerWith(fake.provider), steps, FAST)).toBe(
      'failed',
    );
    expect(names).toContain('time out video');
    expect(fake.canceled).toEqual(['hf-kling-4.5-preview-i2v']);
    const g = (await (
      await ask(a, token, `/generations/${generation.id}`)
    ).json()) as GenerationResponse;
    expect(g.generation).toMatchObject({ status: 'failed', failure: 'timed_out' });
    expect(await balanceOf(token, a)).toBe(held + generation.credits);
  });

  it('gives the credits back when a step keeps breaking', async () => {
    const { a, token, generation } = await started();
    const held = await balanceOf(token, a);
    const fake = fakeProvider();
    fake.provider.submit = async () => {
      throw new Error('down');
    };
    const { steps, names } = fakeSteps();
    expect(await runGeneration(generation.id, runnerWith(fake.provider), steps, FAST)).toBe(
      'failed',
    );
    expect(names.slice(-2)).toEqual(['give back', 'notify']);
    const g = (await (
      await ask(a, token, `/generations/${generation.id}`)
    ).json()) as GenerationResponse;
    expect(g.generation).toMatchObject({ status: 'failed', failure: 'internal' });
    expect(await balanceOf(token, a)).toBe(held + generation.credits);
  });

  it('makes the best tier with its own model and resolution', async () => {
    // The trial does not cover this scene's best tier, so the run is started here directly.
    const a = app([]);
    const { project } = await draft(a);
    const row = await db
      .prepare('SELECT user_id, scenario_json FROM projects WHERE id = ?1')
      .bind(project.id)
      .first<{ user_id: string; scenario_json: string }>();
    const fake = fakeProvider();
    const generation = await runnerWith(fake.provider).start({
      userId: row!.user_id,
      projectId: project.id,
      credits: 1,
      plan: planGeneration(JSON.parse(row!.scenario_json), DIALECTS['ar-IQ-baghdad'], 'best'),
    });
    const { steps } = fakeSteps();
    expect(await runGeneration(generation.id, runnerWith(fake.provider), steps, FAST)).toBe('done');
    expect(fake.submitted[1]!.path).toBe('alibaba/wan-3.0/image-to-video');
    expect(fake.submitted[1]!.body).toMatchObject({ resolution: '720p', aspect_ratio: '9:16' });
  });
});

describe('a video started before parts', () => {
  it('is finished as one video, with the request keys it began with', async () => {
    const { generation, a, token } = await started();
    await db
      .prepare('DELETE FROM generation_parts WHERE generation_id = ?1')
      .bind(generation.id)
      .run();
    const fake = fakeProvider();
    const runner = runnerWith(fake.provider);
    expect(await runGeneration(generation.id, runner, fakeSteps().steps, FAST)).toBe('done');
    expect(fake.submitted.map((r) => r.key)).toEqual([
      `${generation.id}:image`,
      `${generation.id}:video`,
    ]);
    expect(stored.has(videoKeyOf(generation.id))).toBe(true);
    const shown = (await (
      await ask(a, token, `/generations/${generation.id}`)
    ).json()) as GenerationResponse;
    expect(shown.generation.status).toBe('done');
  });
});

describe('my videos', () => {
  it('lists the videos done or being made, newest first, with their titles', async () => {
    const { a, token, project, generation } = await started({ aspectRatio: '1:1' });
    const res = await ask(a, token, '/generations');
    expect(res.status).toBe(200);
    const { videos } = (await res.json()) as VideoListResponse;
    expect(videos).toHaveLength(1);
    expect(videos[0]).toMatchObject({
      title: project.title,
      generation: { id: generation.id, aspectRatio: '1:1', status: 'queued' },
    });
    // Someone else sees none of them, and nobody signed out sees anything.
    const other = await signIn(a, '07801234567');
    const theirs = (await (await ask(a, other, '/generations')).json()) as VideoListResponse;
    expect(theirs.videos).toEqual([]);
    expect((await ask(a, 'nope', '/generations')).status).toBe(401);
  });

  it('leaves out failed videos', async () => {
    const { a, token, generation } = await started();
    await db
      .prepare("UPDATE generations SET status = 'failed', failure = 'internal' WHERE id = ?1")
      .bind(generation.id)
      .run();
    const { videos } = (await (await ask(a, token, '/generations')).json()) as VideoListResponse;
    expect(videos).toEqual([]);
  });
});

describe('who sees a video', () => {
  it("answers only the owner, and someone else's reads as not found", async () => {
    const { a, generation } = await started();
    const other = await signIn(a, '07801234567');
    const res = await ask(a, other, `/generations/${generation.id}`);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: { code: 'GENERATION_NOT_FOUND' } });
    expect((await ask(a, 'nope', `/generations/${generation.id}`)).status).toBe(401);
  });

  it('opens a video link on every server, and refuses a changed or old one', async () => {
    const { a, token, generation } = await started();
    await runGeneration(
      generation.id,
      runnerWith(fakeProvider().provider),
      fakeSteps().steps,
      FAST,
    );
    const { generation: done } = (await (
      await ask(a, token, `/generations/${generation.id}`)
    ).json()) as GenerationResponse;
    const link = new URL(done.videoUrl!);
    const production = env({ APP_ENV: 'production' });
    expect((await a.request(`${link.pathname}${link.search}`, {}, production)).status).toBe(200);
    const forged = link.search.replace(/s=[\w-]+/u, 's=forged');
    expect((await a.request(`${link.pathname}${forged}`, {}, production)).status).toBe(403);
    // A test file is never served in production, whatever its link.
    expect(
      (await a.request('/api/media/tests/x.mp4?e=9999999999&s=x', {}, production)).status,
    ).toBe(404);
  });

  it('removes the video files with the account', async () => {
    const { a, token, generation } = await started();
    await runGeneration(
      generation.id,
      runnerWith(fakeProvider().provider),
      fakeSteps().steps,
      FAST,
    );
    expect(stored.has(videoKeyOf(generation.id))).toBe(true);
    const res = await ask(a, token, '/auth/account', 'DELETE');
    expect(res.status).toBe(200);
    expect(stored.has(videoKeyOf(generation.id))).toBe(false);
    const left = await db.prepare('SELECT COUNT(*) AS n FROM generations').first<{ n: number }>();
    expect(left!.n).toBe(0);
  });
});

describe('reporting a video', () => {
  const reports = async () =>
    (
      await db.prepare('SELECT * FROM reports ORDER BY created_at').all<{
        reporter_id: string;
        target_id: string;
        reason: string;
        note: string | null;
        status: string;
      }>()
    ).results;

  it('keeps one open report per person, with its reason and note', async () => {
    const { a, token, generation } = await started();
    const res = await ask(a, token, `/generations/${generation.id}/report`, 'POST', {
      reason: 'real_person',
      note: '  يشبه شخص حقيقي  ',
    });
    expect(res.status).toBe(201);
    const first = (await res.json()) as { report: { id: string; status: string } };
    expect(first.report.status).toBe('open');
    const again = await ask(a, token, `/generations/${generation.id}/report`, 'POST', {
      reason: 'other',
    });
    expect(((await again.json()) as typeof first).report.id).toBe(first.report.id);
    const rows = await reports();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      target_id: generation.id,
      reason: 'real_person',
      note: 'يشبه شخص حقيقي',
      status: 'open',
    });
  });

  it('refuses an unknown reason, a long note, and a video that is not theirs', async () => {
    const { a, token, generation } = await started();
    const path = `/generations/${generation.id}/report`;
    for (const body of [{ reason: 'boring' }, { reason: 'other', note: 'ا'.repeat(501) }, null]) {
      const res = await ask(a, token, path, 'POST', body ?? undefined);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: { code: 'INVALID_REPORT' } });
    }
    const other = await signIn(a, '07801234567');
    expect((await ask(a, other, path, 'POST', { reason: 'other' })).status).toBe(404);
    expect((await ask(a, 'nope', path, 'POST', { reason: 'other' })).status).toBe(401);
    expect(await reports()).toHaveLength(0);
  });

  it('removes their reports with the account', async () => {
    const { a, token, generation } = await started();
    await ask(a, token, `/generations/${generation.id}/report`, 'POST', { reason: 'hate' });
    expect((await ask(a, token, '/auth/account', 'DELETE')).status).toBe(200);
    expect(await reports()).toHaveLength(0);
  });
});

describe('consent to the AI providers', () => {
  it('starts no video after the consent is taken back, and holds nothing', async () => {
    const a = app([]);
    const { token, project } = await draft(a);
    await ask(a, token, '/consents/ai', 'DELETE');
    const before = await balanceOf(token, a);
    const res = await ask(
      a,
      token,
      `/projects/${project.id}/generate`,
      'POST',
      { tier: 'fast' },
      live(),
    );
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: { code: 'CONSENT_REQUIRED' } });
    expect(await balanceOf(token, a)).toBe(before);
  });
});

describe('the admin panel', () => {
  /** A team member: signed in, then given a role by hand, as the README says. */
  async function staff(a: Hono, role: string, phone: string) {
    const token = await signIn(a, phone);
    await db
      .prepare('UPDATE users SET role = ?1 WHERE phone = ?2')
      .bind(role, `964${phone.slice(1)}`)
      .run();
    return token;
  }

  /** A finished video with an open report on it. */
  async function reported() {
    const { a, token, project, generation } = await started();
    await runGeneration(
      generation.id,
      runnerWith(fakeProvider().provider),
      fakeSteps().steps,
      FAST,
    );
    await ask(a, token, `/generations/${generation.id}/report`, 'POST', { reason: 'violence' });
    return { a, token, project, generation };
  }

  it('lets each role see only its part, and nobody else in', async () => {
    const { a, token } = await reported();
    const support = await staff(a, 'support', '07801111111');
    const moderator = await staff(a, 'moderator', '07802222222');
    const admin = await staff(a, 'admin', '07803333333');

    expect((await ask(a, 'nope', '/admin/stats')).status).toBe(401);
    for (const path of [
      '/admin/stats',
      '/admin/users',
      '/admin/reports',
      '/admin/audit',
      '/admin/announcements',
    ]) {
      const res = await ask(a, token, path);
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: { code: 'FORBIDDEN' } });
    }

    expect((await ask(a, support, '/admin/users')).status).toBe(200);
    expect((await ask(a, support, '/admin/reports')).status).toBe(403);
    expect((await ask(a, moderator, '/admin/reports')).status).toBe(200);
    expect((await ask(a, moderator, '/admin/users')).status).toBe(403);
    expect((await ask(a, moderator, '/admin/audit')).status).toBe(403);
    for (const who of [support, moderator]) {
      expect((await ask(a, who, '/admin/stats')).status).toBe(200);
      expect((await ask(a, who, '/admin/announcements')).status).toBe(403);
      const send = await ask(a, who, '/admin/announcements', 'POST', {});
      expect(send.status).toBe(403);
    }
    for (const path of ['/admin/users', '/admin/reports', '/admin/audit', '/admin/announcements']) {
      expect((await ask(a, admin, path)).status).toBe(200);
    }
    expect(await (await ask(a, moderator, '/admin/me')).json()).toEqual({ role: 'moderator' });
  });

  it('shows the numbers, the accounts and their credit history', async () => {
    const { a } = await reported();
    const admin = await staff(a, 'admin', '07803333333');
    const { stats } = (await (await ask(a, admin, '/admin/stats')).json()) as {
      stats: AdminStats;
    };
    expect(stats.period).toBe(7);
    expect(stats.days).toHaveLength(7);
    expect(stats.today).toBe('2026-12-15');
    expect(stats.now).toEqual({ running: 0, stuck: 0, openReports: 1, accounts: 2 });
    expect(stats.videos).toMatchObject({ total: 1, done: 1, failed: 0 });
    expect(stats.videos.byTemplate).toEqual([{ templateId: 'tahshish', count: 1 }]);
    expect(stats.days.at(-1)).toMatchObject({
      day: '2026-12-15',
      videosDone: 1,
      videosFailed: 0,
      scenarios: 1,
      newAccounts: 2,
    });
    // The video's model costs are in the budget, and its credits are what it charged.
    const money = stats.money!;
    expect(money.budget.userVideosUsd).toBeGreaterThan(0);
    expect(money.budget.usedUsd).toBe(money.budget.userVideosUsd);
    expect(money.budget.leftUsd).toBeCloseTo(BUDGET.totalUsd.higgsfield! - money.budget.usedUsd);
    expect(stats.days.at(-1)!.costUsd!.userVideos).toBe(money.budget.userVideosUsd);
    expect(money.credits.spent).toBeGreaterThan(0);
    expect(money.credits.spent).toBe(stats.days.at(-1)!.creditsSpent);
    expect(money.credits.held).toBe(0);
    expect(money.credits.inAccounts).toBe(
      money.credits.trial + money.credits.granted - money.credits.spent,
    );

    // Support and moderators see the counts, never what things cost.
    const support = await staff(a, 'support', '07801111111');
    const theirs = (await (await ask(a, support, '/admin/stats?days=30')).json()) as {
      stats: AdminStats;
    };
    expect(theirs.stats.days).toHaveLength(30);
    expect(theirs.stats.money).toBeUndefined();
    expect(theirs.stats.days.at(-1)).not.toHaveProperty('costUsd');
    expect(theirs.stats.days.at(-1)).not.toHaveProperty('creditsSpent');
    expect((await ask(a, admin, '/admin/stats?days=8')).status).toBe(400);

    const { users } = (await (await ask(a, admin, '/admin/users?q=4567')).json()) as {
      users: { id: string; phone: string }[];
    };
    expect(users).toHaveLength(1);
    const { user } = (await (await ask(a, admin, `/admin/users/${users[0]!.id}`)).json()) as {
      user: { history: unknown[]; projects: number; generations: { status: string }[] };
    };
    expect(user.projects).toBe(1);
    expect(user.history.length).toBeGreaterThan(0);
    expect(user.generations[0]).toMatchObject({ status: 'done' });
    expect((await ask(a, admin, '/admin/users/nope')).status).toBe(404);
  });

  it('hides a reported video from its owner at once, and writes it down', async () => {
    const { a, token, project, generation } = await reported();
    const owner = (await (
      await ask(a, token, `/generations/${generation.id}`)
    ).json()) as GenerationResponse;
    const oldLink = new URL(owner.generation.videoUrl!);

    const moderator = await staff(a, 'moderator', '07802222222');
    const { reports } = (await (await ask(a, moderator, '/admin/reports')).json()) as {
      reports: { id: string; reason: string; generation: { videoUrl?: string; prompt: string } }[];
    };
    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({ reason: 'violence' });
    expect(reports[0]!.generation.videoUrl).toBeDefined();
    expect(reports[0]!.generation.prompt.length).toBeGreaterThan(0);

    const bad = await ask(a, moderator, `/admin/reports/${reports[0]!.id}/decision`, 'POST', {
      decision: 'delete',
    });
    expect(bad.status).toBe(400);
    const res = await ask(a, moderator, `/admin/reports/${reports[0]!.id}/decision`, 'POST', {
      decision: 'hide',
    });
    expect(res.status).toBe(200);

    // The owner sees that it was removed, with no link, and the old link stops working.
    const after = (await (
      await ask(a, token, `/generations/${generation.id}`)
    ).json()) as GenerationResponse;
    expect(after.generation).toMatchObject({ removed: true });
    expect(after.generation.videoUrl).toBeUndefined();
    expect((await a.request(`${oldLink.pathname}${oldLink.search}`, {}, env())).status).toBe(404);
    const shown = (await (
      await ask(a, token, `/projects/${project.id}`)
    ).json()) as ProjectResponse;
    expect(shown.project.generation).toMatchObject({ removed: true });

    const open = (await (await ask(a, moderator, '/admin/reports')).json()) as {
      reports: unknown[];
    };
    expect(open.reports).toHaveLength(0);
    const admin = await staff(a, 'admin', '07803333333');
    const { entries } = (await (await ask(a, admin, '/admin/audit')).json()) as {
      entries: { action: string; actorPhone: string }[];
    };
    expect(entries.map((e) => e.action).sort()).toEqual(['generation.hide', 'report.hide']);
    expect(entries[0]!.actorPhone).not.toBe('');
    expect(
      (await ask(a, moderator, '/admin/reports/nope/decision', 'POST', { decision: 'dismiss' }))
        .status,
    ).toBe(404);
  });

  it('keeps a video a moderator decided is fine', async () => {
    const { a, token, generation } = await reported();
    const moderator = await staff(a, 'moderator', '07802222222');
    const { reports } = (await (await ask(a, moderator, '/admin/reports')).json()) as {
      reports: { id: string }[];
    };
    await ask(a, moderator, `/admin/reports/${reports[0]!.id}/decision`, 'POST', {
      decision: 'dismiss',
    });
    const after = (await (
      await ask(a, token, `/generations/${generation.id}`)
    ).json()) as GenerationResponse;
    expect(after.generation.removed).toBeUndefined();
    expect(after.generation.videoUrl).toBeDefined();
    const reviewed = (await (await ask(a, moderator, '/admin/reports?status=reviewed')).json()) as {
      reports: { status: string }[];
    };
    expect(reviewed.reports).toEqual([expect.objectContaining({ status: 'reviewed' })]);
  });

  it('stops an account that breaks the rules, signs it out, and lets it back in', async () => {
    const { a, token } = await reported();
    const moderator = await staff(a, 'moderator', '07802222222');
    const support = await staff(a, 'support', '07801111111');
    const { reports } = (await (await ask(a, moderator, '/admin/reports')).json()) as {
      reports: { generation: { ownerId: string; ownerStatus: string } }[];
    };
    const ownerId = reports[0]!.generation.ownerId;
    expect(reports[0]!.generation.ownerStatus).toBe('active');
    const path = `/admin/users/${ownerId}/status`;

    expect((await ask(a, support, path, 'POST', { status: 'suspended', reason: 'x' })).status).toBe(
      403,
    );
    expect((await ask(a, moderator, path, 'POST', { status: 'suspended' })).status).toBe(400);
    expect((await ask(a, moderator, path, 'POST', { status: 'gone', reason: 'x' })).status).toBe(
      400,
    );

    const res = await ask(a, moderator, path, 'POST', { status: 'suspended', reason: 'عنف متكرر' });
    expect(res.status).toBe(200);
    // Signed out at once, and the code can't sign them back in.
    expect((await ask(a, token, '/credits')).status).toBe(401);

    // A team account is never stopped from the panel, nor your own.
    const staffRow = await db
      .prepare("SELECT id FROM users WHERE role = 'support'")
      .first<{ id: string }>();
    const own = await db
      .prepare("SELECT id FROM users WHERE role = 'moderator'")
      .first<{ id: string }>();
    for (const id of [staffRow!.id, own!.id]) {
      const refused = await ask(a, moderator, `/admin/users/${id}/status`, 'POST', {
        status: 'suspended',
        reason: 'x',
      });
      expect(refused.status).toBe(409);
    }
    expect(
      (
        await ask(a, moderator, '/admin/users/nope/status', 'POST', {
          status: 'active',
          reason: 'x',
        })
      ).status,
    ).toBe(404);

    expect(
      (await ask(a, moderator, path, 'POST', { status: 'active', reason: 'خطأ' })).status,
    ).toBe(200);
    const admin = await staff(a, 'admin', '07803333333');
    const { entries } = (await (await ask(a, admin, '/admin/audit')).json()) as {
      entries: { action: string }[];
    };
    expect(entries.map((e) => e.action).sort()).toEqual(['user.reinstate', 'user.suspend']);
    const row = await db
      .prepare("SELECT after FROM audit_log WHERE action = 'user.suspend'")
      .first<{ after: string }>();
    expect(JSON.parse(row!.after)).toEqual({ status: 'suspended', reason: 'عنف متكرر' });
  });

  it('lets an admin add credits to an account, and writes it down', async () => {
    const { a, token } = await reported();
    const userId = (await db
      .prepare("SELECT id FROM users WHERE role = 'user'")
      .first<{ id: string }>())!.id;
    const before = ((await (await ask(a, token, '/credits')).json()) as { balance: number })
      .balance;
    const path = `/admin/users/${userId}/credits`;
    const moderator = await staff(a, 'moderator', '07802222222');
    expect((await ask(a, moderator, path, 'POST', { amount: 50, reason: 'x' })).status).toBe(403);
    const admin = await staff(a, 'admin', '07803333333');
    for (const body of [
      { amount: 50 },
      { amount: 0, reason: 'x' },
      { amount: 2.5, reason: 'x' },
      { amount: '50', reason: 'x' },
      { amount: 10_001, reason: 'x' },
    ]) {
      expect((await ask(a, admin, path, 'POST', body)).status).toBe(400);
    }
    expect(
      (await ask(a, admin, '/admin/users/nope/credits', 'POST', { amount: 5, reason: 'x' })).status,
    ).toBe(404);

    const res = await ask(a, admin, path, 'POST', { amount: 50, reason: 'رصيد للتجربة' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ balance: before + 50 });
    const mine = (await (await ask(a, token, '/credits')).json()) as {
      balance: number;
      history: { reason: string; delta: number }[];
    };
    expect(mine.balance).toBe(before + 50);
    expect(mine.history[0]).toMatchObject({ reason: 'grant', delta: 50 });
    const row = await db
      .prepare("SELECT after FROM audit_log WHERE action = 'credits.grant'")
      .first<{ after: string }>();
    expect(JSON.parse(row!.after)).toMatchObject({
      amount: 50,
      reason: 'رصيد للتجربة',
      balance: before + 50,
    });
  });

  it('lists failed videos and those running too long', async () => {
    const { a, generation } = await started();
    const support = await staff(a, 'support', '07801111111');
    const moderator = await staff(a, 'moderator', '07802222222');
    expect((await ask(a, moderator, '/admin/jobs')).status).toBe(403);
    const list = async () =>
      (
        (await (await ask(a, support, '/admin/jobs')).json()) as {
          jobs: { id: string; stuck: boolean; failure?: string; videoModel: string }[];
        }
      ).jobs;
    expect(await list()).toEqual([]);
    now += 31 * 60_000;
    expect(await list()).toEqual([
      expect.objectContaining({
        id: generation.id,
        stuck: true,
        videoModel: 'hf-kling-4.5-preview-i2v',
      }),
    ]);
    await db
      .prepare("UPDATE generations SET status = 'failed', failure = 'blocked' WHERE id = ?1")
      .bind(generation.id)
      .run();
    expect(await list()).toEqual([
      expect.objectContaining({ id: generation.id, stuck: false, failure: 'blocked' }),
    ]);
  });
});

describe('telling the phone', () => {
  it('says the video is ready, and the tap opens its project', async () => {
    const { project, generation } = await started();
    const { push, sent } = fakePush();
    const { steps, names } = fakeSteps();
    expect(
      await runGeneration(generation.id, runnerWith(fakeProvider().provider, push), steps, FAST),
    ).toBe('done');
    expect(names.at(-1)).toBe('notify');
    expect(sent).toHaveLength(1);
    const owner = await db
      .prepare('SELECT user_id FROM generations WHERE id = ?1')
      .bind(generation.id)
      .first<{ user_id: string }>();
    expect(sent[0]!.userId).toBe(owner!.user_id);
    expect(sent[0]!.message).toEqual({
      title: t('push.videoReady.title'),
      body: t('push.videoReady.body'),
      data: { kind: 'generation', projectId: project.id, generationId: generation.id },
    });
  });

  it('says when it failed and the credits are back', async () => {
    const { generation } = await started();
    const { push, sent } = fakePush();
    const fake = fakeProvider({ 'hf-kling-4.5-preview-i2v': ['failed'] });
    const { steps } = fakeSteps();
    expect(await runGeneration(generation.id, runnerWith(fake.provider, push), steps, FAST)).toBe(
      'failed',
    );
    expect(sent.map((s) => s.message.title)).toEqual([t('push.videoFailed.title')]);
  });

  it('sends nothing of the scenario through Apple or Google', async () => {
    const { project, generation } = await started();
    const { push, sent } = fakePush();
    const { steps } = fakeSteps();
    await runGeneration(generation.id, runnerWith(fakeProvider().provider, push), steps, FAST);
    const message = JSON.stringify(sent[0]!.message);
    expect(project.title).toBeTruthy();
    expect(message).not.toContain(project.title!);
    expect(message).not.toContain('الوطنية');
  });

  it('still finishes the video when the notification cannot go', async () => {
    const { a, token, generation } = await started();
    const { push } = fakePush(true);
    const { steps } = fakeSteps();
    expect(
      await runGeneration(generation.id, runnerWith(fakeProvider().provider, push), steps, FAST),
    ).toBe('done');
    const res = await ask(a, token, `/generations/${generation.id}`);
    expect(((await res.json()) as GenerationResponse).generation.status).toBe('done');
  });
});

describe('the library shows finished videos', () => {
  it('gives each project the link to its newest finished video, and none to the others', async () => {
    const { a, token, project, generation } = await started();
    const listBefore = (await (await ask(a, token, '/projects')).json()) as ProjectListResponse;
    expect(listBefore.projects.find((p) => p.id === project.id)?.videoUrl).toBeUndefined();

    const fake = fakeProvider({
      'hf-soul-2': ['completed'],
      'hf-kling-4.5-preview-i2v': ['completed'],
    });
    const { steps } = fakeSteps();
    expect(await runGeneration(generation.id, runnerWith(fake.provider), steps, FAST)).toBe('done');

    const list = (await (await ask(a, token, '/projects')).json()) as ProjectListResponse;
    const mine = list.projects.find((p) => p.id === project.id)!;
    expect(mine.videoUrl).toBeDefined();
    const link = new URL(mine.videoUrl!);
    const played = await a.request(`${link.pathname}${link.search}`, {}, env());
    expect(played.status).toBe(200);

    // Someone else never gets this user's video.
    const other = await signIn(a, '07801234567');
    const theirs = (await (await ask(a, other, '/projects')).json()) as ProjectListResponse;
    expect(theirs.projects.some((p) => p.videoUrl)).toBe(false);

    // Hidden by a moderator: the card goes back to having no video.
    await db
      .prepare('UPDATE generations SET hidden_at = ?2 WHERE id = ?1')
      .bind(generation.id, new Date().toISOString())
      .run();
    const hidden = (await (await ask(a, token, '/projects')).json()) as ProjectListResponse;
    expect(hidden.projects.find((p) => p.id === project.id)?.videoUrl).toBeUndefined();
  });
});
