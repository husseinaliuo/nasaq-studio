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
 * - Streaming (stream: true) sends server-sent events: message_start (input usage),
 *   content_block_start/delta/stop (text_delta for text, thinking_delta for thinking),
 *   message_delta (stop_reason and the output usage so far), message_stop, ping, and error
 *   (for example overloaded_error) that can arrive after a 200.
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

const ERROR_STATUS: Record<string, number> = {
  invalid_request_error: 400,
  authentication_error: 401,
  permission_error: 403,
  not_found_error: 404,
  request_too_large: 413,
  rate_limit_error: 429,
  api_error: 500,
  overloaded_error: 529,
};

interface StreamState {
  text: string;
  stopReason: string | undefined;
  usage: Record<string, unknown>;
}

/** Applies one server-sent event to the answer so far. Returns the new text, if any. */
function applyEvent(state: StreamState, data: unknown, headers: Headers): string | undefined {
  if (!isRecord(data)) return undefined;
  switch (data.type) {
    case 'message_start': {
      const message = isRecord(data.message) ? data.message : {};
      if (isRecord(message.usage)) state.usage = { ...state.usage, ...message.usage };
      return undefined;
    }
    case 'content_block_delta': {
      const delta = isRecord(data.delta) ? data.delta : {};
      if (delta.type !== 'text_delta' || typeof delta.text !== 'string') return undefined;
      state.text += delta.text;
      return delta.text;
    }
    case 'message_delta': {
      const delta = isRecord(data.delta) ? data.delta : {};
      if (typeof delta.stop_reason === 'string') state.stopReason = delta.stop_reason;
      if (isRecord(data.usage)) state.usage = { ...state.usage, ...data.usage };
      return undefined;
    }
    case 'error': {
      const error = isRecord(data.error) ? data.error : {};
      const type = typeof error.type === 'string' ? error.type : 'api_error';
      throw anthropicError(ERROR_STATUS[type] ?? 500, headers, { type: 'error', error });
    }
    default:
      return undefined;
  }
}

/** Reads server-sent events from a body, one data object at a time. */
async function* events(body: ReadableStream<Uint8Array>): AsyncGenerator<unknown> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
    let end: number;
    while ((end = buffer.search(/\r?\n\r?\n/)) >= 0) {
      const block = buffer.slice(0, end);
      buffer = buffer.slice(end).replace(/^\r?\n\r?\n/, '');
      const data = block
        .split(/\r?\n/)
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).trimStart())
        .join('\n');
      if (!data) continue;
      try {
        yield JSON.parse(data) as unknown;
      } catch {
        throw new GatewayError('BAD_RESPONSE', 'Anthropic sent an event that is not JSON');
      }
    }
    if (done) return;
  }
}

export function anthropicProvider(options: AnthropicOptions): TextProvider {
  const baseUrl = options.baseUrl ?? ANTHROPIC_BASE_URL;
  const fetchImpl: FetchLike = options.fetch ?? ((input, init) => fetch(input, init));
  const timeoutMs = options.timeoutMs ?? 180_000;

  const headers = { 'x-api-key': options.apiKey, 'anthropic-version': ANTHROPIC_VERSION };
  const bodyOf = (model: string, request: TextRequest) => ({
    model,
    max_tokens: request.maxTokens,
    // The instructions are the same for every idea, so they are cached between calls.
    system: [{ type: 'text', text: request.system, cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content: request.prompt }],
    ...(request.jsonSchema || request.effort
      ? {
          output_config: {
            ...(request.jsonSchema
              ? { format: { type: 'json_schema', schema: request.jsonSchema } }
              : {}),
            ...(request.effort ? { effort: request.effort } : {}),
          },
        }
      : {}),
  });
  const usageOf = (usage: Record<string, unknown>) => ({
    input: count(usage.input_tokens),
    output: count(usage.output_tokens),
    cacheWrite: count(usage.cache_creation_input_tokens),
    cacheRead: count(usage.cache_read_input_tokens),
  });

  async function stream(
    model: string,
    request: TextRequest,
    onText: (delta: string) => void,
  ): Promise<TextAnswer> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      let response: Response;
      try {
        response = await fetchImpl(`${baseUrl}/v1/messages`, {
          method: 'POST',
          headers: {
            Accept: 'text/event-stream',
            'Content-Type': 'application/json',
            ...headers,
          },
          body: JSON.stringify({ ...bodyOf(model, request), stream: true }),
          signal: controller.signal,
        });
      } catch {
        throw new GatewayError(
          'AMBIGUOUS',
          `POST /v1/messages ${controller.signal.aborted ? 'timed out' : 'network error'}`,
          { retryable: true },
        );
      }
      if (!response.ok || !response.body) {
        const text = await response.text();
        let body: unknown = text;
        try {
          body = JSON.parse(text) as unknown;
        } catch {
          // Not JSON: keep the text.
        }
        throw anthropicError(response.status, response.headers, body);
      }
      const state: StreamState = { text: '', stopReason: undefined, usage: {} };
      try {
        for await (const data of events(response.body)) {
          const delta = applyEvent(state, data, response.headers);
          if (delta) onText(delta);
        }
      } catch (err) {
        if (err instanceof GatewayError) throw err;
        throw new GatewayError(
          'AMBIGUOUS',
          `Anthropic stream ${controller.signal.aborted ? 'timed out' : 'broke off'}`,
          { retryable: true },
        );
      }
      if (!state.stopReason) {
        throw new GatewayError('BAD_RESPONSE', 'Anthropic stream ended without a stop_reason', {
          retryable: true,
        });
      }
      const requestId = response.headers.get('request-id') ?? undefined;
      return {
        text: state.text,
        stopReason: state.stopReason,
        usage: usageOf(state.usage),
        ...(requestId ? { requestId } : {}),
      };
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    id: 'anthropic',

    async complete(model: string, request: TextRequest): Promise<TextAnswer> {
      if (request.onText) return stream(model, request, request.onText);
      const answer = await send({
        fetch: fetchImpl,
        method: 'POST',
        url: `${baseUrl}/v1/messages`,
        headers,
        body: bodyOf(model, request),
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
        usage: usageOf(usage),
        ...(requestId ? { requestId } : {}),
      };
    },
  };
}
