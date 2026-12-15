import type { GenerationFailure } from '@nasaq/api';
import type { CheckResult } from './service';

/*
 * The life of one generation, as durable steps (Cloudflare Workflows): each step's result is
 * kept, so when the Worker restarts the run picks up where it stopped and a step that already
 * sent a request to a model is not sent again. Between checks the run sleeps and costs nothing.
 */

/** The part of a Workflow step this run uses (the real one in production, a fake in tests). */
export interface Steps {
  do<T>(name: string, callback: () => Promise<T>): Promise<T>;
  sleep(name: string, duration: `${number} seconds`): Promise<void>;
}

/** The runner's steps (GenerationRunner). */
export interface Runner {
  startImage(id: string): Promise<void>;
  startVideo(id: string): Promise<void>;
  check(id: string, part: 'image' | 'video'): Promise<CheckResult>;
  timeOut(id: string, part: 'image' | 'video'): Promise<void>;
  /** How many parts the video is made of. */
  partCount(id: string): Promise<number>;
  /** Copies one part's video into our storage. */
  savePart(id: string, n: number): Promise<void>;
  /** Joins the parts into one file and charges the credits. */
  save(id: string): Promise<void>;
  fail(id: string, failure: GenerationFailure): Promise<void>;
  /** Tells the user's phones how it ended. Best effort: it never fails the generation. */
  notify(id: string): Promise<void>;
}

export interface RunOptions {
  /** Seconds between two checks of a model. */
  pollSeconds: number;
  /** Checks before giving up on the first frame (about 10 minutes at 20 seconds). */
  imageChecks: number;
  /** Checks before giving up on the video (about 30 minutes at 20 seconds). */
  videoChecks: number;
}

export const RUN: RunOptions = { pollSeconds: 20, imageChecks: 30, videoChecks: 90 };

/**
 * Runs one generation to its end. Whatever happens, a failed one has its credits back, and the
 * user's phones hear how it ended.
 */
export async function runGeneration(
  id: string,
  runner: Runner,
  step: Steps,
  options: RunOptions = RUN,
): Promise<'done' | 'failed'> {
  const result = await make(id, runner, step, options);
  try {
    await step.do('notify', () => runner.notify(id));
  } catch (err) {
    console.error(`Generation ${id}: the notification was not sent`, err);
  }
  return result;
}

async function make(
  id: string,
  runner: Runner,
  step: Steps,
  options: RunOptions,
): Promise<'done' | 'failed'> {
  const waitFor = async (part: 'image' | 'video', checks: number): Promise<boolean> => {
    for (let n = 0; n < checks; n++) {
      if (n > 0) await step.sleep(`wait ${part} ${n}`, `${options.pollSeconds} seconds`);
      const result = await step.do(`check ${part} ${n}`, () => runner.check(id, part));
      if (result === 'done') return true;
      if (result !== 'pending') {
        await step.do(`fail ${part}`, () => runner.fail(id, result));
        return false;
      }
    }
    await step.do(`time out ${part}`, () => runner.timeOut(id, part));
    return false;
  };

  try {
    await step.do('start image', () => runner.startImage(id));
    if (!(await waitFor('image', options.imageChecks))) return 'failed';
    await step.do('start video', () => runner.startVideo(id));
    if (!(await waitFor('video', options.videoChecks))) return 'failed';
    // Each part is copied in its own step, so a retry never copies again what is already kept.
    const parts = await step.do('parts', () => runner.partCount(id));
    for (let n = 1; n <= parts; n++) {
      await step.do(`save part ${n}`, () => runner.savePart(id, n));
    }
    await step.do('save', () => runner.save(id));
    return 'done';
  } catch (err) {
    // A step that kept failing after its retries (a model refused to start, the budget is used
    // up, storage broke): the user gets every credit back.
    console.error(`Generation ${id} broke`, err);
    await step.do('give back', () => runner.fail(id, 'internal'));
    return 'failed';
  }
}
