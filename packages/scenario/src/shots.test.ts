import { describe, expect, it } from 'vitest';
import { DIALECTS, TEMPLATES } from './profiles';
import { readScenario, type Scenario } from './schema';
import { pronunciationCue, shotPrompts } from './shots';
import { SCENARIO_ANSWERS } from './testing';

const dialect = DIALECTS['ar-IQ-baghdad'];
const template = TEMPLATES.tahshish;
const reading = readScenario(SCENARIO_ANSWERS.wataniya, template);
if (reading.kind !== 'scenario') throw new Error('the fixture must be a valid scenario');
const scenario: Scenario = reading.scenario;
const prompts = shotPrompts(scenario, dialect, template);

describe('shot prompts', () => {
  it('puts the line in double quotes, after who speaks and how, for the video model', () => {
    expect(prompts[0]!.video).toBe(
      [
        'Abu Hassan stands on a plastic chair beside the electricity meter, sweating, pointing at it like a commander.',
        'Setting: A small Baghdad living room on a July afternoon, blazing heat outside, curtains half closed, a dusty air cooler in the corner.',
        'Camera: slow push in.',
        'Speaker: an Iraqi man in his fifties, heavy build, thick grey mustache, white dishdasha, a small towel on his shoulder, with a deep, hoarse voice.',
        'In Iraqi Baghdadi Arabic dialect, excited, whispering like a general, the speaker says: "حمودي، الوطنية راح تجي هسه!"',
        dialect.accentCue,
        'Only this person speaks.',
        'Style: photorealistic, natural light, everyday Baghdad homes, shops and streets, warm colours.',
      ].join(' '),
    );
  });

  it('asks every voice for a native Baghdadi accent, never Modern Standard Arabic', () => {
    for (const p of prompts.filter((x) => x.kind === 'talk')) {
      expect(p.video).toContain('native Iraqi from Baghdad');
      expect(p.video).toContain('never Modern Standard Arabic');
    }
  });

  it('says how to pronounce the Iraqi letters a line uses, and only those', () => {
    expect(pronunciationCue(dialect, 'گلتلك جيب چاي')).toBe(
      'Pronounce گ as the Iraqi g, as in go; چ as ch, as in chair.',
    );
    expect(pronunciationCue(dialect, 'الوطنية راح تجي هسه')).toBe('');
  });

  it('gives every talk shot exactly one quoted line, by its own speaker', () => {
    const talks = prompts.filter((p) => p.kind === 'talk');
    expect(talks).toHaveLength(3);
    for (const p of talks) expect(p.video!.split('"')).toHaveLength(3);
    expect(prompts[1]!.video).toContain('Speaker: his son, about twenty');
    expect(prompts[1]!.video).toContain('"شغّلت المبردة والسبلت والغسالة!"');
  });

  it('makes a silent shot a still with a camera move, not a video', () => {
    expect(prompts[2]).toEqual({
      n: 3,
      kind: 'silent',
      seconds: 2,
      image:
        'Close-up of the electricity meter light flashing once and going dark. Setting: A small Baghdad living room on a July afternoon, blazing heat outside, curtains half closed, a dusty air cooler in the corner. Style: photorealistic, natural light, everyday Baghdad homes, shops and streets, warm colours. Vertical 9:16 frame, no text or captions.',
      stillMove: 'static',
    });
  });

  it('describes everyone in the frame to the image model', () => {
    expect(prompts[1]!.image).toContain(
      'People: an Iraqi man in his fifties, heavy build, thick grey mustache, white dishdasha, a small towel on his shoulder; his son, about twenty, thin, curly black hair, faded football shirt and shorts.',
    );
    for (const p of prompts) expect(p.image).toContain('Vertical 9:16 frame, no text or captions.');
  });
});
