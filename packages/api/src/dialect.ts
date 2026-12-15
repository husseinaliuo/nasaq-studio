import fushaFile from './fusha.json';

/*
 * Standard Arabic (fusha) words a user may type into a line they write themselves, and what people
 * in Baghdad say instead. The video model says a line exactly as written, so a fusha word comes out
 * as fusha. The app shows a tip under the line; it never blocks. Words that Baghdadis also use
 * every day (how many, yes, but, I) are left out. A studio test keeps each pair in the dialect profile.
 */
export interface FushaWord {
  instead: string;
  say: string;
}

export const FUSHA_WORDS: readonly FushaWord[] = fushaFile.words;

/* Letters by code point, so no Arabic sits in the source. */
const cp = (...codes: number[]) => String.fromCharCode(...codes);
const range = (from: number, to: number) => `${cp(from)}-${cp(to)}`;
const MARKS = new RegExp(`[${range(0x064b, 0x065f)}${cp(0x0670, 0x0640)}]`, 'gu');
const HAMZA_ALEFS = new RegExp(`[${cp(0x0623, 0x0625, 0x0622)}]`, 'gu');
const ALEF_MAQSURA = new RegExp(cp(0x0649), 'gu');

/** Drops short vowels and tatweel, and writes every hamza alef as a plain alef. */
const plain = (text: string) =>
  text.replace(MARKS, '').replace(HAMZA_ALEFS, cp(0x0627)).replace(ALEF_MAQSURA, cp(0x064a));

const words = (text: string) =>
  plain(text)
    .split(/[^\p{Script=Arabic}]+/u)
    .filter(Boolean);

/** A word may carry waw or fa in front: wal-aan is still al-aan. */
const PREFIXES = [cp(0x0648), cp(0x0641)];
const same = (token: string, word: string) =>
  token === word || (PREFIXES.some((p) => token.startsWith(p)) && token.slice(1) === word);

/** The fusha words in a line, in the order of the list, each once. */
export function fushaIn(line: string): FushaWord[] {
  const tokens = words(line);
  const used = new Set<number>();
  const found: FushaWord[] = [];
  for (const entry of FUSHA_WORDS) {
    const target = words(entry.instead);
    for (let i = 0; i + target.length <= tokens.length; i += 1) {
      const fits = target.every((w, k) =>
        k === 0 ? same(tokens[i]!, w) : tokens[i + k] === w && !used.has(i + k),
      );
      if (fits && !used.has(i)) {
        target.forEach((_, k) => used.add(i + k));
        found.push(entry);
        break;
      }
    }
  }
  return found;
}
