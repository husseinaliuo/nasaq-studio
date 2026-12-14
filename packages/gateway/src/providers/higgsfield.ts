import { GatewayError } from '../errors';
import { describeRaw, parseEstimate } from '../estimate';
import { asRecord, requireField, send, stringField, type FetchLike } from '../http';
import type { JobRecord } from '../types';
import { collectOutputs, type Provider, type ProviderState } from './provider';

export const HIGGSFIELD_BASE_URL = 'https://api.higgsfield.ai';

export interface HiggsfieldOptions {
  /** The key exactly as copied from open.higgsfield.ai (it already contains id:secret). */
  apiKey: string;
  baseUrl?: string;
  fetch?: FetchLike;
  timeoutMs?: number;
}

/**
 * Higgsfield REST, per docs/HIGGSFIELD_API_OFFICIAL.md and docs.higgsfield.ai:
 * submit POST /<model-path>, poll GET /requests/<id>/status, cancel POST /requests/<id>/cancel,
 * price POST /estimate/<model-path>. Every submit carries an Idempotency-Key, so a submit that
 * timed out can be sent again with the same key without a second charge.
 */
export function higgsfieldProvider(options: HiggsfieldOptions): Provider {
  const apiKey = options.apiKey.trim();
  if (!apiKey) throw new GatewayError('PROVIDER_NOT_CONFIGURED', 'HF_API_KEY is empty');
  const baseUrl = (options.baseUrl ?? HIGGSFIELD_BASE_URL).replace(/\/$/, '');
  const fetchImpl = options.fetch ?? ((input, init) => fetch(input, init));
  const timeoutMs = options.timeoutMs ?? 30_000;
  const auth = { Authorization: `Key ${apiKey}` };

  const requestUrl = (job: JobRecord, suffix: 'status' | 'cancel') => {
    const id = job.providerRequestId;
    if (!id) throw new GatewayError('BAD_RESPONSE', `Job ${job.id} has no Higgsfield request id`);
    return `${baseUrl}/requests/${encodeURIComponent(id)}/${suffix}`;
  };

  return {
    id: 'higgsfield',
    supportsIdempotencyKey: true,

    async submit(path, body, idempotencyKey) {
      const { body: payload } = await send({
        fetch: fetchImpl,
        method: 'POST',
        url: `${baseUrl}/${path}`,
        headers: { ...auth, 'Idempotency-Key': idempotencyKey },
        body,
        timeoutMs,
      });
      const data = asRecord(payload);
      const statusUrl = stringField(data, 'status_url');
      const cancelUrl = stringField(data, 'cancel_url');
      return {
        requestId: requireField(data, 'request_id', 'Higgsfield submit'),
        ...(statusUrl ? { statusUrl } : {}),
        ...(cancelUrl ? { cancelUrl } : {}),
      };
    },

    async status(job): Promise<ProviderState> {
      const { body } = await send({
        fetch: fetchImpl,
        method: 'GET',
        url: requestUrl(job, 'status'),
        headers: auth,
        timeoutMs,
      });
      const data = asRecord(body);
      const status = stringField(data, 'status');
      const error = stringField(data, 'error') ?? '';
      switch (status) {
        case 'queued':
          return { state: 'pending', running: false };
        case 'in_progress':
          return { state: 'pending', running: true };
        case 'completed': {
          const outputs = collectOutputs(data);
          if (outputs.length === 0) {
            return { state: 'failed', message: 'Completed without any output URL' };
          }
          return { state: 'completed', outputs };
        }
        case 'failed':
          return { state: 'failed', message: error || 'Generation failed' };
        case 'nsfw':
          return { state: 'blocked', message: error || 'Blocked by content moderation' };
        case 'canceled':
          return { state: 'canceled' };
        default:
          throw new GatewayError('BAD_RESPONSE', `Unknown Higgsfield status: ${String(status)}`);
      }
    },

    async cancel(job) {
      // Only queued requests can be canceled; a request already processing answers with an error.
      await send({
        fetch: fetchImpl,
        method: 'POST',
        url: requestUrl(job, 'cancel'),
        headers: auth,
        body: {},
        timeoutMs,
      });
    },

    async estimate(path, body) {
      const answer = await send({
        fetch: fetchImpl,
        method: 'POST',
        url: `${baseUrl}/estimate/${path}`,
        headers: auth,
        body,
        timeoutMs,
      });
      const estimate = parseEstimate(answer.body);
      if (!estimate) {
        throw new GatewayError(
          'BAD_RESPONSE',
          'Higgsfield estimate: no dollar amount in the answer',
          {
            httpStatus: answer.status,
            correlationId: answer.headers.get('x-correlation-id') ?? undefined,
            raw: describeRaw(answer, [
              apiKey,
              ...apiKey.split(':').filter((part) => part.length >= 8),
            ]),
          },
        );
      }
      return estimate;
    },
  };
}
