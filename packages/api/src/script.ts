import { OWN_NAME_MAX } from './projects';

/*
 * The scenario as the user types it, in one box (the owner's decision, 15 Dec 2026): a row per
 * line, the speaker's name, a colon, then what they say. A row whose name is the place word sets
 * where it happens. This is read here, in code, for free: the lines reach the video word for word.
 * One person talks to the camera; two or more talk to each other. The customer decides who is in
 * it and how many (the owner's decision, 15 Dec 2026).
 */

/**
 * The most people a video can have: each person needs a line, and a video holds at most five
 * lines. Not a rule on the story, only the length of the video.
 */
export const SCRIPT_PEOPLE_MAX = 5;

export type ScriptProblemCode =
  /** Nothing written yet. */
  | 'SCRIPT_EMPTY'
  /** A row that says something before anyone has a name. */
  | 'NO_SPEAKER'
  /** One name more than the video can hold: the row that brings them in. */
  | 'TOO_MANY_PEOPLE'
  /** A name and a colon with nothing after it. */
  | 'EMPTY_LINE';

export interface ScriptProblem {
  code: ScriptProblemCode;
  /** The row it is about, counted from 1 as the user sees it. */
  row?: number;
  max?: number;
}

export interface ScriptLine {
  /** The row it starts on, counted from 1. */
  row: number;
  /** Index into names: 0 is the first person who speaks. */
  speaker: number;
  line: string;
}

export interface ParsedScript {
  /** Empty when no row names the place: the writer then picks one that fits the lines. */
  place: string;
  /** In the order they first speak. */
  names: string[];
  lines: ScriptLine[];
  problems: ScriptProblem[];
}

// ":" and the full-width colon some keyboards type.
const COLON = /[:：]/u;
// A dash or dot a user may start a row with, as in a list.
const BULLET = /^[-*•·]\s*/u;
const squash = (text: string) => text.replace(/\s+/gu, ' ').trim();
/** A name is short: a few words, not a sentence that happens to hold a colon. */
const looksLikeName = (text: string) =>
  text.length > 0 && text.length <= OWN_NAME_MAX && text.split(' ').length <= 3;

/**
 * Reads the box. A row with no name carries on the line above it, so a long line can wrap.
 * `placeWords` are the words that mark the place row (from the app's language file).
 */
export function parseScript(
  text: string,
  options: { placeWords?: readonly string[]; maxPeople?: number } = {},
): ParsedScript {
  const maxPeople = options.maxPeople ?? SCRIPT_PEOPLE_MAX;
  const placeWords = new Set((options.placeWords ?? []).map(squash));
  const result: ParsedScript = { place: '', names: [], lines: [], problems: [] };
  const rows = text.split(/\r?\n/u);
  let crowded = false;
  rows.forEach((raw, i) => {
    const row = i + 1;
    const body = squash(raw).replace(BULLET, '');
    if (!body) return;
    const colon = body.search(COLON);
    const name = colon > 0 ? squash(body.slice(0, colon)) : '';
    if (!looksLikeName(name)) {
      const last = result.lines.at(-1);
      if (last) last.line = squash(`${last.line} ${body}`);
      else result.problems.push({ code: 'NO_SPEAKER', row });
      return;
    }
    const said = squash(body.slice(colon + 1));
    if (placeWords.has(name)) {
      result.place = said;
      return;
    }
    let speaker = result.names.indexOf(name);
    if (speaker < 0) {
      if (result.names.length >= maxPeople) {
        if (!crowded) result.problems.push({ code: 'TOO_MANY_PEOPLE', row, max: maxPeople });
        crowded = true;
        return;
      }
      result.names.push(name);
      speaker = result.names.length - 1;
    }
    result.lines.push({ row, speaker, line: said });
  });
  // A name with nothing after it, not even on the rows below.
  for (const l of result.lines)
    if (!l.line) result.problems.push({ code: 'EMPTY_LINE', row: l.row });
  result.lines = result.lines.filter((l) => l.line);
  if (!result.lines.length && !result.problems.length)
    result.problems.push({ code: 'SCRIPT_EMPTY' });
  return result;
}
