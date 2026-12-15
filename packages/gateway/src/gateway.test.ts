import { describe, expect, it } from 'vitest';
import { MemorySpendLedger, type BudgetLimits } from './budget';
import { errorFromResponse } from './errors';
import { Gateway } from './gateway';
import { falProvider } from './providers/fal';
import { higgsfieldProvider } from './providers/higgsfield';
import { MODELS, TEXT_MODELS } from './registry';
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

/** Decision 3: 15 USD of Higgsfield in all, 2 USD for one experiment. */
const DECISION_3: BudgetLimits = { totalUsd: { higgsfield: 15 }, perExperimentUsd: 2 };
/** Room enough that the tests of other rules never meet the budget. */
const ROOMY: BudgetLimits = { totalUsd: { higgsfield: 100, fal: 100 }, perExperimentUsd: 100 };

function setup(
  handler: Handler,
  providers: ProviderId[] = ['higgsfield', 'fal'],
  limits: BudgetLimits | null = ROOMY,
) {
  const ledger = new MemorySpendLedger();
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
    ...(limits ? { budget: { ledger, limits } } : {}),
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
  return { gateway, calls, sleeps, submits, ledger };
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
        modelId: 'fal-topaz-upscale',
        input: { videoUrl: 'https://x/v.mp4', durationS: 5, targetResolution: '720p' },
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

  it('never guesses: what neither the estimate nor our list can price is not sent', async () => {
    const { gateway, submits } = setup(rateTexts);
    const kling480 = { ...input, resolution: '480p' as const, durationS: 5 };
    await expect(gateway.estimate('hf-kling-3.0-std-i2v', kling480)).rejects.toMatchObject({
      code: 'PRICE_UNCLEAR',
    });
    await expect(
      gateway.submit({
        modelId: 'hf-kling-3.0-std-i2v',
        input: kling480,
        idempotencyKey: 'scene-3:take-1',
      }),
    ).rejects.toMatchObject({
      code: 'PRICE_UNKNOWN',
      message:
        'No price for hf-kling-3.0-std-i2v at 480p, with audio: the provider gave none and our list has none',
    });
    expect(submits()).toHaveLength(0);
  });

  it('uses our list for the same resolution and audio when the estimate fails', async () => {
    const { gateway } = setup((call) =>
      call.url.includes('/estimate/') ? json({ detail: 'down' }, 500) : json(hfQueued),
    );
    const seedance720 = await gateway.submit({
      modelId: 'hf-seedance-2.5-i2v',
      input: { ...input, resolution: '720p' },
      idempotencyKey: 'k720',
    });
    // 4 seconds at 0.2647 (720p), not at the 480p rate.
    expect(seedance720).toMatchObject({ costUsd: 1.0588, costSource: 'registry' });
    const klingSilent = await gateway.submit({
      modelId: 'hf-kling-3.0-std-i2v',
      input: { ...input, resolution: '720p', withAudio: false },
      idempotencyKey: 'kling-silent',
    });
    expect(klingSilent).toMatchObject({ costUsd: 0.2856, costSource: 'registry' });
  });
});

describe('the budget (decision 3: 15 USD of Higgsfield, 2 USD a test)', () => {
  // Seedance at 480p, 4 seconds: 0.4708 USD from the rate text.
  const seedanceText = HIGGSFIELD_ESTIMATE_ANSWERS['bytedance/seedance-2.5/image-to-video'];
  const answers =
    (status: (call: Call) => Answer | undefined = () => undefined) =>
    (call: Call): Answer => {
      if (call.url.includes('/estimate/')) return json(seedanceText);
      if (call.url === SEEDANCE) return json(hfQueued);
      return status(call) ?? json({ request_id: 'r1', status: 'in_progress' });
    };
  const shot = (key: string, experiment?: string) => ({
    modelId: 'hf-seedance-2.5-i2v',
    input,
    idempotencyKey: key,
    ...(experiment ? { experiment } : {}),
  });

  it('refuses every paid request when no budget is set', async () => {
    const { gateway, submits } = setup(answers(), ['higgsfield'], null);
    await expect(gateway.submit(shot('k'))).rejects.toMatchObject({ code: 'BUDGET_NOT_SET' });
    expect(submits()).toHaveLength(0);
  });

  it('never sends one request that costs more than a whole test may', async () => {
    const { gateway, submits, ledger } = setup(answers(), ['higgsfield'], DECISION_3);
    const fifteenSeconds720 = { ...input, resolution: '720p' as const, durationS: 15 };
    const refused = await gateway
      .submit({ modelId: 'hf-seedance-2.5-i2v', input: fifteenSeconds720, idempotencyKey: 'big' })
      .catch((e: unknown) => e);
    expect(refused).toMatchObject({ code: 'BUDGET_EXCEEDED' });
    expect((refused as Error).message).toMatch(/^Refused: this request costs 3\.9705 USD\./);
    expect(submits()).toHaveLength(0);
    expect((await ledger.summary()).providers).toEqual([]);
  });

  it('adds up a whole test: four 4-second shots fit in 2 USD, a fifth does not', async () => {
    const { gateway, submits } = setup(answers(), ['higgsfield'], DECISION_3);
    for (let i = 1; i <= 4; i += 1) await gateway.submit(shot(`line-${i}`, '0.7-b'));
    await expect(gateway.submit(shot('line-5', '0.7-b'))).rejects.toMatchObject({
      code: 'BUDGET_EXCEEDED',
      message:
        'Refused: this request costs 0.4708 USD. higgsfield has used 1.8832 of 15 USD, and experiment "0.7-b" 1.8832 of 2 USD.',
    });
    expect(submits()).toHaveLength(4);
    // The same shot in another test still goes.
    await gateway.submit(shot('line-5', '0.7-c'));
    expect(submits()).toHaveLength(5);
  });

  it('stops at 15 USD of Higgsfield in all', async () => {
    const { gateway, ledger } = setup(answers(), ['higgsfield'], DECISION_3);
    for (let i = 0; i < 7; i += 1) {
      await ledger.reserve(
        {
          id: `old-${i}`,
          provider: 'higgsfield',
          modelId: 'hf-seedance-2.5-i2v',
          experiment: `old-${i}`,
          usd: i < 6 ? 2 : 2.8,
          costSource: 'provider_rate',
          createdAt: '2026-12-14T09:00:00.000Z',
        },
        { providerUsd: 15, experimentUsd: 2.8 },
      );
    }
    await expect(gateway.submit(shot('k', 'new'))).rejects.toMatchObject({
      code: 'BUDGET_EXCEEDED',
      message:
        'Refused: this request costs 0.4708 USD. higgsfield has used 14.8 of 15 USD, and experiment "new" 0 of 2 USD.',
    });
  });

  it('marks a finished video spent, and gives back what Higgsfield did not charge', async () => {
    const outcomes: Record<string, Answer> = {
      completed: json({ request_id: 'r1', status: 'completed', video: { url: 'https://v' } }),
      failed: json({ request_id: 'r1', status: 'failed', error: 'boom' }),
      nsfw: json({ request_id: 'r1', status: 'nsfw' }),
    };
    for (const [outcome, answer] of Object.entries(outcomes)) {
      const { gateway, ledger } = setup(
        answers((call) => (call.url.endsWith('/status') ? answer : undefined)),
        ['higgsfield'],
        DECISION_3,
      );
      const job = await gateway.submit(shot('k', outcome));
      expect((await ledger.counts('higgsfield', outcome)).experimentUsd).toBe(0.4708);
      await gateway.refresh(job.id);
      const counted = (await ledger.counts('higgsfield', outcome)).experimentUsd;
      expect([outcome, counted]).toEqual([outcome, outcome === 'completed' ? 0.4708 : 0]);
    }
  });

  it('gives back a request Higgsfield refused, and keeps one that may have been charged', async () => {
    const refusedAtSubmit = setup(
      (call) =>
        call.url.includes('/estimate/') ? json(seedanceText) : json({ detail: 'bad' }, 422),
      ['higgsfield'],
      DECISION_3,
    );
    const refusedJob = await refusedAtSubmit.gateway.submit(shot('k', 'refused'));
    expect(refusedJob.status).toBe('failed');
    expect((await refusedAtSubmit.ledger.counts('higgsfield', 'refused')).experimentUsd).toBe(0);

    const noAnswer = setup(
      (call) => (call.url.includes('/estimate/') ? json(seedanceText) : 'network-error'),
      ['higgsfield'],
      DECISION_3,
    );
    const lost = await noAnswer.gateway.submit(shot('k', 'lost'));
    expect(lost.status).toBe('ambiguous');
    expect((await noAnswer.ledger.counts('higgsfield', 'lost')).experimentUsd).toBe(0.4708);
  });

  it('gives back a request canceled in the queue at the time limit', async () => {
    const { gateway, ledger } = setup(
      answers((call) =>
        call.url.endsWith('/status') ? json({ request_id: 'r1', status: 'queued' }) : json({}),
      ),
      ['higgsfield'],
      DECISION_3,
    );
    const job = await gateway.submit(shot('k', 'slow'));
    const done = await gateway.waitFor(job.id, { timeoutMs: 5_000 });
    expect(done.status).toBe('canceled');
    expect((await ledger.counts('higgsfield', 'slow')).experimentUsd).toBe(0);
  });

  it('does not fall back to fal, which has no budget, and says why', async () => {
    const { gateway, calls } = setup(
      answers((call) =>
        call.url.endsWith('/status') ? json({ request_id: 'r1', status: 'failed' }) : undefined,
      ),
      ['higgsfield', 'fal'],
      DECISION_3,
    );
    const job = await gateway.submit(shot('k', 'fails'));
    const failed = await gateway.refresh(job.id);
    expect(failed.status).toBe('failed');
    expect(failed.fallbackSkipped).toBe(
      'BUDGET_NOT_SET: No budget for fal, so it is not used for paid requests',
    );
    expect(
      calls.some((c) => c.url.startsWith('https://queue.fal.run/') && c.method === 'POST'),
    ).toBe(false);
  });

  it('records text spend by experiment, outside every limit', async () => {
    const ledger = new MemorySpendLedger();
    const gateway = new Gateway({
      models: MODELS,
      providers: {},
      store: new MemoryJobStore(),
      textModels: TEXT_MODELS,
      textProviders: {
        anthropic: {
          id: 'anthropic',
          complete: async () => ({
            text: '{}',
            stopReason: 'end_turn',
            usage: { input: 100, output: 2000, cacheWrite: 0, cacheRead: 4000 },
          }),
        },
      },
      budget: { ledger, limits: DECISION_3 },
    });
    await gateway.text('anthropic-sonnet-5.5', {
      system: 's',
      prompt: 'p',
      maxTokens: 100,
      experiment: '0.6',
    });
    expect((await ledger.summary()).experiments).toEqual([
      { experiment: '0.6', countedUsd: 0.0206, lines: 1 },
    ]);
    expect(await ledger.counts('anthropic', '0.6')).toEqual({ providerUsd: 0, experimentUsd: 0 });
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
