import type { ImageInput, ImageToVideoInput } from '@nasaq/gateway';
import { z } from 'zod';
import data from '../data/dialect-test.json';
import { TEMPLATES, type DialectProfile } from './profiles';
import { speechSeconds } from './schema';

/*
 * Test 0.7: does the video model's own audio speak Baghdadi? The lines, the characters and
 * how the test is split are data (data/dialect-test.json). Each part is an "experiment" of at
 * most 2 USD (decision 3); the gateway refuses anything that would pass it.
 */

const ARABIC = /\p{Script=Arabic}/u;
const LATIN = /\p{Script=Latin}/u;
const arabic = z.string().regex(ARABIC, 'needs Arabic text');
const english = z
  .string()
  .min(3)
  .refine((s) => !ARABIC.test(s), 'must be English');
const id = z.enum(['a', 'b']);

const DialectTestSchema = z
  .strictObject({
    id: z.string(),
    about: z.string(),
    /** The shot lengths every model in the test accepts; each line gets what it needs within. */
    seconds: z.strictObject({ min: z.number().int().min(3), max: z.number().int().max(15) }),
    characters: z
      .array(
        z.strictObject({
          id,
          name: arabic,
          role: arabic,
          /** The first frame, for the image model. */
          image: english,
          look: english,
          voice: english,
        }),
      )
      .min(1),
    lines: z
      .array(
        z.strictObject({
          n: z.number().int().positive(),
          speaker: id,
          line: arabic
            .refine((s) => !LATIN.test(s), 'Arabic letters only')
            .refine((s) => !/["“”«»]/u.test(s), 'no quotation marks: the prompt adds them'),
          delivery: english,
          tests: arabic,
        }),
      )
      .min(1),
    models: z
      .array(z.strictObject({ modelId: z.string(), resolution: z.enum(['480p', '720p', '1080p']) }))
      .min(1),
    experiments: z
      .array(
        z.strictObject({
          id: z.string().regex(/^[0-9.]+-[a-z0-9]+$/),
          lines: z.array(z.number().int()),
          /** A fixed length, for a part already run that way (0.7-a, 4 seconds). */
          seconds: z.number().int().min(3).max(15).optional(),
          models: z.array(z.string()),
        }),
      )
      .min(1),
  })
  .superRefine((test, ctx) => {
    const characters = new Set(test.characters.map((c) => c.id));
    const lines = new Set(test.lines.map((l) => l.n));
    const models = new Set(test.models.map((m) => m.modelId));
    for (const line of test.lines) {
      if (!characters.has(line.speaker)) {
        ctx.addIssue({ code: 'custom', message: `line ${line.n}: no character "${line.speaker}"` });
      }
    }
    for (const experiment of test.experiments) {
      for (const n of experiment.lines) {
        if (!lines.has(n))
          ctx.addIssue({ code: 'custom', message: `${experiment.id}: no line ${n}` });
      }
      for (const m of experiment.models) {
        if (!models.has(m))
          ctx.addIssue({ code: 'custom', message: `${experiment.id}: no model ${m}` });
      }
    }
  });

export type DialectTest = z.infer<typeof DialectTestSchema>;
export type DialectTestCharacter = DialectTest['characters'][number];
export type DialectTestLine = DialectTest['lines'][number];

export const DIALECT_TEST: DialectTest = DialectTestSchema.parse(data);
/** The experiment that draws the characters; every other one needs its images first. */
export const CHARACTERS_EXPERIMENT = '0.7-characters';

/** The same request always gets the same key, so starting an experiment twice sends nothing twice. */
export const characterKey = (characterId: string) => `0.7:character:${characterId}`;
/**
 * The key of one shot. The length is part of it, so a longer retake of a line is a new request
 * (the 4-second takes of part A keep their old keys).
 */
export const shotKey = (n: number, modelId: string, seconds?: number) =>
  `0.7:line-${n}:${modelId}${seconds === undefined ? '' : `:${seconds}s`}`;

/** Whole seconds to say the line in full (the tahshish speech rule), within what the models take. */
export function shotSeconds(test: DialectTest, line: string): number {
  const needs = Math.ceil(speechSeconds(TEMPLATES.tahshish, line));
  return Math.min(test.seconds.max, Math.max(test.seconds.min, needs));
}

export function characterInput(character: DialectTestCharacter): ImageInput {
  return { prompt: character.image, resolution: '720p', aspectRatio: '9:16' };
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** The video prompt: who speaks, how, and the line in double quotes so the model says it. */
export function shotPrompt(
  test: DialectTest,
  line: DialectTestLine,
  dialect: DialectProfile,
): string {
  const speaker = test.characters.find((c) => c.id === line.speaker);
  if (!speaker) throw new Error(`No character "${line.speaker}"`);
  return [
    `${capital(speaker.look)} sits facing the camera in a Baghdad home and talks to someone just off camera.`,
    'Camera: static, medium close-up.',
    `Speaker: ${speaker.look}, with ${speaker.voice}.`,
    `In ${dialect.videoCue}, ${line.delivery}, the speaker says: "${line.line}"`,
    'Only this person speaks. No music, no subtitles.',
  ].join(' ');
}

export interface PlannedRequest {
  key: string;
  modelId: string;
  /** Line number, for a video shot. */
  line?: number;
  /** Character id, for a first frame. */
  character?: string;
  input: ImageInput | ImageToVideoInput;
}

/**
 * What an experiment sends. Video shots need each speaker's first frame (an image URL), from the
 * characters experiment.
 */
export function experimentRequests(
  test: DialectTest,
  experimentId: string,
  dialect: DialectProfile,
  imageUrls: Partial<Record<string, string>> = {},
): PlannedRequest[] {
  const experiment = test.experiments.find((e) => e.id === experimentId);
  if (!experiment) throw new RangeError(`No experiment "${experimentId}"`);
  if (experimentId === CHARACTERS_EXPERIMENT) {
    return test.characters.map((character) => ({
      key: characterKey(character.id),
      modelId: 'hf-soul-2',
      character: character.id,
      input: characterInput(character),
    }));
  }
  const requests: PlannedRequest[] = [];
  for (const modelId of experiment.models) {
    const model = test.models.find((m) => m.modelId === modelId)!;
    for (const n of experiment.lines) {
      const line = test.lines.find((l) => l.n === n)!;
      const seconds = experiment.seconds ?? shotSeconds(test, line.line);
      const imageUrl = imageUrls[line.speaker];
      if (!imageUrl) throw new RangeError(`No first frame yet for character "${line.speaker}"`);
      requests.push({
        key: experiment.seconds ? shotKey(n, modelId) : shotKey(n, modelId, seconds),
        modelId,
        line: n,
        input: {
          prompt: shotPrompt(test, line, dialect),
          imageUrl,
          durationS: seconds,
          resolution: model.resolution,
          withAudio: true,
          aspectRatio: '9:16',
        },
      });
    }
  }
  return requests;
}
