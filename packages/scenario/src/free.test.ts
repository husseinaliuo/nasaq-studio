import type { TextRequest, TextResult } from '@nasaq/gateway';
import { describe, expect, it } from 'vitest';
import {
  PART_SECONDS_MAX,
  buildFree,
  copiedFrom,
  plainArabic,
  readFreeText,
  speakable,
  splitLine,
} from './free';
import { DIALECTS, TEMPLATES } from './profiles';
import { SCENARIO_MODEL_ID, type TextClient } from './write';

// Mocks only: no call here reaches a paid model.

const template = TEMPLATES.free;
const options = { dialect: DIALECTS['ar-IQ-baghdad'], template };
const HOME = 'A small family living room in Baghdad on a hot summer afternoon';
const STREET = 'A busy Baghdad street at night with generator wires overhead';

const NAMES = ['علي', 'حسن', 'زينب', 'سارة', 'عمر', 'نور', 'أبو جاسم'] as const;
const LINES = [
  'هلو شلونكم',
  'زين الحمد لله',
  'وين الوطنية اليوم؟',
  'راحت من الصبح',
  'شغّلوا المولدة',
  'المولدة ما بيها بانزين',
  'يابه آني اروح اجيب بانزين',
] as const;

/** Seven people talking in two places, typed the way people write: a heading, notes, names. */
const TYPED = [
  'المشهد الأول',
  'الوصف البصري: بيت بغدادي بالصيف',
  ...NAMES.slice(0, 4).map((n, i) => `${n}: ${LINES[i]}`),
  'المشهد الثاني',
  ...NAMES.slice(4).map((n, i) => `${n}: ${LINES[i + 4]}`),
].join('\n');

const shot = (speaker: string, line: string) => ({
  speaker,
  line,
  delivery: 'tired, joking',
  visual: 'The speaker looks at the others and shrugs in the heat',
  camera: 'static',
});

const ANSWER = {
  decision: 'write',
  refusal_reason: 'none',
  title: 'يوم بلا وطنية',
  logline: 'عائلة تنتظر الكهرباء بالصيف',
  characters: NAMES.map((name) => ({
    name,
    look: 'An Iraqi adult in light summer clothes',
    voice: 'a warm Baghdadi voice',
  })),
  scenes: [
    {
      setting: HOME,
      people: NAMES.slice(0, 4),
      shots: [
        {
          speaker: '',
          line: '',
          delivery: '',
          visual: 'A hot room, the fan stops',
          camera: 'static',
        },
        ...NAMES.slice(0, 4).map((n, i) => shot(n, LINES[i]!)),
      ],
    },
    {
      setting: STREET,
      people: NAMES.slice(4),
      shots: NAMES.slice(4).map((n, i) => shot(n, LINES[i + 4]!)),
    },
  ],
};

function fakeModel(answers: Array<{ text: string; stopReason?: string }>) {
  const requests: TextRequest[] = [];
  const text: TextClient = async (request) => {
    requests.push(request);
    const next = answers.shift();
    if (!next) throw new Error('asked for more answers than the test gave');
    const result: TextResult = {
      text: next.text,
      stopReason: next.stopReason ?? 'end_turn',
      usage: { input: 100, output: 1000, cacheWrite: 0, cacheRead: 0 },
      modelId: SCENARIO_MODEL_ID,
      costUsd: 0.004,
      attempts: 1,
    };
    return result;
  };
  return { text, requests };
}

interface RawShot {
  kind: string;
  speaker: string;
  line: string;
  seconds: number;
  cast: string[];
}
type Raw = { characters: Array<{ id: string; name: string; look: string; voice: string }> } & {
  shots: RawShot[];
};
const raw = (built: { raw: unknown }) => built.raw as Raw;

describe('plainArabic and copiedFrom', () => {
  it('reads alef forms, taa marbuta and marks as the same letters', () => {
    expect(plainArabic('أبو إحسان آمنة')).toBe(plainArabic('ابو احسان امنه'));
    expect(plainArabic('شَغّلوا')).toBe(plainArabic('شغلوا'));
  });

  it('accepts a line copied from the text and refuses a rewritten one', () => {
    expect(copiedFrom(TYPED, 'وين الوطنية اليوم؟')).toBe(true);
    expect(copiedFrom(TYPED, 'أين ذهبت الكهرباء الوطنية؟')).toBe(false);
  });

  it('keeps only what can be spoken', () => {
    expect(speakable('«هلو» (يضحك) [بصوت عالي] hello 123')).toBe('هلو');
  });
});

describe('splitLine', () => {
  it('cuts a long speech into pieces that each fit one shot', () => {
    const long = Array.from({ length: 12 }, () => 'آني رايح للسوك اجيب خضرة وفواكه ولحم').join(
      '، ',
    );
    const pieces = splitLine(template, long);
    expect(pieces.length).toBeGreaterThan(1);
    expect(
      pieces
        .join(' ')
        .replace(/[،\s]+/gu, ' ')
        .trim(),
    ).toBe(long.replace(/[،\s]+/gu, ' ').trim());
  });
});

describe('buildFree', () => {
  it('gives seven people ids, keeps every line, and packs parts of one place and five people', () => {
    const built = buildFree(ANSWER, TYPED, template);
    expect(built.issues).toEqual([]);
    expect(raw(built).characters.map((c) => c.id)).toEqual(['a', 'b', 'c', 'd', 'e', 'f', 'g']);
    const lines = raw(built)
      .shots.filter((s) => s.kind === 'talk')
      .map((s) => s.line);
    expect(lines).toEqual([...LINES]);
    expect(built.parts.length).toBeGreaterThanOrEqual(2);
    for (const part of built.parts) {
      expect(part.cast!.length).toBeLessThanOrEqual(5);
      const seconds = raw(built)
        .shots.filter((_, i) => built.partOf[i] === part.n)
        .reduce((sum, s) => sum + s.seconds, 0);
      expect(seconds).toBeLessThanOrEqual(PART_SECONDS_MAX);
    }
    // The second place starts a new part.
    const firstStreet = raw(built).shots.findIndex((s) => s.speaker === 'e');
    expect(built.partOf[firstStreet]).toBeGreaterThan(built.partOf[firstStreet - 1]!);
    expect(built.parts.find((p) => p.n === built.partOf[firstStreet])!.setting).toBe(STREET);
  });

  it('asks for the words as written when a line was rewritten', () => {
    const changed = structuredClone(ANSWER);
    changed.scenes[0]!.shots[1]!.line = 'مرحبا كيف حالكم جميعا';
    expect(buildFree(changed, TYPED, template).issues).toEqual([
      'scenes[0].shots[1].line: copy the words exactly as the user wrote them',
    ]);
    expect(buildFree(changed, TYPED, template, [], false).issues).toEqual([]);
  });

  it('uses the saved look of a person with the same name', () => {
    const built = buildFree(ANSWER, TYPED, template, [
      { name: 'ابو جاسم', look: 'A grey-haired man with a thick moustache', voice: 'deep' },
    ]);
    expect(raw(built).characters.find((c) => c.name === 'أبو جاسم')).toMatchObject({
      look: 'A grey-haired man with a thick moustache',
      voice: 'deep',
    });
  });

  it('adds a narrator when the text has no people', () => {
    const built = buildFree(
      { title: 'غروب', scenes: [{ setting: HOME, people: [], shots: [shot('', '')] }] },
      'غروب الشمس على دجلة',
      template,
    );
    expect(raw(built).characters).toMatchObject([{ id: 'a', name: template.words!.narrator }]);
    expect(raw(built).shots).toMatchObject([{ kind: 'silent', cast: ['a'] }]);
  });
});

describe('readFreeText', () => {
  it('reads any text in one answer, part by part', async () => {
    const model = fakeModel([{ text: JSON.stringify(ANSWER) }]);
    const outcome = await readFreeText(TYPED, model.text, options);
    expect(outcome.kind).toBe('scenario');
    if (outcome.kind !== 'scenario') return;
    expect(outcome.answers).toBe(1);
    expect(outcome.scenario.characters).toHaveLength(7);
    expect(outcome.scenario.parts!.length).toBeGreaterThanOrEqual(2);
    expect(outcome.scenario.shots.every((s) => (s.part ?? 1) >= 1)).toBe(true);
    expect(model.requests[0]!.prompt).toContain('وين الوطنية اليوم؟');
  });

  it('asks once more when a line was rewritten, then keeps the second answer', async () => {
    const changed = structuredClone(ANSWER);
    changed.scenes[0]!.shots[1]!.line = 'مرحبا كيف حالكم جميعا';
    const model = fakeModel([{ text: JSON.stringify(changed) }, { text: JSON.stringify(ANSWER) }]);
    const outcome = await readFreeText(TYPED, model.text, options);
    expect(outcome).toMatchObject({ kind: 'scenario', answers: 2, costUsd: 0.008 });
    expect(model.requests[1]!.prompt).toContain('copy the words exactly');
  });

  it('passes on a refusal', async () => {
    const model = fakeModel([
      { text: JSON.stringify({ ...ANSWER, decision: 'refuse', refusal_reason: 'real_person' }) },
    ]);
    expect(await readFreeText(TYPED, model.text, options)).toMatchObject({
      kind: 'refused',
      reason: 'real_person',
    });
  });

  it('fails when the answer is cut off twice', async () => {
    const model = fakeModel([
      { text: '{', stopReason: 'max_tokens' },
      { text: '{', stopReason: 'max_tokens' },
    ]);
    expect(await readFreeText(TYPED, model.text, options)).toMatchObject({
      kind: 'failed',
      reason: 'cut_off',
      answers: 2,
    });
  });
});
