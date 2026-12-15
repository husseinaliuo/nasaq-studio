import { describe, expect, it } from 'vitest';
import { parsePartialJson, previewScenario } from './partial';
import { SCENARIO_ANSWERS } from './testing';

const full = JSON.stringify(SCENARIO_ANSWERS.wataniya, null, 1);

describe('parsePartialJson', () => {
  it('keeps complete values and closes what is open', () => {
    expect(parsePartialJson('{"a": 1, "b": ["x", "y')).toEqual({ a: 1, b: ['x'] });
    expect(parsePartialJson('{"a": "done", "b": "hal')).toEqual({ a: 'done' });
    expect(parsePartialJson('{"a": 1, "b": tr')).toEqual({ a: 1 });
    expect(parsePartialJson('{"a": {"b": 2}, "c": 1')).toEqual({ a: { b: 2 } });
    expect(parsePartialJson('{"a": "x\\"y", "b')).toEqual({ a: 'x"y' });
    expect(parsePartialJson('')).toBeUndefined();
  });

  it('reads the whole answer as JSON.parse does', () => {
    expect(parsePartialJson(full)).toEqual(SCENARIO_ANSWERS.wataniya);
  });
});

describe('previewScenario', () => {
  it('grows line by line as the answer is written, never showing half a line', () => {
    let lines = 0;
    let sawTitle = false;
    for (let end = 0; end <= full.length; end += 7) {
      const preview = previewScenario(full.slice(0, end));
      expect(preview.lines.length).toBeGreaterThanOrEqual(lines);
      for (const line of preview.lines) {
        const shot = SCENARIO_ANSWERS.wataniya.shots[line.n - 1]!;
        expect(line.line).toBe(shot.line);
      }
      lines = preview.lines.length;
      sawTitle ||= preview.title !== undefined;
    }
    const last = previewScenario(full);
    expect(sawTitle).toBe(true);
    expect(last.title).toBe('انتظار الوطنية');
    expect(last.lines.map((l) => l.n)).toEqual([1, 2, 4]);
    expect(last.characters).toHaveLength(SCENARIO_ANSWERS.wataniya.characters.length);
  });

  it('shows nothing of a refusal', () => {
    const text = '{"decision":"refuse","refusal_reason":"real_person","title":"x","logline":""';
    expect(previewScenario(text)).toEqual({ lines: [], characters: [] });
  });
});
