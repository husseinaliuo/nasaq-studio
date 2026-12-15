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
 * Prices are by resolution and audio (prices.ts). Higgsfield's come from its own estimate
 * endpoint, which answers with its standard per-second rates as text (no account discount):
 * Staging price check run 49319439974, 14 December 2026. fal's come from its model pages.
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
    // The same rate with or without audio: the rate text names no audio price.
    prices: [
      { resolution: '480p', usd: 0.1177 },
      { resolution: '720p', usd: 0.2647 },
      { resolution: '1080p', usd: 0.6518 },
    ],
    pricesFrom: 'Higgsfield estimate rate text (standard rate, no discount), 14 December 2026',
    costVerified: true,
    fallbackId: 'fal-seedance-2.5-i2v',
    toBody: seedanceBody,
    units: seconds,
    note: 'Main candidate: Arabic is one of its 11 dialogue languages. 480p or 720p, 4 to 30 s.',
  },
  {
    id: 'hf-kling-4.5-preview-i2v',
    capability: 'image_to_video',
    provider: 'higgsfield',
    path: 'kling-video/v4.5-preview/image-to-video',
    verification: 'estimate',
    enabled: true,
    unit: 'second',
    prices: [
      { resolution: '480p', usd: 0.049 },
      { resolution: '1080p', usd: 0.197 },
    ],
    pricesFrom:
      'Higgsfield estimate, 15 December 2026 (price probe): 480p is a draft; finishing a draft at 1080p is billed again at 0.197',
    costVerified: true,
    toBody: (input) => {
      const v = asVideo(input);
      return {
        prompt: v.prompt,
        image_url: v.imageUrl,
        duration: v.durationS,
        resolution: v.resolution,
        // 480p is the draft mode (its own rate in the price text).
        draft: v.resolution === '480p',
      };
    },
    units: seconds,
    note: 'Native audio and dialogue, plans its own shots, 3 to 45 s. Strict schema.',
  },
  {
    id: 'hf-minimax-h3-highspeed-i2v',
    capability: 'image_to_video',
    provider: 'higgsfield',
    path: 'minimax/h3-highspeed/image-to-video',
    verification: 'estimate',
    enabled: true,
    unit: 'second',
    prices: [{ usd: 0.06 }],
    pricesFrom: 'Higgsfield estimate, 15 December 2026 (price probe): 0.90 for 15 s',
    costVerified: true,
    toBody: (input) => {
      const v = asVideo(input);
      return { prompt: v.prompt, image_url: v.imageUrl, duration: v.durationS };
    },
    units: seconds,
    note: 'Fast. Native stereo audio; Arabic is one of its 11 dialogue languages. 4 to 15 s, no resolution field.',
  },
  {
    id: 'hf-minimax-h3-i2v',
    capability: 'image_to_video',
    provider: 'higgsfield',
    path: 'minimax/h3/image-to-video',
    verification: 'estimate',
    enabled: true,
    unit: 'second',
    prices: [{ usd: 0.13 }],
    pricesFrom: 'Higgsfield estimate, 15 December 2026 (price probe): 1.95 for 15 s',
    costVerified: true,
    toBody: (input) => {
      const v = asVideo(input);
      return { prompt: v.prompt, image_url: v.imageUrl, duration: v.durationS };
    },
    units: seconds,
    note: '4 to 15 s.',
  },
  {
    id: 'hf-kling-4.0-flash-i2v',
    capability: 'image_to_video',
    provider: 'higgsfield',
    path: 'kling-video/v4.0-flash/image-to-video',
    verification: 'estimate',
    enabled: true,
    unit: 'second',
    prices: [{ usd: 0.094 }],
    pricesFrom: 'Higgsfield estimate, 15 December 2026 (price probe): 1.41 for 15 s',
    costVerified: true,
    toBody: (input) => {
      const v = asVideo(input);
      return { prompt: v.prompt, image_url: v.imageUrl, duration: v.durationS };
    },
    units: seconds,
    note: '720p.',
  },
  {
    id: 'hf-kling-4.0-i2v',
    capability: 'image_to_video',
    provider: 'higgsfield',
    path: 'kling-video/v4.0/image-to-video',
    verification: 'estimate',
    enabled: true,
    unit: 'second',
    prices: [
      { resolution: '720p', usd: 0.1257 },
      { resolution: '1080p', usd: 0.1879 },
    ],
    pricesFrom: 'Higgsfield estimate, 15 December 2026 (price probe) (rate text; HDR extra)',
    costVerified: true,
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
    note: 'Stereo audio and lip-sync, 3 to 30 s.',
  },
  {
    id: 'hf-happy-horse-1-i2v',
    capability: 'image_to_video',
    provider: 'higgsfield',
    path: 'alibaba/happy-horse/image-to-video',
    verification: 'estimate',
    enabled: true,
    unit: 'second',
    prices: [{ usd: 0.14 }],
    pricesFrom: 'Higgsfield estimate, 15 December 2026 (price probe): 2.10 for 15 s',
    costVerified: true,
    toBody: (input) => {
      const v = asVideo(input);
      return { prompt: v.prompt, image_url: v.imageUrl, duration: v.durationS };
    },
    units: seconds,
    note: 'Alibaba: expressive acting, multilingual dialogue.',
  },
  {
    id: 'hf-happy-horse-1.1-i2v',
    capability: 'image_to_video',
    provider: 'higgsfield',
    path: 'alibaba/happy-horse/v1.1/image-to-video',
    verification: 'estimate',
    enabled: true,
    unit: 'second',
    prices: [{ usd: 0.18 }],
    pricesFrom: 'Higgsfield estimate, 15 December 2026 (price probe): 2.70 for 15 s',
    costVerified: true,
    toBody: (input) => {
      const v = asVideo(input);
      return { prompt: v.prompt, image_url: v.imageUrl, duration: v.durationS };
    },
    units: seconds,
    note: 'Alibaba, up to 45 s.',
  },
  {
    id: 'hf-wan-2.6-i2v',
    capability: 'image_to_video',
    provider: 'higgsfield',
    path: 'wan/v2.6/image-to-video',
    verification: 'template',
    enabled: true,
    unit: 'second',
    prices: [{ usd: 0.0752 }],
    pricesFrom:
      'Higgsfield estimate rate text, 15 December 2026 (price probe), same at 480p and 720p',
    costVerified: true,
    toBody: (input) => {
      const v = asVideo(input);
      return {
        prompt: v.prompt,
        image_url: v.imageUrl,
        duration: v.durationS,
        resolution: v.resolution,
        audio: v.withAudio,
        // Alibaba's names for its multi-shot mode; not yet confirmed on Higgsfield.
        shot_type: v.multiShots ? 'multi' : 'single',
        prompt_extend: v.multiShots ?? false,
      };
    },
    units: seconds,
    note: 'Path from the Higgsfield templates (generic mapper). Multi-shot fields unconfirmed. 5, 10 or 15 s.',
  },
  {
    id: 'hf-kling-3.0-std-i2v',
    capability: 'image_to_video',
    provider: 'higgsfield',
    path: 'kling-video/v3.0/std/image-to-video',
    verification: 'template',
    enabled: true,
    unit: 'second',
    // 720p only; the price depends on sound on or off. No 480p, so no 480p price.
    prices: [
      { resolution: '720p', audio: false, usd: 0.0714 },
      { resolution: '720p', audio: true, usd: 0.1071 },
    ],
    pricesFrom: 'Higgsfield estimate rate text (standard rate, no discount), 14 December 2026',
    costVerified: true,
    toBody: (input) => {
      const v = asVideo(input);
      return {
        prompt: v.prompt,
        image_url: v.imageUrl,
        duration: v.durationS,
        sound: v.withAudio ? 'on' : 'off',
        cfg_scale: 0.5,
        multi_shots: v.multiShots ?? false,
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
    prices: [
      { resolution: '480p', usd: 0.0375 },
      { resolution: '720p', usd: 0.075 },
      { resolution: '1080p', usd: 0.15 },
    ],
    pricesFrom: 'Higgsfield estimate rate text (standard rate, no discount), 14 December 2026',
    costVerified: true,
    fallbackId: 'fal-wan-3.0-i2v',
    toBody: (input) => {
      const v = asVideo(input);
      return {
        prompt: v.prompt,
        image_url: v.imageUrl,
        duration: v.durationS,
        resolution: v.resolution,
        // The template sends aspect_ratio for Wan (16:9 by default); our videos are vertical.
        aspect_ratio: v.aspectRatio ?? '9:16',
      };
    },
    units: seconds,
    note: 'The template lists 720p/1080p and 4 to 10 s, with no audio switch: whether it speaks quoted lines is what test 0.7 checks. 480p is priced by Higgsfield but not in the template.',
  },
  {
    id: 'hf-seedream-5.0-pro-edit',
    capability: 'image',
    provider: 'higgsfield',
    path: 'bytedance/seedream/v5.0/pro/edit',
    verification: 'estimate',
    enabled: true,
    unit: 'image',
    prices: [{ usd: 0.108 }],
    pricesFrom: 'Higgsfield estimate, 15 December 2026 (price probe, run 49640200262)',
    costVerified: true,
    toBody: (input) => {
      const i = input as ImageInput;
      return {
        prompt: i.prompt,
        image_urls: i.referenceUrls ?? [],
        aspect_ratio: i.aspectRatio ?? '9:16',
      };
    },
    units: () => 1,
    note: 'Draws the first frame from the photos users give of their characters (image_urls). The path is confirmed by the estimate; the rest of the body is not yet tried on a real run.',
  },
  {
    id: 'hf-soul-2',
    capability: 'image',
    provider: 'higgsfield',
    path: 'higgsfield-ai/soul/v2/standard',
    verification: 'template',
    enabled: true,
    unit: 'image',
    // Higgsfield's estimate decides; this is the price its API page showed.
    prices: [{ resolution: '720p', usd: 0.004 }],
    pricesFrom: 'Higgsfield estimate, 14 December 2026 (staging price check, run 49350044519)',
    costVerified: true,
    toBody: (input) => {
      const i = input as ImageInput;
      return {
        prompt: i.prompt,
        batch_size: 1,
        resolution: i.resolution ?? '720p',
        aspect_ratio: i.aspectRatio ?? '9:16',
        enhance_prompt: false,
      };
    },
    units: () => 1,
    note: 'Photoreal images: the first frames of characters for the dialect test (0.7).',
  },
  {
    id: 'fal-seedance-2.5-i2v',
    capability: 'image_to_video',
    provider: 'fal',
    path: 'bytedance/seedance-2.5/image-to-video',
    verification: 'docs',
    enabled: true,
    unit: 'second',
    prices: [
      { resolution: '480p', usd: 0.2205 },
      { resolution: '720p', usd: 0.473 },
    ],
    pricesFrom: 'fal.ai Seedance 2.5 page, 13 December 2026',
    costVerified: true,
    toBody: seedanceBody,
    units: seconds,
    note: 'Emergency backup only: about 4 USD for a 15 s clip at 480p. fal shows image_url; the other field names follow Higgsfield and get checked on the first real run.',
  },
  {
    id: 'fal-wan-3.0-i2v',
    capability: 'image_to_video',
    provider: 'fal',
    path: 'alibaba/wan-3.0/image-to-video',
    verification: 'docs',
    enabled: true,
    unit: 'second',
    // Only the 720p price is known (from another host); other resolutions have no price.
    prices: [{ resolution: '720p', usd: 0.15 }],
    pricesFrom: 'Krea Wan 3.0 page (720p), until fal confirms',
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
    prices: [{ resolution: '720p', usd: 0.01 }],
    pricesFrom: 'fal.ai Topaz page (up to 720p), 13 December 2026',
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
  {
    id: 'anthropic-haiku-5.5',
    capability: 'text',
    provider: 'anthropic',
    model: 'claude-haiku-5-5',
    verification: 'docs',
    enabled: true,
    // platform.claude.com/docs/en/about-claude/pricing, read 15 December 2026: the prices for
    // prompts up to 100,000 tokens (ours are a few thousand). Over that it costs five times more.
    pricesPerMTokUsd: { input: 0.1, output: 0.5, cacheWrite: 0.125, cacheRead: 0.01 },
    costVerified: true,
    note: 'Fills in the English parts (place, looks, shots) of a scenario the user wrote. Never writes the lines.',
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
