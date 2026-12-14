import { describe, expect, it } from 'vitest';
import { describeRaw, parseEstimate, readEstimate, type PriceContext } from './estimate';
import { higgsfieldProvider } from './providers/higgsfield';
import { HIGGSFIELD_ESTIMATE_ANSWERS } from './testing';

// The three answers exactly as Higgsfield sent them (Staging price check run 49288059694).
const SEEDANCE = HIGGSFIELD_ESTIMATE_ANSWERS['bytedance/seedance-2.5/image-to-video'];
const WAN = HIGGSFIELD_ESTIMATE_ANSWERS['alibaba/wan-3.0/image-to-video'];
const KLING = HIGGSFIELD_ESTIMATE_ANSWERS['kling-video/v3.0/std/image-to-video'];

describe('the rate texts Higgsfield sends', () => {
  it.each([
    {
      model: 'Seedance',
      answer: SEEDANCE,
      resolution: '480p',
      withAudio: true,
      seconds: 5,
      rate: 0.1177,
      usd: 0.5885,
    },
    {
      model: 'Seedance',
      answer: SEEDANCE,
      resolution: '720p',
      withAudio: true,
      seconds: 5,
      rate: 0.2647,
      usd: 1.3235,
    },
    {
      model: 'Seedance',
      answer: SEEDANCE,
      resolution: '1080p',
      withAudio: false,
      seconds: 15,
      rate: 0.6518,
      usd: 9.777,
    },
    // 4K comes after a comma, the others after a semicolon.
    {
      model: 'Seedance',
      answer: SEEDANCE,
      resolution: '4K',
      withAudio: true,
      seconds: 4,
      rate: 1.1052,
      usd: 4.4208,
    },
    {
      model: 'Wan',
      answer: WAN,
      resolution: '480p',
      withAudio: true,
      seconds: 5,
      rate: 0.0375,
      usd: 0.1875,
    },
    {
      model: 'Wan',
      answer: WAN,
      resolution: '720p',
      withAudio: false,
      seconds: 5,
      rate: 0.075,
      usd: 0.375,
    },
    {
      model: 'Wan',
      answer: WAN,
      resolution: '1080p',
      withAudio: true,
      seconds: 10,
      rate: 0.15,
      usd: 1.5,
    },
    {
      model: 'Kling',
      answer: KLING,
      resolution: '720p',
      withAudio: true,
      seconds: 5,
      rate: 0.1071,
      usd: 0.5355,
    },
    {
      model: 'Kling',
      answer: KLING,
      resolution: '720p',
      withAudio: false,
      seconds: 5,
      rate: 0.0714,
      usd: 0.357,
    },
    {
      model: 'Kling',
      answer: KLING,
      resolution: '720p',
      withAudio: true,
      seconds: 15,
      rate: 0.1071,
      usd: 1.6065,
    },
  ])(
    '$model $resolution, audio $withAudio, $seconds s = $usd USD',
    ({ answer, resolution, withAudio, seconds, rate, usd }) => {
      expect(readEstimate(answer, { seconds, resolution, withAudio })).toEqual({
        ok: true,
        estimate: { usd, basis: 'rate_text', ratePerSecondUsd: rate },
      });
    },
  );

  it.each<{ name: string; answer: unknown; context: PriceContext; reason: string }>([
    {
      name: 'Kling at 480p: its text covers 720p only',
      answer: KLING,
      context: { seconds: 5, resolution: '480p', withAudio: true },
      reason: 'the price text covers 720p only; the request is 480p',
    },
    {
      name: 'a resolution the text does not list',
      answer: SEEDANCE,
      context: { seconds: 5, resolution: '360p', withAudio: true },
      reason: 'the price text has no rate for 360p (it lists 480p, 720p, 1080p, 4K)',
    },
    {
      name: 'Kling without saying whether audio is on',
      answer: KLING,
      context: { seconds: 5, resolution: '720p' },
      reason: 'the request does not say whether audio is on',
    },
    {
      name: 'no duration',
      answer: WAN,
      context: { resolution: '480p', withAudio: true },
      reason: 'the request needs a whole number of seconds (got undefined)',
    },
    {
      name: 'a fraction of a second, since the text does not say how it rounds',
      answer: WAN,
      context: { seconds: 4.5, resolution: '480p', withAudio: true },
      reason: 'the request needs a whole number of seconds (got 4.5)',
    },
    {
      name: 'no resolution',
      answer: SEEDANCE,
      context: { seconds: 5, withAudio: true },
      reason: 'the request has no resolution',
    },
  ])('refuses to guess: $name', ({ answer, context, reason }) => {
    expect(readEstimate(answer, context)).toEqual({ ok: false, code: 'PRICE_UNCLEAR', reason });
  });
});

describe('a rate text that changes is refused, never guessed', () => {
  const text = SEEDANCE.pricing_description;
  const context: PriceContext = { seconds: 5, resolution: '480p', withAudio: true };

  it.each([
    {
      change: 'an extra dollar amount it cannot place',
      text: `${text} Audio adds $0.0200 per second.`,
      reason: 'the price text has 5 dollar amounts and only 4 could be read',
    },
    {
      change: 'no "selected rate × output duration in seconds"',
      text: text.replace(' Total price = selected rate × output duration in seconds.', ''),
      reason:
        'the price text does not say "Total price = selected rate × output duration in seconds"',
    },
    {
      change: 'a minimum duration',
      text: `${text} Minimum billable duration: 5 seconds.`,
      reason: 'the price text mentions "Minimum", which this reader does not handle',
    },
    {
      change: 'rounding',
      text: `${text} Durations are rounded up.`,
      reason: 'the price text mentions "rounded", which this reader does not handle',
    },
    {
      change: 'the same resolution twice',
      text: text.replace('720p: $0.2647', '480p: $0.2647'),
      reason: 'the price text gives two rates for 480p',
    },
    {
      change: 'a number with a thousands comma',
      text: text.replace('$0.1177', '$1,177.00'),
      reason: 'the price text has an unclear amount "$1,177.00"',
    },
    {
      change: 'rates in credits instead of dollars',
      text: 'Standard self-serve rates in credits per video second: 480p: 2 credits; 720p: 4 credits. Total price = selected rate × output duration in seconds.',
      reason: 'the price text has no per-second rate in dollars',
    },
    {
      change: 'audio mentioned without a rate',
      text: `${text} Audio is billed separately.`,
      reason: 'the price text mentions audio but gives no rate for it',
    },
    {
      change: 'rates by resolution and by audio together',
      text: `${KLING.pricing_description} 1080p: $0.2000.`,
      reason: 'the price text mixes rates by resolution with rates by audio',
    },
  ])('$change', ({ text: changed, reason }) => {
    expect(readEstimate({ type: 'description', pricing_description: changed }, context)).toEqual({
      ok: false,
      code: 'PRICE_UNCLEAR',
      reason,
    });
  });
});

describe('readEstimate', () => {
  const context: PriceContext = { seconds: 5, resolution: '480p', withAudio: true };

  it('takes an amount over a rate text when the answer has both', () => {
    expect(readEstimate({ ...SEEDANCE, usd: '0.47' }, context)).toEqual({
      ok: true,
      estimate: { usd: 0.47, basis: 'quote' },
    });
  });

  it.each([
    [
      'a "description" without its text',
      { type: 'description' },
      'the answer is a "description" without a pricing_description text',
    ],
    [
      'an answer with neither',
      { detail: 'Not supported' },
      'no dollar amount or price text in the answer',
    ],
  ])('calls %s a bad answer', (_name, body, reason) => {
    expect(readEstimate(body, context)).toEqual({ ok: false, code: 'BAD_RESPONSE', reason });
  });
});

describe('parseEstimate (amounts, as the billing docs show them)', () => {
  it.each([
    ['the first documented answer', { usd: '0.094' }, { usd: 0.094 }],
    ['the answer with credits', { credits: '1.500', usd: '0.094' }, { usd: 0.094, credits: 1.5 }],
    ['numbers instead of strings', { usd: 0.47, credits: 7.5 }, { usd: 0.47, credits: 7.5 }],
    ['a nested estimate', { estimate: { usd: '0.5', credits: '8' } }, { usd: 0.5, credits: 8 }],
    ['a deeper nesting', { data: { cost: { usd: '0.2' } } }, { usd: 0.2 }],
    ['another dollar field name', { price_usd: '0.31' }, { usd: 0.31 }],
    ['a bare number', 0.3, { usd: 0.3 }],
    ['a bare numeric string', '0.25', { usd: 0.25 }],
  ])('reads %s', (_name, body, expected) => {
    expect(parseEstimate(body)).toEqual({ ...expected, basis: 'quote' });
  });

  it.each([
    ['credits only', { credits: '8' }],
    ['an error-like body', { detail: 'Not supported' }],
    ['a negative amount', { usd: '-1' }],
    ['text', 'OK'],
    ['nothing', null],
    ['a rate text', SEEDANCE],
  ])('finds no dollar amount in %s', (_name, body) => {
    expect(parseEstimate(body)).toBeUndefined();
  });
});

describe('describeRaw', () => {
  it('removes secrets and URL signatures, and keeps it short', () => {
    const raw = describeRaw(
      {
        status: 200,
        contentType: 'application/json',
        body: {
          echo: 'key-id:key-secret-0123456789',
          url: 'https://cdn.example/a.mp4?X-Amz-Signature=abc',
        },
      },
      ['key-id:key-secret-0123456789'],
      120,
    );
    expect(raw).toContain('HTTP 200 application/json');
    expect(raw).not.toContain('key-secret');
    expect(raw).not.toContain('X-Amz-Signature');
    expect(raw).toContain('https://cdn.example/a.mp4?[signature removed]');
  });
});

describe('Higgsfield estimate', () => {
  const answerWith =
    (body: unknown, headers: Record<string, string> = {}) =>
    async () =>
      new Response(JSON.stringify(body), {
        headers: { 'content-type': 'application/json', ...headers },
      });
  const context: PriceContext = { seconds: 5, resolution: '720p', withAudio: true };

  it('asks for JSON and prices the rate text Higgsfield really sends', async () => {
    let accept: string | null = null;
    const provider = higgsfieldProvider({
      apiKey: 'key-id:key-secret-0123456789',
      fetch: async (_url, init) => {
        accept = new Headers(init?.headers).get('accept');
        return new Response(JSON.stringify(SEEDANCE), {
          headers: { 'content-type': 'application/json' },
        });
      },
    });
    expect(await provider.estimate!('bytedance/seedance-2.5/image-to-video', {}, context)).toEqual({
      usd: 1.3235,
      basis: 'rate_text',
      ratePerSecondUsd: 0.2647,
    });
    expect(accept).toBe('application/json');
  });

  it('still reads an amount with credits, as the billing docs show it', async () => {
    const provider = higgsfieldProvider({
      apiKey: 'key-id:key-secret-0123456789',
      fetch: answerWith({ credits: '7.500', usd: '0.470' }),
    });
    expect(await provider.estimate!('bytedance/seedance-2.5/image-to-video', {}, context)).toEqual({
      usd: 0.47,
      basis: 'quote',
      credits: 7.5,
    });
  });

  it('says clearly why it will not price a request, with the raw answer and no key', async () => {
    const provider = higgsfieldProvider({
      apiKey: 'key-id-01234567:key-secret-0123456789',
      fetch: answerWith(KLING, { 'x-correlation-id': 'corr-7' }),
    });
    const error = await provider.estimate!(
      'kling-video/v3.0/std/image-to-video',
      {},
      { ...context, resolution: '480p' },
    ).catch((e: unknown) => e);
    expect(error).toMatchObject({
      code: 'PRICE_UNCLEAR',
      httpStatus: 200,
      correlationId: 'corr-7',
    });
    expect((error as Error).message).toBe(
      'Higgsfield estimate: the price text covers 720p only; the request is 480p',
    );
    expect((error as { raw: string }).raw).toContain('audio off (sound=off): $0.0714');
  });

  it('reports the raw answer, without the key, when it has no price at all', async () => {
    const provider = higgsfieldProvider({
      apiKey: 'key-id-01234567:key-secret-0123456789',
      fetch: answerWith({ credits: '8', note: 'key-secret-0123456789' }),
    });
    const error = await provider.estimate!('alibaba/wan-3.0/image-to-video', {}, context).catch(
      (e: unknown) => e,
    );
    expect(error).toMatchObject({ code: 'BAD_RESPONSE', httpStatus: 200 });
    const raw = (error as { raw: string }).raw;
    expect(raw).toContain('"credits":"8"');
    expect(raw).not.toContain('key-secret');
    expect(raw).not.toContain('key-id-01234567');
  });

  it('says where a redirect led, and keeps the correlation id for Higgsfield support', async () => {
    const provider = higgsfieldProvider({
      apiKey: 'key-id-01234567:key-secret-0123456789',
      fetch: async () => {
        const res = new Response('<!doctype html><title>Docs</title>', {
          headers: { 'content-type': 'text/html', 'x-correlation-id': 'corr-42' },
        });
        Object.defineProperty(res, 'redirected', { value: true });
        Object.defineProperty(res, 'url', {
          value: 'https://platform.example/estimate/x?token=abc',
        });
        return res;
      },
    });
    const error = await provider.estimate!(
      'kling-video/v3.0/std/image-to-video',
      {},
      context,
    ).catch((e: unknown) => e);
    expect(error).toMatchObject({ code: 'BAD_RESPONSE', correlationId: 'corr-42' });
    const raw = (error as { raw: string }).raw;
    expect(raw).toContain(
      'HTTP 200 text/html (after a redirect to https://platform.example/estimate/x?[signature removed])',
    );
    expect(raw).not.toContain('token=abc');
  });
});
