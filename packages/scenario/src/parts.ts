import type { CharacterId, Scenario } from './schema';

/*
 * A long scenario is made part by part: each part is its own video with its own first frame,
 * and the videos are joined into one file afterwards. This turns a scenario into the scenarios
 * of its parts, each one shaped like a short scenario so the scene prompts read it as before.
 */

/** The most people one part's video shows. */
export const PART_PEOPLE_MAX = 5;

/** The scenario of each part, in order. A scenario without parts is its own only part. */
export function scenarioParts(scenario: Scenario): Scenario[] {
  if (!scenario.parts?.length) return [scenario];
  const parts = [...scenario.parts].sort((a, b) => a.n - b.n);
  const result: Scenario[] = [];
  for (const part of parts) {
    const shots = scenario.shots.filter((s) => (s.part ?? 1) === part.n);
    if (shots.length === 0) continue;
    // Who is in the frame: as the part says, or everyone when a video can hold them all, or
    // else whoever is in the part's shots.
    const ids = new Set<CharacterId>(
      part.cast ??
        (scenario.characters.length <= PART_PEOPLE_MAX
          ? scenario.characters.map((c) => c.id)
          : shots.flatMap((s) => (s.kind === 'talk' ? [s.speaker, ...s.cast] : s.cast))),
    );
    const characters = scenario.characters.filter((c) => ids.has(c.id));
    const renumbered = shots.map((shot, i) => {
      const copy = { ...shot, n: i + 1 };
      delete copy.part;
      return copy;
    });
    result.push({
      title: scenario.title,
      logline: scenario.logline,
      setting: part.setting.trim() || scenario.setting,
      characters: characters.length > 0 ? characters : scenario.characters.slice(0, 1),
      shots: renumbered,
      totalSeconds: renumbered.reduce((sum, s) => sum + s.seconds, 0),
    });
  }
  return result.length > 0 ? result : [scenario];
}

/**
 * Parts with the same place and people share one first frame: the people keep their faces and
 * the room stays the same, and one image is paid for instead of several. For each part, the
 * index of the part whose frame it starts from (its own, or an earlier one).
 */
export function frameSources(parts: readonly Scenario[]): number[] {
  const first = new Map<string, number>();
  return parts.map((p, i) => {
    const key = `${p.setting.trim().toLowerCase()}|${p.characters.map((c) => c.id).join(',')}`;
    const found = first.get(key);
    if (found !== undefined) return found;
    first.set(key, i);
    return i;
  });
}
