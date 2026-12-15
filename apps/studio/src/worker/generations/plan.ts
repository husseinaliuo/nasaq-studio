import { PRICING, type Pricing, type TierId } from '@nasaq/api';
import type { DialectProfile, Scenario, SceneOptions } from '@nasaq/scenario';
import { sceneImagePrompt, scenePrompt, sceneSeconds } from '@nasaq/scenario';

/*
 * How a scenario becomes a video (the phase 0 decision): Soul 2 draws both characters in one
 * frame, then one multi-shot request makes the whole scene from it, speaking the quoted lines.
 * The estimate and the generation both read this plan, so what the user is charged matches
 * what the models are asked for.
 */

/** The lengths each video model takes, in whole seconds. */
interface VideoLimits {
  min: number;
  max: number;
}

const LIMITS: Record<string, VideoLimits> = {
  'hf-kling-4.5-preview-i2v': { min: 3, max: 45 },
  // Priced by Higgsfield for 15 s at 720p (phase 0); the template lists 4 to 10.
  'hf-wan-3.0-i2v': { min: 4, max: 15 },
  'hf-minimax-h3-highspeed-i2v': { min: 4, max: 15 },
};

/** The video's length: the scene's, kept inside what the model takes. */
export function videoSeconds(videoModel: string, scenario: Scenario): number {
  const limits = LIMITS[videoModel];
  if (!limits) throw new Error(`No length limits for "${videoModel}"`);
  return Math.min(limits.max, Math.max(limits.min, sceneSeconds(scenario)));
}

export interface GenerationPlan {
  tier: TierId;
  imageModel: string;
  videoModel: string;
  resolution: Pricing['tiers'][number]['resolution'];
  seconds: number;
  imagePrompt: string;
  videoPrompt: string;
}

export function tierOf(tier: TierId, pricing: Pricing = PRICING) {
  const found = pricing.tiers.find((t) => t.id === tier);
  if (!found) throw new Error(`No tier "${tier}" in pricing.json`);
  return found;
}

export function planGeneration(
  scenario: Scenario,
  dialect: DialectProfile,
  tierId: TierId,
  options: SceneOptions = {},
  pricing: Pricing = PRICING,
): GenerationPlan {
  const tier = tierOf(tierId, pricing);
  return {
    tier: tierId,
    imageModel: pricing.imageModel,
    videoModel: tier.videoModel,
    resolution: tier.resolution,
    seconds: videoSeconds(tier.videoModel, scenario),
    imagePrompt: sceneImagePrompt(scenario),
    videoPrompt: scenePrompt(scenario, dialect, options),
  };
}
