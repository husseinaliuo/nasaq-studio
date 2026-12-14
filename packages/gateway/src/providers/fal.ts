import { GatewayError } from '../errors';
import { asRecord, requireField, send, stringField, type FetchLike } from '../http';
import type { JobRecord } from '../types';
import { collectOutputs, type Provider, type ProviderState } from './provider';

export const FAL_QUEUE_URL = 'https://queue.fal.run';

export interface FalOptions {
  apiKey: string;
  baseUrl?: string;
  fetch?: FetchLike;
  timeoutMs?: number;
}

/**
 * fal queue API (fal.ai/docs/api-reference/inference-api): submit POST /<model>, then use the
 * status_url, response_url and cancel_url it returns (never build them by hand). COMPLETED is
 * also the state of a failed or canceled request, so the result decides. fal documents no
 * idempotency key, so a submit that timed out is never sent again.
 */
export function falProvider(options: FalOptions): Provider {
  const apiKey = options.apiKey.trim();
  if (!apiKey) throw new GatewayError('PROVIDER_NOT_CONFIGURED', 'FAL_KEY is empty');
  const baseUrl = (options.baseUrl ?? FAL_QUEUE_URL).replace(/\/$/, '');
  const fetchImpl = options.fetch ?? ((input, init) => fetch(input, init));
  const timeoutMs = options.timeoutMs ?? 30_000;
  const auth = { Authorization: `Key ${apiKey}` };

  const urlOf = (job: JobRecord, key: 'statusUrl' | 'responseUrl' | 'cancelUrl') => {
    const url = job[key];
    if (!url) throw new GatewayError('BAD_RESPONSE', `Job ${job.id} has no fal ${key}`);
    return url;
  };

  return {
    id: 'fal',
    supportsIdempotencyKey: false,

    async submit(path, body) {
      const { body: payload } = await send({
        fetch: fetchImpl,
        method: 'POST',
        url: `${baseUrl}/${path}`,
        headers: auth,
        body,
        timeoutMs,
      });
      const data = asRecord(payload);
      return {
        requestId: requireField(data, 'request_id', 'fal submit'),
        statusUrl: requireField(data, 'status_url', 'fal submit'),
        responseUrl: requireField(data, 'response_url', 'fal submit'),
        cancelUrl: requireField(data, 'cancel_url', 'fal submit'),
      };
    },

    async status(job): Promise<ProviderState> {
      const { body } = await send({
        fetch: fetchImpl,
        method: 'GET',
        url: urlOf(job, 'statusUrl'),
        headers: auth,
        timeoutMs,
      });
      const status = stringField(asRecord(body), 'status');
      if (status === 'IN_QUEUE') return { state: 'pending', running: false };
      if (status === 'IN_PROGRESS') return { state: 'pending', running: true };
      if (status !== 'COMPLETED') {
        throw new GatewayError('BAD_RESPONSE', `Unknown fal status: ${String(status)}`);
      }
      try {
        const { body: result } = await send({
          fetch: fetchImpl,
          method: 'GET',
          url: urlOf(job, 'responseUrl'),
          headers: auth,
          timeoutMs,
        });
        const outputs = collectOutputs(asRecord(result));
        if (outputs.length === 0)
          return { state: 'failed', message: 'Completed without any output URL' };
        return { state: 'completed', outputs };
      } catch (err) {
        if (err instanceof GatewayError && err.httpStatus !== undefined && err.httpStatus < 500) {
          return { state: 'failed', message: err.message };
        }
        throw err;
      }
    },

    async cancel(job) {
      await send({
        fetch: fetchImpl,
        method: 'PUT',
        url: urlOf(job, 'cancelUrl'),
        headers: auth,
        timeoutMs,
      });
    },
  };
}
