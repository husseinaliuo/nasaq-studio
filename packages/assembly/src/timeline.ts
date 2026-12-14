/** One shot of an assembled video, in order. */
export type Clip =
  | { kind: 'video'; path: string; seconds: number; line?: string }
  | { kind: 'still'; path: string; seconds: number; camera?: string };

/** A subtitle on screen from start to end (seconds from the start of the video). */
export interface Cue {
  start: number;
  end: number;
  text: string;
}

/**
 * The subtitles of a video: each spoken line shows during its shot, from just after the speech
 * starts to just before the shot ends. Word-level timing (Whisper) can replace this later.
 */
export function cuesFor(clips: readonly Clip[], leadSeconds = 0.3): Cue[] {
  const cues: Cue[] = [];
  let t = 0;
  for (const clip of clips) {
    if (clip.kind === 'video' && clip.line) {
      const start = t + Math.min(leadSeconds, clip.seconds / 4);
      const end = t + clip.seconds - 0.1;
      cues.push({ start: round(start), end: round(end), text: clip.line });
    }
    t += clip.seconds;
  }
  return cues;
}

export const totalSeconds = (clips: readonly Clip[]) =>
  round(clips.reduce((sum, clip) => sum + clip.seconds, 0));

const round = (s: number) => Math.round(s * 100) / 100;
