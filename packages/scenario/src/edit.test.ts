import { describe, expect, it } from 'vitest';
import { applyLineEdits } from './edit';
import { TEMPLATES } from './profiles';
import { readScenario, type Scenario } from './schema';
import { SCENARIO_ANSWERS } from './testing';

const template = TEMPLATES.tahshish;
const reading = readScenario(SCENARIO_ANSWERS.wataniya, template);
if (reading.kind !== 'scenario') throw new Error('the fixture must be a valid scenario');
const scenario: Scenario = reading.scenario;

describe('applyLineEdits', () => {
  it('changes only the edited lines, with spaces cleaned', () => {
    const result = applyLineEdits(scenario, [{ n: 2, line: '  شغّلت   المبردة كلها! ' }], template);
    expect(result.kind).toBe('edited');
    if (result.kind !== 'edited') return;
    expect(result.changed).toEqual([2]);
    const shot = result.scenario.shots[1]!;
    expect(shot.kind === 'talk' && shot.line).toBe('شغّلت المبردة كلها!');
    expect(result.scenario.shots[0]).toBe(scenario.shots[0]);
    expect(scenario.shots[1]).not.toBe(shot);
  });

  it('reports nothing changed when the line is the same', () => {
    const first = scenario.shots[0]!;
    const line = first.kind === 'talk' ? first.line : '';
    const result = applyLineEdits(scenario, [{ n: 1, line }], template);
    expect(result).toMatchObject({ kind: 'edited', changed: [] });
  });

  it('refuses a line too long for its shot, saying how long it needs', () => {
    const line = 'حمودي الوطنية راح تجي هسه وكلشي لازم يشتغل سوة بسرعة يابه گوم';
    const result = applyLineEdits(scenario, [{ n: 2, line }], template);
    expect(result).toEqual({
      kind: 'invalid',
      problems: [
        { n: 2, code: 'TOO_LONG', needsSeconds: expect.any(Number), seconds: 4, maxWords: 5 },
      ],
    });
  });

  it('gives a code for each rule a line breaks', () => {
    const result = applyLineEdits(
      scenario,
      [
        { n: 1, line: '   ' },
        { n: 2, line: 'ok 3' },
        { n: 3, line: 'هلا' },
        { n: 4, line: '"هلا"' },
        { n: 9, line: 'هلا' },
      ],
      template,
    );
    expect(result.kind === 'invalid' && result.problems.map((p) => `${p.n}:${p.code}`)).toEqual([
      '1:EMPTY',
      '2:NOT_ARABIC',
      '2:DIGITS',
      '3:NOT_A_TALK_SHOT',
      '4:QUOTES',
      '9:NOT_A_TALK_SHOT',
    ]);
  });

  it('keeps an edited scenario valid by every rule', () => {
    const result = applyLineEdits(scenario, [{ n: 4, line: 'إجت، وراحت.' }], template);
    expect(result.kind).toBe('edited');
  });
});
