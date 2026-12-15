import { describe, expect, it } from 'vitest';
import { TEMPLATES } from './profiles';
import {
  countPauses,
  countWords,
  maxWords,
  outputJsonSchema,
  readScenario,
  speechSeconds,
} from './schema';
import { SCENARIO_ANSWERS, TALKING_ANSWERS } from './testing';

const T = TEMPLATES.tahshish;

interface ShotJson {
  n: number;
  kind: string;
  beat: string;
  seconds: number;
  cast: string[];
  speaker: string;
  line: string;
  delivery: string;
  visual: string;
  camera: string;
}
interface AnswerJson {
  decision: string;
  refusal_reason: string;
  title: string;
  logline: string;
  setting: string;
  characters: Array<{ id: string; name: string; look: string; voice: string }>;
  shots: ShotJson[];
}
const answer = (): AnswerJson =>
  JSON.parse(JSON.stringify(SCENARIO_ANSWERS.wataniya)) as AnswerJson;

describe('readScenario', () => {
  it('accepts a sketch that follows every rule, and shapes it for the pipeline', () => {
    const reading = readScenario(answer(), T);
    expect(reading.kind).toBe('scenario');
    if (reading.kind !== 'scenario') return;
    const { scenario } = reading;
    expect(scenario.totalSeconds).toBe(15);
    expect(scenario.shots.map((s) => [s.n, s.kind, s.beat, s.seconds])).toEqual([
      [1, 'talk', 'setup', 5],
      [2, 'talk', 'escalation', 4],
      [3, 'silent', 'reaction', 2],
      [4, 'talk', 'punchline', 4],
    ]);
    expect(scenario.shots[2]).not.toHaveProperty('line');
    expect(scenario.shots[3]).toMatchObject({
      speaker: 'a',
      line: 'إجت وشافتنا، ورجعت.',
    });
  });

  it('accepts enum values in another case, as structured outputs may send them', () => {
    const a = answer();
    a.decision = 'Write';
    a.shots[0]!.kind = 'Talk';
    a.shots[0]!.camera = 'Slow Push In';
    expect(readScenario(a, T).kind).toBe('scenario');
  });

  it('reads a refusal and its reason', () => {
    const refusal = {
      decision: 'refuse',
      refusal_reason: 'real_person',
      title: '',
      logline: '',
      setting: '',
      characters: [],
      shots: [],
    };
    expect(readScenario(refusal, T)).toEqual({ kind: 'refused', reason: 'real_person' });
    expect(readScenario({ ...refusal, refusal_reason: 'none' }, T)).toEqual({
      kind: 'invalid',
      issues: ['refusal_reason: must say why when refusing'],
    });
  });

  it.each<[string, (a: AnswerJson) => void, string]>([
    [
      'a line too long to say in its seconds',
      (a) => {
        a.shots[0]!.line = 'حمودي الوطنية راح تجي هسه وكلشي لازم يشتغل سوة بسرعة يابه گوم';
      },
      'shots[0].line: needs about 7.9 seconds to be said in full, but the shot has 5: shorten the line or lengthen the shot',
    ],
    [
      'Latin letters in a line',
      (a) => {
        a.shots[0]!.line = 'حمودي شغل الـ AC هسه';
      },
      'shots[0].line: must not contain Latin letters',
    ],
    [
      'digits in a line',
      (a) => {
        a.shots[0]!.line = 'الوطنية تجي ساعة 3 بالليل';
      },
      'shots[0].line: must write numbers as words',
    ],
    [
      'quotation marks in a line',
      (a) => {
        a.shots[0]!.line = 'گال «الوطنية جاية» وراح';
      },
      'shots[0].line: must not contain quotation marks',
    ],
    [
      'a talk shot without a speaker',
      (a) => {
        a.shots[0]!.speaker = 'none';
      },
      'shots[0].speaker: a talk shot needs a speaker',
    ],
    [
      'a speaker who is not in the shot',
      (a) => {
        a.shots[0]!.speaker = 'b';
      },
      'shots[0].cast: must include the speaker',
    ],
    [
      'Arabic in a description for the image model',
      (a) => {
        a.shots[0]!.visual = 'أبو حسن واگف يم الميزانية';
      },
      'shots[0].visual: must be English, without Arabic letters',
    ],
    [
      'a silent shot with a line',
      (a) => {
        a.shots[2]!.line = 'يابه';
      },
      'shots[2]: a silent shot has no line and no delivery',
    ],
    [
      'a talk shot shorter than the template allows',
      (a) => {
        a.shots[0]!.seconds = 3;
      },
      'shots[0].seconds: a talk shot must be 4 to 6',
    ],
    [
      'more seconds than the template allows',
      (a) => {
        a.shots[0]!.seconds = 6;
        a.shots[1]!.seconds = 6;
      },
      'shots: the total seconds must be 10 to 15',
    ],
    [
      'two punchlines',
      (a) => {
        a.shots[1]!.beat = 'punchline';
      },
      'shots: need exactly one punchline',
    ],
    [
      'a punchline before the last line',
      (a) => {
        a.shots[1]!.beat = 'punchline';
        a.shots[3]!.beat = 'escalation';
      },
      'shots: the punchline must be the last spoken line',
    ],
    [
      'a silent punchline',
      (a) => {
        a.shots[2]!.beat = 'punchline';
        a.shots[3]!.beat = 'escalation';
      },
      'shots: the punchline must be spoken',
    ],
    [
      'shots numbered wrong',
      (a) => {
        a.shots[1]!.n = 5;
      },
      'shots[1].n: must be 2',
    ],
    [
      'two characters with the same id',
      (a) => {
        a.characters[1]!.id = 'a';
      },
      'characters: ids must be different',
    ],
    [
      'a refusal reason while writing',
      (a) => {
        a.refusal_reason = 'other';
      },
      'refusal_reason: must be "none" when writing',
    ],
    [
      'a title that is not Arabic',
      (a) => {
        a.title = 'Waiting for power';
      },
      'title: must be Arabic',
    ],
    [
      'a camera move the template does not have',
      (a) => {
        a.shots[0]!.camera = 'drone fly-over';
      },
      'shots.0.camera:',
    ],
    [
      'a missing field',
      (a) => {
        delete (a as Partial<AnswerJson>).setting;
      },
      'setting:',
    ],
  ])('names the problem: %s', (_name, change, issue) => {
    const a = answer();
    change(a);
    const reading = readScenario(a, T);
    expect(reading.kind).toBe('invalid');
    if (reading.kind !== 'invalid') return;
    expect(reading.issues.some((i) => i.startsWith(issue) || i === issue)).toBe(true);
  });
});

describe('words per second', () => {
  it('counts words, not punctuation', () => {
    expect(countWords('حمودي، الوطنية راح تجي هسه. كلشي يشتغل سوة!')).toBe(8);
    expect(countWords('يابه — شنو؟')).toBe(2);
  });

  it('fits 5 words in a 4-second talk shot and 8 in 6 seconds, at a real speaking pace', () => {
    expect(maxWords(T, 4)).toBe(5);
    expect(maxWords(T, 6)).toBe(8);
  });

  it('adds a pause for each mark inside a line, not the one that ends it', () => {
    expect(countPauses('شنو هذا؟ گلتلك جيب صمون، مو تجيب سمچ!')).toBe(2);
    expect(countPauses('چا ليش ما گلتلي إن الامتحان باچر؟')).toBe(0);
    // 8 words, 2 pauses: 0.5 + 8 / 1.8 + 2 × 0.4 + 0.7 seconds.
    expect(speechSeconds(T, 'شنو هذا؟ گلتلك جيب صمون، مو تجيب سمچ!')).toBe(6.4);
  });
});

describe('outputJsonSchema', () => {
  const schema = outputJsonSchema(T);
  const nodes: Array<Record<string, unknown>> = [];
  const walk = (node: unknown) => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (node === null || typeof node !== 'object') return;
    nodes.push(node as Record<string, unknown>);
    Object.values(node).forEach(walk);
  };
  walk(schema);

  it('only uses what structured outputs accept, so the API never answers 400', () => {
    const refused = ['minLength', 'maxLength', 'minimum', 'maximum', 'multipleOf', 'maxItems'];
    for (const node of nodes) {
      for (const key of [...refused, 'oneOf', 'not', 'anyOf', 'pattern']) {
        expect(node).not.toHaveProperty(key);
      }
      if ('minItems' in node) expect(Number(node.minItems)).toBeLessThanOrEqual(1);
      if (Array.isArray(node.type)) throw new Error('type arrays count as unions');
    }
  });

  it('closes every object and requires every field (no optional parameters)', () => {
    const objects = nodes.filter((node) => node.type === 'object');
    expect(objects).toHaveLength(3);
    for (const node of objects) {
      expect(node.additionalProperties).toBe(false);
      expect(node.required).toEqual(Object.keys(node.properties as object));
    }
  });

  it("offers exactly the template's camera moves", () => {
    const shots = (schema.properties as { shots: { items: { properties: object } } }).shots;
    const camera = (shots.items.properties as { camera: { enum: string[] } }).camera;
    expect(camera.enum).toEqual(T.cameraMoves);
  });
});

describe('the talking template (one person talking to the camera)', () => {
  const talking = TEMPLATES.talking;
  const answer = () => structuredClone(TALKING_ANSWERS.mawlida) as unknown as AnswerJson;

  it('reads a one-person answer that follows the rules', () => {
    const reading = readScenario(answer(), talking);
    expect(reading.kind).toBe('scenario');
    if (reading.kind === 'scenario') {
      expect(reading.scenario.characters).toHaveLength(1);
      expect(reading.scenario.totalSeconds).toBe(15);
    }
  });

  it('turns down a second person', () => {
    const json = answer();
    json.characters.push({ ...json.characters[0]!, id: 'b', name: 'أبو علي' });
    const reading = readScenario(json, talking);
    expect(reading.kind).toBe('invalid');
    if (reading.kind === 'invalid') {
      expect(reading.issues.join('\n')).toContain('the number of characters must be 1 to 1');
    }
  });

  it('needs at least two talk shots', () => {
    const json = answer();
    const punchline = { ...json.shots[2]!, n: 1 };
    const silent = {
      ...punchline,
      n: 2,
      kind: 'silent',
      beat: 'reaction',
      seconds: 3,
      cast: [],
      speaker: 'none',
      line: '',
      delivery: '',
    };
    json.shots = [punchline, silent];
    const reading = readScenario(json, talking);
    expect(reading.kind).toBe('invalid');
    if (reading.kind === 'invalid') {
      expect(reading.issues.join('\n')).toContain('need at least 2 talk shots');
    }
  });
});
