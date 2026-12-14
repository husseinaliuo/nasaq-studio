import type { Clip } from './timeline';

export interface AssembleOptions {
  clips: readonly Clip[];
  /** The ASS file from buildAss. */
  subtitles: string;
  /** A folder holding the subtitle font (libass looks there first). */
  fontsDir: string;
  output: string;
  width?: number;
  height?: number;
  fps?: number;
}

/** How a still moves, by the scenario's camera words. Zoom stays gentle: 1.0 to about 1.12. */
function motion(camera: string | undefined, frames: number, w: number, h: number, fps: number) {
  const step = (0.12 / Math.max(1, frames)).toFixed(5);
  const size = `s=${w}x${h}:fps=${fps}:d=${frames}`;
  switch (camera) {
    case 'slow pull out':
      return `zoompan=z='if(eq(on,0),1.12,max(zoom-${step},1))':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':${size}`;
    case 'pan left':
      return `zoompan=z=1.12:x='(iw-iw/zoom)*(1-on/${frames})':y='ih/2-(ih/zoom/2)':${size}`;
    case 'pan right':
      return `zoompan=z=1.12:x='(iw-iw/zoom)*on/${frames}':y='ih/2-(ih/zoom/2)':${size}`;
    default:
      return `zoompan=z='min(zoom+${step},1.12)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':${size}`;
  }
}

/**
 * The ffmpeg arguments that join the shots into one vertical video: every shot scaled to the
 * same frame, stills moved by their camera words and given silent audio, then the subtitles
 * burned in by libass. One encode, fast preset: speed is a product priority.
 */
export function assembleArgs(o: AssembleOptions): string[] {
  const w = o.width ?? 720;
  const h = o.height ?? 1280;
  const fps = o.fps ?? 30;
  const args = ['-hide_banner', '-loglevel', 'error', '-y'];
  const filters: string[] = [];
  const pairs: string[] = [];
  let input = 0;
  o.clips.forEach((clip, i) => {
    const frame = `scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2,setsar=1`;
    if (clip.kind === 'video') {
      args.push('-i', clip.path);
      filters.push(
        `[${input}:v]${frame},fps=${fps},format=yuv420p,trim=duration=${clip.seconds},setpts=PTS-STARTPTS[v${i}]`,
      );
      filters.push(
        `[${input}:a]aresample=48000,aformat=channel_layouts=stereo,atrim=duration=${clip.seconds},asetpts=PTS-STARTPTS[a${i}]`,
      );
      input += 1;
    } else {
      const frames = Math.round(clip.seconds * fps);
      args.push('-loop', '1', '-t', String(clip.seconds), '-i', clip.path);
      filters.push(
        `[${input}:v]scale=${w * 2}:${h * 2}:force_original_aspect_ratio=increase,crop=${w * 2}:${h * 2},${motion(clip.camera, frames, w, h, fps)},setsar=1,format=yuv420p,trim=duration=${clip.seconds},setpts=PTS-STARTPTS[v${i}]`,
      );
      input += 1;
      args.push('-f', 'lavfi', '-t', String(clip.seconds), '-i', 'anullsrc=r=48000:cl=stereo');
      filters.push(`[${input}:a]asetpts=PTS-STARTPTS[a${i}]`);
      input += 1;
    }
    pairs.push(`[v${i}][a${i}]`);
  });
  filters.push(`${pairs.join('')}concat=n=${o.clips.length}:v=1:a=1[cv][outa]`);
  filters.push(`[cv]ass=${o.subtitles}:fontsdir=${o.fontsDir}[outv]`);
  args.push(
    '-filter_complex',
    filters.join(';'),
    '-map',
    '[outv]',
    '-map',
    '[outa]',
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '23',
    '-c:a',
    'aac',
    '-b:a',
    '128k',
    '-movflags',
    '+faststart',
    o.output,
  );
  return args;
}
