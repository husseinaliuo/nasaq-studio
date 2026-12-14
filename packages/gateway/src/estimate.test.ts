import { describe, expect, it } from 'vitest';
import { describeRaw, parseEstimate } from './estimate';
import { higgsfieldProvider } from './providers/higgsfield';

describe('parseEstimate', () => {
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
    expect(parseEstimate(body)).toEqual(expected);
  });

  it.each([
    ['credits only', { credits: '8' }],
    ['an error-like body', { detail: 'Not supported' }],
    ['a negative amount', { usd: '-1' }],
    ['text', 'OK'],
    ['nothing', null],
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
  const answerWith = (body: unknown) => async () =>
    new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });

  it('asks for JSON and reads the dollars and credits', async () => {
    let accept: string | null = null;
    const provider = higgsfieldProvider({
      apiKey: 'key-id:key-secret-0123456789',
      fetch: async (_url, init) => {
        accept = new Headers(init?.headers).get('accept');
        return new Response(JSON.stringify({ credits: '7.500', usd: '0.470' }));
      },
    });
    expect(await provider.estimate!('bytedance/seedance-2.5/image-to-video', {})).toEqual({
      usd: 0.47,
      credits: 7.5,
    });
    expect(accept).toBe('application/json');
  });

  it('reports the raw answer, without the key, when it has no dollar amount', async () => {
    const provider = higgsfieldProvider({
      apiKey: 'key-id-01234567:key-secret-0123456789',
      fetch: answerWith({ credits: '8', note: 'key-secret-0123456789' }),
    });
    const error = await provider.estimate!('alibaba/wan-3.0/image-to-video', {}).catch(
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
    const error = await provider.estimate!('kling-video/v3.0/std/image-to-video', {}).catch(
      (e: unknown) => e,
    );
    expect(error).toMatchObject({ code: 'BAD_RESPONSE', correlationId: 'corr-42' });
    const raw = (error as { raw: string }).raw;
    expect(raw).toContain(
      'HTTP 200 text/html (after a redirect to https://platform.example/estimate/x?[signature removed])',
    );
    expect(raw).not.toContain('token=abc');
  });
});
