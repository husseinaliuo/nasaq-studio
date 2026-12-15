import { isVoiceId, type VoiceId } from './voices';
/**
 * Saved characters (/api/characters, task 1.9): a person the user describes once and casts in
 * any video, drawn the same way each time. The English look the writer makes the first time is
 * kept on the server and never shown.
 */

export const CHARACTER_STYLES = ['realistic', 'cartoon', 'anime', '3d'] as const;
export type CharacterStyle = (typeof CHARACTER_STYLES)[number];

export const CHARACTER_NAME_MAX = 30;
export const CHARACTER_DESCRIPTION_MAX = 200;
/** Saved characters per account. */
export const CHARACTERS_MAX = 20;
/** Saved characters in one video (the template has two people at most). */
export const CAST_MAX = 2;

export const CHARACTER_ERROR_CODES = [
  /** A name or description that is empty or too long, or a style we don't know. */
  'INVALID_CHARACTER',
  'TOO_MANY_CHARACTERS',
  'CHARACTER_NOT_FOUND',
  /** More than two characters for a video, one twice, or one that isn't theirs. */
  'INVALID_CAST',
] as const;
export type CharacterErrorCode = (typeof CHARACTER_ERROR_CODES)[number];

export const isCharacterErrorCode = (code: unknown): code is CharacterErrorCode =>
  typeof code === 'string' && (CHARACTER_ERROR_CODES as readonly string[]).includes(code);

export interface CharacterInput {
  name: string;
  description: string;
  style: CharacterStyle;
  /** From the voice library. Left out: the writer picks a voice that fits. */
  voiceId?: VoiceId;
}

export interface CharacterView extends CharacterInput {
  id: string;
  /** Drawn once already: the next videos keep the same look. */
  hasLook: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CharacterListResponse {
  characters: CharacterView[];
}

export interface CharacterResponse {
  character: CharacterView;
}

/** Tidies what the user typed: one space between words, no brackets or quotes. */
export const cleanCharacterText = (text: string) =>
  text.replace(/[<>"]/gu, ' ').replace(/\s+/gu, ' ').trim();

/** The input as the server will keep it, or null when it breaks a rule. */
export function readCharacterInput(raw: unknown): CharacterInput | null {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.name !== 'string' || typeof r.description !== 'string') return null;
  if (!(CHARACTER_STYLES as readonly unknown[]).includes(r.style)) return null;
  const name = cleanCharacterText(r.name);
  const description = cleanCharacterText(r.description);
  if (!name || name.length > CHARACTER_NAME_MAX) return null;
  if (!description || description.length > CHARACTER_DESCRIPTION_MAX) return null;
  if (r.voiceId !== undefined && r.voiceId !== null && !isVoiceId(r.voiceId)) return null;
  return {
    name,
    description,
    style: r.style as CharacterStyle,
    ...(isVoiceId(r.voiceId) ? { voiceId: r.voiceId } : {}),
  };
}
