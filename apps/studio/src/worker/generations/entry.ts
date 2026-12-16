import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from 'cloudflare:workers';
import { sql, stagingGateway } from '../budget';
import type { Secrets } from '../security';
import type { AuthSecrets } from '../routes/auth';
import { PushService, type PushSecrets } from '../push/service';
import { GenerationRunner } from './service';
import { runGeneration, type Steps } from './workflow';

export interface GenerationParams {
  id: string;
}

/** Retries of one step: a model or storage that answers badly for a moment. */
const RETRIES = { retries: { limit: 4, delay: '10 seconds', backoff: 'exponential' } } as const;

/** The Cloudflare Workflow that makes one video (bound as GENERATION_WORKFLOW). */
export class GenerationWorkflow extends WorkflowEntrypoint<Env, GenerationParams> {
  override async run(event: Readonly<WorkflowEvent<GenerationParams>>, step: WorkflowStep) {
    const env = this.env as Env & Secrets & AuthSecrets & PushSecrets;
    if (!env.AUTH_SECRET) throw new Error('AUTH_SECRET is not set');
    const db = sql(env);
    const runner = new GenerationRunner({
      db,
      secret: env.AUTH_SECRET,
      gateway: stagingGateway(env),
      store: env.MEDIA,
      push: new PushService({ db, accessToken: env.EXPO_ACCESS_TOKEN }),
      fixedStream: (length) => new FixedLengthStream(length),
    });
    const steps: Steps = {
      do: (name, callback) => step.do(name, RETRIES, callback as never) as never,
      sleep: (name, duration) => step.sleep(name, duration),
    };
    return runGeneration(event.payload.id, runner, steps);
  }
}
