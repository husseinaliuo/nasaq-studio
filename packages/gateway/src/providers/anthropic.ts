import { GatewayError, errorFromResponse } from '../errors';
import { send, type FetchLike } from '../http';
import type { TextAnswer, TextRequest } from '../types';
import type { TextProvider } from './provider';

/*
 * Anthropic's Messages API, for the scenario writer. Read on 14 December 2026 at
 * platform.claude.com (Sonnet 5.5 overview and migration guide, structured outputs, API versions):
 * - Sonnet 5.5 rejects a forced tool_choice ("tool" or "any") with a 400, so JSON comes through
 *   structured outputs: output_config.format = { type: "json_schema", schema }.
 * - temperature, top_p and top_k are rejected, and so is an assistant prefill.
 * - Thinking is on by default and comes back as thinking blocks before the text; read blocks by
 *   type. max_tokens covers thinking and text together.
 * - stop_reason "refusal" or "max_tokens" means the text may not match the schema.
 * - The key goes in x-api-key (Authorization: Bearer works too). Current version: 2026-10-21.
 */

export const ANTHROPIC_BASE_URL = 'https://api.anthropic.com';
export const ANTHROPIC_VERSION = '2026-10-21';

export interface AnthropicOptions {
  apiKey: string;
  baseUrl?: string;
  fetch?: FetchLike;
  /** Thinking plus a full scenario can take a while. */
  timeoutMs?: number;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const count = (value: unknown) => (typeof value === 'number' && value >= 0 ? value : 0);

/**
 * Anthropic's errors, mapped to the gateway's decisions. Its body is
 * {"type":"error","error":{"type":"...","message":"..."}}; 403 is a permission problem, a low
 * credit balance comes as a 400 that says so, 529 means overloaded (temporary).
 */
export function anthropicError(status: number, headers: Headers, body: unknown): GatewayError {
  const base = errorFromResponse(status, headers, body);
  const error = isRecord(body) && isRecord(body.error) ? body.error : {};
  const message = typeof error.message === 'string' ? error.message : base.message;
  const type = typeof error.type === 'string' ? error.type : `HTTP ${status}`;
  const code =
    status === 403 ? 'AUTH' : /credit balance/i.test(message) ? 'INSUFFICIENT_FUNDS' : base.code;
  return new GatewayError(code, `Anthropic ${type}: ${message}`, {
    httpStatus: status,
    retryable: base.retryable,
    fallbackAllowed: base.fallbackAllowed,
    retryAfterMs: base.retryAfterMs,
    correlationId: headers.get('request-id') ?? undefined,
  });
}

export function anthropicProvider(options: AnthropicOptions): TextProvider {
  const baseUrl = options.baseUrl ?? ANTHROPIC_BASE_URL;
  const fetchImpl: FetchLike = options.fetch ?? ((input, init) => fetch(input, init));
  const timeoutMs = options.timeoutMs ?? 180_000;

  return {
    id: 'anthropic',

    async complete(model: string, request: TextRequest): Promise<TextAnswer> {
      const answer = await send({
        fetch: fetchImpl,
        method: 'POST',
        url: `${baseUrl}/v1/messages`,
        headers: { 'x-api-key': options.apiKey, 'anthropic-version': ANTHROPIC_VERSION },
        body: {
          model,
          max_tokens: request.maxTokens,
          // The instructions are the same for every idea, so they are cached between calls.
          system: [{ type: 'text', text: request.system, cache_control: { type: 'ephemeral' } }],
          messages: [{ role: 'user', content: request.prompt }],
          ...(request.jsonSchema
            ? { output_config: { format: { type: 'json_schema', schema: request.jsonSchema } } }
            : {}),
        },
        timeoutMs,
        toError: anthropicError,
      });

      const body = isRecord(answer.body) ? answer.body : {};
      if (!Array.isArray(body.content) || typeof body.stop_reason !== 'string') {
        throw new GatewayError('BAD_RESPONSE', 'Anthropic answer without content or stop_reason', {
          httpStatus: answer.status,
        });
      }
      // Thinking blocks come first; only the text blocks are the answer.
      const text = body.content
        .filter((block): block is { type: 'text'; text: string } => {
          return isRecord(block) && block.type === 'text' && typeof block.text === 'string';
        })
        .map((block) => block.text)
        .join('');
      const usage = isRecord(body.usage) ? body.usage : {};
      const requestId = answer.headers.get('request-id') ?? undefined;
      return {
        text,
        stopReason: body.stop_reason,
        usage: {
          input: count(usage.input_tokens),
          output: count(usage.output_tokens),
          cacheWrite: count(usage.cache_creation_input_tokens),
          cacheRead: count(usage.cache_read_input_tokens),
        },
        ...(requestId ? { requestId } : {}),
      };
    },
  };
}
