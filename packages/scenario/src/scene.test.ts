import { describe, expect, it } from 'vitest';
import { DIALECTS, SCENARIO_ANSWERS_SCENARIO } from './scene.fixture.test-helper';
import { sceneImagePrompt, scenePrompt, sceneSeconds } from './scene';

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
    const talk = scenario.shots.filter((s) => s.kind === 'talk').length;
    expect(prompt.split('"').length - 1).toBe(talk * 2);
  });
});
