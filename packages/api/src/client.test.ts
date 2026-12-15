import { describe, expect, it, vi } from 'vitest';
import { createApiClient } from './client';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('the API client', () => {
  it('sends the token and the native header, and returns the data', async () => {
    const fetch = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async () =>
      json(200, { user: { id: 'u1', phone: '0770 123 4567', name: null } }),
    );
    const api = createApiClient({
      baseUrl: 'https://api.test',
      native: true,
      getToken: async () => 'tok',
      fetch: fetch as unknown as typeof globalThis.fetch,
    });
    const r = await api.auth.me();
    expect(r).toEqual({
      ok: true,
      data: { user: { id: 'u1', phone: '0770 123 4567', name: null } },
    });
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe('https://api.test/api/auth/me');
    expect(init!.headers).toMatchObject({
      authorization: 'Bearer tok',
      'x-nasaq-client': 'native',
    });
    expect(init!.credentials).toBe('omit');
  });

  it('turns API errors into their codes, and unknown ones into "server"', async () => {
    const answers = [
      json(400, { error: { code: 'WRONG_CODE' } }),
      json(500, { error: { code: 'INTERNAL' } }),
      new Response('oops', { status: 502 }),
    ];
    const api = createApiClient({
      baseUrl: '',
      fetch: (async () => answers.shift()!) as unknown as typeof globalThis.fetch,
    });
    expect(await api.auth.verifyCode('07701234567', '123456')).toEqual({
      ok: false,
      code: 'WRONG_CODE',
      status: 400,
    });
    expect(await api.auth.me()).toMatchObject({ ok: false, code: 'server' });
    expect(await api.auth.me()).toMatchObject({ ok: false, code: 'server' });
  });

  it('says "network" when there is no connection or it takes too long', async () => {
    const offline = createApiClient({
      baseUrl: '',
      fetch: (async () => {
        throw new TypeError('Network request failed');
      }) as unknown as typeof globalThis.fetch,
    });
    expect(await offline.auth.requestCode('07701234567')).toEqual({ ok: false, code: 'network' });

    const slow = createApiClient({
      baseUrl: '',
      timeoutMs: 10,
      fetch: ((_url: string, init?: RequestInit) =>
        new Promise((_, reject) =>
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted'))),
        )) as unknown as typeof globalThis.fetch,
    });
    expect(await slow.auth.me()).toEqual({ ok: false, code: 'network' });
  });

  it('uses the cookie on the web', async () => {
    const fetch = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async () =>
      json(200, { signedOut: true }),
    );
    const api = createApiClient({
      baseUrl: '',
      fetch: fetch as unknown as typeof globalThis.fetch,
    });
    await api.auth.signOut();
    const init = fetch.mock.calls[0]![1]!;
    expect(init.credentials).toBe('same-origin');
    expect(init.headers).not.toHaveProperty('authorization');
    expect(init.headers).not.toHaveProperty('x-nasaq-client');
  });
});
