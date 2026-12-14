import { HIGGSFIELD_ESTIMATE_ANSWERS } from '@nasaq/gateway/testing';
import { TEST_IDEAS } from '@nasaq/scenario';
import { SCENARIO_ANSWERS } from '@nasaq/scenario/testing';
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
        perUnit?: number;
        error?: { code: string };
      }>;
    };

    const urls = fetchSpy.mock.calls.map(([url]) => String(url));
    expect(urls.length).toBe(6);
    for (const url of urls) expect(url).toMatch(/^https:\/\/api\.higgsfield\.ai\/estimate\//);
    const init = fetchSpy.mock.calls[0]![1]!;
    expect(new Headers(init.headers).get('authorization')).toBe('Key key-id:key-secret');

    const seedance = body.results.find((r) => r.modelId === 'hf-seedance-2.5-i2v');
    expect(seedance).toMatchObject({ ok: true, perUnit: 0.1 });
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
      body.results.map((r) => [
        r.modelId,
        r.resolution,
        r.ok,
        r.usd,
        r.perUnit,
        r.registryPerUnit,
        r.source,
      ]),
    ).toEqual([
      // Our list now has the same rate as Higgsfield's text for every resolution and audio.
      ['hf-seedance-2.5-i2v', '480p', true, 0.5885, 0.1177, 0.1177, 'provider_rate'],
      ['hf-seedance-2.5-i2v', '720p', true, 1.3235, 0.2647, 0.2647, 'provider_rate'],
      ['hf-wan-3.0-i2v', '480p', true, 0.1875, 0.0375, 0.0375, 'provider_rate'],
      ['hf-wan-3.0-i2v', '720p', true, 0.375, 0.075, 0.075, 'provider_rate'],
      ['hf-kling-3.0-std-i2v', '720p', true, 0.5355, 0.1071, 0.1071, 'provider_rate'],
      // No Soul 2 answer in the copies yet: the real check will show its raw answer.
      ['hf-soul-2', '720p', false, undefined, undefined, undefined, undefined],
    ]);
  });
});

describe('POST /api/internal/scenario', () => {
  const postScenario = (e: Env, body: unknown) =>
    app.request(
      'https://staging.example/api/internal/scenario',
      {
        method: 'POST',
        headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      },
      e,
    );
  const withKey = () => env({ ANTHROPIC_API_KEY: 'sk-ant-test' });

  it('needs the Anthropic key', async () => {
    const res = await postScenario(env(), { ideaNumber: 1 });
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({
      error: { code: 'MISSING_SECRET', name: 'ANTHROPIC_API_KEY' },
    });
  });

  it.each([[{ ideaNumber: 11 }], [{ ideaNumber: 0 }], [{ idea: '  ' }], [{}], ['not json']])(
    'refuses %j without calling any model',
    async (body) => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch');
      const res = await postScenario(withKey(), body);
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ error: { code: 'INVALID_INPUT' } });
      expect(fetchSpy).not.toHaveBeenCalled();
    },
  );

  it('writes one test idea through Anthropic only, with its shot prompts and cost', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      Response.json({
        content: [{ type: 'text', text: JSON.stringify(SCENARIO_ANSWERS.wataniya) }],
        stop_reason: 'end_turn',
        usage: { input_tokens: 120, output_tokens: 3800, cache_read_input_tokens: 3400 },
      }),
    );
    const res = await postScenario(withKey(), { ideaNumber: 1 });
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown> & { prompts: unknown[] };
    expect(body).toMatchObject({
      env: 'staging',
      model: 'anthropic-sonnet-5.5',
      ideaNumber: 1,
      idea: TEST_IDEAS[0],
      kind: 'scenario',
      answers: 1,
      costUsd: 0.03858,
    });
    expect(body.prompts).toHaveLength(4);
    expect(fetchSpy.mock.calls.map(([url]) => String(url))).toEqual([
      'https://api.anthropic.com/v1/messages',
    ]);
  });

  it('says clearly when Anthropic refuses the key', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      Response.json(
        { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } },
        { status: 401, headers: { 'request-id': 'req_9' } },
      ),
    );
    const res = await postScenario(withKey(), { idea: 'واحد ينتظر الوطنية' });
    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({
      kind: 'error',
      idea: 'واحد ينتظر الوطنية',
      error: {
        code: 'AUTH',
        status: 401,
        message: 'Anthropic authentication_error: invalid x-api-key',
        requestId: 'req_9',
      },
    });
  });
});
