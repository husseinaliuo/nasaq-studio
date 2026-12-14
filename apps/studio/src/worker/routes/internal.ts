import {
  Gateway,
  GatewayError,
  MODELS,
  MemoryJobStore,
  higgsfieldProvider,
  type ImageToVideoInput,
} from '@nasaq/gateway';
import { Hono } from 'hono';
import type { ApiError } from '../../shared/health';

/** Secrets the owner sets in Cloudflare. They never appear in code or git. */
export interface Secrets {
  HF_API_KEY?: string;
  STAGING_RUN_TOKEN?: string;
}

type InternalError = ApiError['error']['code'] | 'UNAUTHORIZED' | 'MISSING_SECRET';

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
