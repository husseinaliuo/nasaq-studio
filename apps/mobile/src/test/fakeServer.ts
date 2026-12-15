/**
 * A stand-in for the sign-in API, so the screens can be tested end to end without a network.
 * It answers like apps/studio/src/worker/routes/auth.ts does for a native client.
 */
import type { AuthUser } from '@nasaq/api';

export const USER: AuthUser = { id: 'u1', phone: '0770 123 4567', name: null };
export const TOKEN = 'a'.repeat(43);
export const GOOD_CODE = '123456';

type Override = (path: string, init: RequestInit) => Response | undefined;

export interface FakeServer {
  calls: { path: string; method: string; body: unknown; auth: string | null }[];
  /** Answer one path differently, e.g. to fail with an error code. */
  override(fn: Override): void;
  offline: boolean;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const fail = (code: string, status: number) => json({ error: { code } }, status);

export function installFakeServer(): FakeServer {
  const server: FakeServer = { calls: [], offline: false, override: () => undefined };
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
      case '/api/auth/verify':
        return (body as { code?: string }).code === GOOD_CODE
          ? json({ user: USER, isNew: true, token: TOKEN })
          : fail('WRONG_CODE', 400);
      case '/api/auth/me':
        return signedIn ? json({ user: USER }) : fail('SIGNED_OUT', 401);
      case '/api/auth/sign-out':
      case '/api/auth/sign-out-everywhere':
      case '/api/auth/account':
        return signedIn ? json({ ok: true }) : fail('SIGNED_OUT', 401);
      default:
        return fail('NOT_FOUND', 404);
    }
  }) as typeof fetch;
  return server;
}
