import { cleanup, render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, vi } from 'vitest';
import { SessionProvider } from './session/SessionProvider';

/*
 * Helpers for the page tests: a fake server in place of fetch, and a page drawn at an address
 * inside the session, as the site draws it.
 */

export type Answer = { status?: number; body: unknown };
export type Call = { path: string; method: string; body?: unknown };
export type Table = Record<string, Answer | ((call: Call) => Answer)>;

/**
 * A fake server. A key is "METHOD /api/path" or "/api/path" for any method; the path may carry
 * its query. Every call is kept, to check what the page sent. What the table lacks is a 404.
 */
export function serve(table: Table): Call[] {
  const calls: Call[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = new URL(String(input), 'https://utu.test');
    const method = init?.method ?? 'GET';
    const full = `${url.pathname}${url.search}`;
    const call: Call = {
      path: full,
      method,
      ...(typeof init?.body === 'string' ? { body: JSON.parse(init.body) as unknown } : {}),
    };
    calls.push(call);
    const entry =
      table[`${method} ${full}`] ??
      table[`${method} ${url.pathname}`] ??
      table[full] ??
      table[url.pathname];
    const answer = typeof entry === 'function' ? entry(call) : entry;
    if (!answer) return Response.json({ error: { code: 'NOT_FOUND' } }, { status: 404 });
    return Response.json(answer.body, { status: answer.status ?? 200 });
  });
  return calls;
}

export const USER = { id: 'u1', phone: '0770 123 4567', name: null };

/** A browser signed in, with 80 credits. */
export const SIGNED_IN: Table = {
  '/api/auth/me': { body: { user: USER } },
  '/api/credits': { body: { balance: 80, history: [] } },
};

/** A browser that is not signed in. */
export const SIGNED_OUT: Table = {
  '/api/auth/me': { status: 401, body: { error: { code: 'SIGNED_OUT' } } },
};

/** Draws a page inside the session, at an address. */
export function renderAt(path: string, page: ReactNode) {
  window.history.replaceState(null, '', path);
  return render(<SessionProvider>{page}</SessionProvider>);
}

/** Where the site is now: the address bar's path and query. */
export const address = () => `${window.location.pathname}${window.location.search}`;

/** Each page test starts at home, with no fake server, no saved draft and no scrolling. */
export function cleanPages() {
  beforeEach(() => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    sessionStorage.clear();
    window.history.replaceState(null, '', '/');
  });
}
