export type GatewayErrorCode =
  | 'INVALID_INPUT'
  | 'AUTH'
  | 'INSUFFICIENT_FUNDS'
  | 'NOT_FOUND'
  | 'RATE_LIMITED'
  | 'UNAVAILABLE'
  | 'AMBIGUOUS'
  | 'BLOCKED'
  | 'FAILED'
  | 'TIMEOUT'
  | 'NOT_CANCELABLE'
  | 'UNVERIFIED_MODEL'
  | 'MODEL_DISABLED'
  | 'UNKNOWN_MODEL'
  | 'UNKNOWN_JOB'
  | 'PROVIDER_NOT_CONFIGURED'
  | 'BAD_RESPONSE'
  /** The provider's price answer could not be read with confidence; never guessed. */
  | 'PRICE_UNCLEAR'
  /** Neither the provider nor our list has a price for this input: it is not sent. */
  | 'PRICE_UNKNOWN'
  /** The request would pass the total or the per-experiment budget (decision 3). */
  | 'BUDGET_EXCEEDED'
  /** No budget is set for this provider, so it is not used for paid requests. */
  | 'BUDGET_NOT_SET';

export interface GatewayErrorOptions {
  /** Safe to send the same request again (with the same idempotency key). */
  retryable?: boolean;
  /** Another provider may take over without risking a double charge. */
  fallbackAllowed?: boolean;
  httpStatus?: number;
  retryAfterMs?: number;
  correlationId?: string;
  /** A safe copy of the provider's answer (see describeRaw), for reports. */
  raw?: string;
}

export class GatewayError extends Error {
  readonly code: GatewayErrorCode;
  readonly retryable: boolean;
  readonly fallbackAllowed: boolean;
  readonly httpStatus: number | undefined;
  readonly retryAfterMs: number | undefined;
  readonly correlationId: string | undefined;
  readonly raw: string | undefined;

  constructor(code: GatewayErrorCode, message: string, options: GatewayErrorOptions = {}) {
    super(message);
    this.name = 'GatewayError';
    this.code = code;
    this.retryable = options.retryable ?? false;
    this.fallbackAllowed = options.fallbackAllowed ?? false;
    this.httpStatus = options.httpStatus;
    this.retryAfterMs = options.retryAfterMs;
    this.correlationId = options.correlationId;
    this.raw = options.raw;
  }
}

function detailOf(body: unknown): string | undefined {
  if (body && typeof body === 'object' && 'detail' in body) {
    const detail = (body as { detail: unknown }).detail;
    if (typeof detail === 'string') return detail;
    if (Array.isArray(detail)) return JSON.stringify(detail);
  }
  return undefined;
}

function retryAfterMs(headers: Headers, body: unknown): number | undefined {
  const header = headers.get('retry-after');
  if (header && /^\d+$/.test(header)) return Number(header) * 1000;
  if (body && typeof body === 'object' && 'retry_after_seconds' in body) {
    const seconds = Number((body as { retry_after_seconds: unknown }).retry_after_seconds);
    if (Number.isFinite(seconds)) return seconds * 1000;
  }
  return undefined;
}

/**
 * Turns a provider HTTP error into a decision, following Higgsfield's "Errors and retries"
 * page: 400/422 are our mistakes, 429/5xx are temporary, 401/403/404/423 mean this provider
 * cannot serve us right now, so another provider may.
 */
export function errorFromResponse(status: number, headers: Headers, body: unknown): GatewayError {
  const message = detailOf(body) ?? `Provider answered HTTP ${status}`;
  const correlationId = headers.get('x-correlation-id') ?? undefined;
  const base = { httpStatus: status, correlationId };
  switch (true) {
    case status === 400 || status === 422:
      return new GatewayError('INVALID_INPUT', message, base);
    case status === 401:
      return new GatewayError('AUTH', message, { ...base, fallbackAllowed: true });
    case status === 403:
      return new GatewayError('INSUFFICIENT_FUNDS', message, { ...base, fallbackAllowed: true });
    case status === 404:
      return new GatewayError('NOT_FOUND', message, { ...base, fallbackAllowed: true });
    case status === 429:
      return new GatewayError('RATE_LIMITED', message, {
        ...base,
        retryable: true,
        fallbackAllowed: true,
        retryAfterMs: retryAfterMs(headers, body),
      });
    case status === 423 || status >= 500:
      return new GatewayError('UNAVAILABLE', message, {
        ...base,
        retryable: true,
        fallbackAllowed: true,
        retryAfterMs: retryAfterMs(headers, body),
      });
    default:
      return new GatewayError('FAILED', message, base);
  }
}
