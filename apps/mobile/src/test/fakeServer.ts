/**
 * A stand-in for the sign-in API, so the screens can be tested end to end without a network.
 * It answers like apps/studio/src/worker/routes/auth.ts does for a native client.
 */
import { findPackByProductId, PRICING, type IapCatalogResponse } from '@nasaq/api';
import type {
  AuthUser,
  CharacterView,
  CreditsResponse,
  GenerationView,
  ProjectStreamEvent,
  ProjectSummary,
  ProjectView,
  VideoListItem,
} from '@nasaq/api';

export const USER: AuthUser = { id: 'u1', phone: '0770 123 4567', name: null };
export const TOKEN = 'a'.repeat(43);
export const GOOD_CODE = '123456';

/** What a new account has after its first sign-in: the trial credits. */
export const NEW_ACCOUNT_CREDITS: CreditsResponse = {
  balance: 16,
  history: [
    {
      id: 'l1',
      delta: 16,
      reason: 'trial',
      item: 'video',
      balanceAfter: 16,
      createdAt: '2026-12-15T09:00:00.000Z',
    },
  ],
};

/** A draft as the server returns it after writing (the test fixture's scenario). */
export const DRAFT: ProjectView = {
  id: 'p1',
  idea: 'واحد ينتظر الوطنية بعز الصيف',
  templateId: 'tahshish',
  status: 'draft',
  title: 'انتظار الوطنية',
  logline: 'عائلة تشغّل كل شي لحظة ما تجي الوطنية، فتطفي.',
  totalSeconds: 15,
  characters: [
    { id: 'a', name: 'أبو حمودي' },
    { id: 'b', name: 'حمودي' },
  ],
  shots: [
    {
      n: 1,
      kind: 'talk',
      seconds: 5,
      speaker: 'a',
      line: 'حمودي، الوطنية راح تجي هسه!',
      maxWords: 6,
    },
    {
      n: 2,
      kind: 'talk',
      seconds: 4,
      speaker: 'b',
      line: 'شغّلت المبردة والسبلت والغسالة!',
      maxWords: 5,
    },
    { n: 3, kind: 'silent', seconds: 2 },
    { n: 4, kind: 'talk', seconds: 4, speaker: 'a', line: 'إجت وشافتنا، ورجعت.', maxWords: 5 },
  ],
  estimate: {
    tiers: [
      { id: 'fast', credits: 14 },
      { id: 'best', credits: 20 },
    ],
    balance: 16,
  },
  createdAt: '2026-12-15T10:00:00.000Z',
};

/** A video of DRAFT, just started with the fast tier. */
export const GENERATION: GenerationView = {
  id: 'g1',
  projectId: 'p1',
  tier: 'fast',
  aspectRatio: '9:16',
  seconds: 15,
  status: 'queued',
  credits: 14,
  createdAt: '2026-12-15T10:05:00.000Z',
};

/** The stream POST /api/projects sends for DRAFT: two previews, then the draft. */
export const WRITE_EVENTS: ProjectStreamEvent[] = [
  { type: 'started', id: 'p1' },
  { type: 'preview', answer: 1, characters: [], lines: [] },
  {
    type: 'preview',
    answer: 1,
    title: 'انتظار الوطنية',
    characters: DRAFT.characters,
    lines: [{ n: 1, speaker: 'a', line: 'حمودي، الوطنية راح تجي هسه!' }],
  },
  { type: 'done', project: DRAFT },
];

export const ndjson = (events: unknown[]) =>
  new Response(events.map((e) => `${JSON.stringify(e)}\n`).join(''), {
    headers: { 'content-type': 'application/x-ndjson' },
  });

type Override = (path: string, init: RequestInit) => Response | undefined;

export interface FakeServer {
  calls: { path: string; method: string; body: unknown; auth: string | null }[];
  /** Answer one path differently, e.g. to fail with an error code. */
  override(fn: Override): void;
  offline: boolean;
  /** What /api/credits answers for a signed-in user. */
  credits: CreditsResponse;
  /** What /api/iap/catalog answers. */
  iapCatalog: IapCatalogResponse;
  /** What POST /api/projects streams, and the saved project GET returns. */
  writeEvents: ProjectStreamEvent[];
  project: ProjectView;
  /** What GET /api/projects lists: the library, newest first. */
  projects: ProjectSummary[];
  /**
   * What GET /api/generations/:id answers, one after the other (the last one repeats), and
   * what POST generate starts. POST answers GENERATION_PAUSED when `paused` is set.
   */
  generations: GenerationView[];
  paused: boolean;
  /** Whether the user agreed to send their words to the AI providers; writing needs it. */
  consented: boolean;
  /** The saved characters /api/characters keeps. */
  characters: CharacterView[];
  /** What GET /api/generations lists: "my videos", newest first. */
  videos: VideoListItem[];
  /** Whether the account takes offers by notification, as /api/push/preferences keeps it. */
  offers: boolean;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const fail = (code: string, status: number) => json({ error: { code } }, status);

export function installFakeServer(): FakeServer {
  const server: FakeServer = {
    calls: [],
    offline: false,
    override: () => undefined,
    credits: NEW_ACCOUNT_CREDITS,
    iapCatalog: { packs: PRICING.packs, configured: { ios: false, android: false } },
    writeEvents: WRITE_EVENTS,
    project: DRAFT,
    projects: [],
    generations: [GENERATION],
    paused: false,
    consented: true,
    characters: [],
    videos: [],
    offers: false,
  };
  let made = 0;
  let polls = 0;
  let override: Override | undefined;
  server.override = (fn) => {
    override = fn;
  };
  global.fetch = jest.fn(async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(String(input));
    const path = url.pathname;
    const headers = new Headers(init.headers);
    const body: unknown = typeof init.body === 'string' ? JSON.parse(init.body) : undefined;
    server.calls.push({
      path,
      method: init.method ?? 'GET',
      body,
      auth: headers.get('authorization'),
    });
    if (server.offline) throw new TypeError('Network request failed');
    const custom = override?.(path, init);
    if (custom) return custom;
    const signedIn = headers.get('authorization') === `Bearer ${TOKEN}`;
    switch (path) {
      case '/api/auth/code':
        return json({ sent: true, phone: USER.phone });
      case '/api/auth/verify': {
        const sent = body as { code?: string; aiConsentVersion?: number };
        if (sent.code !== GOOD_CODE) return fail('WRONG_CODE', 400);
        // The consent ticked on the sign-in screen is kept with the sign-in.
        if (sent.aiConsentVersion) server.consented = true;
        return json({ user: USER, isNew: true, token: TOKEN });
      }
      case '/api/auth/me':
        return signedIn ? json({ user: USER }) : fail('SIGNED_OUT', 401);
      case '/api/credits':
        return signedIn ? json(server.credits) : fail('SIGNED_OUT', 401);
      case '/api/iap/catalog':
        return json(server.iapCatalog);
      case '/api/iap/verify': {
        if (!signedIn) return fail('SIGNED_OUT', 401);
        const req = body as { platform?: 'ios' | 'android'; productId?: string };
        const platform = req.platform ?? 'ios';
        if (!server.iapCatalog.configured[platform]) return fail('IAP_NOT_CONFIGURED', 503);
        const pack = findPackByProductId(req.productId ?? '');
        if (!pack) return fail('UNKNOWN_PRODUCT', 400);
        const nextBalance = server.credits.balance + pack.credits;
        server.credits = {
          balance: nextBalance,
          history: [
            {
              id: `iap-${Date.now()}`,
              delta: pack.credits,
              reason: 'purchase',
              item: 'pack',
              balanceAfter: nextBalance,
              createdAt: new Date().toISOString(),
            },
            ...server.credits.history,
          ],
        };
        return json({
          purchaseId: 'p-1',
          packId: pack.id,
          creditsAdded: pack.credits,
          balance: nextBalance,
          alreadyFulfilled: false,
        });
      }
      case '/api/projects':
        if (!signedIn) return fail('SIGNED_OUT', 401);
        if ((init.method ?? 'GET') === 'GET') return json({ projects: server.projects });
        return server.consented ? ndjson(server.writeEvents) : fail('CONSENT_REQUIRED', 403);
      case '/api/projects/own':
      case '/api/projects/text':
        if (!signedIn) return fail('SIGNED_OUT', 401);
        if (!server.consented) return fail('CONSENT_REQUIRED', 403);
        return json({ project: server.project }, 201);
      case '/api/consents':
      case '/api/consents/ai': {
        if (!signedIn) return fail('SIGNED_OUT', 401);
        if (init.method === 'POST') server.consented = true;
        if (init.method === 'DELETE') server.consented = false;
        return json({ aiProcessing: { granted: server.consented, version: 2 } });
      }
      case `/api/projects/${server.project.id}`:
        return signedIn ? json({ project: server.project }) : fail('SIGNED_OUT', 401);
      case `/api/projects/${server.project.id}/lines`: {
        if (!signedIn) return fail('SIGNED_OUT', 401);
        const edits = (body as { lines: { n: number; line: string }[] }).lines;
        server.project = {
          ...server.project,
          shots: server.project.shots.map((shot) => {
            const edit = edits.find((e) => e.n === shot.n);
            return edit ? { ...shot, line: edit.line } : shot;
          }),
        };
        return json({ project: server.project });
      }
      case `/api/projects/${server.project.id}/generate`: {
        if (!signedIn) return fail('SIGNED_OUT', 401);
        if (server.paused) return fail('GENERATION_PAUSED', 503);
        const generation = server.generations[0]!;
        server.project = { ...server.project, generation };
        return json({ generation }, 202);
      }
      case '/api/generations':
        return signedIn ? json({ videos: server.videos }) : fail('SIGNED_OUT', 401);
      case `/api/generations/${server.generations[0]?.id}`: {
        if (!signedIn) return fail('SIGNED_OUT', 401);
        const generation = server.generations[Math.min(polls, server.generations.length - 1)]!;
        polls += 1;
        return json({ generation });
      }
      case `/api/generations/${server.generations[0]?.id}/report`: {
        if (!signedIn) return fail('SIGNED_OUT', 401);
        if ((body as { reason?: string }).reason === 'boring') return fail('INVALID_REPORT', 400);
        return json({ report: { id: 'r1', status: 'open' } }, 201);
      }
      case '/api/characters': {
        if (!signedIn) return fail('SIGNED_OUT', 401);
        if ((init.method ?? 'GET') === 'GET') return json({ characters: server.characters });
        made += 1;
        const character: CharacterView = {
          ...(body as Pick<CharacterView, 'name' | 'description' | 'style'>),
          id: `c${made}`,
          hasLook: false,
          createdAt: '2026-12-15T10:00:00.000Z',
          updatedAt: '2026-12-15T10:00:00.000Z',
        };
        server.characters = [...server.characters, character];
        return json({ character }, 201);
      }
      case '/api/push/token':
        if (!signedIn) return fail('SIGNED_OUT', 401);
        return json(init.method === 'DELETE' ? { removed: true } : { saved: true });
      case '/api/push/preferences':
        if (!signedIn) return fail('SIGNED_OUT', 401);
        if (init.method === 'PUT') server.offers = (body as { offers: boolean }).offers;
        return json({ preferences: { offers: server.offers } });
      case '/api/auth/sign-out':
      case '/api/auth/sign-out-everywhere':
      case '/api/auth/account':
        return signedIn ? json({ ok: true }) : fail('SIGNED_OUT', 401);
      default: {
        const id = /^\/api\/characters\/([^/]+)$/u.exec(path)?.[1];
        if (id) {
          if (!signedIn) return fail('SIGNED_OUT', 401);
          const found = server.characters.find((c) => c.id === id);
          if (!found) return fail('CHARACTER_NOT_FOUND', 404);
          if (init.method === 'DELETE') {
            server.characters = server.characters.filter((c) => c.id !== id);
            return json({ deleted: true });
          }
          const changed = body as Pick<CharacterView, 'name' | 'description' | 'style'>;
          const redraw = changed.description !== found.description || changed.style !== found.style;
          // A voice left out of the change is taken off, as the server does.
          const kept: CharacterView = { ...found };
          delete kept.voiceId;
          const character = { ...kept, ...changed, hasLook: found.hasLook && !redraw };
          server.characters = server.characters.map((c) => (c.id === id ? character : c));
          return json({ character });
        }
        return fail('NOT_FOUND', 404);
      }
    }
  }) as typeof fetch;
  return server;
}
