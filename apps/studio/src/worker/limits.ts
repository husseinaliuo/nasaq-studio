/*
 * The request limits declared in wrangler.jsonc ("ratelimits"): counters kept by Cloudflare
 * itself, at no extra cost (the owner's security review, 19 Dec 2026). Counts are per Cloudflare
 * location and approximate, which is enough to stop a flood without a database write per request.
 */

/** The limiters every environment declares (wrangler.jsonc), with their limit per minute. */
export const REQUEST_LIMITS = {
  /** Per signed-in account (its session token): far above what the app sends. */
  ACCOUNT_LIMIT: 120,
  /**
   * Per network address. Higher than an account's, because many phones in Iraq reach us from
   * one address on mobile data, and they must not stop each other.
   */
  ADDRESS_LIMIT: 600,
  /** One security event a minute for the same kind and subject, so an attack can't flood the log. */
  EVENT_LIMIT: 1,
} as const;

export type LimiterName = keyof typeof REQUEST_LIMITS;

/** A limiter binding, or undefined where it is not bound (unit tests). */
export const limiter = (env: Env, name: LimiterName): RateLimit | undefined =>
  (env as unknown as Partial<Record<LimiterName, RateLimit>>)[name];

/**
 * Asks a limiter whether this key may go on. A limiter that is missing or fails never blocks:
 * the limits protect the service, they must not take it down.
 */
export async function allowed(env: Env, name: LimiterName, key: string): Promise<boolean> {
  const binding = limiter(env, name);
  if (!binding) return true;
  try {
    return (await binding.limit({ key })).success;
  } catch (err) {
    console.error('Rate limiter failed', name, err);
    return true;
  }
}
