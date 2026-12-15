import type { FailureCode, MeResponse, RequestCodeResponse, VerifyResponse } from './auth';
import type { CreditsResponse } from './credits';
import { CLIENT_HEADER, NATIVE_CLIENT, isAuthErrorCode } from './auth';

export type Result<T> = { ok: true; data: T } | { ok: false; code: FailureCode; status?: number };

export interface ApiClientOptions {
  /** Where the API lives, without a trailing slash. Empty for the same origin (the web app). */
  baseUrl: string;
  /** Native apps: the session token from the secure store. The web app uses its cookie. */
  getToken?: () => string | null | Promise<string | null>;
  /** Native apps identify themselves so the server returns the token instead of a cookie. */
  native?: boolean;
  fetch?: typeof fetch;
  /** Give up after this long, so a dead connection does not leave a spinner forever. */
  timeoutMs?: number;
}

/** A small typed client for the API. It never throws: every failure is a code to explain. */
export function createApiClient(options: ApiClientOptions) {
  const doFetch = options.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  const timeoutMs = options.timeoutMs ?? 20_000;

  async function call<T>(
    path: string,
    init: { method: string; body?: unknown },
  ): Promise<Result<T>> {
    const headers: Record<string, string> = { accept: 'application/json' };
    if (init.body !== undefined) headers['content-type'] = 'application/json';
    if (options.native) headers[CLIENT_HEADER] = NATIVE_CLIENT;
    const token = options.getToken ? await options.getToken() : null;
    if (token) headers.authorization = `Bearer ${token}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let res: Response;
    try {
      // A plain object: Workers' own RequestInit type has no `credentials`.
      const request = {
        method: init.method,
        headers,
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
        credentials: options.native ? 'omit' : 'same-origin',
        signal: controller.signal,
      } as RequestInit;
      res = await doFetch(`${options.baseUrl}/api${path}`, request);
    } catch {
      return { ok: false, code: 'network' };
    } finally {
      clearTimeout(timer);
    }
    const body = (await res.json().catch(() => null)) as { error?: { code?: unknown } } | null;
    if (!res.ok) {
      const code = body?.error?.code;
      return { ok: false, code: isAuthErrorCode(code) ? code : 'server', status: res.status };
    }
    if (body === null) return { ok: false, code: 'server', status: res.status };
    return { ok: true, data: body as T };
  }

  return {
    auth: {
      requestCode: (phone: string) =>
        call<RequestCodeResponse>('/auth/code', { method: 'POST', body: { phone } }),
      verifyCode: (phone: string, code: string) =>
        call<VerifyResponse>('/auth/verify', { method: 'POST', body: { phone, code } }),
      me: () => call<MeResponse>('/auth/me', { method: 'GET' }),
      signOut: () => call<{ signedOut: true }>('/auth/sign-out', { method: 'POST', body: {} }),
      signOutEverywhere: () =>
        call<{ signedOut: true }>('/auth/sign-out-everywhere', { method: 'POST', body: {} }),
      deleteAccount: () => call<{ deleted: true }>('/auth/account', { method: 'DELETE' }),
    },
    credits: {
      /** The balance and the newest history lines. */
      get: () => call<CreditsResponse>('/credits', { method: 'GET' }),
    },
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
