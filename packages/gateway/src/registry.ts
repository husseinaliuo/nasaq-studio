import type {
  GatewayInput,
  ImageInput,
  ImageToVideoInput,
  ModelEntry,
  TextModelEntry,
  UpscaleInput,
} from './types';

/*
 * Phase 0 model list. In Phase 1 it moves to the model_catalog table and the admin panel.
 *
 * Sources for each path and body:
 * - Higgsfield: the official app template (github.com/higgsfield-ai/app-templates,
 *   generation/catalog/models), read on 14 December 2026.
 * - fal: the model pages on fal.ai.
 * Prices: Higgsfield's API page (with its default 15% discount) and fal's model pages.
 * Higgsfield's estimate endpoint answers with its standard per-second rates as text (no account
 * discount); estimate.ts reads it. The Staging price check shows those rates next to these.
 */

const asVideo = (input: GatewayInput) => input as ImageToVideoInput;
const seconds = (input: GatewayInput) => Math.ceil(asVideo(input).durationS);

const seedanceBody = (input: GatewayInput) => {
  const v = asVideo(input);
  return {
    prompt: v.prompt,
    image_url: v.imageUrl,
    duration: v.durationS,
    resolution: v.resolution,
    generate_audio: v.withAudio,
  };
};

export const MODELS: readonly ModelEntry[] = [
  {
    id: 'hf-seedance-2.5-i2v',
    capability: 'image_to_video',
    provider: 'higgsfield',
    path: 'bytedance/seedance-2.5/image-to-video',
    verification: 'template',
    enabled: true,
    unit: 'second',
    costPerUnitUsd: 0.1177,
    costVerified: false,
    fallbackId: 'fal-seedance-2.5-i2v',
    toBody: seedanceBody,
    units: seconds,
    note: 'Main candidate: Arabic is one of its 11 dialogue languages. 480p or 720p, 4 to 30 s.',
  },
  {
    id: 'hf-kling-3.0-std-i2v',
    capability: 'image_to_video',
    provider: 'higgsfield',
    path: 'kling-video/v3.0/std/image-to-video',
    verification: 'template',
    enabled: true,
    unit: 'second',
    costPerUnitUsd: 0.1071,
    costVerified: false,
    toBody: (input) => {
      const v = asVideo(input);
      return {
        prompt: v.prompt,
        image_url: v.imageUrl,
        duration: v.durationS,
        sound: v.withAudio ? 'on' : 'off',
        cfg_scale: 0.5,
        multi_shots: false,
      };
    },
    units: seconds,
    note: 'Arabic is not one of its five official dialogue languages; in the dialect test only. 3 to 15 s.',
  },
  {
    id: 'hf-wan-3.0-i2v',
    capability: 'image_to_video',
    provider: 'higgsfield',
    path: 'alibaba/wan-3.0/image-to-video',
    verification: 'template',
    enabled: true,
    unit: 'second',
    costPerUnitUsd: 0.0375,
    costVerified: false,
    fallbackId: 'fal-wan-3.0-i2v',
    toBody: (input) => {
      const v = asVideo(input);
      return {
        prompt: v.prompt,
        image_url: v.imageUrl,
        duration: v.durationS,
        resolution: v.resolution,
      };
    },
    units: seconds,
    note: 'The template lists 720p/1080p and 4 to 10 s; its native-audio switch and 480p are not confirmed yet.',
  },
  {
    id: 'hf-seedream-5.0-pro',
    capability: 'image',
    provider: 'higgsfield',
    path: '',
    verification: 'unverified',
    enabled: false,
    unit: 'image',
    costPerUnitUsd: 0.054,
    costVerified: false,
    toBody: (input) => {
      const i = input as ImageInput;
      return { prompt: i.prompt, image_urls: i.referenceUrls ?? [], aspect_ratio: i.aspectRatio };
    },
    units: () => 1,
    note: 'Listed on the Higgsfield API page but not in the official template; path not confirmed.',
  },
  {
    id: 'fal-seedance-2.5-i2v',
    capability: 'image_to_video',
    provider: 'fal',
    path: 'bytedance/seedance-2.5/image-to-video',
    verification: 'docs',
    enabled: true,
    unit: 'second',
    costPerUnitUsd: 0.2205,
    costVerified: true,
    toBody: seedanceBody,
    units: seconds,
    note: 'Emergency backup only: about 4 USD for a 15 s clip. Price is for 480p; 720p is 0.473 per second. fal shows image_url; the other field names follow Higgsfield and get checked on the first real run.',
  },
  {
    id: 'fal-wan-3.0-i2v',
    capability: 'image_to_video',
    provider: 'fal',
    path: 'alibaba/wan-3.0/image-to-video',
    verification: 'docs',
    enabled: true,
    unit: 'second',
    costPerUnitUsd: 0.15,
    costVerified: false,
    toBody: (input) => {
      const v = asVideo(input);
      return {
        prompt: v.prompt,
        start_image_url: v.imageUrl,
        duration: v.durationS,
        resolution: v.resolution,
      };
    },
    units: seconds,
    note: 'fal lists start_image_url as the image field; price taken from another host (Krea, 720p) until fal confirms.',
  },
  {
    id: 'fal-topaz-upscale',
    capability: 'upscale',
    provider: 'fal',
    path: 'fal-ai/topaz/upscale/video',
    verification: 'unverified',
    enabled: false,
    unit: 'second',
    costPerUnitUsd: 0.01,
    costVerified: true,
    toBody: (input) => {
      const u = input as UpscaleInput;
      return { video_url: u.videoUrl, target_resolution: u.targetResolution };
    },
    units: (input) => Math.ceil((input as UpscaleInput).durationS),
    note: 'Turns the approved 480p draft into the 720p final (0.01 USD per second up to 720p). Price is from fal; the input field names are checked in task 0.9 before it is enabled.',
  },
];

/** Text models. Anthropic is the approved provider for the scenario (decision in the Phase 0 plan). */
export const TEXT_MODELS: readonly TextModelEntry[] = [
  {
    id: 'anthropic-sonnet-5.5',
    capability: 'text',
    provider: 'anthropic',
    model: 'claude-sonnet-5-5',
    verification: 'docs',
    enabled: true,
    // platform.claude.com, Sonnet 5.5 overview, read 14 December 2026. Thinking is billed as output.
    pricesPerMTokUsd: { input: 2, output: 10, cacheWrite: 2.5, cacheRead: 0.1 },
    costVerified: true,
    note: 'Writes the scenario. JSON through structured outputs, because Sonnet 5.5 rejects a forced tool_choice.',
  },
];

export function findTextModel(
  models: readonly TextModelEntry[],
  id: string,
): TextModelEntry | undefined {
  return models.find((model) => model.id === id);
}

export function findModel(models: readonly ModelEntry[], id: string): ModelEntry | undefined {
  return models.find((model) => model.id === id);
}
