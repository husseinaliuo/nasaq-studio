/**
 * Reading Higgsfield's price answer.
 *
 * The docs show it as {"usd": "0.094"} in one version of the billing page and
 * {"credits": "1.500", "usd": "0.094"} in another, with the values as strings. The first real
 * call on staging (14 December 2026) did not match the parser that expected a top-level "usd",
 * so this reader accepts the documented shapes and the usual variations, and when it still
 * finds no dollar amount the caller reports the raw answer so we can see it.
 */

export interface Estimate {
  usd: number;
  /** Higgsfield also reports credits in some answers. Kept for the record; we bill in USD. */
  credits?: number;
}

const USD_KEYS = ['usd', 'price_usd', 'cost_usd', 'amount_usd', 'total_usd', 'usd_cost'];
const CREDIT_KEYS = ['credits', 'credit', 'cost_credits'];
const NESTED_KEYS = ['estimate', 'data', 'cost', 'price', 'pricing', 'result'];

function toAmount(value: unknown): number | undefined {
  const number =
    typeof value === 'number' ? value : typeof value === 'string' ? Number(value.trim()) : NaN;
  return Number.isFinite(number) && number >= 0 ? number : undefined;
}

function findAmount(node: unknown, keys: string[], depth = 0): number | undefined {
  if (depth > 3 || node === null || typeof node !== 'object' || Array.isArray(node))
    return undefined;
  const record = node as Record<string, unknown>;
  for (const key of keys) {
    const amount = toAmount(record[key]);
    if (amount !== undefined) return amount;
  }
  for (const key of NESTED_KEYS) {
    const amount = findAmount(record[key], keys, depth + 1);
    if (amount !== undefined) return amount;
  }
  return undefined;
}

/** Returns the price, or undefined when the answer carries no dollar amount we can read. */
export function parseEstimate(body: unknown): Estimate | undefined {
  // A bare number (or numeric string) is read as dollars.
  const bare = toAmount(body);
  if (bare !== undefined) return { usd: bare };
  const usd = findAmount(body, USD_KEYS);
  if (usd === undefined) return undefined;
  const credits = findAmount(body, CREDIT_KEYS);
  return credits === undefined ? { usd } : { usd, credits };
}

/**
 * A short, safe copy of a provider answer for reports: no secret, no more than `limit` characters.
 * Signed URLs are cut at the query string, because their signature works like a password.
 */
export function describeRaw(
  answer: { status: number; contentType: string | null; body: unknown; redirectedTo?: string },
  secrets: string[],
  limit = 800,
): string {
  const clean = (value: string) => {
    let text = value;
    for (const secret of secrets) {
      if (secret) text = text.split(secret).join('[redacted]');
    }
    return text.replace(/(https?:\/\/[^\s"?]+)\?[^\s"]*/g, '$1?[signature removed]');
  };
  let text = clean(typeof answer.body === 'string' ? answer.body : JSON.stringify(answer.body));
  if (text.length > limit) text = `${text.slice(0, limit)}…`;
  const redirect = answer.redirectedTo
    ? ` (after a redirect to ${clean(answer.redirectedTo)})`
    : '';
  return `HTTP ${answer.status} ${answer.contentType ?? 'no content-type'}${redirect}: ${text}`;
}
