import { PRICING, type Pricing, type TierId } from '@nasaq/api';
import type {
  DialectProfile,
  FrameShape,
  Scenario,
  SceneOptions,
  SceneReferences,
} from '@nasaq/scenario';
import {
  frameSources,
  sceneImagePrompt,
  scenePrompt,
  sceneSeconds,
  scenarioParts,
} from '@nasaq/scenario';

/*
 * How a scenario becomes a video (the phase 0 decision): Soul 2 draws both characters in one
 * frame, then one multi-shot request makes the whole scene from it, speaking the quoted lines.
 * When the user gave photos of their characters, another image model draws the frame from them.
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

/** The video's length: the scene's (one part's), kept inside what the model takes. */
export function videoSeconds(videoModel: string, scenario: Scenario): number {
  const limits = LIMITS[videoModel];
  if (!limits) throw new Error(`No length limits for "${videoModel}"`);
  return Math.min(limits.max, Math.max(limits.min, sceneSeconds(scenario)));
}

/** One part of a video: its own request to the video model, from a first frame. */
export interface PartPlan {
  n: number;
  /** The part whose first frame this part starts from (its own n, or an earlier part's). */
  frameFrom: number;
  imageModel: string;
  seconds: number;
  imagePrompt: string;
  videoPrompt: string;
  /** Links to the photos the first frame is drawn from, in the order the prompt counts them. */
  referenceUrls?: string[];
}

export interface GenerationPlan {
  tier: TierId;
  /** The first part's, as before parts. */
  imageModel: string;
  videoModel: string;
  resolution: Pricing['tiers'][number]['resolution'];
  /** The frame's shape every part is drawn and made at. */
  aspectRatio: FrameShape;
  /** All the parts together. */
  seconds: number;
  imagePrompt: string;
  videoPrompt: string;
  referenceUrls?: string[];
  /** Every part in order. A short scenario has one. */
  parts: PartPlan[];
}

/** A person's photo, by character id, as a link the image model can open for a while. */
export type PhotoLinks = Partial<Record<string, string>>;

export function tierOf(tier: TierId, pricing: Pricing = PRICING) {
  const found = pricing.tiers.find((t) => t.id === tier);
  if (!found) throw new Error(`No tier "${tier}" in pricing.json`);
  return found;
}

function planPart(
  scenario: Scenario,
  n: number,
  frameFrom: number,
  dialect: DialectProfile,
  videoModel: string,
  options: SceneOptions,
  pricing: Pricing,
  photos: PhotoLinks,
): PartPlan {
  // The photos in the order of the people, numbered as the prompt names them.
  const withPhoto = scenario.characters.filter((c) => photos[c.id]);
  const refs: SceneReferences = Object.fromEntries(withPhoto.map((c, i) => [c.id, i + 1]));
  const referenceUrls = withPhoto.map((c) => photos[c.id]!);
  return {
    n,
    frameFrom,
    imageModel: referenceUrls.length > 0 ? pricing.photoImageModel : pricing.imageModel,
    seconds: videoSeconds(videoModel, scenario),
    imagePrompt: sceneImagePrompt(scenario, refs, options.aspectRatio),
    videoPrompt: scenePrompt(scenario, dialect, {
      ...options,
      ...(withPhoto.length > 0 ? { fromPhoto: withPhoto.map((c) => c.id) } : {}),
    }),
    ...(referenceUrls.length > 0 ? { referenceUrls } : {}),
  };
}

export function planGeneration(
  scenario: Scenario,
  dialect: DialectProfile,
  tierId: TierId,
  options: SceneOptions = {},
  pricing: Pricing = PRICING,
  photos: PhotoLinks = {},
): GenerationPlan {
  const tier = tierOf(tierId, pricing);
  const scenes = scenarioParts(scenario);
  const from = frameSources(scenes);
  const parts = scenes.map((scene, i) =>
    planPart(scene, i + 1, from[i]! + 1, dialect, tier.videoModel, options, pricing, photos),
  );
  const first = parts[0]!;
  return {
    tier: tierId,
    imageModel: first.imageModel,
    videoModel: tier.videoModel,
    resolution: tier.resolution,
    aspectRatio: options.aspectRatio ?? '9:16',
    seconds: parts.reduce((sum, p) => sum + p.seconds, 0),
    imagePrompt: first.imagePrompt,
    videoPrompt: first.videoPrompt,
    ...(first.referenceUrls ? { referenceUrls: first.referenceUrls } : {}),
    parts,
  };
}
