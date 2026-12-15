import { describe, expect, it } from 'vitest';
import { frameSources, scenarioParts } from './parts';
import { SCENARIO_ANSWERS_SCENARIO } from './scene.fixture.test-helper';
import type { Scenario } from './schema';

const base = SCENARIO_ANSWERS_SCENARIO;

describe('the parts of a long scenario', () => {
  it('reads a scenario without parts as its only part', () => {
    expect(scenarioParts(base)).toEqual([base]);
    expect(frameSources([base])).toEqual([0]);
  });

  it('splits the shots by part, renumbers them and keeps only who is in each part', () => {
    const [first, ...rest] = base.shots;
    const long: Scenario = {
      ...base,
      shots: [{ ...first!, part: 1 }, ...rest.map((s) => ({ ...s, part: 2 }))],
      parts: [
        { n: 2, setting: 'A kitchen at night.' },
        { n: 1, setting: 'A street at noon.', cast: ['a'] },
      ],
    };
    const parts = scenarioParts(long);
    expect(parts).toHaveLength(2);
    expect(parts[0]!.setting).toBe('A street at noon.');
    expect(parts[0]!.characters.map((c) => c.id)).toEqual(['a']);
    expect(parts[0]!.shots.map((s) => s.n)).toEqual([1]);
    expect(parts[1]!.characters).toEqual(base.characters);
    expect(parts[1]!.shots.map((s) => s.n)).toEqual(rest.map((_, i) => i + 1));
    expect(parts[1]!.totalSeconds).toBe(rest.reduce((sum, s) => sum + s.seconds, 0));
    expect(parts[1]!.shots.every((s) => !('part' in s))).toBe(true);
    expect(parts.every((p) => p.parts === undefined)).toBe(true);
  });

  it('shares a first frame between parts with the same place and people', () => {
    const a = { ...base, setting: 'Room' };
    const b = { ...base, setting: 'Street' };
    expect(frameSources([a, b, { ...a, setting: ' room ' }, b])).toEqual([0, 1, 0, 1]);
  });
});
