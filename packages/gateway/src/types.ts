/** What a model does. The product asks for a capability; the gateway picks the model. */
export type Capability =
  'text' | 'image' | 'image_to_video' | 'upscale' | 'tts' | 'lipsync' | 'music' | 'moderation';

export type ProviderId = 'higgsfield' | 'fal';

/**
 * Where a model's path and input fields come from:
 * - docs: the provider's own documentation
 * - template: Higgsfield's official app template (higgsfield-ai/app-templates)
 * - unverified: not confirmed yet; the gateway refuses to call it
 */
/** estimate: Higgsfield's free estimate answered for this path with our account. */
export type Verification = 'docs' | 'template' | 'estimate' | 'unverified';

export type CostUnit = 'second' | 'image';
export type Resolution = '480p' | '720p' | '1080p';
export type AspectRatio = '9:16' | '1:1' | '16:9';

/** The one input shape the pipeline uses for a talking or moving shot. */
export interface ImageToVideoInput {
  prompt: string;
  imageUrl: string;
  durationS: number;
  resolution: Resolution;
  /** Native audio: dialogue in quotes inside the prompt becomes speech with lip-sync. */
  withAudio: boolean;
  /** Only for models that ask for it (Wan 3.0); the others follow the image. 9:16 by default. */
  aspectRatio?: AspectRatio;
  /** One request makes the whole scene as several shots, its timing written in the prompt. */
  multiShots?: boolean;
}

export interface ImageInput {
  prompt: string;
  referenceUrls?: string[];
  aspectRatio?: AspectRatio;
  resolution?: Resolution;
}

export interface UpscaleInput {
  videoUrl: string;
  durationS: number;
  targetResolution: '720p' | '1080p';
}

export type GatewayInput = ImageToVideoInput | ImageInput | UpscaleInput;

export interface ModelEntry {
  id: string;
  capability: Capability;
  provider: ProviderId;
  /** Path after the provider's base URL, for example "bytedance/seedance-2.5/image-to-video". */
  path: string;
  verification: Verification;
  enabled: boolean;
  unit: CostUnit;
  /**
   * Our price list, by resolution and audio. The provider's own estimate is the authority when it
   * answers; this list is used when it does not. A request no row matches has no price, and the
   * gateway refuses to send it rather than guess (see prices.ts).
   */
  prices: readonly PriceRow[];
  /** Where the prices come from, and when they were read. */
  pricesFrom: string;
  costVerified: boolean;
  /** Model to try when this one fails before producing anything. */
  fallbackId?: string;
  /** Builds the provider's JSON body from our input. */
  toBody: (input: GatewayInput) => Record<string, unknown>;
  /** How many cost units this input uses. */
  units: (input: GatewayInput) => number;
  note?: string;
}

/** One price in a model's list. A field left out matches any value of it. */
export interface PriceRow {
  resolution?: Resolution;
  /** With native audio (true) or silent (false). */
  audio?: boolean;
  /** USD per unit of the model (a second of video, or an image). */
  usd: number;
}

export type JobStatus =
  | 'queued'
  | 'running'
  | 'completed'
  | 'failed'
  | 'blocked'
  | 'canceled'
  /** We may or may not have been charged: the provider never answered and resending is unsafe. */
  | 'ambiguous';

export interface MediaOutput {
  kind: 'image' | 'video' | 'audio';
  url: string;
}

/**
 * Where a cost came from: an amount the provider quoted, our sum from the provider's own
 * per-second rate text (standard rate, before any account discount), our price list, or the
 * provider's token counts times our token prices (text).
 */
export type CostSource = 'provider_estimate' | 'provider_rate' | 'registry' | 'usage';

export interface JobRecord {
  id: string;
  idempotencyKey: string;
  modelId: string;
  provider: ProviderId;
  status: JobStatus;
  input: GatewayInput;
  providerRequestId?: string;
  statusUrl?: string;
  responseUrl?: string;
  cancelUrl?: string;
  units: number;
  costUsd: number;
  costSource: CostSource;
  submitAttempts: number;
  outputs: MediaOutput[];
  error?: { code: string; message: string; correlationId?: string };
  /** Set on a fallback job: the job it replaced. */
  fallbackFrom?: string;
  /** Set on a job that failed over: the job that replaced it. */
  replacedBy?: string;
  /** Why no fallback was sent for a failed job (no key, no budget, no price...). */
  fallbackSkipped?: string;
  /** The test this job belongs to; the budget limits spend per experiment. */
  experiment?: string;
  /** Its line in the spend ledger. */
  spendId?: string;
  /** Where its outputs were copied in our storage (R2). */
  storedKeys?: string[];
  createdAt: string;
  updatedAt: string;
}

/** Text models (the scenario writer) answer in one request, so they live apart from media jobs. */
export type TextProviderId = 'anthropic';

/** USD per million tokens. */
export interface TokenPrices {
  input: number;
  output: number;
  /** Writing the prompt cache (5-minute cache). */
  cacheWrite: number;
  cacheRead: number;
}

export interface TextModelEntry {
  id: string;
  capability: 'text';
  provider: TextProviderId;
  /** The provider's model name, for example "claude-sonnet-5-5". */
  model: string;
  verification: Verification;
  enabled: boolean;
  pricesPerMTokUsd: TokenPrices;
  costVerified: boolean;
  note?: string;
}

export interface TextRequest {
  /** Instructions that stay the same between calls; cached by the provider when it can. */
  system: string;
  prompt: string;
  /** A JSON Schema the answer must follow (structured output). The answer is then JSON text. */
  jsonSchema?: Record<string, unknown>;
  /** Covers thinking and the answer together. */
  maxTokens: number;
  /**
   * How hard the model thinks (Anthropic's output_config.effort). Left out, the model's own
   * default applies (high on Sonnet 5.5, medium on Haiku 5.5).
   */
  effort?: 'low' | 'medium' | 'high';
  /** Groups its cost in the spend ledger. Text is recorded there, never capped. */
  experiment?: string;
  /**
   * Streams the answer: called with each new piece of its text as it arrives. Thinking is not
   * passed on. The full text still comes back in the result.
   */
  onText?: (delta: string) => void;
}

export interface TokenUsage {
  input: number;
  output: number;
  cacheWrite: number;
  cacheRead: number;
}

export interface TextAnswer {
  text: string;
  /** end_turn when complete; refusal and max_tokens mean the text cannot be trusted as JSON. */
  stopReason: string;
  usage: TokenUsage;
  requestId?: string;
}

export interface TextResult extends TextAnswer {
  modelId: string;
  costUsd: number;
  attempts: number;
}
