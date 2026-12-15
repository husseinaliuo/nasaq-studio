import type { Template } from './profiles';
import { maxWords, speechSeconds, type Scenario } from './schema';

/*
 * The user changes the words of the spoken lines before anything is generated. Each new line is
 * checked by the same rules the model's lines follow, with a code per problem the app can show
 * in the user's language. Only the line changes: who speaks, the shot's length and the rest stay.
 */

export const LINE_MAX_CHARS = 200;

export const LINE_PROBLEMS = [
  /** No such shot, or a silent one. */
  'NOT_A_TALK_SHOT',
  'EMPTY',
  'TOO_MANY_CHARS',
  /** Needs Arabic letters and no Latin ones. */
  'NOT_ARABIC',
  /** Numbers are written as words, so the voice says them right. */
  'DIGITS',
  /** The line goes inside quotes in the video prompt. */
  'QUOTES',
  /** Takes longer to say than the shot lasts. */
  'TOO_LONG',
] as const;
export type LineProblemCode = (typeof LINE_PROBLEMS)[number];

export interface LineEdit {
  n: number;
  line: string;
}

export interface LineProblem {
  n: number;
  code: LineProblemCode;
  /** TOO_LONG: about how long the line takes to say, and the shot's seconds. */
  needsSeconds?: number;
  seconds?: number;
  /** TOO_LONG: about how many words fit (with no pause). */
  maxWords?: number;
}

export type LineEditResult =
  | { kind: 'edited'; scenario: Scenario; changed: number[] }
  | { kind: 'invalid'; problems: LineProblem[] };

const ARABIC = /\p{Script=Arabic}/u;
const LATIN = /\p{Script=Latin}/u;
const DIGIT = /\p{Nd}/u;
const QUOTE = /["“”«»„‟]/u;

/** Spaces collapsed, so a pasted line reads like a typed one. */
export const cleanLine = (line: string) => line.replace(/\s+/gu, ' ').trim();

/** Checks one spoken line against a shot's length. Empty when it is fine. */
export function lineProblems(template: Template, n: number, line: string, seconds: number) {
  const problems: LineProblem[] = [];
  const add = (code: LineProblemCode) => problems.push({ n, code });
  if (!line) return [{ n, code: 'EMPTY' as const }];
  if (line.length > LINE_MAX_CHARS) add('TOO_MANY_CHARS');
  if (!ARABIC.test(line) || LATIN.test(line)) add('NOT_ARABIC');
  if (DIGIT.test(line)) add('DIGITS');
  if (QUOTE.test(line)) add('QUOTES');
  const needs = speechSeconds(template, line);
  if (needs > seconds) {
    problems.push({
      n,
      code: 'TOO_LONG',
      needsSeconds: needs,
      seconds,
      maxWords: maxWords(template, seconds),
    });
  }
  return problems;
}

/** Applies new words to talk shots. Nothing changes unless every new line passes. */
export function applyLineEdits(
  scenario: Scenario,
  edits: readonly LineEdit[],
  template: Template,
): LineEditResult {
  const problems: LineProblem[] = [];
  const lines = new Map<number, string>();
  for (const edit of edits) {
    const shot = scenario.shots.find((s) => s.n === edit.n);
    if (!shot || shot.kind !== 'talk' || lines.has(edit.n)) {
      problems.push({ n: edit.n, code: 'NOT_A_TALK_SHOT' });
      continue;
    }
    const line = cleanLine(edit.line);
    problems.push(...lineProblems(template, edit.n, line, shot.seconds));
    lines.set(edit.n, line);
  }
  if (problems.length > 0) return { kind: 'invalid', problems };

  const changed: number[] = [];
  const shots = scenario.shots.map((shot) => {
    const line = lines.get(shot.n);
    if (shot.kind !== 'talk' || line === undefined || line === shot.line) return shot;
    changed.push(shot.n);
    return { ...shot, line };
  });
  return { kind: 'edited', scenario: { ...scenario, shots }, changed };
}
