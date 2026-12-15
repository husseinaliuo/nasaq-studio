import {
  Gateway,
  MODELS,
  MemoryJobStore,
  TEXT_MODELS,
  anthropicProvider,
  type TextRequest,
  type TextResult,
} from '@nasaq/gateway';
import { describe, expect, it } from 'vitest';
import { DIALECTS, TEMPLATES, TEST_IDEAS } from './profiles';
import { systemPrompt } from './prompt';
import { outputJsonSchema } from './schema';
import { SCENARIO_ANSWERS } from './testing';
import { SCENARIO_MODEL_ID, writeScenario, type TextClient } from './write';

// Mocks only: no call here reaches a paid model.

const options = { dialect: DIALECTS['ar-IQ-baghdad'], template: TEMPLATES.tahshish };
const good = JSON.stringify(SCENARIO_ANSWERS.wataniya);
const tooLong = JSON.stringify({
  ...SCENARIO_ANSWERS.wataniya,
  shots: SCENARIO_ANSWERS.wataniya.shots.map((shot, i) =>
    i === 0
      ? { ...shot, line: 'حمودي الوطنية راح تجي هسه وكلشي لازم يشتغل سوة بسرعة يابه گوم' }
      : shot,
  ),
});

/** A text model that answers from a list. Each answer costs 0.0105 USD. */
function fakeModel(answers: Array<{ text: string; stopReason?: string }>) {
  const requests: TextRequest[] = [];
  const text: TextClient = async (request) => {
    requests.push(request);
    const next = answers.shift();
    if (!next) throw new Error('asked for more answers than the test gave');
    const result: TextResult = {
      text: next.text,
      stopReason: next.stopReason ?? 'end_turn',
      usage: { input: 100, output: 1000, cacheWrite: 0, cacheRead: 3000 },
      modelId: SCENARIO_MODEL_ID,
      costUsd: 0.0105,
      attempts: 1,
    };
    return result;
  };
  return { text, requests };
}

describe('writeScenario', () => {
  it('turns an idea into a checked scenario with its shot prompts, in one answer', async () => {
    const model = fakeModel([{ text: good }]);
    const outcome = await writeScenario(TEST_IDEAS[0]!, model.text, options);

    expect(outcome.kind).toBe('scenario');
    if (outcome.kind !== 'scenario') return;
    expect(outcome.scenario.title).toBe('انتظار الوطنية');
    expect(outcome.prompts.map((p) => p.kind)).toEqual(['talk', 'talk', 'silent', 'talk']);
    expect(outcome).toMatchObject({ answers: 1, costUsd: 0.0105 });

    const [request] = model.requests;
    expect(request).toEqual({
      system: systemPrompt(options.dialect, options.template),
      prompt: `<idea>${TEST_IDEAS[0]}</idea>`,
      jsonSchema: outputJsonSchema(options.template),
      maxTokens: 16000,
    });
  });

  it('sends a broken answer back once with its problems, keeping the cached instructions', async () => {
    const model = fakeModel([{ text: tooLong }, { text: good }]);
    const outcome = await writeScenario(TEST_IDEAS[0]!, model.text, options);

    expect(outcome).toMatchObject({ kind: 'scenario', answers: 2, costUsd: 0.021 });
    const [first, second] = model.requests;
    expect(second!.system).toBe(first!.system);
    expect(second!.prompt).toContain(
      '- shots[0].line: needs about 7.9 seconds to be said in full, but the shot has 5: shorten the line or lengthen the shot',
    );
    expect(second!.prompt).toContain(`<previous>${tooLong}</previous>`);
  });

  it('gives up after one repair and says what is still wrong', async () => {
    const model = fakeModel([{ text: tooLong }, { text: tooLong }]);
    const outcome = await writeScenario(TEST_IDEAS[0]!, model.text, options);
    expect(outcome).toMatchObject({
      kind: 'failed',
      reason: 'invalid',
      answers: 2,
      issues: [
        'shots[0].line: needs about 7.9 seconds to be said in full, but the shot has 5: shorten the line or lengthen the shot',
      ],
    });
    expect(model.requests).toHaveLength(2);
  });

  it('repairs an answer that is not JSON, and reports it if it stays broken', async () => {
    const fixed = await writeScenario(
      TEST_IDEAS[1]!,
      fakeModel([{ text: 'Sure! Here it is' }, { text: good }]).text,
      options,
    );
    expect(fixed).toMatchObject({ kind: 'scenario', answers: 2 });

    const broken = await writeScenario(
      TEST_IDEAS[1]!,
      fakeModel([{ text: '{' }, { text: '{' }]).text,
      options,
    );
    expect(broken).toMatchObject({
      kind: 'failed',
      reason: 'not_json',
      issues: ['the answer is not JSON'],
    });
  });

  it('never repairs a refusal or a cut-off answer', async () => {
    const refusal = fakeModel([{ text: '', stopReason: 'refusal' }]);
    expect(await writeScenario('فكرة', refusal.text, options)).toMatchObject({
      kind: 'refused',
      reason: 'model_refusal',
      answers: 1,
      costUsd: 0.0105,
    });

    const cut = fakeModel([{ text: '{"decision":"wri', stopReason: 'max_tokens' }]);
    expect(await writeScenario('فكرة', cut.text, options)).toMatchObject({
      kind: 'failed',
      reason: 'cut_off',
      issues: ['the answer stopped early (max_tokens)'],
    });
    expect(refusal.requests).toHaveLength(1);
    expect(cut.requests).toHaveLength(1);
  });

  it('passes on a refusal by our rules, with its reason', async () => {
    const refused = JSON.stringify({
      decision: 'refuse',
      refusal_reason: 'real_person',
      title: '',
      logline: '',
      setting: '',
      characters: [],
      shots: [],
    });
    const outcome = await writeScenario(
      'فكرة عن شخص مشهور',
      fakeModel([{ text: refused }]).text,
      options,
    );
    expect(outcome).toMatchObject({ kind: 'refused', reason: 'real_person', answers: 1 });
  });

  it("casts the user's saved characters and sends a wrong name back for repair", async () => {
    const cast = [
      {
        name: 'أبو حسن',
        description: 'رجال بالخمسين، چبير، شوارب بيض',
        style: 'realistic' as const,
      },
      {
        name: 'حمودي',
        description: 'ابنه',
        style: 'realistic' as const,
        look: 'his son, about twenty, thin, curly black hair, faded football shirt and shorts',
      },
    ];
    const renamed = JSON.stringify({
      ...SCENARIO_ANSWERS.wataniya,
      characters: SCENARIO_ANSWERS.wataniya.characters.map((c) =>
        c.id === 'a' ? { ...c, name: 'أبو علي' } : c,
      ),
    });
    const model = fakeModel([{ text: renamed }, { text: good }]);
    const outcome = await writeScenario(TEST_IDEAS[0]!, model.text, { ...options, cast });
    expect(outcome).toMatchObject({ kind: 'scenario', answers: 2 });
    const [first, second] = model.requests;
    expect(first!.prompt).toContain('<character id="a" name="أبو حسن" style="photorealistic">');
    expect(first!.prompt).toContain(`<saved_look>${cast[1]!.look}</saved_look>`);
    expect(second!.prompt).toContain('- character "a" must be named exactly أبو حسن');
    expect(second!.prompt).toContain('<cast>');
  });

  it('keeps a saved look word for word', async () => {
    const cast = [
      { name: 'أبو حسن', description: 'رجال', style: 'cartoon' as const, look: 'a cartoon man' },
    ];
    const outcome = await writeScenario(
      TEST_IDEAS[0]!,
      fakeModel([{ text: good }, { text: good }]).text,
      { ...options, cast },
    );
    expect(outcome).toMatchObject({
      kind: 'failed',
      issues: ['character "a" must keep its saved look word for word'],
    });
  });

  it('refuses more saved characters than the template has, before calling anything', async () => {
    const model = fakeModel([]);
    const cast = [
      { name: 'أم علي', description: 'مرة', style: 'realistic' as const },
      { name: 'أبو علي', description: 'رجال', style: 'realistic' as const },
    ];
    await expect(
      writeScenario(TEST_IDEAS[0]!, model.text, { ...options, template: TEMPLATES.talking, cast }),
    ).rejects.toThrow(RangeError);
    expect(model.requests).toHaveLength(0);
  });

  it('refuses an empty idea or one over 300 characters before calling anything', async () => {
    const model = fakeModel([]);
    await expect(writeScenario('   ', model.text, options)).rejects.toThrow(RangeError);
    await expect(writeScenario('ه'.repeat(301), model.text, options)).rejects.toThrow(RangeError);
    expect(model.requests).toHaveLength(0);
  });
});

describe('through the Model Gateway to Anthropic (fake fetch)', () => {
  it('sends the prompt and the schema in the form Sonnet 5.5 takes, and reads the answer', async () => {
    const sent: Array<Record<string, unknown>> = [];
    const gateway = new Gateway({
      models: MODELS,
      providers: {},
      store: new MemoryJobStore(),
      textModels: TEXT_MODELS,
      textProviders: {
        anthropic: anthropicProvider({
          apiKey: 'sk-ant-test',
          fetch: async (_url, init) => {
            sent.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
            return Response.json({
              content: [
                { type: 'thinking', thinking: '', signature: 's' },
                { type: 'text', text: good },
              ],
              stop_reason: 'end_turn',
              usage: { input_tokens: 120, output_tokens: 3800, cache_read_input_tokens: 3400 },
            });
          },
        }),
      },
    });

    const outcome = await writeScenario(
      TEST_IDEAS[0]!,
      (request) => gateway.text(SCENARIO_MODEL_ID, request),
      options,
    );

    expect(outcome.kind).toBe('scenario');
    // 120 × 2 + 3,800 × 10 + 3,400 × 0.1 = 38,580 per million tokens
    expect(outcome.costUsd).toBe(0.03858);
    const body = sent[0]!;
    expect(body.model).toBe('claude-sonnet-5-5');
    expect(body.output_config).toEqual({
      format: { type: 'json_schema', schema: outputJsonSchema(options.template) },
    });
    expect(body.system).toEqual([
      {
        type: 'text',
        text: systemPrompt(options.dialect, options.template),
        cache_control: { type: 'ephemeral' },
      },
    ]);
  });
});
