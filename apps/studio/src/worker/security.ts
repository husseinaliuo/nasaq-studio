/** Compares without leaking, through timing, how much of a secret was right. */
export function safeEqual(given: string, expected: string): boolean {
  const a = new TextEncoder().encode(given);
  const b = new TextEncoder().encode(expected);
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return diff === 0;
}

/** Secrets the owner sets in Cloudflare. They never appear in code or git. */
export interface Secrets {
  HF_API_KEY?: string;
  STAGING_RUN_TOKEN?: string;
  ANTHROPIC_API_KEY?: string;
}
