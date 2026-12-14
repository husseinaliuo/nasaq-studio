import type { HealthResponse } from '../shared/health';

export type FailureReason = 'network' | 'server';

export type HealthResult =
  { kind: 'ok'; data: HealthResponse } | { kind: 'error'; reason: FailureReason };

/** Reads /api/health. Never throws: a failure comes back as a reason the page can explain. */
export async function fetchHealth(signal?: AbortSignal): Promise<HealthResult> {
  let res: Response;
  try {
    res = await fetch('/api/health', { signal, headers: { accept: 'application/json' } });
  } catch (err) {
    if (signal?.aborted) throw err;
    return { kind: 'error', reason: 'network' };
  }
  // 503 still carries the report, so the page can say which service is down.
  if (res.status !== 200 && res.status !== 503) return { kind: 'error', reason: 'server' };
  try {
    return { kind: 'ok', data: (await res.json()) as HealthResponse };
  } catch {
    return { kind: 'error', reason: 'server' };
  }
}
