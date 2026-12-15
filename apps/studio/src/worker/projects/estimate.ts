import { creditsForUsd, PRICING, type Pricing, type TierEstimate } from '@nasaq/api';
import { MODELS, findModel, registryRate, type ModelEntry } from '@nasaq/gateway';
import type { Scenario } from '@nasaq/scenario';
import { videoSeconds } from '../generations/plan';

/*
 * What making a scenario costs, in credits, before the user presses generate. It prices exactly
 * what the generation asks for (generations/plan.ts): one first frame, then one video of the
 * whole scene at the tier's model and resolution, with sound. The model prices come from the
 * gateway's list, and pricing.json turns dollars into credits. Provisional until real runs are
 * measured.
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
  withPhotos = false,
): number {
  const imageModel = withPhotos ? pricing.photoImageModel : pricing.imageModel;
  const image = registryRate(model(imageModel), { prompt: '', resolution: '720p' });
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
  return image + videoSeconds(tier.videoModel, scenario) * video;
}

/**
 * Credits for each tier, rounded up so the user never pays less than the cost × markup. extraUsd
 * is added to every tier: what preparing a scenario the user wrote cost us (task 1.12b).
 */
export function estimateCredits(
  scenario: Scenario,
  pricing: Pricing = PRICING,
  extraUsd = 0,
  withPhotos = false,
): TierEstimate[] {
  return pricing.tiers.map((tier) => ({
    id: tier.id,
    credits: creditsForUsd(tierCostUsd(scenario, tier, pricing, withPhotos) + extraUsd, pricing),
  }));
}

/**
 * A project's estimate: a scenario the user wrote carries the small model's cost into the video,
 * and photos of the characters change the model that draws the first frame.
 */
export function projectEstimate(
  project: {
    scenario: Scenario;
    source: 'ready' | 'own';
    writerCostUsd: number;
    photos?: Partial<Record<string, string>>;
  },
  pricing: Pricing = PRICING,
): TierEstimate[] {
  return estimateCredits(
    project.scenario,
    pricing,
    project.source === 'own' ? project.writerCostUsd : 0,
    Object.keys(project.photos ?? {}).length > 0,
  );
}
