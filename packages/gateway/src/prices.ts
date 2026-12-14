import type { GatewayInput, ModelEntry, Resolution } from './types';

/*
 * Our price list, by resolution and audio. Higgsfield's estimate answers first; this list is
 * what the gateway uses when it does not. A request that no row of its model matches (Kling 3.0
 * std at 480p, say) has no price, and the gateway refuses to send what it cannot price.
 */

export interface PriceKey {
  resolution?: Resolution;
  audio?: boolean;
}

/** What decides the price of an input: its resolution (or target resolution) and its audio. */
export function priceKey(input: GatewayInput): PriceKey {
  const fields: Record<string, unknown> = { ...input };
  const resolution = fields.resolution ?? fields.targetResolution;
  return {
    ...(typeof resolution === 'string' ? { resolution: resolution as Resolution } : {}),
    ...(typeof fields.withAudio === 'boolean' ? { audio: fields.withAudio } : {}),
  };
}

/** The USD per unit for this input, or undefined when no row (or more than one) matches. */
export function registryRate(model: ModelEntry, input: GatewayInput): number | undefined {
  const key = priceKey(input);
  const rows = model.prices.filter(
    (row) =>
      (row.resolution === undefined || row.resolution === key.resolution) &&
      (row.audio === undefined || row.audio === key.audio),
  );
  return rows.length === 1 ? rows[0]!.usd : undefined;
}

/** units × rate, rounded to a millionth of a dollar; undefined when the list has no rate. */
export function registryPrice(model: ModelEntry, input: GatewayInput): number | undefined {
  const rate = registryRate(model, input);
  if (rate === undefined) return undefined;
  return Math.round(model.units(input) * rate * 1e6) / 1e6;
}

/** Describes the input for an error message: "480p, with audio". */
export function describeKey(input: GatewayInput): string {
  const key = priceKey(input);
  const parts = [
    key.resolution,
    key.audio === undefined ? undefined : key.audio ? 'with audio' : 'silent',
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(', ') : 'this input';
}
