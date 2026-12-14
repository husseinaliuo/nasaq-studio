import { SqlSpendLedger, type SqlDatabase } from '@nasaq/gateway';
import { HIGGSFIELD_ESTIMATE_ANSWERS, appMigrations, sqliteDatabase } from '@nasaq/gateway/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { app } from './app';
import { contentRange, mediaLink } from './routes/media';

// Nothing here reaches Higgsfield, R2 or D1: a fake Higgsfield (fetch), a fake R2 bucket, and
// the app's real D1 migrations on SQLite in memory.

const TOKEN = 'test-run-token-0123456789';
const ORIGIN = 'https://staging.example';

/** Enough of R2 for the routes: put, and get with an optional byte range. */
function fakeBucket() {
  const files = new Map<string, { bytes: Uint8Array; type: string }>();
  return {
    files,
    async put(
      key: string,
      value: ArrayBuffer,
      options?: { httpMetadata?: { contentType?: string } },
    ) {
      files.set(key, {
        bytes: new Uint8Array(value),
        type: options?.httpMetadata?.contentType ?? '',
      });
      return {};
    },
    async get(key: string, options?: { range?: Headers }) {
      const file = files.get(key);
      if (!file) return null;
      const asked = /bytes=(\d+)-(\d+)/.exec(options?.range?.get('range') ?? '');
      const offset = asked ? Number(asked[1]) : 0;
      const end = asked ? Math.min(Number(asked[2]), file.bytes.length - 1) : file.bytes.length - 1;
      return {
        body: new Blob([file.bytes.slice(offset, end + 1)]).stream(),
        size: file.bytes.length,
        httpEtag: '"etag"',
        // Like real R2: every field present, the unused one undefined.
        ...(asked ? { range: { offset, length: end - offset + 1, suffix: undefined } } : {}),
        writeHttpMetadata: (headers: Headers) => headers.set('content-type', file.type),
      };
    },
  };
}

let db: SqlDatabase;
let bucket: ReturnType<typeof fakeBucket>;
let next = 0;

beforeEach(async () => {
  db = await sqliteDatabase(await appMigrations());
  bucket = fakeBucket();
  next = 0;
  // The fake Higgsfield: estimates from the real rate texts (Soul 2 has none: our list prices
  // it), submits answer queued, and every status answers completed with a file.
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    if (url.startsWith('https://api.higgsfield.ai/estimate/')) {
      const path = url.replace('https://api.higgsfield.ai/estimate/', '');
      return path in HIGGSFIELD_ESTIMATE_ANSWERS
        ? Response.json(
            HIGGSFIELD_ESTIMATE_ANSWERS[path as keyof typeof HIGGSFIELD_ESTIMATE_ANSWERS],
          )
        : Response.json({ detail: 'Not found' }, { status: 404 });
    }
    if (url.startsWith('https://api.higgsfield.ai/requests/')) {
      const id = url.split('/')[4]!;
      const image = id.startsWith('soul');
      return Response.json({
        request_id: id,
        status: 'completed',
        ...(image
          ? { images: [{ url: `https://cdn.example/${id}.png` }] }
          : { video: { url: `https://cdn.example/${id}.mp4` } }),
      });
    }
    if (url.startsWith('https://api.higgsfield.ai/') && method === 'POST') {
      const id = `${url.includes('soul') ? 'soul' : 'video'}-${++next}`;
      return Response.json({
        request_id: id,
        status: 'queued',
        status_url: `https://api.higgsfield.ai/requests/${id}/status`,
        cancel_url: `https://api.higgsfield.ai/requests/${id}/cancel`,
      });
    }
    if (url.startsWith('https://cdn.example/')) {
      const video = url.endsWith('.mp4');
      return new Response(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]), {
        headers: { 'content-type': video ? 'video/mp4' : 'image/png' },
      });
    }
    throw new Error(`unexpected ${method} ${url}`);
  });
});

afterEach(() => vi.restoreAllMocks());

/** Real video requests sent to Higgsfield (not the free price estimates), from `from` on. */
const videoSubmits = (from = 0) =>
  vi
    .mocked(fetch)
    .mock.calls.slice(from)
    .filter(
      ([url, init]) =>
        init?.method === 'POST' &&
        String(url).endsWith('/image-to-video') &&
        !String(url).includes('/estimate/'),
    );

const env = (overrides: Record<string, unknown> = {}) =>
  ({
    DB: db,
    MEDIA: bucket,
    APP_ENV: 'staging',
    STAGING_RUN_TOKEN: TOKEN,
    HF_API_KEY: 'key-id:key-secret',
    ...overrides,
  }) as unknown as Env;

const call = (path: string, body: unknown, e = env()) =>
  app.request(
    `${ORIGIN}/api/internal${path}`,
    {
      method: 'POST',
      headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    },
    e,
  );

type View = {
  key: string;
  status: string;
  costUsd: number;
  files: number;
  line?: number;
  character?: string;
  text?: string;
};
const json = async (res: Response) =>
  (await res.json()) as {
    jobs: View[];
    done?: boolean;
    refused: { code: string; message: string } | null;
    spend: { higgsfield: { usedUsd: number; leftUsd: number } };
    error?: { code: string };
  };

describe('test 0.7 on staging', () => {
  it('refuses a part that does not exist, and videos before the characters are drawn', async () => {
    expect((await call('/dialect-test/start', { experiment: '0.7-z' })).status).toBe(400);
    const early = await call('/dialect-test/start', { experiment: '0.7-a' });
    expect(early.status).toBe(409);
    expect((await json(early)).error?.code).toBe('NEEDS_CHARACTERS');
  });

  it('draws the characters, stores them in R2, then sends line 1 to the three models from them', async () => {
    const started = await json(await call('/dialect-test/start', { experiment: '0.7-characters' }));
    expect(started.jobs.map((j) => [j.key, j.status, j.costUsd])).toEqual([
      ['0.7:character:a', 'queued', 0.0032],
      ['0.7:character:b', 'queued', 0.0032],
    ]);
    expect(started.spend.higgsfield).toMatchObject({ usedUsd: 0.0064, leftUsd: 14.9936 });

    const res = await call('/dialect-test/check', { experiment: '0.7-characters' });
    const body = await res.text();
    // The run pages are public: no answer to the workflow ever holds a link to a file.
    expect(body).not.toContain('/api/media/');
    const checked = JSON.parse(body) as Awaited<ReturnType<typeof json>>;
    expect(checked.done).toBe(true);
    expect(checked.jobs.map((j) => j.files)).toEqual([1, 1]);
    expect([...bucket.files.keys()]).toEqual([
      expect.stringMatching(/^tests\/0\.7-characters\/.+-1\.png$/),
      expect.stringMatching(/^tests\/0\.7-characters\/.+-1\.png$/),
    ]);
    // The links are kept in the private database instead, and they open the files.
    const kept = await db
      .prepare('SELECT r2_key, experiment, url, expires_at FROM review_links ORDER BY r2_key')
      .all<{ r2_key: string; experiment: string; url: string; expires_at: string }>();
    expect(kept.results.map((r) => [r.r2_key, r.experiment])).toEqual(
      [...bucket.files.keys()].sort().map((key) => [key, '0.7-characters']),
    );
    for (const row of kept.results) {
      expect(row.url).toMatch(
        /^https:\/\/staging\.example\/api\/media\/tests\/0\.7-characters\/.+\.png\?e=\d+&s=[\w-]+$/,
      );
      expect(Date.parse(row.expires_at) - Date.now()).toBeGreaterThan(71 * 3600 * 1000);
      const opened = await app.request(row.url, {}, env());
      expect(opened.status).toBe(200);
      expect(opened.headers.get('content-type')).toBe('image/png');
    }

    const lineOne = await json(await call('/dialect-test/start', { experiment: '0.7-a' }));
    expect(lineOne.refused).toBeNull();
    expect(lineOne.jobs.map((j) => [j.key, j.line, j.character, j.costUsd])).toEqual([
      ['0.7:line-1:hf-seedance-2.5-i2v', 1, 'أبو حسن', 0.4708],
      ['0.7:line-1:hf-kling-3.0-std-i2v', 1, 'أبو حسن', 0.4284],
      ['0.7:line-1:hf-wan-3.0-i2v', 1, 'أبو حسن', 0.3],
    ]);
    // The first frame is the stored character's image, the same for the three models.
    const submits = videoSubmits().map(
      ([, init]) => JSON.parse(String(init?.body)) as { image_url: string },
    );
    expect(submits).toHaveLength(3);
    expect(new Set(submits.map((b) => b.image_url)).size).toBe(1);

    // Starting it again sends nothing twice.
    const before = vi.mocked(fetch).mock.calls.length;
    await call('/dialect-test/start', { experiment: '0.7-a' });
    expect(videoSubmits(before)).toHaveLength(0);
  });

  it('stops at the budget: what would pass 15 USD is not sent', async () => {
    await call('/dialect-test/start', { experiment: '0.7-characters' });
    await call('/dialect-test/check', { experiment: '0.7-characters' });
    const ledger = new SqlSpendLedger(db);
    for (let i = 0; i < 7; i += 1) {
      await ledger.reserve(
        {
          id: `earlier-${i}`,
          provider: 'higgsfield',
          modelId: 'hf-seedance-2.5-i2v',
          experiment: `earlier-${i}`,
          usd: 2,
          costSource: 'provider_rate',
          createdAt: '2026-12-14T09:00:00.000Z',
        },
        { providerUsd: 15, experimentUsd: 2 },
      );
    }
    // 14.0064 used: two Seedance shots (0.4708 each) fit, the third would pass 15.
    const part = await json(await call('/dialect-test/start', { experiment: '0.7-b' }));
    expect(part.jobs.map((j) => j.key)).toEqual([
      '0.7:line-2:hf-seedance-2.5-i2v',
      '0.7:line-3:hf-seedance-2.5-i2v',
    ]);
    expect(part.refused).toMatchObject({ code: 'BUDGET_EXCEEDED' });
    expect(part.refused?.message).toContain('higgsfield has used 14.948 of 15 USD');
    // Nothing was sent for lines 4 and 5.
    expect(videoSubmits()).toHaveLength(2);
  });

  it('reports what has been spent', async () => {
    await call('/dialect-test/start', { experiment: '0.7-characters' });
    const res = await app.request(
      `${ORIGIN}/api/internal/spend`,
      { headers: { authorization: `Bearer ${TOKEN}` } },
      env(),
    );
    expect(await res.json()).toMatchObject({
      limits: { totalUsd: { higgsfield: 15 }, perExperimentUsd: 2 },
      higgsfield: { usedUsd: 0.0064, leftUsd: 14.9936, totalUsd: 15 },
      experiments: [{ experiment: '0.7-characters', countedUsd: 0.0064, lines: 2 }],
    });
  });
});

describe('signed links to the test files', () => {
  const key = 'tests/0.7-a/job-1-1.mp4';
  beforeEach(async () => {
    await bucket.put(key, new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]).buffer, {
      httpMetadata: { contentType: 'video/mp4' },
    });
  });
  const open = (link: string, headers: Record<string, string> = {}, e = env()) =>
    app.request(link, { headers }, e);

  it('plays a stored video, whole or by range as phones ask', async () => {
    const link = await mediaLink(ORIGIN, key, TOKEN);
    const whole = await open(link);
    expect(whole.status).toBe(200);
    expect(whole.headers.get('content-type')).toBe('video/mp4');
    expect(new Uint8Array(await whole.arrayBuffer())).toHaveLength(10);

    const part = await open(link, { range: 'bytes=2-5' });
    expect(part.status).toBe(206);
    expect(part.headers.get('content-range')).toBe('bytes 2-5/10');
    expect([...new Uint8Array(await part.arrayBuffer())]).toEqual([2, 3, 4, 5]);
  });

  it('refuses a changed, expired or production link', async () => {
    const link = await mediaLink(ORIGIN, key, TOKEN);
    expect((await open(link.replace(/s=[\w-]+/, 's=forged'))).status).toBe(403);
    expect((await open(link.replace('job-1-1', 'job-2-1'))).status).toBe(403);
    const old = await mediaLink(ORIGIN, key, TOKEN, Date.now() - 80 * 3600 * 1000);
    expect(await (await open(old)).json()).toEqual({ error: { code: 'LINK_EXPIRED' } });
    expect((await open(link, {}, env({ APP_ENV: 'production' }))).status).toBe(404);
  });
});

describe('content ranges as R2 returns them', () => {
  it('reads offset ranges even when suffix is present but undefined', () => {
    expect(
      contentRange({ offset: 0, length: 2, suffix: undefined } as unknown as R2Range, 10).header,
    ).toBe('bytes 0-1/10');
    expect(contentRange({ offset: 4 } as R2Range, 10).header).toBe('bytes 4-9/10');
    expect(contentRange({ suffix: 3 } as R2Range, 10).header).toBe('bytes 7-9/10');
  });
});
