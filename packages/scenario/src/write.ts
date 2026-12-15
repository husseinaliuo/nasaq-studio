import type { TextRequest, TextResult, TokenUsage } from '@nasaq/gateway';
import type { DialectProfile, Template } from './profiles';
import { ideaPrompt, repairPrompt, systemPrompt } from './prompt';
import { outputJsonSchema, readScenario, type RefusalReason, type Scenario } from './schema';
import { shotPrompts, type ShotPrompts } from './shots';

/** The text model that writes scenarios, from the gateway's TEXT_MODELS. */
export const SCENARIO_MODEL_ID = 'anthropic-sonnet-5.5';
export const IDEA_MAX_CHARS = 300;

/** Anything that answers a text request. In the app: the Model Gateway's text(). */
export type TextClient = (request: TextRequest) => Promise<TextResult>;

export interface WriteOptions {
  dialect: DialectProfile;
  template: Template;
  /** Extra answers asked for when one breaks a rule. One by default, so the cost stays known. */
  repairs?: number;
  /** Covers thinking and the JSON together. */
  maxTokens?: number;
  /** Groups the cost in the spend ledger (text is recorded, never capped). */
  experiment?: string;
  /**
   * Streams each answer as it is written: answer 1 first, then the repair if one is asked for
   * (its text starts over).
   */
  onText?: (answer: number, delta: string) => void;
}

interface Spend {
  /** Answers the model wrote, repairs included. */
  answers: number;
  costUsd: number;
  usage: TokenUsage;
}

export type WriteOutcome = Spend &
  (
    | { kind: 'scenario'; scenario: Scenario; prompts: ShotPrompts[] }
    /** By our rules (the model chose "refuse"), or by the model's own safety refusal. */
    | { kind: 'refused'; reason: RefusalReason | 'model_refusal' }
    | { kind: 'failed'; reason: 'invalid' | 'cut_off' | 'not_json'; issues: string[] }
  );

const round6 = (usd: number) => Math.round(usd * 1e6) / 1e6;

/**
 * Turns one idea into a checked scenario and its shot prompts. Every answer is checked against
 * the template's rules; a broken answer is sent back once with the list of problems. A model
 * refusal or a cut-off answer is never repaired or guessed at.
 */
export async function writeScenario(
  idea: string,
  text: TextClient,
  options: WriteOptions,
): Promise<WriteOutcome> {
  const clean = idea.trim();
  if (!clean || clean.length > IDEA_MAX_CHARS) {
    throw new RangeError(`The idea must be 1 to ${IDEA_MAX_CHARS} characters`);
  }
  const { dialect, template } = options;
  const repairs = options.repairs ?? 1;
  const base: Omit<TextRequest, 'prompt'> = {
    system: systemPrompt(dialect, template),
    jsonSchema: outputJsonSchema(template),
    maxTokens: options.maxTokens ?? 16_000,
    ...(options.experiment ? { experiment: options.experiment } : {}),
  };
  const spend: Spend = {
    answers: 0,
    costUsd: 0,
    usage: { input: 0, output: 0, cacheWrite: 0, cacheRead: 0 },
  };

  let prompt = ideaPrompt(clean);
  for (;;) {
    const answer = spend.answers + 1;
    const onText = options.onText;
    const result = await text({
      ...base,
      prompt,
      ...(onText ? { onText: (delta: string) => onText(answer, delta) } : {}),
    });
    spend.answers += 1;
    spend.costUsd = round6(spend.costUsd + result.costUsd);
    spend.usage = {
      input: spend.usage.input + result.usage.input,
      output: spend.usage.output + result.usage.output,
      cacheWrite: spend.usage.cacheWrite + result.usage.cacheWrite,
      cacheRead: spend.usage.cacheRead + result.usage.cacheRead,
    };

    if (result.stopReason === 'refusal')
      return { ...spend, kind: 'refused', reason: 'model_refusal' };
    if (result.stopReason !== 'end_turn') {
      return {
        ...spend,
        kind: 'failed',
        reason: 'cut_off',
        issues: [`the answer stopped early (${result.stopReason})`],
      };
    }

    let json: unknown;
    let issues: string[];
    try {
      json = JSON.parse(result.text);
    } catch {
      json = undefined;
    }
    if (json === undefined) {
      issues = ['the answer is not JSON'];
    } else {
      const reading = readScenario(json, template);
      if (reading.kind === 'scenario') {
        return {
          ...spend,
          kind: 'scenario',
          scenario: reading.scenario,
          prompts: shotPrompts(reading.scenario, dialect, template),
        };
      }
      if (reading.kind === 'refused') return { ...spend, kind: 'refused', reason: reading.reason };
      issues = reading.issues;
    }

    if (spend.answers > repairs) {
      return {
        ...spend,
        kind: 'failed',
        reason: json === undefined ? 'not_json' : 'invalid',
        issues,
      };
    }
    prompt = repairPrompt(clean, result.text, issues);
  }
}
