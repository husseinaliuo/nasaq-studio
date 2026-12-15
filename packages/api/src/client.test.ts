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

describe('writing a scenario', () => {
  const project = {
    id: 'p1',
    idea: 'فكرة',
    status: 'draft',
    characters: [],
    shots: [],
    createdAt: '2026-12-15T10:00:00.000Z',
  };
  const ndjson = (events: unknown[], split = 7) => {
    const text = events.map((e) => `${JSON.stringify(e)}\n`).join('');
    const bytes = new TextEncoder().encode(text);
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        // Cut anywhere, even inside a line or a letter, as a network does.
        for (let i = 0; i < bytes.length; i += split) controller.enqueue(bytes.slice(i, i + split));
        controller.close();
      },
    });
    return new Response(body, { headers: { 'content-type': 'application/x-ndjson' } });
  };

  it('passes each preview on as it comes, then returns the draft', async () => {
    const preview = { type: 'preview', answer: 1, title: 'انتظار', characters: [], lines: [] };
    const fetchMock = vi.fn(async () =>
      ndjson([{ type: 'started', id: 'p1' }, preview, { type: 'done', project }]),
    );
    const api = createApiClient({
      baseUrl: 'https://api.test',
      fetch: fetchMock,
      getToken: () => 't',
    });
    const previews: unknown[] = [];
    const started: string[] = [];
    const result = await api.projects.write('فكرة', {
      onPreview: (p) => previews.push(p),
      onStarted: (id) => started.push(id),
    });
    expect(result).toEqual({ ok: true, data: project });
    expect(previews).toEqual([preview]);
    expect(started).toEqual(['p1']);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.test/api/projects');
    expect(JSON.parse(String(init.body))).toEqual({ idea: 'فكرة' });
  });

  it('returns the code of an error in the stream, with the saved project', async () => {
    const refused = { ...project, status: 'refused', refusalReason: 'real_person' };
    const api = createApiClient({
      baseUrl: '',
      fetch: async () => ndjson([{ type: 'error', code: 'SCENARIO_REFUSED', project: refused }]),
    });
    expect(await api.projects.write('فكرة')).toEqual({
      ok: false,
      code: 'SCENARIO_REFUSED',
      project: refused,
    });
  });

  it('returns a plain error, and calls a stream that stops early a network failure', async () => {
    const limited = createApiClient({
      baseUrl: '',
      fetch: async () => Response.json({ error: { code: 'TOO_MANY_SCENARIOS' } }, { status: 429 }),
    });
    expect(await limited.projects.write('فكرة')).toEqual({
      ok: false,
      code: 'TOO_MANY_SCENARIOS',
      status: 429,
    });
    const cut = createApiClient({
      baseUrl: '',
      fetch: async () => ndjson([{ type: 'started', id: 'p1' }]),
    });
    expect(await cut.projects.write('فكرة')).toEqual({ ok: false, code: 'network' });
  });

  it('keeps the problems of each line when an edit is refused', async () => {
    const problems = [{ n: 2, code: 'TOO_LONG', seconds: 4, needsSeconds: 6.1, maxWords: 5 }];
    const fetchMock = vi.fn(async () =>
      Response.json({ error: { code: 'INVALID_LINES', problems } }, { status: 400 }),
    );
    const api = createApiClient({ baseUrl: '', fetch: fetchMock });
    expect(await api.projects.editLines('p1', [{ n: 2, line: 'طويلة' }])).toEqual({
      ok: false,
      code: 'INVALID_LINES',
      status: 400,
      problems,
    });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/projects/p1/lines');
    expect(init.method).toBe('PATCH');
  });

  it('sends a scenario the user wrote, and keeps what to fix apart from line edits', async () => {
    const problems = [{ code: 'LINE_COUNT', min: 2, max: 3 }];
    const fetchMock = vi.fn(async () =>
      Response.json({ error: { code: 'INVALID_OWN', problems } }, { status: 400 }),
    );
    const api = createApiClient({ baseUrl: '', fetch: fetchMock });
    const input = {
      place: 'مطبخ',
      characters: [{ name: 'أم علي' }],
      lines: [{ speaker: 'a' as const, line: 'هلو' }],
    };
    expect(await api.projects.writeOwn(input)).toEqual({
      ok: false,
      code: 'INVALID_OWN',
      status: 400,
      ownProblems: problems,
    });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/projects/own');
    expect(JSON.parse(String(init.body))).toEqual(input);
  });

  it('keeps the project that comes with a refusal', async () => {
    const project = { id: 'p1', status: 'refused', refusalReason: 'real_person' };
    const fetchMock = vi.fn(async () =>
      Response.json({ error: { code: 'SCENARIO_REFUSED', project } }, { status: 422 }),
    );
    const api = createApiClient({ baseUrl: '', fetch: fetchMock });
    const result = await api.projects.writeOwn({ place: 'x', characters: [], lines: [] });
    expect(result).toMatchObject({ ok: false, code: 'SCENARIO_REFUSED', project });
  });
});
