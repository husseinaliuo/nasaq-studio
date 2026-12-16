import data from '../data/scene-test.json';
import type { DialectProfile } from './profiles';
import type { Character, Scenario } from './schema';
import { pronunciationCue } from './shots';

/*
 * One connected scene in one request (multi-shot): all the characters in the same room and light,
 * looking at each other, each line answering the one before, in one shared tone. This replaces
 * separate shots per line, which made each speaker sound like he was in his own scene.
 */

export const SCENE_TEST = data;

const sentence = (s: string) => {
  const t = s.trim();
  return /[.!?]$/.test(t) ? t : `${t}.`;
};
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function byId(scenario: Scenario, id: string): Character {
  const character = scenario.characters.find((c) => c.id === id);
  if (!character) throw new RangeError(`No character "${id}"`);
  return character;
}

/** "Person A" for the first character, "Person B" for the second, and so on. */
const label = (scenario: Scenario, id: string) =>
  `Person ${String.fromCharCode(65 + scenario.characters.findIndex((c) => c.id === id))}`;

/**
 * Which reference image each person is drawn from, by character id, counted from 1 in the order
 * the images are sent. A person with no photo is drawn from the written look.
 */
export type SceneReferences = Partial<Record<string, number>>;

/** How a person is described in the first frame: from their photo when they have one. */
const lookOf = (p: Character, refs: SceneReferences) => {
  const n = refs[p.id];
  return n ? `the person from reference image ${n} (same face, hair and build)` : p.look;
};

/** Where each person stands in the first frame, left to right. */
function placements(people: readonly Character[], refs: SceneReferences): string {
  if (people.length === 2) {
    const [a, b] = people as [Character, Character];
    return `${capital(lookOf(a, refs))} sits on the left, and ${lookOf(b, refs)} sits on the right.`;
  }
  const spots = people.map((p, i) => {
    const where =
      i === 0
        ? 'on the far left'
        : i === people.length - 1
          ? 'on the far right'
          : `in place ${i + 1} from the left`;
    return `${lookOf(p, refs)} ${where}`;
  });
  return `From left to right: ${capital(spots.join('; '))}.`;
}

/**
 * The first frame. Two or more characters: all in the same place and light, turned towards each
 * other. One character: that person alone, looking into the lens, as in a phone selfie video.
 * A person the user gave a photo for is drawn from it (refs), keeping their face.
 */
/** The frame's shape, as the image model reads it. */
const FRAME: Record<FrameShape, string> = {
  '9:16': 'Photorealistic vertical 9:16 frame.',
  '1:1': 'Photorealistic square 1:1 frame.',
  '16:9': 'Photorealistic wide 16:9 frame.',
};

export function sceneImagePrompt(
  scenario: Scenario,
  refs: SceneReferences = {},
  shape: FrameShape = '9:16',
): string {
  const people = scenario.characters;
  const [a] = people;
  if (!a) throw new RangeError('A scene needs a character');
  const fromPhotos = people.some((p) => refs[p.id]);
  if (people.length === 1) {
    return [
      `${FRAME[shape]} ${sentence(scenario.setting)}`,
      `${capital(lookOf(a, refs))}, framed from the chest up in the middle of the frame, as in a phone selfie video.`,
      'Looking straight into the camera, mouth closed, in warm natural light.',
      fromPhotos ? 'No text or logos.' : 'An invented person. No text or logos.',
    ].join(' ');
  }
  const facing =
    people.length === 2
      ? 'They face each other in three-quarter view, both fully visible, in the same warm light, mouths closed, eyes on each other, not on the camera.'
      : `All ${people.length} are fully visible and turned towards each other in three-quarter view, in the same warm light, mouths closed, eyes on each other, not on the camera.`;
  return [
    `${FRAME[shape]} ${sentence(scenario.setting)}`,
    placements(people, refs),
    facing,
    fromPhotos
      ? 'Anyone without a reference image is an invented person. No text or logos.'
      : 'Invented people. No text or logos.',
  ].join(' ');
}

/** Whole seconds of the scene, as the shots add up. */
export const sceneSeconds = (scenario: Scenario) =>
  Math.round(scenario.shots.reduce((sum, shot) => sum + shot.seconds, 0));

/**
 * The multi-shot prompt: who is who first (with fixed voices), then each shot with its time,
 * who speaks to whom, how they react to the line before, and the line in quotes.
 */
/** How every voice sounds, and how to say the dialect's letters the lines use. */
const accent = (scenario: Scenario, dialect: DialectProfile) =>
  [
    dialect.accentCue,
    pronunciationCue(
      dialect,
      scenario.shots.map((s) => (s.kind === 'talk' ? s.line : '')).join(' '),
    ),
  ]
    .filter(Boolean)
    .join(' ');

/** What the video sounds like besides the voices. */
/** A frame's shape: tall like a phone, square, or wide like a screen. */
export type FrameShape = '9:16' | '1:1' | '16:9';

export interface SceneOptions {
  /** The frame's shape. Tall (9:16) unless the user picks another. */
  aspectRatio?: FrameShape;
  /** Quiet music under the talk, only when the user asks for it. Off by default. */
  music?: boolean;
  /** The people drawn from a photo the user gave: shown as in the first frame, not as written. */
  fromPhoto?: readonly string[];
}

/** A person as the video prompt names them: from the first frame when they came from a photo. */
function seen(scenario: Scenario, p: Character, options: SceneOptions): string {
  if (!options.fromPhoto?.includes(p.id)) return p.look;
  const people = scenario.characters;
  if (people.length === 1) return 'exactly as they look in the first frame';
  const i = people.findIndex((c) => c.id === p.id);
  const where =
    i === 0
      ? 'on the left'
      : i === people.length - 1
        ? 'on the right'
        : `in place ${i + 1} from the left`;
  return `the person ${where} in the first frame, exactly as they look there`;
}

/** The closing line: who speaks, whether music plays, and never subtitles or text on screen. */
const closing = (who: string, options: SceneOptions) =>
  options.music
    ? `${who} Soft background music plays quietly under the voices, never louder than them. No subtitles, no text on screen.`
    : `${who} No music, no subtitles, no text on screen.`;

export function scenePrompt(
  scenario: Scenario,
  dialect: DialectProfile,
  options: SceneOptions = {},
): string {
  const people = scenario.characters;
  const [a] = people;
  if (!a) throw new RangeError('A scene needs a character');
  if (people.length === 1) return soloPrompt(scenario, dialect, a, options);
  const who = people.length === 2 ? 'two people' : `${people.length} people`;
  const lines = [
    `One continuous comedy scene, ${who} talking to each other in the same place. ${sentence(scenario.setting)}`,
    people
      .map(
        (p) => `${label(scenario, p.id)}: ${seen(scenario, p, options)}, always with ${p.voice}.`,
      )
      .join(' '),
    people.length === 2
      ? `They face each other; whoever speaks looks at the other, never at the camera, and the listener reacts. Both speak ${dialect.videoCue}, in the same light-hearted tone, each line answering the one before.`
      : `They are together in one group; whoever speaks looks at the person they answer, never at the camera, and the others react. All speak ${dialect.videoCue}, in the same light-hearted tone, each line answering the one before.`,
    accent(scenario, dialect),
  ];
  let t = 0;
  let previous: string | undefined;
  for (const shot of scenario.shots) {
    const span = `[${t}-${t + shot.seconds}s]`;
    if (shot.kind === 'talk') {
      const speaker = byId(scenario, shot.speaker);
      // Who they answer: the last person who spoke, or, for the first line, someone else.
      const toId =
        previous && previous !== speaker.id
          ? previous
          : (people.find((p) => p.id !== speaker.id) ?? speaker).id;
      lines.push(
        `Shot ${shot.n} ${span}: ${shot.camera}. ${label(scenario, speaker.id)} turns to person ${label(scenario, toId).slice(-1)} and, ${shot.delivery}, says: "${shot.line}"`,
      );
      previous = speaker.id;
    } else {
      lines.push(`Shot ${shot.n} ${span}: ${shot.camera}. ${sentence(shot.visual)} No one speaks.`);
    }
    t += shot.seconds;
  }
  lines.push(closing('Only the person in each shot speaks.', options));
  return lines.join('\n');
}

/** One person talking straight to the camera, as in a phone selfie video. */
function soloPrompt(
  scenario: Scenario,
  dialect: DialectProfile,
  person: Character,
  options: SceneOptions,
): string {
  const lines = [
    `One continuous comedy video of one person talking straight to the camera, like a phone selfie video, in one place. ${sentence(scenario.setting)}`,
    `The person: ${seen(scenario, person, options)}, always with ${person.voice}.`,
    `They look into the lens as if talking to a friend, and speak ${dialect.videoCue}, in a light-hearted tone, each line building on the one before.`,
    accent(scenario, dialect),
  ];
  let t = 0;
  for (const shot of scenario.shots) {
    const span = `[${t}-${t + shot.seconds}s]`;
    lines.push(
      shot.kind === 'talk'
        ? `Shot ${shot.n} ${span}: ${shot.camera}. Looking into the camera, ${shot.delivery}, they say: "${shot.line}"`
        : `Shot ${shot.n} ${span}: ${shot.camera}. ${sentence(shot.visual)} No one speaks.`,
    );
    t += shot.seconds;
  }
  lines.push(closing('Only this person speaks.', options));
  return lines.join('\n');
}
