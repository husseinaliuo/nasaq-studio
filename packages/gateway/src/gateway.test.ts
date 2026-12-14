import { describe, expect, it } from 'vitest';
import { errorFromResponse } from './errors';
import { Gateway } from './gateway';
import { falProvider } from './providers/fal';
import { higgsfieldProvider } from './providers/higgsfield';
import { MODELS } from './registry';
import { MemoryJobStore } from './store';
import { HIGGSFIELD_ESTIMATE_ANSWERS } from './testing';
import type { ImageToVideoInput, ProviderId } from './types';

// Every provider call in these tests goes to a fake fetch. Nothing reaches a real API.

type Call = { method: string; url: string; headers: Headers; body: Record<string, unknown> | null };
type Answer = Response | 'network-error';
type Handler = (call: Call) => Answer | Promise<Answer>;

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });

const HF = 'https://api.higgsfield.ai';
const SEEDANCE = `${HF}/bytedance/seedance-2.5/image-to-video`;
const FAL_SEEDANCE = 'https://queue.fal.run/bytedance/seedance-2.5/image-to-video';
const FAL_REQ = 'https://queue.fal.run/bytedance/seedance-2.5/requests/f1';
const falQueued = {
  request_id: 'f1',
  status_url: `${FAL_REQ}/status`,
  response_url: FAL_REQ,
  cancel_url: `${FAL_REQ}/cancel`,
};
const hfQueued = {
  request_id: 'r1',
  status: 'queued',
  status_url: `${HF}/requests/r1/status`,
  cancel_url: `${HF}/requests/r1/cancel`,
};

const input: ImageToVideoInput = {
  prompt: 'A man in his fifties says in Baghdadi Arabic: "شنو هذا؟"',
  imageUrl: 'https://media.example/shot-1.png',
  durationS: 4,
  resolution: '480p',
  withAudio: true,
};

function setup(handler: Handler, providers: ProviderId[] = ['higgsfield', 'fal']) {
  const calls: Call[] = [];
  const sleeps: number[] = [];
  let clock = Date.parse('2026-12-14T10:00:00Z');
  const fetch = async (url: string, init?: RequestInit) => {
    const call: Call = {
      method: init?.method ?? 'GET',
      url,
      headers: new Headers(init?.headers),
      body:
        typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : null,
    };
    calls.push(call);
    const answer = await handler(call);
    if (answer === 'network-error') throw new TypeError('fetch failed');
    return answer;
  };
  let n = 0;
  const gateway = new Gateway({
    models: MODELS,
    providers: {
      ...(providers.includes('higgsfield')
        ? { higgsfield: higgsfieldProvider({ apiKey: 'key-id:key-secret', fetch }) }
        : {}),
      ...(providers.includes('fal') ? { fal: falProvider({ apiKey: 'fal-key', fetch }) } : {}),
    },
    store: new MemoryJobStore(),
    newId: () => `job-${++n}`,
    now: () => new Date(clock),
    sleep: async (ms) => {
      sleeps.push(ms);
      clock += ms;
    },
  });
  const submits = () =>
    calls.filter(
      (c) => c.method === 'POST' && !c.url.includes('/estimate/') && !c.url.endsWith('/cancel'),
    );
  return { gateway, calls, sleeps, submits };
}

describe('Higgsfield happy path', () => {
  it('sends the copied key as-is, an idempotency key and our fields, then follows the job to its video', async () => {
    let polls = 0;
    const { gateway, calls } = setup((call) => {
      if (call.url === `${HF}/estimate/bytedance/seedance-2.5/image-to-video`)
        return json({ usd: '0.47' });
      if (call.url === SEEDANCE) return json(hfQueued);
      if (call.url === `${HF}/requests/r1/status`) {
        polls += 1;
        return polls === 1
          ? json({ request_id: 'r1', status: 'in_progress' })
          : json({
              request_id: 'r1',
              status: 'completed',
              video: { url: 'https://cdn.example/out.mp4' },
            });
      }
      throw new Error(`unexpected ${call.method} ${call.url}`);
    });

    const job = await gateway.submit({
      modelId: 'hf-seedance-2.5-i2v',
      input,
      idempotencyKey: 'scene-1:take-1',
    });
    const submit = calls.find((c) => c.url === SEEDANCE)!;
    expect(submit.headers.get('authorization')).toBe('Key key-id:key-secret');
    expect(submit.headers.get('idempotency-key')).toBe('scene-1:take-1');
    expect(submit.body).toEqual({
      prompt: input.prompt,
      image_url: input.imageUrl,
      duration: 4,
      resolution: '480p',
      generate_audio: true,
    });
    expect(job).toMatchObject({
      status: 'queued',
      providerRequestId: 'r1',
      costUsd: 0.47,
      costSource: 'provider_estimate',
    });

    const done = await gateway.waitFor(job.id, { timeoutMs: 60_000 });
    expect(done.status).toBe('completed');
    expect(done.outputs).toEqual([{ kind: 'video', url: 'https://cdn.example/out.mp4' }]);
  });

  it('answers a repeated submit from the store without a second request', async () => {
    const { gateway, submits } = setup((call) =>
      call.url.includes('/estimate/') ? json({ usd: '0.47' }) : json(hfQueued),
    );
    const first = await gateway.submit({
      modelId: 'hf-seedance-2.5-i2v',
      input,
      idempotencyKey: 'scene-1:take-1',
    });
    const again = await gateway.submit({
      modelId: 'hf-seedance-2.5-i2v',
      input,
      idempotencyKey: 'scene-1:take-1',
    });
    expect(again.id).toBe(first.id);
    expect(submits()).toHaveLength(1);
  });

  it('uses the price list when the estimate does not answer', async () => {
    const { gateway } = setup((call) =>
      call.url.includes('/estimate/') ? json({ detail: 'down' }, 500) : json(hfQueued),
    );
    const job = await gateway.submit({
      modelId: 'hf-seedance-2.5-i2v',
      input,
      idempotencyKey: 'k',
    });
    expect(job.costSource).toBe('registry');
    expect(job.costUsd).toBeCloseTo(4 * 0.1177);
  });
});

describe('sending again safely', () => {
  it('resends a submit that timed out with the same idempotency key, as Higgsfield advises', async () => {
    let tries = 0;
    const { gateway, submits } = setup((call) => {
      if (call.url.includes('/estimate/')) return json({ usd: '0.47' });
      tries += 1;
      return tries === 1 ? 'network-error' : json(hfQueued);
    });
    const job = await gateway.submit({
      modelId: 'hf-seedance-2.5-i2v',
      input,
      idempotencyKey: 'scene-2:take-1',
    });
    expect(job.status).toBe('queued');
    expect(job.submitAttempts).toBe(2);
    expect(submits().map((c) => c.headers.get('idempotency-key'))).toEqual([
      'scene-2:take-1',
      'scene-2:take-1',
    ]);
  });

  it('never resends to fal after a timeout, because fal has no idempotency key', async () => {
    const { gateway, submits } = setup(() => 'network-error');
    const job = await gateway.submit({
      modelId: 'fal-seedance-2.5-i2v',
      input,
      idempotencyKey: 'k',
    });
    expect(job.status).toBe('ambiguous');
    expect(job.error?.code).toBe('AMBIGUOUS');
    expect(submits()).toHaveLength(1);
  });

  it('waits for Retry-After when the queue is full', async () => {
    let tries = 0;
    const { gateway, sleeps } = setup((call) => {
      if (call.url.includes('/estimate/')) return json({ usd: '0.47' });
      tries += 1;
      return tries === 1
        ? json({ code: 'account_queue_full', retryable: true }, 429, { 'retry-after': '7' })
        : json(hfQueued);
    });
    const job = await gateway.submit({
      modelId: 'hf-seedance-2.5-i2v',
      input,
      idempotencyKey: 'k',
    });
    expect(job.status).toBe('queued');
    expect(sleeps).toEqual([7_000]);
  });
});

describe('falling back to fal', () => {
  it('moves to fal when Higgsfield stays unavailable', async () => {
    const { gateway, calls, sleeps, submits } = setup((call) => {
      if (call.url.includes('/estimate/')) return json({ usd: '0.47' });
      if (call.url === SEEDANCE) return json({ detail: 'admission_control_unavailable' }, 503);
      if (call.url === FAL_SEEDANCE) return json(falQueued);
      throw new Error(`unexpected ${call.url}`);
    });
    const job = await gateway.submit({
      modelId: 'hf-seedance-2.5-i2v',
      input,
      idempotencyKey: 'scene-3:take-1',
    });

    expect(job).toMatchObject({
      provider: 'fal',
      modelId: 'fal-seedance-2.5-i2v',
      fallbackFrom: 'job-1',
      status: 'queued',
    });
    expect(submits().map((c) => c.url)).toEqual([SEEDANCE, SEEDANCE, SEEDANCE, FAL_SEEDANCE]);
    expect(sleeps).toEqual([1_000, 2_000]);
    const falSubmit = calls.find((c) => c.url === FAL_SEEDANCE)!;
    expect(falSubmit.headers.get('authorization')).toBe('Key fal-key');
    expect(falSubmit.headers.get('idempotency-key')).toBeNull();
  });

  it('moves to fal when Higgsfield fails the generation (failed jobs are not charged)', async () => {
    const { gateway } = setup((call) => {
      if (call.url.includes('/estimate/')) return json({ usd: '0.47' });
      if (call.url === SEEDANCE) return json(hfQueued);
      if (call.url === `${HF}/requests/r1/status`)
        return json({ request_id: 'r1', status: 'failed', error: 'GPU error' });
      if (call.url === FAL_SEEDANCE) return json(falQueued);
      if (call.url === falQueued.status_url) return json({ status: 'COMPLETED', request_id: 'f1' });
      if (call.url === FAL_REQ) return json({ video: { url: 'https://fal.media/out.mp4' } });
      throw new Error(`unexpected ${call.url}`);
    });
    const job = await gateway.submit({
      modelId: 'hf-seedance-2.5-i2v',
      input,
      idempotencyKey: 'k',
    });
    const done = await gateway.waitFor(job.id, { timeoutMs: 60_000 });
    expect(done).toMatchObject({ provider: 'fal', status: 'completed', fallbackFrom: job.id });
    expect(done.outputs).toEqual([{ kind: 'video', url: 'https://fal.media/out.mp4' }]);
  });

  it('goes straight to fal when no Higgsfield key is set', async () => {
    const { gateway, submits } = setup(
      (call) => (call.url === FAL_SEEDANCE ? json(falQueued) : json({}, 404)),
      ['fal'],
    );
    const job = await gateway.submit({
      modelId: 'hf-seedance-2.5-i2v',
      input,
      idempotencyKey: 'k',
    });
    expect(job.provider).toBe('fal');
    expect(submits().map((c) => c.url)).toEqual([FAL_SEEDANCE]);
  });
});

describe('when not to fall back', () => {
  it('never routes around content moderation', async () => {
    const { gateway, submits } = setup((call) => {
      if (call.url.includes('/estimate/')) return json({ usd: '0.47' });
      if (call.url === SEEDANCE) return json(hfQueued);
      return json({ request_id: 'r1', status: 'nsfw' });
    });
    const job = await gateway.submit({
      modelId: 'hf-seedance-2.5-i2v',
      input,
      idempotencyKey: 'k',
    });
    const done = await gateway.waitFor(job.id, { timeoutMs: 60_000 });
    expect(done.status).toBe('blocked');
    expect(submits()).toHaveLength(1);
  });

  it('stops on a request we built wrong', async () => {
    const { gateway, submits } = setup((call) =>
      call.url.includes('/estimate/')
        ? json({ usd: '0.47' })
        : json({ detail: [{ msg: 'duration too long' }] }, 422),
    );
    const job = await gateway.submit({
      modelId: 'hf-seedance-2.5-i2v',
      input,
      idempotencyKey: 'k',
    });
    expect(job).toMatchObject({ status: 'failed', provider: 'higgsfield' });
    expect(job.error?.code).toBe('INVALID_INPUT');
    expect(submits()).toHaveLength(1);
  });

  it('refuses a model whose path is not confirmed', async () => {
    const { gateway, calls } = setup(() => json({}));
    await expect(
      gateway.submit({
        modelId: 'hf-seedream-5.0-pro',
        input: { prompt: 'x' },
        idempotencyKey: 'k',
      }),
    ).rejects.toMatchObject({ code: 'UNVERIFIED_MODEL' });
    expect(calls).toHaveLength(0);
  });
});

describe('time limits and cancel', () => {
  it('cancels at the provider when the wait runs out, then falls back', async () => {
    const { gateway, calls } = setup((call) => {
      if (call.url.includes('/estimate/')) return json({ usd: '0.47' });
      if (call.url === SEEDANCE) return json(hfQueued);
      if (call.url === `${HF}/requests/r1/status`)
        return json({ request_id: 'r1', status: 'queued' });
      if (call.url === `${HF}/requests/r1/cancel`) return new Response(null, { status: 202 });
      if (call.url === FAL_SEEDANCE) return json(falQueued);
      throw new Error(`unexpected ${call.url}`);
    });
    const job = await gateway.submit({
      modelId: 'hf-seedance-2.5-i2v',
      input,
      idempotencyKey: 'k',
    });
    const after = await gateway.waitFor(job.id, { timeoutMs: 10_000 });
    expect(calls.some((c) => c.method === 'POST' && c.url === `${HF}/requests/r1/cancel`)).toBe(
      true,
    );
    expect(after).toMatchObject({ provider: 'fal', fallbackFrom: job.id });
  });

  it('keeps a job that is already running when it can no longer be canceled', async () => {
    const { gateway, submits } = setup((call) => {
      if (call.url.includes('/estimate/')) return json({ usd: '0.47' });
      if (call.url === SEEDANCE) return json(hfQueued);
      if (call.url === `${HF}/requests/r1/status`)
        return json({ request_id: 'r1', status: 'in_progress' });
      if (call.url === `${HF}/requests/r1/cancel`)
        return json({ detail: 'Request is not queued' }, 400);
      throw new Error(`unexpected ${call.url}`);
    });
    const job = await gateway.submit({
      modelId: 'hf-seedance-2.5-i2v',
      input,
      idempotencyKey: 'k',
    });
    const after = await gateway.waitFor(job.id, { timeoutMs: 10_000 });
    expect(after).toMatchObject({ status: 'running', provider: 'higgsfield' });
    expect(after.error?.code).toBe('TIMEOUT');
    expect(submits()).toHaveLength(1);
  });
});

describe('fal results', () => {
  it('reads a failure from the result, because fal marks failed requests COMPLETED too', async () => {
    const { gateway } = setup((call) => {
      if (call.url === FAL_SEEDANCE) return json(falQueued);
      if (call.url === falQueued.status_url) return json({ status: 'COMPLETED', request_id: 'f1' });
      if (call.url === FAL_REQ) return json({ detail: 'image_url could not be downloaded' }, 422);
      throw new Error(`unexpected ${call.url}`);
    });
    const job = await gateway.submit({
      modelId: 'fal-seedance-2.5-i2v',
      input,
      idempotencyKey: 'k',
    });
    const done = await gateway.waitFor(job.id, { timeoutMs: 60_000 });
    expect(done).toMatchObject({ status: 'failed', provider: 'fal' });
    expect(done.error?.message).toContain('could not be downloaded');
  });
});

describe('estimate', () => {
  it('asks Higgsfield for the price of the exact request', async () => {
    const { gateway, calls } = setup(() => json({ usd: '0.094' }));
    expect(await gateway.estimate('hf-wan-3.0-i2v', input)).toEqual({
      usd: 0.094,
      source: 'provider_estimate',
    });
    expect(calls[0]!.url).toBe(`${HF}/estimate/alibaba/wan-3.0/image-to-video`);
  });

  it('falls back to the price list for providers without an estimate', async () => {
    const { gateway, calls } = setup(() => json({}));
    const result = await gateway.estimate('fal-seedance-2.5-i2v', input);
    expect(result.source).toBe('registry');
    expect(result.usd).toBeCloseTo(4 * 0.2205);
    expect(calls).toHaveLength(0);
  });
});

describe('prices from the rate texts Higgsfield sends', () => {
  // Higgsfield's real estimate answers (exact copies), served by the fake fetch.
  const rateTexts = (call: Call) => {
    const path = call.url.replace(`${HF}/estimate/`, '');
    if (call.url.includes('/estimate/') && path in HIGGSFIELD_ESTIMATE_ANSWERS) {
      return json(HIGGSFIELD_ESTIMATE_ANSWERS[path as keyof typeof HIGGSFIELD_ESTIMATE_ANSWERS]);
    }
    if (call.url.startsWith(HF) && !call.url.includes('/estimate/')) return json(hfQueued);
    throw new Error(`unexpected ${call.method} ${call.url}`);
  };

  it('prices Kling by sound on or off', async () => {
    const { gateway } = setup(rateTexts);
    const kling = { ...input, resolution: '720p' as const, durationS: 5 };
    expect(await gateway.estimate('hf-kling-3.0-std-i2v', { ...kling, withAudio: false })).toEqual({
      usd: 0.357,
      source: 'provider_rate',
      ratePerSecondUsd: 0.0714,
    });
    expect(await gateway.estimate('hf-kling-3.0-std-i2v', kling)).toEqual({
      usd: 0.5355,
      source: 'provider_rate',
      ratePerSecondUsd: 0.1071,
    });
  });

  it('costs a submitted job at the rate for its resolution', async () => {
    const { gateway } = setup(rateTexts);
    const job = await gateway.submit({
      modelId: 'hf-seedance-2.5-i2v',
      input: { ...input, resolution: '720p', durationS: 15 },
      idempotencyKey: 'scene-2:take-1',
    });
    expect(job).toMatchObject({ costUsd: 3.9705, costSource: 'provider_rate' });
  });

  it('never guesses: the estimate says why, and a job keeps our list price, marked registry', async () => {
    const { gateway } = setup(rateTexts);
    const kling480 = { ...input, resolution: '480p' as const, durationS: 5 };
    await expect(gateway.estimate('hf-kling-3.0-std-i2v', kling480)).rejects.toMatchObject({
      code: 'PRICE_UNCLEAR',
    });
    const job = await gateway.submit({
      modelId: 'hf-kling-3.0-std-i2v',
      input: kling480,
      idempotencyKey: 'scene-3:take-1',
    });
    expect(job.costSource).toBe('registry');
    expect(job.costUsd).toBeCloseTo(5 * 0.1071);
  });
});

describe('error decisions (Higgsfield "Errors and retries")', () => {
  const decide = (status: number, body: unknown = {}, headers: Record<string, string> = {}) =>
    errorFromResponse(status, new Headers(headers), body);

  it.each([
    [400, 'INVALID_INPUT', false, false],
    [401, 'AUTH', false, true],
    [403, 'INSUFFICIENT_FUNDS', false, true],
    [404, 'NOT_FOUND', false, true],
    [422, 'INVALID_INPUT', false, false],
    [423, 'UNAVAILABLE', true, true],
    [429, 'RATE_LIMITED', true, true],
    [500, 'UNAVAILABLE', true, true],
    [503, 'UNAVAILABLE', true, true],
  ])('HTTP %i → %s (retry %s, fallback %s)', (status, code, retryable, fallbackAllowed) => {
    expect(decide(status)).toMatchObject({ code, retryable, fallbackAllowed });
  });

  it('reads the wait from the body when there is no Retry-After header', () => {
    expect(decide(429, { retry_after_seconds: 12 }).retryAfterMs).toBe(12_000);
  });

  it('keeps the correlation id for support', () => {
    expect(decide(500, {}, { 'x-correlation-id': 'abc' }).correlationId).toBe('abc');
  });
});
