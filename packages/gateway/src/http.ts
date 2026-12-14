import { GatewayError, errorFromResponse } from './errors';

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface SendOptions {
  fetch: FetchLike;
  method: 'GET' | 'POST' | 'PUT';
  url: string;
  headers?: Record<string, string>;
  body?: unknown;
  timeoutMs: number;
  /** Turns an HTTP error into a decision. Higgsfield's rules (errorFromResponse) by default. */
  toError?: (status: number, headers: Headers, body: unknown) => GatewayError;
}

export interface SendResult {
  status: number;
  headers: Headers;
  contentType: string | null;
  body: unknown;
  /** Set when the provider redirected the call: the address that finally answered. */
  redirectedTo?: string;
}

async function readBody(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

/**
 * One HTTP call with a timeout. A thrown network error or a timeout becomes AMBIGUOUS:
 * the provider may have received the request, so the caller decides whether resending
 * is safe (only with an idempotency key the provider honours).
 */
export async function send(options: SendOptions): Promise<SendResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs);
  let response: Response;
  try {
    response = await options.fetch(options.url, {
      method: options.method,
      headers: {
        Accept: 'application/json',
        ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...options.headers,
      },
      ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
      signal: controller.signal,
    });
  } catch {
    const reason = controller.signal.aborted ? 'timed out' : 'network error';
    throw new GatewayError(
      'AMBIGUOUS',
      `${options.method} ${new URL(options.url).pathname} ${reason}`,
      {
        retryable: true,
      },
    );
  } finally {
    clearTimeout(timer);
  }
  const body = await readBody(response);
  if (!response.ok) {
    throw (options.toError ?? errorFromResponse)(response.status, response.headers, body);
  }
  return {
    status: response.status,
    headers: response.headers,
    contentType: response.headers.get('content-type'),
    body,
    ...(response.redirected && response.url ? { redirectedTo: response.url } : {}),
  };
}

export function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export function stringField(value: Record<string, unknown>, key: string): string | undefined {
  const field = value[key];
  return typeof field === 'string' && field ? field : undefined;
}

export function requireField(value: Record<string, unknown>, key: string, context: string): string {
  const field = stringField(value, key);
  if (!field) throw new GatewayError('BAD_RESPONSE', `${context}: missing ${key}`);
  return field;
}
