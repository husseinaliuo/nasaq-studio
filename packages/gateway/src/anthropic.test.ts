import { describe, expect, it } from 'vitest';
import { Gateway, tokenCost } from './gateway';
import { anthropicProvider } from './providers/anthropic';
import { MODELS, TEXT_MODELS } from './registry';
import { MemoryJobStore } from './store';

// Every call here goes to a fake fetch. Nothing reaches Anthropic.

type Seen = { url: string; headers: Headers; body: Record<string, unknown> };

const reply = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'request-id': 'req_011', ...headers },
  });

const message = (text: string, stopReason = 'end_turn') => ({
  id: 'msg_1',
  type: 'message',
  role: 'assistant',
  model: 'claude-sonnet-5-5',
  // Thinking comes first on Sonnet 5.5; its text is empty by default.
  content: [
    { type: 'thinking', thinking: '', signature: 'sig' },
    { type: 'text', text },
  ],
  stop_reason: stopReason,
  usage: {
    input_tokens: 1000,
    output_tokens: 2000,
    cache_creation_input_tokens: 3000,
    cache_read_input_tokens: 4000,
  },
});

function setup(answers: Array<Response | (() => Response)>) {
  const seen: Seen[] = [];
  const sleeps: number[] = [];
  const fetch = async (url: string, init?: RequestInit) => {
    seen.push({
      url,
      headers: new Headers(init?.headers),
      body: JSON.parse(String(init?.body)) as Record<string, unknown>,
    });
    const next = answers.shift();
    if (!next) throw new Error('no more answers');
    return typeof next === 'function' ? next() : next;
  };
  const gateway = new Gateway({
    models: MODELS,
    providers: {},
    store: new MemoryJobStore(),
    textModels: TEXT_MODELS,
    textProviders: { anthropic: anthropicProvider({ apiKey: 'sk-ant-test-key', fetch }) },
    sleep: async (ms) => {
      sleeps.push(ms);
    },
  });
  return { gateway, seen, sleeps };
}

const request = {
  system: 'You write short Iraqi comedy sketches.',
  prompt: 'The idea: waiting for the national grid in summer.',
  jsonSchema: {
    type: 'object',
    properties: { title: { type: 'string' } },
    required: ['title'],
    additionalProperties: false,
  },
  maxTokens: 16000,
};

describe('Anthropic text requests', () => {
  it('asks in the form Sonnet 5.5 accepts: structured output, cached instructions, no sampling knobs', async () => {
    const { gateway, seen } = setup([reply(message('{"title":"x"}'))]);
    await gateway.text('anthropic-sonnet-5.5', request);

    const [call] = seen;
    expect(call!.url).toBe('https://api.anthropic.com/v1/messages');
    expect(call!.headers.get('x-api-key')).toBe('sk-ant-test-key');
    expect(call!.headers.get('anthropic-version')).toBe('2026-10-21');
    expect(call!.body).toEqual({
      model: 'claude-sonnet-5-5',
      max_tokens: 16000,
      system: [
        {
          type: 'text',
          text: 'You write short Iraqi comedy sketches.',
          cache_control: { type: 'ephemeral' },
        },
      ],
      messages: [{ role: 'user', content: 'The idea: waiting for the national grid in summer.' }],
      output_config: { format: { type: 'json_schema', schema: request.jsonSchema } },
    });
    // Rejected by Sonnet 5.5 with a 400: a forced tool_choice, temperature, top_p, top_k.
    for (const key of ['tool_choice', 'tools', 'temperature', 'top_p', 'top_k']) {
      expect(call!.body).not.toHaveProperty(key);
    }
  });

  it('reads the text after the thinking block and prices the tokens, cache included', async () => {
    const { gateway } = setup([reply(message('{"title":"x"}'))]);
    const result = await gateway.text('anthropic-sonnet-5.5', request);
    expect(result).toEqual({
      text: '{"title":"x"}',
      stopReason: 'end_turn',
      usage: { input: 1000, output: 2000, cacheWrite: 3000, cacheRead: 4000 },
      requestId: 'req_011',
      modelId: 'anthropic-sonnet-5.5',
      // 1000 × 2 + 2000 × 10 + 3000 × 2.5 + 4000 × 0.1 = 29,900 per million = 0.0299 USD
      costUsd: 0.0299,
      attempts: 1,
    });
  });

  it('returns a refusal or a cut-off answer as it is, already costed', async () => {
    const { gateway } = setup([reply(message('', 'refusal'))]);
    const result = await gateway.text('anthropic-sonnet-5.5', request);
    expect(result).toMatchObject({ stopReason: 'refusal', costUsd: 0.0299 });
  });

  it('waits and tries again when Anthropic is overloaded (529)', async () => {
    const { gateway, sleeps } = setup([
      reply({ type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }, 529, {
        'retry-after': '2',
      }),
      reply(message('{"title":"x"}')),
    ]);
    const result = await gateway.text('anthropic-sonnet-5.5', request);
    expect(result.attempts).toBe(2);
    expect(sleeps).toEqual([2000]);
  });

  it.each([
    [403, 'permission_error', 'Not allowed', 'AUTH'],
    [
      400,
      'invalid_request_error',
      'Your credit balance is too low to access the API.',
      'INSUFFICIENT_FUNDS',
    ],
    [400, 'invalid_request_error', 'output_config.format: Schema is too complex', 'INVALID_INPUT'],
    [401, 'authentication_error', 'invalid x-api-key', 'AUTH'],
  ])('maps HTTP %i %s to %s, keeping Anthropic request id', async (status, type, text, code) => {
    const { gateway } = setup([reply({ type: 'error', error: { type, message: text } }, status)]);
    const error = await gateway.text('anthropic-sonnet-5.5', request).catch((e: unknown) => e);
    expect(error).toMatchObject({ code, httpStatus: status, correlationId: 'req_011' });
    expect((error as Error).message).toBe(`Anthropic ${type}: ${text}`);
  });

  it('stops after three tries of a temporary error', async () => {
    const overloaded = () =>
      reply({ type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }, 529);
    const { gateway, sleeps } = setup([overloaded, overloaded, overloaded]);
    await expect(gateway.text('anthropic-sonnet-5.5', request)).rejects.toMatchObject({
      code: 'UNAVAILABLE',
    });
    expect(sleeps).toEqual([1000, 2000]);
  });

  it('refuses an unknown model and a provider without a key', async () => {
    const { gateway } = setup([]);
    await expect(gateway.text('nope', request)).rejects.toMatchObject({ code: 'UNKNOWN_MODEL' });
    const noKey = new Gateway({
      models: MODELS,
      providers: {},
      store: new MemoryJobStore(),
      textModels: TEXT_MODELS,
    });
    await expect(noKey.text('anthropic-sonnet-5.5', request)).rejects.toMatchObject({
      code: 'PROVIDER_NOT_CONFIGURED',
    });
  });

  it('calls an answer without content a bad response', async () => {
    const { gateway } = setup([reply({ type: 'message' })]);
    await expect(gateway.text('anthropic-sonnet-5.5', request)).rejects.toMatchObject({
      code: 'BAD_RESPONSE',
    });
  });
});

describe('tokenCost', () => {
  it('prices a typical scenario call: cached instructions, about 4,000 tokens out', () => {
    const sonnet = TEXT_MODELS[0]!;
    // 3,500 cached instruction tokens read, 150 new input tokens, 4,000 out (thinking + JSON).
    expect(tokenCost(sonnet, { input: 150, output: 4000, cacheWrite: 0, cacheRead: 3500 })).toBe(
      0.04065,
    );
  });
});
