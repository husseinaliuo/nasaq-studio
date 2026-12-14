/*
 * Task 0.9: the first whole videos, from the shots of test 0.7 (lines 1 to 5, one model each).
 * Runs in GitHub Actions. Prints numbers only: the run pages are public, so no link to a file
 * is ever printed. The links go to the staging database (review_links) for the owner.
 */
import { execFileSync } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import test from '../../scenario/data/dialect-test.json' with { type: 'json' };
import { assembleArgs, buildAss, cuesFor, type Clip } from '../src/index.ts';

const env = (name: string) => {
  const value = process.env[name];
  if (!value) throw new Error(`Missing ${name}`);
  return value;
};
const ACCOUNT = env('CLOUDFLARE_ACCOUNT_ID');
const TOKEN = env('CLOUDFLARE_API_TOKEN');
const SIGNING = env('STAGING_RUN_TOKEN');
const ORIGIN = env('STAGING_URL');
const DB = 'b5b9adc9-059a-449b-a20e-b2b4dddd040c';

async function d1<T>(sql: string, params: string[] = []): Promise<T[]> {
  const res = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/d1/database/${DB}/query`,
    {
      method: 'POST',
      headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
      body: JSON.stringify({ sql, params }),
    },
  );
  const body = (await res.json()) as { success: boolean; result: Array<{ results: T[] }> };
  if (!body.success) throw new Error(`D1 query failed (HTTP ${res.status})`);
  return body.result[0]!.results;
}

/** The same signed link as the Worker's media route (apps/studio/src/worker/routes/media.ts). */
function link(key: string, hours = 72) {
  const expires = Math.floor(Date.now() / 1000) + hours * 3600;
  const s = createHmac('sha256', SIGNING).update(`${key}\n${expires}`).digest('base64url');
  return {
    url: `${ORIGIN}/api/media/${key.split('/').map(encodeURIComponent).join('/')}?e=${expires}&s=${s}`,
    expires,
  };
}

const MODELS = [
  { name: 'kling', modelId: 'hf-kling-3.0-std-i2v', parts: ['0.7-a2', '0.7-c1', '0.7-c2'] },
  { name: 'wan', modelId: 'hf-wan-3.0-i2v', parts: ['0.7-a2', '0.7-d'] },
];

const work = '/tmp/first-videos';
const fonts = join(work, 'fonts');
mkdirSync(fonts, { recursive: true });
const require = createRequire(import.meta.url);
copyFileSync(
  require.resolve('@expo-google-fonts/ibm-plex-sans-arabic/700Bold/IBMPlexSansArabic_700Bold.ttf'),
  join(fonts, 'IBMPlexSansArabic-Bold.ttf'),
);

for (const model of MODELS) {
  const rows = await d1<{ key: string; secs: number; url: string }>(
    `SELECT j.idempotency_key AS key, json_extract(j.data, '$.input.durationS') AS secs, r.url AS url
     FROM gateway_jobs j JOIN review_links r ON r.job_id = j.id
     WHERE j.status = 'completed' AND j.model_id = ?1 AND j.experiment IN (${model.parts.map((_, i) => `?${i + 2}`).join(', ')})`,
    [model.modelId, ...model.parts],
  );
  const clips: Clip[] = [];
  let downloaded = 0;
  const t0 = Date.now();
  for (const line of test.lines) {
    const row = rows.find((r) => r.key.startsWith(`0.7:line-${line.n}:${model.modelId}:`));
    if (!row) throw new Error(`${model.name}: no finished shot for line ${line.n}`);
    const res = await fetch(row.url);
    if (!res.ok) throw new Error(`${model.name}: line ${line.n} download HTTP ${res.status}`);
    const path = join(work, `${model.name}-${line.n}.mp4`);
    const bytes = Buffer.from(await res.arrayBuffer());
    writeFileSync(path, bytes);
    downloaded += bytes.length;
    clips.push({ kind: 'video', path, seconds: row.secs, line: line.line });
  }
  const t1 = Date.now();
  const subtitles = join(work, `${model.name}.ass`);
  writeFileSync(
    subtitles,
    buildAss({ width: 720, height: 1280, font: 'IBM Plex Sans Arabic', cues: cuesFor(clips) }),
  );
  const output = join(work, `${model.name}.mp4`);
  execFileSync('ffmpeg', assembleArgs({ clips, subtitles, fontsDir: fonts, output }));
  const t2 = Date.now();

  const key = `tests/0.9/first-video-${model.name}.mp4`;
  execFileSync(
    'npx',
    [
      '--yes',
      'wrangler@4',
      'r2',
      'object',
      'put',
      `nasaq-media-staging/${key}`,
      '--file',
      output,
      '--content-type',
      'video/mp4',
      '--remote',
    ],
    { stdio: 'pipe' },
  );
  const t3 = Date.now();
  const { url, expires } = link(key);
  const now = new Date().toISOString();
  await d1(
    `INSERT INTO review_links (r2_key, experiment, job_id, url, expires_at, updated_at) VALUES (?1, '0.9', ?2, ?3, ?4, ?5)
     ON CONFLICT (r2_key) DO UPDATE SET url = excluded.url, expires_at = excluded.expires_at, updated_at = excluded.updated_at`,
    [key, `first-video-${model.name}`, url, new Date(expires * 1000).toISOString(), now],
  );
  const seconds = clips.reduce((s, c) => s + c.seconds, 0);
  console.log(
    `${model.name}: ${clips.length} shots, ${seconds} s of video, ${(downloaded / 1e6).toFixed(1)} MB in. ` +
      `download ${((t1 - t0) / 1000).toFixed(1)} s, assembly ${((t2 - t1) / 1000).toFixed(1)} s, upload ${((t3 - t2) / 1000).toFixed(1)} s. Link kept privately.`,
  );
}
