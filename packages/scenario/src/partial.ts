/*
 * Reading a scenario while it is still being written (streaming), so the user sees the title
 * and each line as soon as it is complete. Only complete values are kept: a half-written string
 * or number is left out until it ends.
 */

interface Frame {
  kind: 'object' | 'array';
  /** In an object: the next string is a key. */
  expectKey: boolean;
}

const closersOf = (stack: Frame[]) =>
  stack
    .map((frame) => (frame.kind === 'object' ? '}' : ']'))
    .reverse()
    .join('');

/** Parses the longest complete prefix of a JSON text, closing what is still open. */
export function parsePartialJson(text: string): unknown {
  const stack: Frame[] = [];
  let inString = false;
  let escaped = false;
  let stringIsKey = false;
  let inPrimitive = false;
  let cut = -1;
  let closers = '';
  const complete = (end: number) => {
    cut = end;
    closers = closersOf(stack);
  };

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!;
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') {
        inString = false;
        const top = stack.at(-1);
        if (stringIsKey && top) top.expectKey = false;
        else complete(i + 1);
      }
      continue;
    }
    if (inPrimitive && /[\s,\]}]/.test(ch)) {
      inPrimitive = false;
      complete(i);
    }
    switch (ch) {
      case '"': {
        const top = stack.at(-1);
        inString = true;
        stringIsKey = top?.kind === 'object' && top.expectKey;
        break;
      }
      case '{':
        stack.push({ kind: 'object', expectKey: true });
        break;
      case '[':
        stack.push({ kind: 'array', expectKey: false });
        break;
      case '}':
      case ']':
        stack.pop();
        complete(i + 1);
        break;
      case ',': {
        const top = stack.at(-1);
        if (top?.kind === 'object') top.expectKey = true;
        break;
      }
      default:
        if (/[-0-9a-z.+]/i.test(ch)) inPrimitive = true;
    }
  }
  if (cut < 0) return undefined;
  try {
    return JSON.parse(text.slice(0, cut) + closers) as unknown;
  } catch {
    return undefined;
  }
}

/** What can be shown of a scenario being written. */
export interface ScenarioPreview {
  title?: string;
  /** The talk shots whose line is complete, in order. */
  lines: { n: number; speaker: string; line: string }[];
  /** Characters whose name is complete. */
  characters: { id: string; name: string }[];
}

const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

/** The title, names and lines written so far. Empty while the model is refusing. */
export function previewScenario(partialText: string): ScenarioPreview {
  const out = record(parsePartialJson(partialText));
  const preview: ScenarioPreview = { lines: [], characters: [] };
  if (typeof out.decision === 'string' && out.decision.toLowerCase() !== 'write') return preview;
  if (typeof out.title === 'string' && out.title.trim() && 'logline' in out) {
    preview.title = out.title.trim();
  }
  for (const c of Array.isArray(out.characters) ? out.characters : []) {
    const character = record(c);
    if (
      typeof character.id === 'string' &&
      typeof character.name === 'string' &&
      'look' in character
    ) {
      preview.characters.push({ id: character.id, name: character.name.trim() });
    }
  }
  for (const s of Array.isArray(out.shots) ? out.shots : []) {
    const shot = record(s);
    const kind = typeof shot.kind === 'string' ? shot.kind.toLowerCase() : '';
    // A line is complete once the next field (delivery) has started.
    if (
      kind === 'talk' &&
      typeof shot.n === 'number' &&
      typeof shot.speaker === 'string' &&
      typeof shot.line === 'string' &&
      shot.line.trim() &&
      'delivery' in shot
    ) {
      preview.lines.push({
        n: shot.n,
        speaker: shot.speaker.toLowerCase(),
        line: shot.line.trim(),
      });
    }
  }
  return preview;
}
