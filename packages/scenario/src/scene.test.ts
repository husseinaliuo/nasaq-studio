import { describe, expect, it } from 'vitest';
import { DIALECTS, SCENARIO_ANSWERS_SCENARIO } from './scene.fixture.test-helper';
import { TEMPLATES } from './profiles';
import { sceneImagePrompt, scenePrompt, sceneSeconds } from './scene';
import { readScenario, type Character, type Scenario } from './schema';
import { TALKING_ANSWERS } from './testing';

describe('one connected scene', () => {
  const scenario = SCENARIO_ANSWERS_SCENARIO;

  it('draws both people in one frame, facing each other, not the camera', () => {
    const prompt = sceneImagePrompt(scenario);
    expect(prompt).toContain('sits on the left');
    expect(prompt).toContain('sits on the right');
    expect(prompt).toContain('eyes on each other, not on the camera');
  });

  it('times every shot, says who answers whom, and quotes each line once', () => {
    const prompt = scenePrompt(scenario, DIALECTS['ar-IQ-baghdad']);
    expect(sceneSeconds(scenario)).toBe(15);
    expect(prompt).toContain('Shot 1 [0-5s]');
    expect(prompt).toContain('Shot 4 [11-15s]');
    expect(prompt).toContain('Person A turns to person B');
    expect(prompt).toContain('Person B turns to person A');
    expect(prompt).toContain('never at the camera');
    expect(prompt).toContain('each line answering the one before');
    expect(prompt).toContain(DIALECTS['ar-IQ-baghdad'].accentCue);
    const talk = scenario.shots.filter((s) => s.kind === 'talk').length;
    expect(prompt.split('"').length - 1).toBe(talk * 2);
  });

  it('has no music unless the user asks for it, and never subtitles', () => {
    const plain = scenePrompt(scenario, DIALECTS['ar-IQ-baghdad']);
    expect(plain).toContain('No music, no subtitles, no text on screen.');
    const withMusic = scenePrompt(scenario, DIALECTS['ar-IQ-baghdad'], { music: true });
    expect(withMusic).toContain('Soft background music plays quietly under the voices');
    expect(withMusic).not.toContain('No music');
    expect(withMusic).toContain('No subtitles, no text on screen.');
    expect(withMusic).toContain('Only the person in each shot speaks.');
  });
});

describe('a scene with three people', () => {
  const base = SCENARIO_ANSWERS_SCENARIO;
  const [a, b] = base.characters as [Character, Character];
  const c: Character = {
    id: 'c',
    name: 'زينب',
    look: 'his daughter, about sixteen, in a school uniform',
    voice: 'a bright, quick voice',
  };
  const talks = base.shots.filter((s) => s.kind === 'talk');
  const scenario: Scenario = {
    ...base,
    characters: [a, b, c],
    shots: base.shots.map((s) =>
      s.kind === 'talk' && s === talks[1] ? { ...s, speaker: 'c', cast: ['a', 'b', 'c'] } : s,
    ),
  };

  it('draws all three in one frame, left to right, turned towards each other', () => {
    const prompt = sceneImagePrompt(scenario);
    expect(prompt).toContain('From left to right:');
    expect(prompt).toContain(`${c.look} on the far right`);
    expect(prompt).toContain('All 3 are fully visible');
    expect(prompt).toContain('not on the camera');
  });

  it('names every person with a fixed voice and says who answers whom', () => {
    const prompt = scenePrompt(scenario, DIALECTS['ar-IQ-baghdad']);
    expect(prompt).toContain('3 people talking to each other');
    expect(prompt).toContain(`Person C: ${c.look}, always with ${c.voice}.`);
    expect(prompt).toContain('Person A turns to person B');
    expect(prompt).toContain('Person C turns to person A');
    expect(prompt).toContain('Person A turns to person C');
    expect(prompt).toContain('the others react');
  });
});

describe('one person talking to the camera', () => {
  const reading = readScenario(TALKING_ANSWERS.mawlida, TEMPLATES.talking);
  if (reading.kind !== 'scenario') throw new Error('The talking fixture must be valid');
  const scenario = reading.scenario;

  it('draws the person alone, looking into the lens', () => {
    const prompt = sceneImagePrompt(scenario);
    expect(prompt).toContain('as in a phone selfie video');
    expect(prompt).toContain('Looking straight into the camera');
    expect(prompt).not.toContain('sits on the left');
  });

  it('times every shot and has them speak to the camera', () => {
    const prompt = scenePrompt(scenario, DIALECTS['ar-IQ-baghdad']);
    expect(prompt).toContain('talking straight to the camera');
    expect(prompt).toContain('Shot 3 [10-15s]');
    expect(prompt).toContain('Only this person speaks');
    expect(prompt).not.toContain('Person B');
    expect(prompt).toContain(DIALECTS['ar-IQ-baghdad'].accentCue);
    expect(prompt.split('"').length - 1).toBe(6);
  });

  it('adds quiet music only when the user asks for it', () => {
    expect(scenePrompt(scenario, DIALECTS['ar-IQ-baghdad'])).toContain('No music');
    const withMusic = scenePrompt(scenario, DIALECTS['ar-IQ-baghdad'], { music: true });
    expect(withMusic).toContain('Only this person speaks. Soft background music');
    expect(withMusic).toContain('No subtitles, no text on screen.');
  });
});

describe('a person drawn from a photo the user gave', () => {
  const scenario = SCENARIO_ANSWERS_SCENARIO;
  const [a, b] = scenario.characters;

  it('draws them from their reference image, and the others as invented people', () => {
    const prompt = sceneImagePrompt(scenario, { [a!.id]: 1 });
    expect(prompt).toContain('reference image 1');
    expect(prompt).not.toContain(a!.look);
    expect(prompt).toContain(b!.look);
    expect(prompt).toContain('Anyone without a reference image is an invented person.');
  });

  it('names them in the video by where they stand in the first frame', () => {
    const prompt = scenePrompt(scenario, DIALECTS['ar-IQ-baghdad'], { fromPhoto: [a!.id] });
    expect(prompt).toContain(
      'the person on the left in the first frame, exactly as they look there',
    );
    expect(prompt).not.toContain(a!.look);
    expect(prompt).toContain(b!.look);
  });
});
