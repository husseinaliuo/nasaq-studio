import {
  Gateway,
  GatewayError,
  MODELS,
  MemoryJobStore,
  higgsfieldProvider,
  registryRate,
  type GatewayInput,
  type ImageToVideoInput,
} from '@nasaq/gateway';
import {
  DIALECTS,
  IDEA_MAX_CHARS,
  SCENARIO_MODEL_ID,
  TEMPLATES,
  TEST_IDEAS,
  writeScenario,
} from '@nasaq/scenario';
import { Hono } from 'hono';
import type { ApiError } from '../../shared/health';
import { spendView, stagingGateway } from '../budget';
import { safeEqual, type Secrets } from '../security';
import { addressOf, noteEvent } from '../security-log/note';
import { dialectTest } from './dialect-test';
import { createSampleVideoRoutes } from './sample-video';
import { sceneTest } from './scene-test';

export { safeEqual, type Secrets } from '../security';

type InternalError =
  ApiError['error']['code'] | 'UNAUTHORIZED' | 'MISSING_SECRET' | 'INVALID_INPUT';

function fail(code: InternalError, extra: Record<string, unknown> = {}) {
  return { error: { code, ...extra } };
}

/**
 * Each probe asks for the price of one 5-second shot, or one image. Errors are expected and
 * useful: they show the raw answer.
 */
const PROBES: Array<{
  modelId: string;
  resolution: ImageToVideoInput['resolution'];
  image?: true;
}> = [
  { modelId: 'hf-seedance-2.5-i2v', resolution: '480p' },
  { modelId: 'hf-seedance-2.5-i2v', resolution: '720p' },
  { modelId: 'hf-wan-3.0-i2v', resolution: '480p' },
  { modelId: 'hf-wan-3.0-i2v', resolution: '720p' },
  { modelId: 'hf-kling-3.0-std-i2v', resolution: '720p' },
  // The first frames of the dialect test (0.7) come from Soul 2.
  { modelId: 'hf-soul-2', resolution: '720p', image: true },
];
const PROBE_SECONDS = 5;

/**
 * Tools for running Phase 0 on staging. They do not exist in production, and every call
 * needs STAGING_RUN_TOKEN, so only the owner (or his GitHub button) can use them.
 */
export const internal = new Hono<{ Bindings: Env }>();

internal.use('*', async (c, next) => {
  const env = c.env as Env & Secrets;
  if (env.APP_ENV === 'production') return c.json(fail('NOT_FOUND'), 404);
  if (!env.STAGING_RUN_TOKEN)
    return c.json(fail('MISSING_SECRET', { name: 'STAGING_RUN_TOKEN' }), 503);
  const given = c.req.header('authorization')?.replace(/^Bearer\s+/i, '') ?? '';
  if (!safeEqual(given, env.STAGING_RUN_TOKEN)) {
    await noteEvent(c, { kind: 'bad_staging_key', address: addressOf(c) });
    return c.json(fail('UNAUTHORIZED'), 401);
  }
  await next();
});

/**
 * Asks Higgsfield what each model would cost for us, without generating anything
 * (POST /estimate/<model-path> is free). It also proves the model paths are right.
 */
internal.post('/estimate', async (c) => {
  const env = c.env as Env & Secrets;
  if (!env.HF_API_KEY) return c.json(fail('MISSING_SECRET', { name: 'HF_API_KEY' }), 503);

  const gateway = new Gateway({
    models: MODELS,
    providers: { higgsfield: higgsfieldProvider({ apiKey: env.HF_API_KEY }) },
    store: new MemoryJobStore(),
  });
  const imageUrl = new URL('/samples/frame-9x16.png', c.req.url).toString();

  const results = await Promise.all(
    PROBES.map(async ({ modelId, resolution, image }) => {
      const model = MODELS.find((m) => m.id === modelId);
      const units = image ? 1 : PROBE_SECONDS;
      const input: GatewayInput = image
        ? {
            prompt: 'Price check only. A portrait of an invented Iraqi man in his fifties.',
            resolution,
            aspectRatio: '9:16',
          }
        : {
            prompt: 'Price check only. A man says one short line to the camera.',
            imageUrl,
            durationS: PROBE_SECONDS,
            resolution,
            withAudio: true,
          };
      try {
        const { usd, credits, ratePerSecondUsd, source } = await gateway.estimate(modelId, input);
        return {
          modelId,
          path: model?.path,
          resolution,
          ok: true,
          usd,
          ...(credits !== undefined ? { credits } : {}),
          unit: model?.unit,
          perUnit: ratePerSecondUsd ?? Number((usd / units).toFixed(4)),
          // Our price list (registry) for this same resolution and audio, for comparison.
          registryPerUnit: model ? (registryRate(model, input) ?? null) : null,
          // provider_rate: from Higgsfield's standard per-second rate text, before any discount.
          source,
        };
      } catch (err) {
        const error =
          err instanceof GatewayError
            ? {
                code: err.code,
                status: err.httpStatus,
                message: err.message,
                correlationId: err.correlationId,
                // The provider's answer with secrets and URL signatures removed, so we can see it.
                ...(err.raw ? { raw: err.raw } : {}),
              }
            : { code: 'INTERNAL' };
        if (!(err instanceof GatewayError)) console.error('Estimate failed', err);
        return { modelId, path: model?.path, resolution, ok: false, error };
      }
    }),
  );

  c.header('Cache-Control', 'no-store');
  return c.json({ env: env.APP_ENV, seconds: PROBE_SECONDS, withAudio: true, results });
});

/**
 * Writes one scenario with the real text model (task 0.6), for the owner to judge the joke and
 * the dialect. Unlike the price check this costs money (a few US cents an idea), so only the
 * owner starts it, from the "Staging scenarios" workflow.
 * Body: {"ideaNumber": 1 to 10} for the fixed test ideas, or {"idea": "..."}.
 */
internal.post('/scenario', async (c) => {
  const env = c.env as Env & Secrets;
  if (!env.ANTHROPIC_API_KEY) {
    return c.json(fail('MISSING_SECRET', { name: 'ANTHROPIC_API_KEY' }), 503);
  }
  const body: unknown = await c.req.json().catch(() => null);
  const input = body !== null && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  const ideaNumber = Number.isInteger(input.ideaNumber) ? (input.ideaNumber as number) : undefined;
  const idea =
    typeof input.idea === 'string'
      ? input.idea.trim()
      : ideaNumber !== undefined
        ? TEST_IDEAS[ideaNumber - 1]
        : undefined;
  if (!idea || idea.length > IDEA_MAX_CHARS) {
    return c.json(
      fail('INVALID_INPUT', {
        expected: `{"ideaNumber": 1 to ${TEST_IDEAS.length}} or {"idea": up to ${IDEA_MAX_CHARS} characters}`,
      }),
      400,
    );
  }

  // The staging gateway records the cost in the spend ledger (D1), outside every limit.
  const gateway = stagingGateway(env);
  c.header('Cache-Control', 'no-store');
  const about = {
    env: env.APP_ENV,
    model: SCENARIO_MODEL_ID,
    ...(ideaNumber !== undefined && typeof input.idea !== 'string' ? { ideaNumber } : {}),
    idea,
  };
  try {
    const outcome = await writeScenario(
      idea,
      (request) => gateway.text(SCENARIO_MODEL_ID, request),
      {
        dialect: DIALECTS['ar-IQ-baghdad'],
        template: TEMPLATES.tahshish,
        experiment: '0.6',
      },
    );
    return c.json({ ...about, ...outcome });
  } catch (err) {
    if (!(err instanceof GatewayError)) throw err;
    return c.json(
      {
        ...about,
        kind: 'error',
        error: {
          code: err.code,
          status: err.httpStatus,
          message: err.message,
          requestId: err.correlationId,
        },
      },
      502,
    );
  }
});

/** What the tests have spent, by provider and test, and what is left of the budget. Free. */
internal.get('/spend', async (c) => {
  c.header('Cache-Control', 'no-store');
  return c.json(await spendView(c.env));
});

/** Test 0.7: start a part, then check it until its videos are stored. */
internal.route('/dialect-test', dialectTest);

/** The connected-scene test: write, draw both people, then one multi-shot request per model. */
internal.route('/scene-test', sceneTest);

// Short sample videos for the app's template cards, made as the owner (staging only).
internal.route('/sample-video', createSampleVideoRoutes());

/**
 * Free: asks Higgsfield's estimate for any path and body, to learn prices and check paths
 * before a model is added. Estimate never generates and never charges.
 */
internal.post('/estimate-paths', async (c) => {
  const env = c.env as Env & Secrets;
  if (!env.HF_API_KEY) return c.json(fail('MISSING_SECRET', { name: 'HF_API_KEY' }), 503);
  const body = (await c.req.json().catch(() => null)) as { probes?: unknown } | null;
  const probes = Array.isArray(body?.probes) ? body.probes.slice(0, 12) : null;
  if (!probes)
    return c.json(
      fail('INVALID_INPUT', {
        expected: '{"probes": [{path, body, seconds, resolution, withAudio}]}',
      }),
      400,
    );
  const provider = higgsfieldProvider({ apiKey: env.HF_API_KEY });
  const estimate = provider.estimate?.bind(provider);
  if (!estimate) return c.json(fail('INVALID_INPUT', { message: 'no estimate' }), 500);
  const results = await Promise.all(
    probes.map(async (raw) => {
      const p = raw as {
        path?: unknown;
        body?: unknown;
        seconds?: unknown;
        resolution?: unknown;
        withAudio?: unknown;
      };
      const path =
        typeof p.path === 'string' && /^[a-z0-9][a-z0-9.\-/]*$/.test(p.path) ? p.path : null;
      if (!path) return { ok: false, error: { code: 'INVALID_INPUT', message: 'bad path' } };
      try {
        const e = await estimate(path, (p.body ?? {}) as Record<string, unknown>, {
          seconds: typeof p.seconds === 'number' ? p.seconds : undefined,
          resolution: typeof p.resolution === 'string' ? p.resolution : undefined,
          withAudio: typeof p.withAudio === 'boolean' ? p.withAudio : undefined,
        });
        return { path, ok: true, ...e };
      } catch (err) {
        if (!(err instanceof GatewayError)) throw err;
        return { path, ok: false, error: { code: err.code, message: err.message, raw: err.raw } };
      }
    }),
  );
  c.header('Cache-Control', 'no-store');
  return c.json({ results });
});
