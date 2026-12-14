import { MODELS, findModel, registryPrice } from '@nasaq/gateway';
import { describe, expect, it } from 'vitest';
import {
  CHARACTERS_EXPERIMENT,
  DIALECT_TEST,
  experimentRequests,
  shotKey,
  shotSeconds,
  type PlannedRequest,
} from './dialect-test';
import { DIALECTS, TEMPLATES } from './profiles';
import { countWords, speechSeconds } from './schema';

const dialect = DIALECTS['ar-IQ-baghdad'];
const frames = { a: 'https://cdn.example/a.png', b: 'https://cdn.example/b.png' };
const priceOf = (requests: PlannedRequest[]) =>
  Math.round(
    requests.reduce((sum, r) => sum + registryPrice(findModel(MODELS, r.modelId)!, r.input)!, 0) *
      1e6,
  ) / 1e6;

describe('test 0.7 (dialect with the model’s own audio)', () => {
  it('holds the five lines of the plan, each with time to be said in full', () => {
    expect(DIALECT_TEST.lines.map((l) => [l.n, l.speaker])).toEqual([
      [1, 'a'],
      [2, 'a'],
      [3, 'b'],
      [4, 'b'],
      [5, 'a'],
    ]);
    expect(DIALECT_TEST.lines[0]!.line).toBe('شنو هذا؟ گلتلك جيب صمون، مو تجيب سمچ!');
    // Measured in part A: line 1 needed about 6 seconds and 4 cut it off.
    expect(DIALECT_TEST.lines.map((l) => [l.n, shotSeconds(DIALECT_TEST, l.line)])).toEqual([
      [1, 7],
      [2, 6],
      [3, 6],
      [4, 6],
      [5, 8],
    ]);
    for (const line of DIALECT_TEST.lines) {
      const seconds = shotSeconds(DIALECT_TEST, line.line);
      expect(speechSeconds(TEMPLATES.tahshish, line.line)).toBeLessThanOrEqual(seconds);
      expect(countWords(line.line)).toBeGreaterThan(0);
    }
  });

  it('draws each character once, vertical, as the first frame for every model', () => {
    const requests = experimentRequests(DIALECT_TEST, CHARACTERS_EXPERIMENT, dialect);
    expect(requests.map((r) => [r.key, r.modelId, r.character])).toEqual([
      ['0.7:character:a', 'hf-soul-2', 'a'],
      ['0.7:character:b', 'hf-soul-2', 'b'],
    ]);
    expect(requests[0]!.input).toMatchObject({ resolution: '720p', aspectRatio: '9:16' });
    expect((requests[0]!.input as { prompt: string }).prompt).toContain('invented Iraqi man');
  });

  it('sends line 1 to the three models, from the same first frame, with the line in quotes', () => {
    const requests = experimentRequests(DIALECT_TEST, '0.7-a', dialect, frames);
    expect(requests.map((r) => [r.key, r.input])).toEqual([
      [shotKey(1, 'hf-seedance-2.5-i2v'), expect.objectContaining({ resolution: '480p' })],
      [shotKey(1, 'hf-kling-3.0-std-i2v'), expect.objectContaining({ resolution: '720p' })],
      [shotKey(1, 'hf-wan-3.0-i2v'), expect.objectContaining({ resolution: '720p' })],
    ]);
    for (const r of requests) {
      expect(r.input).toMatchObject({
        imageUrl: frames.a,
        durationS: 4,
        withAudio: true,
        aspectRatio: '9:16',
      });
      const prompt = (r.input as { prompt: string }).prompt;
      expect(prompt).toContain(
        'In Iraqi Baghdadi Arabic dialect, angry, raising his voice, the speaker says: "شنو هذا؟ گلتلك جيب صمون، مو تجيب سمچ!"',
      );
      expect(prompt.split('"')).toHaveLength(3);
    }
  });

  it('needs the first frames before any video', () => {
    expect(() => experimentRequests(DIALECT_TEST, '0.7-c1', dialect)).toThrow(RangeError);
    expect(() => experimentRequests(DIALECT_TEST, '0.7-z', dialect, frames)).toThrow(RangeError);
  });

  it('keeps every part of the test within 2 USD (decision 3), about 6 USD in all', () => {
    const planned = Object.fromEntries(
      DIALECT_TEST.experiments.map((e) => [
        e.id,
        priceOf(experimentRequests(DIALECT_TEST, e.id, dialect, frames)),
      ]),
    );
    expect(planned).toEqual({
      '0.7-characters': 0.008,
      '0.7-a': 1.1992,
      '0.7-a2': 1.2747,
      '0.7-c1': 1.2852,
      '0.7-c2': 1.4994,
      '0.7-d': 1.95,
    });
    for (const usd of Object.values(planned)) expect(usd).toBeLessThanOrEqual(2);
  });
});
