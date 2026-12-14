import { HIGGSFIELD_ESTIMATE_ANSWERS } from '@nasaq/gateway/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { app } from './app';
import { safeEqual, type Secrets } from './routes/internal';

const TOKEN = 'test-run-token-0123456789';

function env(overrides: Partial<Env & Secrets> = {}): Env {
  return {
    DB: {} as D1Database,
    MEDIA: {} as R2Bucket,
    APP_ENV: 'staging',
    STAGING_RUN_TOKEN: TOKEN,
    HF_API_KEY: 'key-id:key-secret',
    ...overrides,
  } as Env;
}

const post = (e: Env, token: string | null = TOKEN) =>
  app.request(
    'https://staging.example/api/internal/estimate',
    { method: 'POST', headers: token ? { authorization: `Bearer ${token}` } : {} },
    e,
  );

afterEach(() => vi.restoreAllMocks());

describe('internal tools guard', () => {
  it('do not exist in production', async () => {
    const res = await post(env({ APP_ENV: 'production' }));
    expect(res.status).toBe(404);
  });

  it('say which secret is missing', async () => {
    const res = await post(env({ STAGING_RUN_TOKEN: undefined }));
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({
      error: { code: 'MISSING_SECRET', name: 'STAGING_RUN_TOKEN' },
    });
  });

  it('refuse a wrong or missing token', async () => {
    expect((await post(env(), 'wrong')).status).toBe(401);
    expect((await post(env(), null)).status).toBe(401);
  });

  it('compare tokens fully', () => {
    expect(safeEqual(TOKEN, TOKEN)).toBe(true);
    expect(safeEqual(TOKEN, `${TOKEN}x`)).toBe(false);
    expect(safeEqual('', TOKEN)).toBe(false);
  });
});

describe('POST /api/internal/estimate', () => {
  it('needs the Higgsfield key', async () => {
    const res = await post(env({ HF_API_KEY: undefined }));
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: { code: 'MISSING_SECRET', name: 'HF_API_KEY' } });
  });

  it('only asks for prices: every call goes to /estimate/, none starts a generation', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/kling-video/'))
        return Response.json({ detail: 'Model not available' }, { status: 404 });
      return Response.json({ usd: '0.5' });
    });

    const res = await post(env());
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      results: Array<{
        modelId: string;
        ok: boolean;
        perSecond?: number;
        error?: { code: string };
      }>;
    };

    const urls = fetchSpy.mock.calls.map(([url]) => String(url));
    expect(urls.length).toBe(5);
    for (const url of urls) expect(url).toMatch(/^https:\/\/api\.higgsfield\.ai\/estimate\//);
    const init = fetchSpy.mock.calls[0]![1]!;
    expect(new Headers(init.headers).get('authorization')).toBe('Key key-id:key-secret');

    const seedance = body.results.find((r) => r.modelId === 'hf-seedance-2.5-i2v');
    expect(seedance).toMatchObject({ ok: true, perSecond: 0.1 });
    expect(body.results.find((r) => r.modelId === 'hf-kling-3.0-std-i2v')).toMatchObject({
      ok: false,
      error: { code: 'NOT_FOUND' },
    });
  });

  it('shows the raw answer, without the key, when Higgsfield answers in a shape we cannot read', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      Response.json({ price: { credits: '8' }, echo: 'key-secret-value-123' }),
    );
    const res = await post(env({ HF_API_KEY: 'key-id-value-123:key-secret-value-123' }));
    const body = (await res.json()) as {
      results: Array<{ ok: boolean; error?: { code: string; raw?: string } }>;
    };
    const first = body.results[0]!;
    expect(first.ok).toBe(false);
    expect(first.error?.code).toBe('BAD_RESPONSE');
    expect(first.error?.raw).toContain('"credits":"8"');
    expect(first.error?.raw).not.toContain('key-secret-value-123');
    expect(first.error?.raw).not.toContain('key-id-value-123');
  });

  it('prices every probe from the rate texts Higgsfield sends (exact copies)', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const path = String(input).replace('https://api.higgsfield.ai/estimate/', '');
      return path in HIGGSFIELD_ESTIMATE_ANSWERS
        ? Response.json(
            HIGGSFIELD_ESTIMATE_ANSWERS[path as keyof typeof HIGGSFIELD_ESTIMATE_ANSWERS],
          )
        : Response.json({ detail: 'unexpected' }, { status: 404 });
    });
    const res = await post(env());
    const body = (await res.json()) as { results: Array<Record<string, unknown>> };
    expect(
      body.results.map((r) => [r.modelId, r.resolution, r.ok, r.usd, r.perSecond, r.source]),
    ).toEqual([
      ['hf-seedance-2.5-i2v', '480p', true, 0.5885, 0.1177, 'provider_rate'],
      ['hf-seedance-2.5-i2v', '720p', true, 1.3235, 0.2647, 'provider_rate'],
      ['hf-wan-3.0-i2v', '480p', true, 0.1875, 0.0375, 'provider_rate'],
      ['hf-wan-3.0-i2v', '720p', true, 0.375, 0.075, 'provider_rate'],
      ['hf-kling-3.0-std-i2v', '720p', true, 0.5355, 0.1071, 'provider_rate'],
    ]);
  });
});
