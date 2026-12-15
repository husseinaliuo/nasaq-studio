import { describe, expect, it } from 'vitest';
import { DIALECTS, SCENARIO_ANSWERS_SCENARIO } from './scene.fixture.test-helper';
import { TEMPLATES } from './profiles';
import { sceneImagePrompt, scenePrompt, sceneSeconds } from './scene';
import { readScenario } from './schema';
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
