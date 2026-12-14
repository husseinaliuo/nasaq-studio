import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, copyFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import {
  assText,
  assTime,
  assembleArgs,
  buildAss,
  cuesFor,
  totalSeconds,
  type Clip,
} from './index';

const hasFfmpeg = (() => {
  try {
    execFileSync('ffmpeg', ['-hide_banner', '-filters'], { stdio: 'pipe' })
      .toString()
      .includes(' ass ');
    return true;
  } catch {
    return false;
  }
})();

describe('subtitles', () => {
  it('writes ASS times and keeps override codes out of the text', () => {
    expect(assTime(0)).toBe('0:00:00.00');
    expect(assTime(61.237)).toBe('0:01:01.24');
    expect(assText('شنو {\\b1}هذا؟\n')).toBe('شنو b1هذا؟');
  });

  it('shows each line during its shot, and nothing during a still', () => {
    const clips: Clip[] = [
      { kind: 'video', path: 'a.mp4', seconds: 7, line: 'شنو هذا؟' },
      { kind: 'still', path: 'b.png', seconds: 2, camera: 'slow push in' },
      { kind: 'video', path: 'c.mp4', seconds: 6, line: 'إنت صاحي؟' },
    ];
    expect(totalSeconds(clips)).toBe(15);
    expect(cuesFor(clips)).toEqual([
      { start: 0.3, end: 6.9, text: 'شنو هذا؟' },
      { start: 9.3, end: 14.9, text: 'إنت صاحي؟' },
    ]);
  });

  it('marks every video as made with AI, at the top, in small type', () => {
    const ass = buildAss({ width: 720, height: 1280, font: 'IBM Plex Sans Arabic', cues: [] });
    expect(ass).toContain('Style: Label,IBM Plex Sans Arabic,23,');
    expect(ass).toMatch(/Dialogue: 1,0:00:00\.00,0:01:00\.00,Label,,0,0,0,,صُنع بالذكاء الاصطناعي/);
  });
});

describe.skipIf(!hasFfmpeg)('assembly with ffmpeg', () => {
  it('joins talk shots and a moving still into one vertical video with Arabic subtitles', () => {
    const dir = mkdtempSync(join(tmpdir(), 'nasaq-assembly-'));
    const ff = (...a: string[]) =>
      execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...a]);
    // Two landscape talk shots with sound (they must come out vertical) and one still.
    ff(
      '-f',
      'lavfi',
      '-i',
      'testsrc2=s=1280x720:d=3',
      '-f',
      'lavfi',
      '-i',
      'sine=f=440:d=3',
      '-shortest',
      '-c:v',
      'libx264',
      '-c:a',
      'aac',
      join(dir, 'a.mp4'),
    );
    ff(
      '-f',
      'lavfi',
      '-i',
      'testsrc=s=720x1280:d=2',
      '-f',
      'lavfi',
      '-i',
      'sine=f=660:d=2',
      '-shortest',
      '-c:v',
      'libx264',
      '-c:a',
      'aac',
      join(dir, 'c.mp4'),
    );
    ff(
      '-f',
      'lavfi',
      '-i',
      'color=c=0x2a6f97:s=720x1280:d=1',
      '-frames:v',
      '1',
      join(dir, 'b.png'),
    );

    const fonts = join(dir, 'fonts');
    mkdirSync(fonts);
    const require = createRequire(import.meta.url);
    const bold =
      require.resolve('@expo-google-fonts/ibm-plex-sans-arabic/700Bold/IBMPlexSansArabic_700Bold.ttf');
    copyFileSync(bold, join(fonts, 'IBMPlexSansArabic-Bold.ttf'));

    const clips: Clip[] = [
      {
        kind: 'video',
        path: join(dir, 'a.mp4'),
        seconds: 3,
        line: 'گلتلك جيب صمون، مو تجيب سمچ! 25 ألف iPhone',
      },
      { kind: 'still', path: join(dir, 'b.png'), seconds: 1.5, camera: 'slow push in' },
      { kind: 'video', path: join(dir, 'c.mp4'), seconds: 2, line: 'پاچة الساعة ثلاثة الفجر؟' },
    ];
    const subtitles = join(dir, 'subs.ass');
    writeFileSync(
      subtitles,
      buildAss({ width: 720, height: 1280, font: 'IBM Plex Sans Arabic', cues: cuesFor(clips) }),
    );
    const output = join(dir, 'out.mp4');
    execFileSync('ffmpeg', assembleArgs({ clips, subtitles, fontsDir: fonts, output }));

    const probe = JSON.parse(
      execFileSync('ffprobe', [
        '-v',
        'error',
        '-show_entries',
        'stream=codec_type,width,height:format=duration',
        '-of',
        'json',
        output,
      ]).toString(),
    ) as {
      streams: Array<{ codec_type: string; width?: number; height?: number }>;
      format: { duration: string };
    };
    expect(Number(probe.format.duration)).toBeCloseTo(6.5, 0);
    expect(probe.streams.find((s) => s.codec_type === 'video')).toMatchObject({
      width: 720,
      height: 1280,
    });
    expect(probe.streams.some((s) => s.codec_type === 'audio')).toBe(true);

    // A frame with the first line, for a person (or a golden-frame check) to look at.
    ff('-ss', '1.5', '-i', output, '-frames:v', '1', join(dir, 'frame.png'));
    if (process.env.ASSEMBLY_FRAME_OUT)
      copyFileSync(join(dir, 'frame.png'), process.env.ASSEMBLY_FRAME_OUT);
  });
});
