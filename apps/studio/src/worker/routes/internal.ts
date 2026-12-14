import {
  Gateway,
  GatewayError,
  MODELS,
  MemoryJobStore,
  TEXT_MODELS,
  anthropicProvider,
  higgsfieldProvider,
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

/** Secrets the owner sets in Cloudflare. They never appear in code or git. */
export interface Secrets {
  HF_API_KEY?: string;
  STAGING_RUN_TOKEN?: string;
  ANTHROPIC_API_KEY?: string;
}

type InternalError =
  ApiError['error']['code'] | 'UNAUTHORIZED' | 'MISSING_SECRET' | 'INVALID_INPUT';

function fail(code: InternalError, extra: Record<string, unknown> = {}) {
  return { error: { code, ...extra } };
}

/** Compares without leaking, through timing, how much of the token was right. */
export function safeEqual(given: string, expected: string): boolean {
  const a = new TextEncoder().encode(given);
  const b = new TextEncoder().encode(expected);
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return diff === 0;
}

/** Each probe asks for the price of one 5-second shot. Errors are expected and useful. */
const PROBES: Array<{ modelId: string; resolution: ImageToVideoInput['resolution'] }> = [
  { modelId: 'hf-seedance-2.5-i2v', resolution: '480p' },
  { modelId: 'hf-seedance-2.5-i2v', resolution: '720p' },
  { modelId: 'hf-wan-3.0-i2v', resolution: '480p' },
  { modelId: 'hf-wan-3.0-i2v', resolution: '720p' },
  { modelId: 'hf-kling-3.0-std-i2v', resolution: '720p' },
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
  if (!safeEqual(given, env.STAGING_RUN_TOKEN)) return c.json(fail('UNAUTHORIZED'), 401);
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
    PROBES.map(async ({ modelId, resolution }) => {
      const model = MODELS.find((m) => m.id === modelId);
      const input: ImageToVideoInput = {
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
          perSecond: ratePerSecondUsd ?? Number((usd / PROBE_SECONDS).toFixed(4)),
          // Our price list (registry), for comparison. It has one rate per model for now.
          registryPerSecond: model?.costPerUnitUsd,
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

  const gateway = new Gateway({
    models: MODELS,
    providers: {},
    store: new MemoryJobStore(),
    textModels: TEXT_MODELS,
    textProviders: { anthropic: anthropicProvider({ apiKey: env.ANTHROPIC_API_KEY }) },
  });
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
