import { creditsForUsd, PRICING, type Pricing, type TierEstimate } from '@nasaq/api';
import { MODELS, findModel, registryRate, type ModelEntry } from '@nasaq/gateway';
import { frameSources, scenarioParts, type Scenario } from '@nasaq/scenario';
import { videoSeconds } from '../generations/plan';

/*
 * What making a scenario costs, in credits, before the user presses generate. It prices exactly
 * what the generation asks for (generations/plan.ts): for each part of the scenario, a video at
 * the tier's model and resolution, with sound, from a first frame (parts with the same place and
 * people share one). The model prices come from the
 * gateway's list, and pricing.json turns dollars into credits. Provisional until real runs are
 * measured.
 */

function model(id: string): ModelEntry {
  const found = findModel(MODELS, id);
  if (!found) throw new Error(`pricing.json names "${id}", which is not in the model list`);
  return found;
}

/**
 * The model cost in USD of one tier, from the gateway's price list. withPhotos: true when every
 * frame is drawn from photos, or the ids of the people who have one.
 */
export function tierCostUsd(
  scenario: Scenario,
  tier: Pricing['tiers'][number],
  pricing: Pricing = PRICING,
  withPhotos: boolean | readonly string[] = false,
): number {
  const imageRate = (photo: boolean) =>
    registryRate(model(photo ? pricing.photoImageModel : pricing.imageModel), {
      prompt: '',
      resolution: '720p',
    });
  const video = registryRate(model(tier.videoModel), {
    prompt: '',
    imageUrl: '',
    durationS: 1,
    resolution: tier.resolution,
    withAudio: true,
  });
  if (video === undefined) throw new Error(`No listed price for the "${tier.id}" tier`);
  const parts = scenarioParts(scenario);
  const from = frameSources(parts);
  let usd = 0;
  parts.forEach((part, i) => {
    if (from[i] === i) {
      const photo =
        typeof withPhotos === 'boolean'
          ? withPhotos
          : part.characters.some((c) => withPhotos.includes(c.id));
      const image = imageRate(photo);
      if (image === undefined) throw new Error(`No listed price for the "${tier.id}" tier`);
      usd += image;
    }
    usd += videoSeconds(tier.videoModel, part) * video;
  });
  return usd;
}

/**
 * Credits for each tier, rounded up so the user never pays less than the cost × markup. extraUsd
 * is added to every tier: what preparing a scenario the user wrote cost us (task 1.12b). A tier
 * whose models cost more than limitUsd (the most one video may spend, budget.ts) is marked: it
 * cannot be made, and the app says so before anything is held.
 */
export function estimateCredits(
  scenario: Scenario,
  pricing: Pricing = PRICING,
  extraUsd = 0,
  withPhotos: boolean | readonly string[] = false,
  limitUsd = Infinity,
): TierEstimate[] {
  return pricing.tiers.map((tier) => {
    const usd = tierCostUsd(scenario, tier, pricing, withPhotos);
    return {
      id: tier.id,
      credits: creditsForUsd(usd + extraUsd, pricing),
      ...(usd > limitUsd ? { overLimit: true as const } : {}),
    };
  });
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
  limitUsd = Infinity,
): TierEstimate[] {
  return estimateCredits(
    project.scenario,
    pricing,
    project.source === 'own' ? project.writerCostUsd : 0,
    Object.entries(project.photos ?? {})
      .filter(([, photo]) => !!photo)
      .map(([id]) => id),
    limitUsd,
  );
}
