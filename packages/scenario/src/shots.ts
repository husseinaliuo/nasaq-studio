import type { DialectProfile, Template } from './profiles';
import type { Character, CharacterId, Scenario, Shot, TalkShot } from './schema';

/*
 * From a scenario to the prompts of each shot. A talk shot's line goes inside double quotes,
 * after the speaker and how they speak: that is how the video models (Seedance 2.5, Kling 3.0,
 * Wan 3.0) know to say it themselves, with lip-sync. The line never holds quotes of its own
 * (readScenario refuses them), so the quotes always pair up.
 */

export interface ShotPrompts {
  n: number;
  kind: Shot['kind'];
  seconds: number;
  /** The first frame, for the image model. */
  image: string;
  /** Talk shots: for the video model, with the line in quotes. */
  video?: string;
  /** Silent shots: the slow camera move made on the still at assembly. */
  stillMove?: string;
}

const noEndStop = (text: string) => text.trim().replace(/[\s.]+$/u, '');
const sentence = (text: string) => `${noEndStop(text)}.`;
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

function character(scenario: Scenario, id: CharacterId): Character {
  const found = scenario.characters.find((c) => c.id === id);
  if (!found) throw new Error(`No character "${id}" in the scenario`);
  return found;
}

export function imagePrompt(scenario: Scenario, shot: Shot, template: Template): string {
  const people = shot.cast.map((id) => noEndStop(character(scenario, id).look));
  return [
    sentence(shot.visual),
    people.length > 0 ? `People: ${people.join('; ')}.` : '',
    `Setting: ${sentence(scenario.setting)}`,
    `Style: ${template.visualStyle}. Vertical ${template.aspectRatio} frame, no text or captions.`,
  ]
    .filter(Boolean)
    .join(' ');
}

/**
 * How to say the dialect's own letters, for those in the text: "Pronounce گ as the Iraqi g, as in
 * go." Empty when the text has none of them.
 */
export function pronunciationCue(dialect: DialectProfile, text: string): string {
  const used = dialect.letters.filter((l) => text.includes(l.letter));
  if (!used.length) return '';
  return `Pronounce ${used.map((l) => `${l.letter} as ${l.sound}`).join('; ')}.`;
}

export function videoPrompt(
  scenario: Scenario,
  shot: TalkShot,
  dialect: DialectProfile,
  template: Template,
): string {
  const speaker = character(scenario, shot.speaker);
  return [
    sentence(shot.visual),
    `Setting: ${sentence(scenario.setting)}`,
    `Camera: ${shot.camera}.`,
    `Speaker: ${noEndStop(speaker.look)}, with ${noEndStop(speaker.voice)}.`,
    `${capital(`in ${dialect.videoCue}`)}, ${noEndStop(shot.delivery)}, the speaker says: "${shot.line}"`,
    dialect.accentCue,
    pronunciationCue(dialect, shot.line),
    'Only this person speaks.',
    `Style: ${template.visualStyle}.`,
  ]
    .filter(Boolean)
    .join(' ');
}

export function shotPrompts(
  scenario: Scenario,
  dialect: DialectProfile,
  template: Template,
): ShotPrompts[] {
  return scenario.shots.map((shot) => ({
    n: shot.n,
    kind: shot.kind,
    seconds: shot.seconds,
    image: imagePrompt(scenario, shot, template),
    ...(shot.kind === 'talk'
      ? { video: videoPrompt(scenario, shot, dialect, template) }
      : { stillMove: shot.camera }),
  }));
}
