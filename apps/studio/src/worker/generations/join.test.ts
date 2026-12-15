import { describe, expect, it } from 'vitest';
import { bytesSource, describe as describeMp4, joinBytes, joinPlan } from './join';

/*
 * The fixtures are tiny MP4 files made with ffmpeg the way the models make theirs: H.264 picture
 * and AAC sound, the index at the end (part1, part2) or at the start (part3-faststart). "other"
 * has another frame size; "silent" has no sound.
 */

async function fixture(name: string): Promise<Uint8Array> {
  // Loaded by name, as in @nasaq/gateway/testing: the worker's types have no Node modules.
  const fs = (await import(/* @vite-ignore */ `node:${'fs'}`)) as {
    readFileSync(path: URL): Uint8Array;
  };
  const here = (import.meta as unknown as { url: string }).url;
  return new Uint8Array(fs.readFileSync(new URL(`./fixtures/${name}`, here)));
}

describe('joining the parts of a long video', () => {
  it('puts every frame of every part into one file, in order', async () => {
    const parts = await Promise.all(['part1.mp4', 'part2.mp4', 'part3-faststart.mp4'].map(fixture));
    const one = await describeMp4(bytesSource(parts[0]!));
    const joined = await joinBytes(parts.map(bytesSource));
    expect(joined).not.toBeNull();
    const tracks = await describeMp4(bytesSource(joined!));
    const video = tracks.find((t) => t.handler === 'vide')!;
    const sound = tracks.find((t) => t.handler === 'soun')!;
    const oneVideo = one.find((t) => t.handler === 'vide')!;
    expect(video.samples).toBe(oneVideo.samples * 3);
    expect(video.seconds).toBeCloseTo(oneVideo.seconds * 3, 2);
    // The sound ends within one sound frame of the picture, so the parts never drift apart.
    expect(Math.abs(sound.seconds - video.seconds)).toBeLessThan(0.03);
  });

  it('copies each part’s coded bytes untouched, after a new index', async () => {
    const parts = await Promise.all(['part1.mp4', 'part2.mp4'].map(fixture));
    const plan = await joinPlan(parts.map(bytesSource));
    if (!plan.ok) throw new Error(plan.reason);
    const ranges = plan.pieces.filter((p) => p.kind === 'range');
    expect(ranges.map((p) => p.part)).toEqual([0, 1]);
    const joined = (await joinBytes(parts.map(bytesSource)))!;
    expect(joined.length).toBe(plan.size);
    expect(plan.seconds).toBeGreaterThan(2.9);
    // The index comes first, so a phone can start playing before the whole file arrives.
    const type = (at: number) => String.fromCharCode(...joined.subarray(at + 4, at + 8));
    expect(type(0)).toBe('ftyp');
    const ftypSize = new DataView(joined.buffer).getUint32(0);
    expect(type(ftypSize)).toBe('moov');
  });

  it('keeps one part as it is, with a new index', async () => {
    const joined = await joinBytes([bytesSource(await fixture('part1.mp4'))]);
    const tracks = await describeMp4(bytesSource(joined!));
    expect(tracks.map((t) => t.handler).sort()).toEqual(['soun', 'vide']);
  });

  it('refuses parts that are coded differently, and says why', async () => {
    const size = await joinPlan([
      bytesSource(await fixture('part1.mp4')),
      bytesSource(await fixture('other.mp4')),
    ]);
    expect(size).toMatchObject({ ok: false });
    const sound = await joinPlan([
      bytesSource(await fixture('part1.mp4')),
      bytesSource(await fixture('silent.mp4')),
    ]);
    expect(sound).toMatchObject({ ok: false });
    expect(await joinPlan([bytesSource(new Uint8Array([0, 0, 0, 8, 102, 114, 101, 101]))])).toEqual(
      { ok: false, reason: 'The part has no ftyp or moov box' },
    );
  });
});
