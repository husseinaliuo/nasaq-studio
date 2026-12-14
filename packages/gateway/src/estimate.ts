/**
 * Reading Higgsfield's price answer (POST /estimate/<model-path>).
 *
 * For our video models Higgsfield does not send an amount. It sends a text of per-second
 * rates (staging, 14 December 2026; exact copies in testing.ts):
 *   {"type":"description","pricing_description":"Standard self-serve rates in USD per video
 *   second: 480p: $0.1177; 720p: $0.2647; ... Total price = selected rate × output duration
 *   in seconds."}
 * Kling gives its rates by audio (sound on or off) at one resolution instead. The text is the
 * same whatever the request asks for, and it is the standard rate: account discounts are not
 * in it, so a price read from it is an upper bound.
 *
 * The billing docs show amounts instead ({"usd": "0.094"}, or with "credits" beside it), so
 * both kinds are read. The rate text is read strictly: if anything in it is not understood,
 * the answer is a clear error and never a guess, because jobs and credits are costed from it.
 */

export interface Estimate {
  usd: number;
  /** quote: the provider's amount for this request. rate_text: our sum from its per-second rate. */
  basis: 'quote' | 'rate_text';
  /** The per-second rate used, when the price came from a rate text. */
  ratePerSecondUsd?: number;
  /** Higgsfield also reports credits in some answers. Kept for the record; we bill in USD. */
  credits?: number;
}

/** What a rate text needs to price one request. */
export interface PriceContext {
  /** Output length in seconds, as requested. */
  seconds?: number;
  resolution?: string;
  withAudio?: boolean;
}

export type EstimateReading =
  | { ok: true; estimate: Estimate }
  | { ok: false; code: 'BAD_RESPONSE' | 'PRICE_UNCLEAR'; reason: string };

const USD_KEYS = ['usd', 'price_usd', 'cost_usd', 'amount_usd', 'total_usd', 'usd_cost'];
const CREDIT_KEYS = ['credits', 'credit', 'cost_credits'];
const NESTED_KEYS = ['estimate', 'data', 'cost', 'price', 'pricing', 'result'];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

function toAmount(value: unknown): number | undefined {
  const number =
    typeof value === 'number' ? value : typeof value === 'string' ? Number(value.trim()) : NaN;
  return Number.isFinite(number) && number >= 0 ? number : undefined;
}

function findAmount(node: unknown, keys: string[], depth = 0): number | undefined {
  if (depth > 3 || !isRecord(node)) return undefined;
  for (const key of keys) {
    const amount = toAmount(node[key]);
    if (amount !== undefined) return amount;
  }
  for (const key of NESTED_KEYS) {
    const amount = findAmount(node[key], keys, depth + 1);
    if (amount !== undefined) return amount;
  }
  return undefined;
}

/** An amount in dollars, as the billing docs show it. Undefined when the answer has none. */
export function parseEstimate(body: unknown): Estimate | undefined {
  // A bare number (or numeric string) is read as dollars.
  const bare = toAmount(body);
  if (bare !== undefined) return { usd: bare, basis: 'quote' };
  const usd = findAmount(body, USD_KEYS);
  if (usd === undefined) return undefined;
  const credits = findAmount(body, CREDIT_KEYS);
  return credits === undefined ? { usd, basis: 'quote' } : { usd, basis: 'quote', credits };
}

const FORMULA = /total price\s*=\s*selected rate\s*[×x*]\s*output duration in seconds/i;
// "<label>: $<rate>". The separators between rates vary (";" or ","), so they are not used.
const RESOLUTION_RATE = /(?<![\w.])(\d{3,4}p|\d+k)\s*:\s*\$\s*(\d[\d,]*(?:\.\d+)?)/gi;
const AUDIO_RATE = /\baudio\s+(on|off)\b(?:\s*\([^)]*\))?\s*:\s*\$\s*(\d[\d,]*(?:\.\d+)?)/gi;
const AT_RESOLUTION = /\bat\s+(\d{3,4}p|\d+k)\b/gi;
// Words that would change the sum (a minimum, rounding, an extra charge). Not handled, so refused.
const UNREAD_TERMS =
  /\b(minimum|at least|round(?:s|ed|ing)?|surcharge|extra|additional|fees?|plus)\b/i;

const unclear = (reason: string): EstimateReading => ({ ok: false, code: 'PRICE_UNCLEAR', reason });

interface Rate {
  label: string;
  usd: number;
}

/** Collects label → rate pairs, refusing unclear numbers and labels given twice. */
function collectRates(
  text: string,
  pattern: RegExp,
): { rates: Map<string, Rate> } | { problem: string } {
  const rates = new Map<string, Rate>();
  for (const match of text.matchAll(pattern)) {
    const label = match[1] ?? '';
    const amount = match[2] ?? '';
    const usd = Number(amount);
    if (amount.includes(',') || !Number.isFinite(usd)) {
      return { problem: `the price text has an unclear amount "$${amount}"` };
    }
    const key = label.toLowerCase();
    if (rates.has(key)) return { problem: `the price text gives two rates for ${label}` };
    rates.set(key, { label, usd });
  }
  return { rates };
}

const listOf = (rates: Map<string, Rate>) => [...rates.values()].map((r) => r.label).join(', ');

/**
 * Prices one request from a per-second rate text. Every dollar amount in the text has to be
 * understood and the request has to match one rate exactly; otherwise it says what is unclear.
 */
export function readRateText(text: string, context: PriceContext): EstimateReading {
  if (!FORMULA.test(text)) {
    return unclear(
      'the price text does not say "Total price = selected rate × output duration in seconds"',
    );
  }
  const term = UNREAD_TERMS.exec(text)?.[0];
  if (term) return unclear(`the price text mentions "${term}", which this reader does not handle`);

  const byResolution = collectRates(text, RESOLUTION_RATE);
  if ('problem' in byResolution) return unclear(byResolution.problem);
  const byAudio = collectRates(text, AUDIO_RATE);
  if ('problem' in byAudio) return unclear(byAudio.problem);

  const dollars = text.split('$').length - 1;
  const understood = byResolution.rates.size + byAudio.rates.size;
  if (understood === 0) return unclear('the price text has no per-second rate in dollars');
  if (dollars !== understood) {
    return unclear(
      `the price text has ${dollars} dollar amounts and only ${understood} could be read`,
    );
  }
  if (byResolution.rates.size > 0 && byAudio.rates.size > 0) {
    return unclear('the price text mixes rates by resolution with rates by audio');
  }

  const { seconds, resolution, withAudio } = context;
  if (seconds === undefined || !Number.isInteger(seconds) || seconds <= 0) {
    return unclear(`the request needs a whole number of seconds (got ${String(seconds)})`);
  }
  if (!resolution) return unclear('the request has no resolution');

  let rate: number;
  if (byResolution.rates.size > 0) {
    if (/\b(audio|sound)\b/i.test(text)) {
      return unclear('the price text mentions audio but gives no rate for it');
    }
    const found = byResolution.rates.get(resolution.toLowerCase());
    if (!found) {
      return unclear(
        `the price text has no rate for ${resolution} (it lists ${listOf(byResolution.rates)})`,
      );
    }
    rate = found.usd;
  } else {
    const covered = [
      ...new Set([...text.matchAll(AT_RESOLUTION)].map((m) => (m[1] ?? '').toLowerCase())),
    ];
    if (covered.length !== 1) {
      return unclear(
        covered.length === 0
          ? 'the price text does not say which resolution its audio rates are for'
          : `the price text names several resolutions (${covered.join(', ')})`,
      );
    }
    const only = covered[0] ?? '';
    if (only !== resolution.toLowerCase()) {
      return unclear(`the price text covers ${only} only; the request is ${resolution}`);
    }
    if (withAudio === undefined) return unclear('the request does not say whether audio is on');
    const state = withAudio ? 'on' : 'off';
    const found = byAudio.rates.get(state);
    if (!found) return unclear(`the price text has no rate for audio ${state}`);
    rate = found.usd;
  }

  // Rounded to a millionth of a dollar so float noise (0.1177 × 5 = 0.58850…01) never shows.
  const usd = Math.round(rate * seconds * 1e6) / 1e6;
  return { ok: true, estimate: { usd, basis: 'rate_text', ratePerSecondUsd: rate } };
}

/** Reads any answer from the estimate endpoint: an amount first, then a rate text. */
export function readEstimate(body: unknown, context: PriceContext): EstimateReading {
  const quote = parseEstimate(body);
  if (quote) return { ok: true, estimate: quote };
  if (isRecord(body) && body.type === 'description') {
    const text = body.pricing_description;
    if (typeof text !== 'string' || !text.trim()) {
      return {
        ok: false,
        code: 'BAD_RESPONSE',
        reason: 'the answer is a "description" without a pricing_description text',
      };
    }
    return readRateText(text, context);
  }
  return {
    ok: false,
    code: 'BAD_RESPONSE',
    reason: 'no dollar amount or price text in the answer',
  };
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
