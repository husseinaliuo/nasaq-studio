import type { TextRequest, TextResult } from '@nasaq/gateway';
import { describe, expect, it } from 'vitest';
import {
  OWN_MODEL_ID,
  layoutShots,
  ownJsonSchema,
  ownProblems,
  cleanOwnInput,
  structureScenario,
  type OwnInput,
} from './own';
import { DIALECTS, TEMPLATES } from './profiles';
import type { TextClient } from './write';

// Mocks only: no call here reaches a paid model.

const dialect = DIALECTS['ar-IQ-baghdad'];
const talking = TEMPLATES.talking;
const tahshish = TEMPLATES.tahshish;

const umAli: OwnInput = {
  place: 'مطبخ ببغداد بالصيف والمولدة طافية',
  characters: [
    { name: 'أم علي', description: 'امرأة بالأربعينات، عباية سودة', style: 'realistic' },
  ],
  lines: [
    { speaker: 'a', line: 'تدرون شسوه صاحب المولدة اليوم؟' },
    { speaker: 'a', line: 'گطعها بنص الطبخة وگال هاي صيانة!' },
    { speaker: 'a', line: 'صيانة لجيبه مو للمولدة.' },
  ],
};

const goodAnswer = {
  decision: 'write',
  refusal_reason: 'none',
  title: 'صاحب المولدة',
  logline: 'أم علي تشتكي من صاحب المولدة اللي يقطع الكهرباء بأحلى وقت.',
  setting: 'A Baghdad kitchen on a summer evening, the generator power cut off',
  characters: [
    {
      id: 'a',
      look: 'photorealistic, an Iraqi woman in her forties, black abaya',
      voice: 'a warm, fed-up voice',
    },
  ],
  shots: [
    {
      n: 1,
      cast: ['a'],
      visual: 'Um Ali leans close to the phone camera in her kitchen, eyebrows raised',
      camera: 'static',
      delivery: 'leaning in, gossiping',
    },
    {
      n: 2,
      cast: [],
      visual: 'Um Ali waves a wooden spoon in front of a dark stove, annoyed',
      camera: 'handheld',
      delivery: 'outraged',
    },
    {
      n: 3,
      cast: ['a'],
      visual: 'Um Ali stares into the camera, deadpan, arms folded',
      camera: 'slow push in',
      delivery: 'flat and tired',
    },
  ],
};

/** A text model that answers from a list. Each answer costs 0.0012 USD. */
function fakeModel(answers: Array<{ text: string; stopReason?: string }>) {
  const requests: TextRequest[] = [];
  const text: TextClient = async (request) => {
    requests.push(request);
    const next = answers.shift();
    if (!next) throw new Error('asked for more answers than the test gave');
    const result: TextResult = {
      text: next.text,
      stopReason: next.stopReason ?? 'end_turn',
      usage: { input: 600, output: 1500, cacheWrite: 0, cacheRead: 2000 },
      modelId: OWN_MODEL_ID,
      costUsd: 0.0012,
      attempts: 1,
    };
    return result;
  };
  return { text, requests };
}

describe('layoutShots', () => {
  it('gives each line a talk shot just long enough to say it, the last one the punchline', () => {
    const shots = layoutShots(talking, cleanOwnInput(umAli).lines);
    expect(shots.map((s) => [s.kind, s.beat, s.seconds])).toEqual([
      ['talk', 'setup', 4],
      ['talk', 'escalation', 5],
      ['talk', 'punchline', 4],
    ]);
  });

  it('adds a silent reaction after the punchline when the video needs more shots', () => {
    const shots = layoutShots(tahshish, [
      { speaker: 'a', line: 'وين الريموت؟' },
      { speaker: 'b', line: 'بالثلاجة طبعاً.' },
    ]);
    expect(shots.map((s) => [s.kind, s.beat, s.seconds])).toEqual([
      ['talk', 'setup', 4],
      ['talk', 'punchline', 4],
      ['silent', 'reaction', 2],
    ]);
    expect(shots.reduce((sum, s) => sum + s.seconds, 0)).toBe(tahshish.totalSeconds.min);
  });

  it('lengthens talk shots first, then the reaction, until the video is long enough', () => {
    const longer = { ...talking, totalSeconds: { min: 15, max: 15 } };
    const shots = layoutShots(longer, [
      { speaker: 'a', line: 'هلو.' },
      { speaker: 'a', line: 'باي.' },
    ]);
    expect(shots.map((s) => s.seconds)).toEqual([6, 6, 3]);
  });
});

describe('ownProblems', () => {
  const check = (template: typeof talking, input: OwnInput) =>
    ownProblems(template, cleanOwnInput(input)).map((p) => p.code);

  it('accepts a sketch that keeps the rules', () => {
    expect(check(talking, umAli)).toEqual([]);
  });

  it('names each problem with the place, the characters and the lines', () => {
    const codes = check(talking, {
      place: ' ',
      characters: [
        { name: 'Ali', description: 'x'.repeat(201), style: 'realistic' },
        { name: 'حسن', description: '', style: 'realistic' },
      ],
      lines: [
        { speaker: 'b', line: 'عندي 3 دجاجات' },
        { speaker: 'a', line: '' },
        { speaker: 'a', line: 'hello' },
        { speaker: 'a', line: 'گال "لا"' },
      ],
    });
    expect(codes).toEqual([
      'PLACE_EMPTY',
      'CHARACTER_COUNT',
      'NAME_NOT_ARABIC',
      'DESCRIPTION_TOO_LONG',
      'LINE_COUNT',
      'LINE_DIGITS',
      'LINE_EMPTY',
      'LINE_NOT_ARABIC',
      'LINE_QUOTES',
    ]);
  });

  it('gives the speaker of a line that belongs to nobody, and a line too long to say', () => {
    const problems = ownProblems(
      talking,
      cleanOwnInput({
        ...umAli,
        lines: [
          { speaker: 'b', line: 'هلو.' },
          {
            speaker: 'a',
            line: 'يا جماعة الخير والله العظيم هالمولدة صارت تطفي كل ساعة وصاحبها يگول صيانة وهو نايم',
          },
        ],
      }),
    );
    expect(problems).toEqual([
      { code: 'UNKNOWN_SPEAKER', index: 0 },
      { code: 'LINE_TOO_LONG', index: 1, needsSeconds: 9.5, seconds: 6, maxWords: 8 },
    ]);
  });

  it('counts the seconds of all the lines together', () => {
    const line = 'هالمولدة صارت تطفي كل ساعة وصاحبها نايم';
    const codes = check(talking, {
      ...umAli,
      lines: [
        { speaker: 'a', line },
        { speaker: 'a', line },
        { speaker: 'a', line },
      ],
    });
    expect(codes).toEqual(['TOTAL_TOO_LONG']);
  });
});

describe('structureScenario', () => {
  const options = { dialect, template: talking };

  it('keeps every line word for word and asks the small model only for the English', async () => {
    const model = fakeModel([{ text: JSON.stringify(goodAnswer) }]);
    const outcome = await structureScenario(umAli, model.text, options);

    expect(outcome.kind).toBe('scenario');
    if (outcome.kind !== 'scenario') return;
    const talks = outcome.scenario.shots.flatMap((s) => (s.kind === 'talk' ? [s.line] : []));
    expect(talks).toEqual(umAli.lines.map((l) => l.line));
    expect(outcome.scenario.characters[0]).toMatchObject({ id: 'a', name: 'أم علي' });
    // The speaker is always in the frame, even when the model left them out.
    expect(outcome.scenario.shots[1]!.cast).toEqual(['a']);
    expect(outcome.scenario.totalSeconds).toBe(13);
    expect(outcome).toMatchObject({ answers: 1, costUsd: 0.0012 });

    const request = model.requests[0]!;
    expect(request).toMatchObject({ effort: 'low', maxTokens: 8000 });
    expect(request.prompt).toContain('صيانة لجيبه مو للمولدة.');
    // The answer has no place for a spoken line or a name.
    const shot = (ownJsonSchema(talking).properties as Record<string, { items: unknown }>).shots!;
    expect(JSON.stringify(shot)).not.toContain('"line"');
    expect(JSON.stringify(ownJsonSchema(talking))).not.toContain('"name"');
  });

  it('keeps a saved look word for word, whatever the model wrote', async () => {
    const saved = 'photorealistic, a tall Iraqi woman in her fifties, grey hijab, glasses';
    const model = fakeModel([{ text: JSON.stringify(goodAnswer) }]);
    const outcome = await structureScenario(
      { ...umAli, characters: [{ ...umAli.characters[0]!, look: saved }] },
      model.text,
      options,
    );
    expect(outcome.kind === 'scenario' && outcome.scenario.characters[0]!.look).toBe(saved);
    expect(model.requests[0]!.prompt).toContain(`<saved_look>${saved}</saved_look>`);
  });

  it('sends a broken answer back once with its problems, and counts both answers', async () => {
    const broken = {
      ...goodAnswer,
      shots: goodAnswer.shots.map((s, i) => (i === 2 ? { ...s, visual: '' } : s)),
    };
    const model = fakeModel([
      { text: JSON.stringify(broken) },
      { text: JSON.stringify(goodAnswer) },
    ]);
    const outcome = await structureScenario(umAli, model.text, options);
    expect(outcome).toMatchObject({ kind: 'scenario', answers: 2, costUsd: 0.0024 });
    expect(model.requests[1]!.prompt).toContain('shots[2].visual');
  });

  it('fails after one repair when the shots still do not match', async () => {
    const short = JSON.stringify({ ...goodAnswer, shots: goodAnswer.shots.slice(0, 2) });
    const model = fakeModel([{ text: short }, { text: short }]);
    const outcome = await structureScenario(umAli, model.text, options);
    expect(outcome).toMatchObject({ kind: 'failed', reason: 'invalid', answers: 2 });
  });

  it('passes on a refusal by the rules and by the model itself', async () => {
    const refused = {
      ...goodAnswer,
      decision: 'refuse',
      refusal_reason: 'real_person',
      title: '',
      logline: '',
      setting: '',
      characters: [],
      shots: [],
    };
    const byRules = await structureScenario(
      umAli,
      fakeModel([{ text: JSON.stringify(refused) }]).text,
      options,
    );
    expect(byRules).toMatchObject({ kind: 'refused', reason: 'real_person' });
    const byModel = await structureScenario(
      umAli,
      fakeModel([{ text: '', stopReason: 'refusal' }]).text,
      options,
    );
    expect(byModel).toMatchObject({ kind: 'refused', reason: 'model_refusal' });
  });

  it('asks no model when what the user wrote breaks a rule', async () => {
    const model = fakeModel([]);
    const outcome = await structureScenario(
      { ...umAli, lines: umAli.lines.slice(0, 1) },
      model.text,
      options,
    );
    expect(outcome).toEqual({
      kind: 'invalid',
      problems: [{ code: 'LINE_COUNT', min: 2, max: 3 }],
    });
    expect(model.requests).toHaveLength(0);
  });

  it('lays out two people with a silent reaction in a sketch', async () => {
    const answer = {
      ...goodAnswer,
      characters: [
        { id: 'a', look: 'photorealistic, an Iraqi man in his fifties', voice: 'a gruff voice' },
        { id: 'b', look: 'photorealistic, his teenage son in a hoodie', voice: 'a bored voice' },
      ],
      shots: [
        {
          n: 1,
          cast: ['a', 'b'],
          visual: 'A father searches the sofa cushions',
          camera: 'static',
          delivery: 'irritated',
        },
        {
          n: 2,
          cast: ['b'],
          visual: 'The son points at the fridge, bored',
          camera: 'pan left',
          delivery: 'deadpan',
        },
        {
          n: 3,
          cast: ['a'],
          visual: 'The father opens the fridge and finds the remote',
          camera: 'slow push in',
          delivery: '',
        },
      ],
    };
    const outcome = await structureScenario(
      {
        place: 'صالة بيت ببغداد',
        characters: [
          { name: 'أبو حسن', description: '', style: 'realistic' },
          { name: 'حسن', description: '', style: 'realistic' },
        ],
        lines: [
          { speaker: 'a', line: 'وين الريموت؟' },
          { speaker: 'b', line: 'بالثلاجة طبعاً.' },
        ],
      },
      fakeModel([{ text: JSON.stringify(answer) }]).text,
      { dialect, template: tahshish },
    );
    expect(outcome.kind).toBe('scenario');
    if (outcome.kind !== 'scenario') return;
    expect(outcome.scenario.shots.map((s) => s.kind)).toEqual(['talk', 'talk', 'silent']);
    expect(outcome.scenario.totalSeconds).toBe(10);
  });
});
