import label from '../data/label.json';
import type { Cue } from './timeline';

/*
 * Subtitles as an ASS file for libass, which shapes Arabic letters (HarfBuzz) and orders the
 * text right to left (FriBidi). Never drawtext: it does not join Arabic letters.
 */

export interface AssOptions {
  width: number;
  height: number;
  /** The family name inside the font file, e.g. "IBM Plex Sans Arabic". */
  font: string;
  cues: readonly Cue[];
  /** The small "made with AI" mark, on by default (plan, section 10). */
  aiLabel?: boolean;
}

/** h:mm:ss.cc, as ASS writes times. */
export function assTime(seconds: number): string {
  const cs = Math.max(0, Math.round(seconds * 100));
  const h = Math.floor(cs / 360000);
  const m = Math.floor((cs % 360000) / 6000);
  const s = Math.floor((cs % 6000) / 100);
  const c = cs % 100;
  const two = (n: number) => String(n).padStart(2, '0');
  return `${h}:${two(m)}:${two(s)}.${two(c)}`;
}

/** Text as plain ASS text: braces and backslashes would start override codes. */
export function assText(text: string): string {
  return text
    .replace(/[{}\\]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildAss(o: AssOptions): string {
  const size = Math.round(o.height * 0.045);
  const labelSize = Math.round(o.height * 0.018);
  const margin = Math.round(o.height * 0.12);
  const end = o.cues.reduce((max, cue) => Math.max(max, cue.end), 0) + 60;
  const lines = [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${o.width}`,
    `PlayResY: ${o.height}`,
    'WrapStyle: 0',
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Line,${o.font},${size},&H00FFFFFF,&H00FFFFFF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,${Math.max(2, Math.round(size / 12))},0,2,40,40,${margin},178`,
    `Style: Label,${o.font},${labelSize},&H40FFFFFF,&H40FFFFFF,&H80000000,&H00000000,0,0,0,0,100,100,0,0,1,1,0,9,24,24,24,178`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    ...o.cues.map(
      (cue) =>
        `Dialogue: 0,${assTime(cue.start)},${assTime(cue.end)},Line,,0,0,0,,${assText(cue.text)}`,
    ),
  ];
  if (o.aiLabel !== false) {
    lines.push(`Dialogue: 1,${assTime(0)},${assTime(end)},Label,,0,0,0,,${assText(label.aiLabel)}`);
  }
  return `${lines.join('\n')}\n`;
}
