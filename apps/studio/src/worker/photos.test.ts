import {
  AI_CONSENT_VERSION,
  PHOTO_KEEP_DAYS,
  PHOTO_MAX_BYTES,
  PHOTO_RIGHTS_HEADER,
  type GenerationResponse,
  type PhotoView,
  type ProjectResponse,
} from '@nasaq/api';
import {
  Gateway,
  MODELS,
  SqlJobStore,
  SqlSpendLedger,
  type JobRecord,
  type Provider,
  type SqlDatabase,
} from '@nasaq/gateway';
import { appMigrations, sqliteDatabase } from '@nasaq/gateway/testing';
import type { TextClient } from '@nasaq/scenario';
import { Hono } from 'hono';
import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryOtpSender } from './auth/otp-sender';
import { BUDGET } from './budget';
import { GenerationRunner } from './generations/service';
import { runGeneration, type Steps } from './generations/workflow';
import { PHOTOS_PER_USER, PhotoService } from './photos/service';
import { createAuthRoutes } from './routes/auth';
import { createConsentRoutes } from './routes/consents';
import { createCreditRoutes } from './routes/credits';
import { media } from './routes/media';
import { createPhotoRoutes } from './routes/photos';
import { createProjectRoutes } from './routes/projects';

// Mocks only: the models and the storage are fakes. Nothing reaches a paid model.

const SECRET = 'test-auth-secret-0123456789abcdef';
const DAY = 24 * 60 * 60 * 1000;

let db: SqlDatabase;
let now: number;
let stored: Map<string, ArrayBuffer>;

beforeEach(async () => {
  db = await sqliteDatabase(await appMigrations());
  // The media route reads the real clock, so the photo links are made with it too.
  now = Date.now();
  stored = new Map();
  answer = ANSWER;
});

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
        writeHttpMetadata: (h: Headers) => h.set('content-type', 'image/jpeg'),
        arrayBuffer: async () => part,
      };
    },
    delete: async (keys: string | string[]) => {
      for (const key of [keys].flat()) stored.delete(key);
    },
  };
}

const env = (extra: Record<string, unknown> = {}) =>
  ({
    DB: db,
    MEDIA: fakeBucket(),
    APP_ENV: 'staging',
    AUTH_SECRET: SECRET,
    GENERATION: 'live',
    ...extra,
  }) as unknown as Env;

/** Two people: a waits for the line, b sells it to them. */
const ANSWER = {
  decision: 'write',
  refusal_reason: 'none',
  title: 'الوطنية',
  logline: 'واحد ينتظر الوطنية.',
  setting: 'A Baghdad street at noon',
  characters: [
    { id: 'a', look: 'photorealistic, an Iraqi man in his thirties', voice: 'a tired voice' },
    { id: 'b', look: 'photorealistic, an Iraqi shopkeeper in his sixties', voice: 'a calm voice' },
  ],
  shots: [1, 2, 3].map((n) => ({
    n,
    cast: ['a', 'b'],
    visual: 'Two men talk by a shop on a sunny street',
    camera: 'static',
    delivery: 'fed up',
  })),
};

/** What the next answer is; the tests of free text set their own. */
let answer: unknown = ANSWER;

const structurer: TextClient = async () => ({
  text: JSON.stringify(answer),
  stopReason: 'end_turn',
  usage: { input: 1, output: 1, cacheWrite: 0, cacheRead: 0 },
  modelId: 'anthropic-haiku-5.5',
  costUsd: 0.01,
  attempts: 1,
});

const sender = new MemoryOtpSender();

function app() {
  return new Hono()
    .route(
      '/api/auth',
      createAuthRoutes(() => sender),
    )
    .route('/api/consents', createConsentRoutes())
    .route('/api/credits', createCreditRoutes())
    .route('/api/photos', createPhotoRoutes({ now: () => now }))
    .route(
      '/api/projects',
      createProjectRoutes(() => null, {
        now: () => now,
        structurerFor: () => structurer,
        launch: async () => undefined,
      }),
    )
    .route('/api/media', media);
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

const ask = (a: Hono, token: string, path: string, method = 'GET', body?: unknown) =>
  a.request(
    `https://x/api${path}`,
    {
      method,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    },
    env(),
  );

/** A file that starts as every JPEG does (FF D8 FF); the rest is filler. */
const jpeg = (size = 64) => {
  const bytes = new Uint8Array(size).fill(7);
  bytes.set([0xff, 0xd8, 0xff]);
  return bytes.buffer;
};
/** The same filler with no image signature at all, whatever the request says it is. */
const notAnImage = (size = 64) => new Uint8Array(size).fill(7).buffer;

function upload(
  a: Hono,
  token: string,
  file: ArrayBuffer = jpeg(),
  headers: Record<string, string> = {},
) {
  return a.request(
    'https://x/api/photos',
    {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'image/jpeg',
        [PHOTO_RIGHTS_HEADER]: 'yes',
        ...headers,
      },
      body: file,
    },
    env(),
  );
}

async function photoOf(a: Hono, token: string) {
  const res = await upload(a, token);
  expect(res.status).toBe(201);
  return ((await res.json()) as { photo: PhotoView }).photo;
}

const OWN = {
  templateId: 'tahshish',
  place: '',
  lines: [
    { speaker: 'a', line: 'وين الوطنية؟' },
    { speaker: 'b', line: 'باچر تجي إن شاء الله.' },
    { speaker: 'a', line: 'هم گلت باچر البارحة!' },
  ],
};

async function ownProject(a: Hono, token: string, photoId?: string) {
  const res = await ask(a, token, '/projects/own', 'POST', {
    ...OWN,
    characters: [{ name: 'علي', ...(photoId ? { photoId } : {}) }, { name: 'أبو جاسم' }],
  });
  return res;
}

describe('uploading a photo of a person', () => {
  it('keeps the photo for 30 days, only after the user confirms their right to use it', async () => {
    const a = app();
    const token = await signIn(a);

    const unconfirmed = await upload(a, token, jpeg(), { [PHOTO_RIGHTS_HEADER]: 'no' });
    expect(unconfirmed.status).toBe(400);
    expect(await unconfirmed.json()).toEqual({ error: { code: 'PHOTO_RIGHTS_REQUIRED' } });
    expect(stored.size).toBe(0);

    const photo = await photoOf(a, token);
    expect(photo.expiresAt).toBe(new Date(now + PHOTO_KEEP_DAYS * DAY).toISOString());
    const row = await db
      .prepare('SELECT key, content_type, bytes, rights_confirmed_at FROM photos WHERE id = ?1')
      .bind(photo.id)
      .first<{ key: string; content_type: string; bytes: number; rights_confirmed_at: string }>();
    expect(row).toMatchObject({ content_type: 'image/jpeg', bytes: 64 });
    expect(row!.rights_confirmed_at).toBe(new Date(now).toISOString());
    expect(stored.has(row!.key)).toBe(true);
  });

  it('refuses another kind of file, an empty one, a big one and one too many', async () => {
    const a = app();
    const token = await signIn(a);
    const gif = await upload(a, token, jpeg(), { 'content-type': 'image/gif' });
    expect(gif.status).toBe(415);
    expect(await gif.json()).toEqual({ error: { code: 'PHOTO_TYPE' } });
    expect((await upload(a, token, new ArrayBuffer(0))).status).toBe(415);

    const big = await upload(a, token, jpeg(PHOTO_MAX_BYTES + 1));
    expect(big.status).toBe(413);
    expect(await big.json()).toEqual({ error: { code: 'PHOTO_TOO_BIG' } });

    for (let i = 0; i < PHOTOS_PER_USER; i++) await photoOf(a, token);
    const more = await upload(a, token);
    expect(more.status).toBe(409);
    expect(await more.json()).toEqual({ error: { code: 'TOO_MANY_PHOTOS' } });
  });

  it('looks at the bytes themselves: no image, no upload, and an image is kept as what it is', async () => {
    const a = app();
    const token = await signIn(a);
    // Text or a program renamed as a photo: the declared type says JPEG, the bytes say otherwise.
    const fake = await upload(a, token, notAnImage());
    expect(fake.status).toBe(415);
    expect(await fake.json()).toEqual({ error: { code: 'PHOTO_TYPE' } });
    const page = new TextEncoder().encode('<html><script>alert(1)</script></html>');
    expect((await upload(a, token, page.buffer, { 'content-type': 'image/png' })).status).toBe(415);
    expect(stored.size).toBe(0);

    // A PNG sent as a JPEG, and a WebP: kept, each under its real type.
    const png = new Uint8Array(64).fill(7);
    png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const webp = new Uint8Array(64).fill(7);
    webp.set([
      ...new TextEncoder().encode('RIFF'),
      56,
      0,
      0,
      0,
      ...new TextEncoder().encode('WEBP'),
    ]);
    const types: string[] = [];
    for (const [bytes, declared] of [
      [png, 'image/jpeg'],
      [webp, 'image/webp'],
    ] as const) {
      const res = await upload(a, token, bytes.buffer, { 'content-type': declared });
      expect(res.status).toBe(201);
      const { photo } = (await res.json()) as { photo: PhotoView };
      const row = await db
        .prepare('SELECT content_type FROM photos WHERE id = ?1')
        .bind(photo.id)
        .first<{ content_type: string }>();
      types.push(row!.content_type);
    }
    expect(types).toEqual(['image/png', 'image/webp']);
  });

  it('stops reading an endless upload at the limit, without keeping it all', async () => {
    const a = app();
    const token = await signIn(a);
    let chunks = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        chunks += 1;
        const chunk = new Uint8Array(1024 * 1024).fill(7);
        if (chunks === 1) chunk.set([0xff, 0xd8, 0xff]);
        controller.enqueue(chunk);
      },
    });
    const res = await a.request(
      'https://x/api/photos',
      {
        method: 'POST',
        headers: {
          authorization: `Bearer ${token}`,
          'content-type': 'image/jpeg',
          [PHOTO_RIGHTS_HEADER]: 'yes',
        },
        body: endless,
        duplex: 'half',
      } as RequestInit,
      env(),
    );
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ error: { code: 'PHOTO_TOO_BIG' } });
    // 5 MB is 5 chunks of 1 MB: it stopped at the sixth, give or take one read ahead.
    expect(chunks).toBeLessThanOrEqual(8);
    expect(stored.size).toBe(0);
  });

  it('needs a sign-in, and deletes only the owner’s photo', async () => {
    const a = app();
    const res = await a.request(
      'https://x/api/photos',
      {
        method: 'POST',
        headers: { 'content-type': 'image/jpeg', [PHOTO_RIGHTS_HEADER]: 'yes' },
        body: jpeg(),
      },
      env(),
    );
    expect(res.status).toBe(401);

    const token = await signIn(a);
    const other = await signIn(a, '07701111111');
    const photo = await photoOf(a, token);
    expect((await ask(a, other, `/photos/${photo.id}`, 'DELETE')).status).toBe(404);
    expect(stored.size).toBe(1);
    expect((await ask(a, token, `/photos/${photo.id}`, 'DELETE')).status).toBe(200);
    expect(stored.size).toBe(0);
    expect((await ask(a, token, `/photos/${photo.id}`, 'DELETE')).status).toBe(404);
  });

  it('removes photos past their 30 days, and every photo with the account', async () => {
    const a = app();
    const token = await signIn(a);
    await photoOf(a, token);
    now += 10 * DAY;
    await photoOf(a, token);
    expect(stored.size).toBe(2);

    const service = new PhotoService({ db, store: fakeBucket(), now: () => now });
    now += (PHOTO_KEEP_DAYS - 10) * DAY + 1;
    expect(await service.sweep()).toBe(1);
    expect(stored.size).toBe(1);

    expect((await ask(a, token, '/auth/account', 'DELETE')).status).toBe(200);
    expect(stored.size).toBe(0);
    const left = await db.prepare('SELECT COUNT(*) AS n FROM photos').first<{ n: number }>();
    expect(left!.n).toBe(0);
  });
});

describe('a scenario with a photo', () => {
  it('ties the photo to its person, and the estimate counts the other image model', async () => {
    const a = app();
    const token = await signIn(a);
    const photo = await photoOf(a, token);

    const plain = ((await (await ownProject(a, token)).json()) as ProjectResponse).project;
    const res = await ownProject(a, token, photo.id);
    expect(res.status).toBe(201);
    const project = ((await res.json()) as ProjectResponse).project;
    expect(project.characters).toEqual([
      expect.objectContaining({ id: 'a', name: 'علي', hasPhoto: true }),
      expect.not.objectContaining({ hasPhoto: true }),
    ]);
    const credits = (p: typeof project) => p.estimate!.tiers.map((t) => t.credits);
    credits(project).forEach((n, i) => expect(n).toBeGreaterThan(credits(plain)[i]!));
  });

  it('refuses a photo that is not theirs, or already gone', async () => {
    const a = app();
    const token = await signIn(a);
    const other = await signIn(a, '07701111111');
    const theirs = await photoOf(a, other);
    const res = await ownProject(a, token, theirs.id);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: { code: 'PHOTO_NOT_FOUND' } });

    const mine = await photoOf(a, token);
    now += PHOTO_KEEP_DAYS * DAY + 1;
    expect((await ownProject(a, token, mine.id)).status).toBe(404);
    const count = await db.prepare('SELECT COUNT(*) AS n FROM projects').first<{ n: number }>();
    expect(count!.n).toBe(0);
  });

  it('draws the first frame from the photo, through a link that opens only for a while', async () => {
    const a = app();
    const token = await signIn(a);
    const photo = await photoOf(a, token);
    const project = ((await (await ownProject(a, token, photo.id)).json()) as ProjectResponse)
      .project;

    const res = await ask(a, token, `/projects/${project.id}/generate`, 'POST', { tier: 'fast' });
    expect(res.status).toBe(202);
    const { generation } = (await res.json()) as GenerationResponse;
    expect(JSON.stringify(generation)).not.toContain('photos/');

    const row = await db
      .prepare('SELECT image_model, image_prompt, reference_urls_json FROM generations')
      .first<{ image_model: string; image_prompt: string; reference_urls_json: string }>();
    expect(row!.image_model).toBe('hf-seedream-5.0-pro-edit');
    expect(row!.image_prompt).toContain('reference image 1');
    const links = JSON.parse(row!.reference_urls_json) as string[];
    expect(links).toHaveLength(1);
    const link = new URL(links[0]!);
    const opened = await a.request(`${link.pathname}${link.search}`, {}, env());
    expect(opened.status).toBe(200);
    expect(new Uint8Array(await opened.arrayBuffer())).toEqual(new Uint8Array(jpeg()));

    // The image model gets the link with the prompt.
    const submitted: Array<{ path: string; body: Record<string, unknown> }> = [];
    const provider: Provider = {
      id: 'higgsfield',
      supportsIdempotencyKey: true,
      submit: async (path, body, key) => {
        submitted.push({ path, body });
        return { requestId: key };
      },
      status: async (job: JobRecord) => {
        const kind = job.modelId.includes('seedream') ? 'image' : 'video';
        return {
          state: 'completed',
          outputs: [{ kind, url: `https://cdn.example/${job.providerRequestId}.${kind}` }],
        };
      },
      cancel: async () => undefined,
    };
    const runner = new GenerationRunner({
      db,
      secret: SECRET,
      now: () => now,
      gateway: new Gateway({
        models: MODELS,
        providers: { higgsfield: provider },
        store: new SqlJobStore(db),
        budget: { ledger: new SqlSpendLedger(db), limits: BUDGET },
        sleep: async () => undefined,
      }),
      store: fakeBucket(),
      fetch: (async () => new Response(new Uint8Array(8).buffer)) as unknown as typeof fetch,
    });
    const steps: Steps = {
      do: async (_name, callback) => callback(),
      sleep: async () => {
        now += 20_000;
      },
    };
    expect(
      await runGeneration(generation.id, runner, steps, {
        pollSeconds: 20,
        imageChecks: 3,
        videoChecks: 4,
      }),
    ).toBe('done');
    expect(submitted[0]!.path).toBe('bytedance/seedream/v5.0/pro/edit');
    expect(submitted[0]!.body).toMatchObject({ image_urls: links, aspect_ratio: '9:16' });
  });

  it('stops before charging when the photo was removed after the draft', async () => {
    const a = app();
    const token = await signIn(a);
    const photo = await photoOf(a, token);
    const project = ((await (await ownProject(a, token, photo.id)).json()) as ProjectResponse)
      .project;
    const before = project.estimate!.balance;
    await ask(a, token, `/photos/${photo.id}`, 'DELETE');
    const res = await ask(a, token, `/projects/${project.id}/generate`, 'POST', { tier: 'fast' });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: { code: 'PHOTO_NOT_FOUND' } });
    const balance = ((await (await ask(a, token, '/credits')).json()) as { balance: number })
      .balance;
    expect(balance).toBe(before);
  });
});

/** Seven people in two places, typed any way at all. */
const NAMES = ['علي', 'حسن', 'زينب', 'سارة', 'عمر', 'نور', 'أبو جاسم'];
const LINES = [
  'هلو شلونكم',
  'زين الحمد لله',
  'وين الوطنية اليوم؟',
  'راحت من الصبح',
  'شغّلوا المولدة',
  'المولدة ما بيها بانزين',
  'آني اروح اجيب بانزين',
];
const TYPED = [
  'المشهد الأول',
  ...NAMES.slice(0, 4).map((n, i) => `${n}: ${LINES[i]}`),
  'المشهد الثاني: الشارع بالليل',
  ...NAMES.slice(4).map((n, i) => `${n}: ${LINES[i + 4]}`),
].join('\n');
const said = (speaker: string, line: string) => ({
  speaker,
  line,
  delivery: 'tired, joking',
  visual: 'The speaker turns to the others and shrugs',
  camera: 'static',
});
const FREE_ANSWER = {
  decision: 'write',
  refusal_reason: 'none',
  title: 'يوم بلا وطنية',
  logline: 'عائلة تنتظر الكهرباء بالصيف.',
  characters: NAMES.map((name) => ({
    name,
    look: 'photorealistic, an Iraqi adult in summer clothes',
    voice: 'a warm Baghdadi voice',
  })),
  scenes: [
    {
      setting: 'A small family living room in Baghdad on a hot afternoon',
      people: NAMES.slice(0, 4),
      shots: NAMES.slice(0, 4).map((n, i) => said(n, LINES[i]!)),
    },
    {
      setting: 'A busy Baghdad street at night under generator wires',
      people: NAMES.slice(4),
      shots: NAMES.slice(4).map((n, i) => said(n, LINES[i + 4]!)),
    },
  ],
};

describe('a scenario written in one box', () => {
  it('reads any text with any number of people, made part by part, with a photo by name', async () => {
    const a = app();
    const token = await signIn(a);
    const photo = await photoOf(a, token);
    answer = FREE_ANSWER;
    const res = await ask(a, token, '/projects/text', 'POST', {
      text: TYPED,
      photos: [{ name: 'ابو جاسم', photoId: photo.id }],
    });
    expect(res.status).toBe(201);
    const project = ((await res.json()) as ProjectResponse).project;
    expect(project.templateId).toBe('free');
    expect(project.characters).toHaveLength(7);
    expect(project.characters.filter((ch) => ch.hasPhoto)).toEqual([
      expect.objectContaining({ id: 'g', name: 'أبو جاسم' }),
    ]);
    expect(project.shots.filter((s) => s.line).map((s) => s.line)).toEqual(LINES);
    const row = await db
      .prepare('SELECT scenario_json FROM projects WHERE id = ?1')
      .bind(project.id)
      .first<{ scenario_json: string }>();
    const scenario = JSON.parse(row!.scenario_json) as { parts: Array<{ cast: string[] }> };
    expect(scenario.parts.length).toBeGreaterThanOrEqual(2);
    for (const part of scenario.parts) expect(part.cast.length).toBeLessThanOrEqual(5);
  });

  it('refuses an empty or too long text, and a photo that is not theirs', async () => {
    const a = app();
    const token = await signIn(a);
    const other = await signIn(a, '07701111111');
    expect((await ask(a, token, '/projects/text', 'POST', { text: '  ' })).status).toBe(400);
    expect((await ask(a, token, '/projects/text', 'POST', { text: 'ا'.repeat(8001) })).status).toBe(
      400,
    );
    const theirs = await photoOf(a, other);
    const res = await ask(a, token, '/projects/text', 'POST', {
      text: TYPED,
      photos: [{ name: 'علي', photoId: theirs.id }],
    });
    expect(res.status).toBe(404);
    const count = await db.prepare('SELECT COUNT(*) AS n FROM projects').first<{ n: number }>();
    expect(count!.n).toBe(0);
  });

  it('is only reached this way, not by the old routes', async () => {
    const a = app();
    const token = await signIn(a);
    const res = await ask(a, token, '/projects/own', 'POST', { ...OWN, templateId: 'free' });
    expect(res.status).toBe(400);
  });
});
