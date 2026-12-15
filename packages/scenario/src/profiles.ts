import { z } from 'zod';
import baghdad from '../data/dialects/ar-IQ-baghdad.json';
import talking from '../data/templates/talking.json';
import free from '../data/templates/free.json';
import tahshish from '../data/templates/tahshish.json';
import testIdeas from '../data/test-ideas.json';
import { CHARACTER_IDS } from './schema';

// Cloudflare Workers forbid code generated from strings, so Zod skips its eval-based fast path.
z.config({ jitless: true });

/*
 * Dialects and templates are data (data/), not code: a new dialect or template is a new JSON
 * file checked by these schemas. Arabic text lives only in those files.
 */

const ARABIC = /\p{Script=Arabic}/u;
const arabicText = z.string().trim().min(1).regex(ARABIC, 'needs Arabic text');
const range = (min: number, max: number) =>
  z
    .strictObject({ min: z.number().int().min(min), max: z.number().int().max(max) })
    .refine((r) => r.min <= r.max, 'min must not be above max');

export const DialectProfileSchema = z.strictObject({
  id: z.string().regex(/^[a-z]{2}-[A-Z]{2}-[a-z]+$/),
  name: arabicText,
  /** How a video prompt names the dialect, in English. */
  videoCue: z.string().min(3),
  /** One English sentence for the video model on how every voice sounds. */
  accentCue: z.string().min(10),
  letters: z
    .array(
      z.strictObject({
        letter: z.string().regex(/^\p{Script=Arabic}$/u),
        sound: z.string().min(1),
        examples: z.array(arabicText).min(1),
      }),
    )
    .min(1),
  /** Standard Arabic words and what people say instead. */
  words: z.array(z.strictObject({ instead: arabicText, say: arabicText })).min(10),
  expressions: z.array(arabicText).min(5),
  nameExamples: z.array(arabicText).min(2),
  humor: z.strictObject({
    style: z.array(z.string().min(1)).min(1),
    topics: z.array(arabicText).min(1),
  }),
  avoid: z.array(z.string().min(1)).min(1),
  examples: z.array(arabicText).min(3),
});
export type DialectProfile = z.infer<typeof DialectProfileSchema>;

export const TemplateSchema = z.strictObject({
  id: z.string().regex(/^[a-z][a-z0-9-]*$/),
  name: arabicText,
  /** What the template makes, in English, for the prompt. */
  description: z.string().min(3),
  aspectRatio: z.enum(['9:16', '1:1', '16:9']),
  // A scenario written freely is made part by part: its length is limited by what it costs.
  totalSeconds: range(1, 600),
  shots: range(1, 200),
  talkSeconds: range(1, 15),
  silentSeconds: range(1, 10),
  // Up to one person per id: the customer decides how many (each one needs a line).
  characters: range(1, CHARACTER_IDS.length),
  /** The fewest talk shots a video needs (none: a scenario may be only pictures). */
  minTalkShots: z.number().int().min(0).max(12),
  /** Whether the last spoken line must be the punchline. Off for a scenario written freely. */
  punchline: z.boolean().default(true),
  /** How the video is built, in English, for the prompt: one sentence or two. */
  shape: z.string().min(10),
  /**
   * How fast a line is said (measured in test 0.7: a 7-word line with two pauses needs about
   * 6 seconds, and 4 seconds cut it off): words per second, a pause for each mark inside the
   * line, and room before and after so the model never cuts the last word.
   */
  speech: z.strictObject({
    wordsPerSecond: z.number().positive().max(5),
    pauseSeconds: z.number().min(0).max(2),
    leadSeconds: z.number().min(0).max(2),
    tailSeconds: z.number().min(0).max(2),
  }),
  visualStyle: z.string().min(3),
  /** Words a scenario written freely may need when the user's text gives none. */
  words: z.strictObject({ narrator: arabicText, untitled: arabicText }).optional(),
  /** Lower case: structured outputs may change the case of enum values. */
  cameraMoves: z
    .array(z.string().regex(/^[a-z][a-z ]*$/))
    .min(1)
    .refine((moves) => new Set(moves).size === moves.length, 'camera moves must be unique'),
});
export type Template = z.infer<typeof TemplateSchema>;

/** The shipped dialects and templates, checked when the module loads. */
export const DIALECTS = { 'ar-IQ-baghdad': DialectProfileSchema.parse(baghdad) } as const;
export const TEMPLATES = {
  tahshish: TemplateSchema.parse(tahshish),
  talking: TemplateSchema.parse(talking),
  free: TemplateSchema.parse(free),
} as const;
export type TemplateId = keyof typeof TEMPLATES;

/** Ten fixed ideas for task 0.6: the same ideas every time, so results can be compared. */
export const TEST_IDEAS: readonly string[] = z.array(arabicText).length(10).parse(testIdeas);
