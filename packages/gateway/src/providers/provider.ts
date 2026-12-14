import type { Estimate, PriceContext } from '../estimate';
import type {
  JobRecord,
  MediaOutput,
  ProviderId,
  TextAnswer,
  TextProviderId,
  TextRequest,
} from '../types';

export interface Submitted {
  requestId: string;
  statusUrl?: string;
  responseUrl?: string;
  cancelUrl?: string;
}

export type ProviderState =
  | { state: 'pending'; running: boolean }
  | { state: 'completed'; outputs: MediaOutput[] }
  | { state: 'failed'; message: string }
  | { state: 'blocked'; message: string }
  | { state: 'canceled' };

export interface Provider {
  id: ProviderId;
  /**
   * True when the provider de-duplicates requests by idempotency key, so a request that
   * timed out can be sent again without paying twice.
   */
  supportsIdempotencyKey: boolean;
  submit(path: string, body: Record<string, unknown>, idempotencyKey: string): Promise<Submitted>;
  status(job: JobRecord): Promise<ProviderState>;
  cancel(job: JobRecord): Promise<void>;
  /**
   * Price in USD for this request, without running it. Not every provider has one. The context
   * (seconds, resolution, audio) is for answers that give per-second rates instead of an amount.
   */
  estimate?(path: string, body: Record<string, unknown>, context: PriceContext): Promise<Estimate>;
}

export function collectOutputs(data: Record<string, unknown>): MediaOutput[] {
  const outputs: MediaOutput[] = [];
  const add = (kind: MediaOutput['kind'], value: unknown) => {
    if (value && typeof value === 'object' && 'url' in value) {
      const url = (value as { url: unknown }).url;
      if (typeof url === 'string' && url) outputs.push({ kind, url });
    }
  };
  if (Array.isArray(data.images)) data.images.forEach((item) => add('image', item));
  add('image', data.image);
  add('video', data.video);
  add('audio', data.audio);
  if (Array.isArray(data.audios)) data.audios.forEach((item) => add('audio', item));
  return outputs;
}

/** A text model provider: one request, one answer. */
export interface TextProvider {
  id: TextProviderId;
  complete(model: string, request: TextRequest): Promise<TextAnswer>;
}
