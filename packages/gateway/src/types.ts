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
export type Verification = 'docs' | 'template' | 'unverified';

export type CostUnit = 'second' | 'image';

/** The one input shape the pipeline uses for a talking or moving shot. */
export interface ImageToVideoInput {
  prompt: string;
  imageUrl: string;
  durationS: number;
  resolution: '480p' | '720p' | '1080p';
  /** Native audio: dialogue in quotes inside the prompt becomes speech with lip-sync. */
  withAudio: boolean;
}

export interface ImageInput {
  prompt: string;
  referenceUrls?: string[];
  aspectRatio?: '9:16' | '1:1' | '16:9';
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
  /** Our best known price. Higgsfield's estimate endpoint is the authority when it answers. */
  costPerUnitUsd: number;
  costVerified: boolean;
  /** Model to try when this one fails before producing anything. */
  fallbackId?: string;
  /** Builds the provider's JSON body from our input. */
  toBody: (input: GatewayInput) => Record<string, unknown>;
  /** How many cost units this input uses. */
  units: (input: GatewayInput) => number;
  note?: string;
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
 * Where a job's cost came from: an amount the provider quoted, our sum from the provider's own
 * per-second rate text (standard rate, before any account discount), or our price list.
 */
export type CostSource = 'provider_estimate' | 'provider_rate' | 'registry';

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
