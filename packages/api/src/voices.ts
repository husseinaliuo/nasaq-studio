/*
 * The voice library (task 1.13): a short list of Iraqi voices a user picks for a character. The
 * video model speaks every line itself, so a voice is an English description it follows, always
 * Baghdadi. Its Arabic name is in packages/i18n under voices.<id>. With no voice picked, the writer
 * chooses one that fits the person.
 */
export const VOICES = [
  { id: 'young-man', cue: "a young Baghdadi man's lively, quick voice" },
  { id: 'man-warm', cue: "a Baghdadi man's warm, steady voice" },
  { id: 'man-deep', cue: "a Baghdadi man's deep, hoarse voice" },
  { id: 'old-man', cue: "an old Baghdadi man's slow, raspy voice" },
  { id: 'young-woman', cue: "a young Baghdadi woman's bright, quick voice" },
  { id: 'woman-warm', cue: "a Baghdadi woman's warm, calm voice" },
  { id: 'woman-sharp', cue: "a Baghdadi woman's sharp, loud voice" },
  { id: 'old-woman', cue: "an old Baghdadi woman's croaky, motherly voice" },
] as const;

export type VoiceId = (typeof VOICES)[number]['id'];
export const VOICE_IDS: readonly VoiceId[] = VOICES.map((v) => v.id);

export const isVoiceId = (value: unknown): value is VoiceId =>
  typeof value === 'string' && (VOICE_IDS as readonly string[]).includes(value);

/** The English the video model gets for a voice. */
export const voiceCue = (id: VoiceId): string => VOICES.find((v) => v.id === id)!.cue;
