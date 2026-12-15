import { z } from 'zod';
import type { Template } from './profiles';

/*
 * The scenario the text model writes, in two layers:
 * 1. outputJsonSchema(): what the API is asked for (structured outputs). Every field required,
 *    no length or count limits, because the API rejects those keywords with a 400.
 * 2. readScenario(): the real rules, checked here with Zod and plain code (lengths, seconds,
 *    words per second, who speaks, the punchline), with a clear message for each problem.
 */

/**
 * Who can be in a video, in the order they first appear. The owner's decision (15 Dec 2026): the
 * customer decides how many people and how they look. A short sketch holds at most five (its
 * template); a scenario written freely may have up to 26, at most five in any one part.
 */
export const CHARACTER_IDS = [
  'a',
  'b',
  'c',
  'd',
  'e',
  'f',
  'g',
  'h',
  'i',
  'j',
  'k',
  'l',
  'm',
  'n',
  'o',
  'p',
  'q',
  'r',
  's',
  't',
  'u',
  'v',
  'w',
  'x',
  'y',
  'z',
] as const;
export type CharacterId = (typeof CHARACTER_IDS)[number];
export const BEATS = ['setup', 'escalation', 'punchline', 'reaction'] as const;
export type Beat = (typeof BEATS)[number];
export const REFUSAL_REASONS = [
  'real_person',
  'politics_religion_or_group',
  'sexual',
  'minors',
  'violence_or_hate',
  'brand_or_copyright',
  'other',
] as const;
export type RefusalReason = (typeof REFUSAL_REASONS)[number];

const SPEAKERS = [...CHARACTER_IDS, 'none'] as const;
const REASONS_OR_NONE = ['none', ...REFUSAL_REASONS] as const;
const DECISIONS = ['write', 'refuse'] as const;
const KINDS = ['talk', 'silent'] as const;

export interface Character {
  id: CharacterId;
  /** Invented Iraqi name, in Arabic. */
  name: string;
  /** English, for the image model: age, build, hair, clothes. */
  look: string;
  /** English noun phrase, for the video model: "a deep, hoarse voice". */
  voice: string;
}

interface ShotBase {
  n: number;
  beat: Beat;
  seconds: number;
  cast: CharacterId[];
  /** English: the first frame for the image model. */
  visual: string;
  camera: string;
  /** Which part of a long scenario the shot is in (Scenario.parts). Absent: part 1. */
  part?: number;
}
/** One character says one line; the video model speaks it with lip-sync. */
export interface TalkShot extends ShotBase {
  kind: 'talk';
  speaker: CharacterId;
  /** Iraqi Arabic, Arabic script only, no quotation marks. */
  line: string;
  /** English: how the line is said. */
  delivery: string;
}
/** No speech: a still image with a slow camera move, made at assembly. */
export interface SilentShot extends ShotBase {
  kind: 'silent';
}
export type Shot = TalkShot | SilentShot;

/**
 * A long scenario is made as several videos, one per part, joined into one file. Each part is
 * one place with at most five people, short enough for one video request.
 */
export interface ScenarioPart {
  n: number;
  /** English: the place and time of this part. */
  setting: string;
  /** Who is in the frame. Absent: everyone in the part's shots. */
  cast?: CharacterId[];
}

export interface Scenario {
  title: string;
  logline: string;
  setting: string;
  characters: Character[];
  shots: Shot[];
  totalSeconds: number;
  /** Absent: one part, the whole scenario. */
  parts?: ScenarioPart[];
}

export type ScenarioReading =
  | { kind: 'scenario'; scenario: Scenario }
  | { kind: 'refused'; reason: RefusalReason }
  | { kind: 'invalid'; issues: string[] };

const str = (description: string) => ({ type: 'string', description });

/** The JSON Schema sent to the API: the shape only, within what structured outputs accept. */
export function outputJsonSchema(template: Template): Record<string, unknown> {
  const id = { type: 'string', enum: [...CHARACTER_IDS] };
  const object = (properties: Record<string, unknown>) => ({
    type: 'object',
    properties,
    required: Object.keys(properties),
    additionalProperties: false,
  });
  return object({
    decision: { type: 'string', enum: [...DECISIONS] },
    refusal_reason: { type: 'string', enum: [...REASONS_OR_NONE] },
    title: str('Short Arabic title. Empty when refusing.'),
    logline: str('One Arabic sentence that sums up the joke. Empty when refusing.'),
    setting: str('The place and time in English, shared by every shot.'),
    characters: {
      type: 'array',
      items: object({
        id,
        name: str('An invented Iraqi name, in Arabic.'),
        look: str('English, for an image model: age, build, hair, clothes.'),
        voice: str('English noun phrase, for example "a deep, hoarse voice".'),
      }),
    },
    shots: {
      type: 'array',
      items: object({
        n: { type: 'integer', description: 'Shot number, from 1.' },
        kind: { type: 'string', enum: [...KINDS] },
        beat: { type: 'string', enum: [...BEATS] },
        seconds: { type: 'integer' },
        cast: { type: 'array', items: id },
        speaker: { type: 'string', enum: [...SPEAKERS] },
        line: str('Iraqi Arabic in Arabic script, no quotation marks. Empty in a silent shot.'),
        delivery: str('How the line is said, in English. Empty in a silent shot.'),
        visual: str('The first frame in English: who is in it, where, action, expression.'),
        camera: { type: 'string', enum: [...template.cameraMoves] },
      }),
    },
  });
}

// Structured outputs may change the case of enum values, so they are compared in lower case.
const lowerEnum = <T extends readonly [string, ...string[]]>(values: T) =>
  z.preprocess((v) => (typeof v === 'string' ? v.trim().toLowerCase() : v), z.enum(values));

function rawOutput(template: Template) {
  const id = lowerEnum(CHARACTER_IDS);
  return z.strictObject({
    decision: lowerEnum(DECISIONS),
    refusal_reason: lowerEnum(REASONS_OR_NONE),
    title: z.string(),
    logline: z.string(),
    setting: z.string(),
    characters: z.array(
      z.strictObject({ id, name: z.string(), look: z.string(), voice: z.string() }),
    ),
    shots: z.array(
      z.strictObject({
        n: z.number().int(),
        kind: lowerEnum(KINDS),
        beat: lowerEnum(BEATS),
        seconds: z.number().int(),
        cast: z.array(id),
        speaker: lowerEnum(SPEAKERS),
        line: z.string(),
        delivery: z.string(),
        visual: z.string(),
        camera: lowerEnum(template.cameraMoves as [string, ...string[]]),
      }),
    ),
  });
}
type RawOutput = z.infer<ReturnType<typeof rawOutput>>;

const ARABIC = /\p{Script=Arabic}/u;
const LATIN = /\p{Script=Latin}/u;
const DIGIT = /\p{Nd}/u;
const QUOTE = /["“”«»„‟]/u;

/** Words in a spoken line: tokens with at least one letter (punctuation alone is not a word). */
export function countWords(line: string): number {
  return line.split(/\s+/u).filter((token) => /\p{L}/u.test(token)).length;
}

/** Pause marks inside a line (not the one that ends it): each adds a short pause to the speech. */
export function countPauses(line: string): number {
  const inside = line.trim().replace(/[؟?!.،,؛…]+$/u, '');
  return (inside.match(/[؟?!.،,؛…]+/gu) ?? []).length;
}

/** About how long saying the line takes, with room before and after, in tenths of a second. */
export function speechSeconds(template: Template, line: string): number {
  const s = template.speech;
  const seconds =
    s.leadSeconds +
    countWords(line) / s.wordsPerSecond +
    countPauses(line) * s.pauseSeconds +
    s.tailSeconds;
  return Math.round(seconds * 10) / 10;
}

/** The most words (with no pause) a talk shot of this length may hold, so all of it is said. */
export function maxWords(template: Template, seconds: number): number {
  const s = template.speech;
  return Math.max(0, Math.floor((seconds - s.leadSeconds - s.tailSeconds) * s.wordsPerSecond));
}

function check(out: RawOutput, t: Template): string[] {
  const issues: string[] = [];
  const add = (path: string, message: string) => issues.push(`${path}: ${message}`);
  const arabic = (path: string, value: string, max: number) => {
    if (!ARABIC.test(value)) add(path, 'must be Arabic');
    else if (LATIN.test(value)) add(path, 'must not contain Latin letters');
    if (value.trim().length > max) add(path, `must be at most ${max} characters`);
  };
  const english = (path: string, value: string, min: number, max: number) => {
    if (ARABIC.test(value)) add(path, 'must be English, without Arabic letters');
    const length = value.trim().length;
    if (length < min || length > max) add(path, `must be ${min} to ${max} characters`);
  };
  const within = (path: string, value: number, r: { min: number; max: number }, what: string) => {
    if (value < r.min || value > r.max) add(path, `${what} must be ${r.min} to ${r.max}`);
  };

  if (out.refusal_reason !== 'none') add('refusal_reason', 'must be "none" when writing');
  arabic('title', out.title, 40);
  arabic('logline', out.logline, 160);
  english('setting', out.setting, 10, 300);

  within('characters', out.characters.length, t.characters, 'the number of characters');
  const ids = out.characters.map((c) => c.id);
  if (new Set(ids).size !== ids.length) add('characters', 'ids must be different');
  out.characters.forEach((c, i) => {
    arabic(`characters[${i}].name`, c.name, 30);
    english(`characters[${i}].look`, c.look, 10, 200);
    english(`characters[${i}].voice`, c.voice, 5, 100);
  });

  within('shots', out.shots.length, t.shots, 'the number of shots');
  out.shots.forEach((shot, i) => {
    const path = `shots[${i}]`;
    if (shot.n !== i + 1) add(`${path}.n`, `must be ${i + 1}`);
    english(`${path}.visual`, shot.visual, 10, 400);
    if (new Set(shot.cast).size !== shot.cast.length) add(`${path}.cast`, 'has an id twice');
    for (const id of shot.cast) {
      if (!ids.includes(id)) add(`${path}.cast`, `"${id}" is not a character`);
    }
    if (shot.kind === 'talk') {
      within(`${path}.seconds`, shot.seconds, t.talkSeconds, 'a talk shot');
      if (shot.speaker === 'none') add(`${path}.speaker`, 'a talk shot needs a speaker');
      else if (!ids.includes(shot.speaker)) add(`${path}.speaker`, 'is not a character');
      else if (!shot.cast.includes(shot.speaker)) add(`${path}.cast`, 'must include the speaker');
      arabic(`${path}.line`, shot.line, 200);
      if (DIGIT.test(shot.line)) add(`${path}.line`, 'must write numbers as words');
      if (QUOTE.test(shot.line)) add(`${path}.line`, 'must not contain quotation marks');
      const needs = speechSeconds(t, shot.line);
      if (needs > shot.seconds) {
        add(
          `${path}.line`,
          `needs about ${needs} seconds to be said in full, but the shot has ${shot.seconds}: shorten the line or lengthen the shot`,
        );
      }
      english(`${path}.delivery`, shot.delivery, 2, 80);
    } else {
      within(`${path}.seconds`, shot.seconds, t.silentSeconds, 'a silent shot');
      if (shot.speaker !== 'none') add(`${path}.speaker`, 'must be "none" in a silent shot');
      if (shot.line.trim() || shot.delivery.trim()) {
        add(path, 'a silent shot has no line and no delivery');
      }
    }
  });

  const total = out.shots.reduce((sum, shot) => sum + shot.seconds, 0);
  within('shots', total, t.totalSeconds, 'the total seconds');
  const talks = out.shots.filter((shot) => shot.kind === 'talk');
  if (talks.length < t.minTalkShots) {
    add('shots', `need at least ${t.minTalkShots} talk shots`);
  }
  // A scenario written freely ends however its writer ended it.
  if (!t.punchline) return issues;
  const punchlines = out.shots.filter((shot) => shot.beat === 'punchline');
  if (punchlines.length !== 1) add('shots', 'need exactly one punchline');
  else if (punchlines[0]!.kind !== 'talk') add('shots', 'the punchline must be spoken');
  else if (talks.at(-1) !== punchlines[0])
    add('shots', 'the punchline must be the last spoken line');
  return issues;
}

function toScenario(out: RawOutput): Scenario {
  const shots: Shot[] = out.shots.map((shot) => {
    const base = {
      n: shot.n,
      beat: shot.beat,
      seconds: shot.seconds,
      cast: shot.cast,
      visual: shot.visual.trim(),
      camera: shot.camera,
    };
    return shot.kind === 'talk'
      ? {
          ...base,
          kind: 'talk',
          speaker: shot.speaker as CharacterId,
          line: shot.line.trim(),
          delivery: shot.delivery.trim(),
        }
      : { ...base, kind: 'silent' };
  });
  return {
    title: out.title.trim(),
    logline: out.logline.trim(),
    setting: out.setting.trim(),
    characters: out.characters.map((c) => ({
      id: c.id,
      name: c.name.trim(),
      look: c.look.trim(),
      voice: c.voice.trim(),
    })),
    shots,
    totalSeconds: shots.reduce((sum, shot) => sum + shot.seconds, 0),
  };
}

/** Checks the model's JSON against every rule. Invalid answers list each problem found. */
export function readScenario(json: unknown, template: Template): ScenarioReading {
  const parsed = rawOutput(template).safeParse(json);
  if (!parsed.success) {
    return {
      kind: 'invalid',
      issues: parsed.error.issues.map(
        (issue) => `${issue.path.join('.') || 'answer'}: ${issue.message}`,
      ),
    };
  }
  const out = parsed.data;
  if (out.decision === 'refuse') {
    return out.refusal_reason === 'none'
      ? { kind: 'invalid', issues: ['refusal_reason: must say why when refusing'] }
      : { kind: 'refused', reason: out.refusal_reason };
  }
  const issues = check(out, template);
  return issues.length > 0
    ? { kind: 'invalid', issues }
    : { kind: 'scenario', scenario: toScenario(out) };
}
