import { PRICING, type Pricing, type TierEstimate } from '@nasaq/api';
import { MODELS, findModel, registryRate, type ModelEntry } from '@nasaq/gateway';
import type { Scenario } from '@nasaq/scenario';

/*
 * What making a scenario costs, in credits, before the user presses generate. Every shot gets a
 * first frame (an image); each talk shot becomes a video of its length; a silent shot is the
 * still with a camera move, made at assembly for free. The model prices come from the gateway's
 * list, and pricing.json turns dollars into credits. Provisional until real runs are measured.
 */

function model(id: string): ModelEntry {
  const found = findModel(MODELS, id);
  if (!found) throw new Error(`pricing.json names "${id}", which is not in the model list`);
  return found;
}

/** The model cost in USD of one tier, from the gateway's price list. */
export function tierCostUsd(
  scenario: Scenario,
  tier: Pricing['tiers'][number],
  pricing: Pricing = PRICING,
): number {
  const image = registryRate(model(pricing.imageModel), { prompt: '', resolution: '720p' });
  const video = registryRate(model(tier.videoModel), {
    prompt: '',
    imageUrl: '',
    durationS: 1,
    resolution: tier.resolution,
    withAudio: true,
  });
  if (image === undefined || video === undefined) {
    throw new Error(`No listed price for the "${tier.id}" tier`);
  }
  const talkSeconds = scenario.shots
    .filter((shot) => shot.kind === 'talk')
    .reduce((sum, shot) => sum + shot.seconds, 0);
  return scenario.shots.length * image + talkSeconds * video;
}

/** Credits for each tier, rounded up so the user never pays less than the cost × markup. */
export function estimateCredits(scenario: Scenario, pricing: Pricing = PRICING): TierEstimate[] {
  return pricing.tiers.map((tier) => ({
    id: tier.id,
    // The small offset keeps a whole result (3.0000000001) from rounding up to the next credit.
    credits: Math.ceil(
      (tierCostUsd(scenario, tier, pricing) * pricing.markup) / pricing.creditUsd - 1e-9,
    ),
  }));
}
