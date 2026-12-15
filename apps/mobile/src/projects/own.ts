import {
  TEMPLATE_OWN_LINES,
  type OwnCharacter,
  type OwnLineInput,
  type OwnProblem,
  type OwnScenarioInput,
  type TemplateId,
  type VoiceId,
} from '@nasaq/api';
import { t } from '@nasaq/i18n';

/** A character the user types in, for a slot no saved character fills. */
export interface FreshCharacter {
  name: string;
  description: string;
  /** Left out: the writer picks a voice that fits. */
  voiceId?: VoiceId;
}

export interface DraftLine {
  /** Stays the same while lines are added and removed, so each field keeps its text. */
  key: number;
  /** 0 is the first character, 1 the second. */
  speaker: 0 | 1;
  text: string;
}

export interface OwnDraft {
  place: string;
  /** One for each slot a template can have; only the free slots are shown. */
  fresh: FreshCharacter[];
  lines: DraftLine[];
}

/** Where each character sent to the server came from, so a problem shows under its field. */
export type CharacterRef = { kind: 'saved'; id: string } | { kind: 'fresh'; slot: number };

const squash = (text: string) => text.replace(/\s+/gu, ' ').trim();

export function emptyDraft(templateId: TemplateId): OwnDraft {
  const { min } = TEMPLATE_OWN_LINES[templateId];
  return {
    place: '',
    fresh: [
      { name: '', description: '' },
      { name: '', description: '' },
    ],
    lines: Array.from({ length: min }, (_, key) => ({
      key,
      speaker: key % 2 === 0 ? 0 : 1,
      text: '',
    })),
  };
}

/** The saved characters picked first, then the typed ones that have a name or a look. */
export function characterRefs(castIds: string[], fresh: FreshCharacter[], castMax: number) {
  const refs: CharacterRef[] = castIds.slice(0, castMax).map((id) => ({ kind: 'saved', id }));
  fresh.slice(0, castMax - refs.length).forEach((c, slot) => {
    if (squash(c.name) || squash(c.description)) refs.push({ kind: 'fresh', slot });
  });
  return refs;
}

/**
 * What to send, and the problems that can be seen without asking the server. The server checks
 * everything again (for free), so these only save a trip.
 */
export function buildOwn(
  draft: OwnDraft,
  castIds: string[],
  templateId: TemplateId,
  castMax: number,
): { input: OwnScenarioInput; refs: CharacterRef[]; problems: OwnProblem[] } {
  const refs = characterRefs(castIds, draft.fresh, castMax);
  const characters: OwnCharacter[] = refs.map((ref) => {
    if (ref.kind === 'saved') return { castId: ref.id };
    const c = draft.fresh[ref.slot]!;
    const description = squash(c.description);
    return {
      name: squash(c.name),
      ...(description ? { description } : {}),
      ...(c.voiceId ? { voiceId: c.voiceId } : {}),
    };
  });
  const lines: OwnLineInput[] = draft.lines.map((l) => ({
    speaker: refs.length > 1 && l.speaker === 1 ? 'b' : 'a',
    line: squash(l.text),
  }));
  const problems: OwnProblem[] = [];
  if (!squash(draft.place)) problems.push({ code: 'PLACE_EMPTY' });
  if (!refs.length) problems.push({ code: 'CHARACTER_COUNT', min: 1, max: castMax });
  lines.forEach((l, index) => {
    if (!l.line) problems.push({ code: 'LINE_EMPTY', index });
  });
  return {
    input: { templateId, place: squash(draft.place), characters, lines },
    refs,
    problems,
  };
}

const CHARACTER_CODES = new Set([
  'NAME_EMPTY',
  'NAME_TOO_LONG',
  'NAME_NOT_ARABIC',
  'DESCRIPTION_TOO_LONG',
]);
const LINE_CODES = new Set([
  'UNKNOWN_SPEAKER',
  'LINE_EMPTY',
  'LINE_TOO_MANY_CHARS',
  'LINE_NOT_ARABIC',
  'LINE_DIGITS',
  'LINE_QUOTES',
  'LINE_TOO_LONG',
]);

/** Which field a problem is shown under. */
export type ProblemPlace =
  | { field: 'place' }
  | { field: 'characters' }
  | { field: 'fresh'; slot: number }
  | { field: 'line'; key: number }
  | { field: 'lines' };

export function problemPlace(
  p: OwnProblem,
  refs: CharacterRef[],
  lines: DraftLine[],
): ProblemPlace {
  if (p.code === 'PLACE_EMPTY' || p.code === 'PLACE_TOO_LONG') return { field: 'place' };
  if (CHARACTER_CODES.has(p.code)) {
    const ref = p.index === undefined ? undefined : refs[p.index];
    return ref?.kind === 'fresh' ? { field: 'fresh', slot: ref.slot } : { field: 'characters' };
  }
  if (LINE_CODES.has(p.code)) {
    const line = p.index === undefined ? undefined : lines[p.index];
    return line ? { field: 'line', key: line.key } : { field: 'lines' };
  }
  if (p.code === 'CHARACTER_COUNT') return { field: 'characters' };
  return { field: 'lines' };
}

const oneDecimal = (n: number) => Math.round(n * 10) / 10;

export function ownProblemMessage(p: OwnProblem): string {
  return t(`project.ownProblems.${p.code}`, {
    min: p.min ?? 0,
    max: (p.code === 'LINE_TOO_LONG' ? p.maxWords : p.max) ?? 0,
    needs: oneDecimal(p.needsSeconds ?? 0),
    seconds: p.seconds ?? 0,
  });
}
