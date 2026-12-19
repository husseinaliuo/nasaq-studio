import { app } from './app';
import { sql } from './budget';
import { PhotoService } from './photos/service';
import { SecurityLog } from './security-log/service';

// Static files (the React app) are served by Cloudflare before this Worker runs.
// Only /api/* reaches here (see run_worker_first in wrangler.jsonc).
export default {
  fetch: app.fetch,
  // Once a day (triggers in wrangler.jsonc): character photos and security events are kept 30
  // days at most.
  async scheduled(_controller, env, ctx) {
    ctx.waitUntil(
      (async () => {
        const gone = await new PhotoService({ db: sql(env), store: env.MEDIA }).sweep();
        if (gone > 0) console.log(`Deleted ${gone} photos past their 30 days`);
      })(),
    );
    // The security log keeps 30 days (security-log/service.ts).
    ctx.waitUntil(
      (async () => {
        const gone = await new SecurityLog({ db: sql(env) }).sweep();
        if (gone > 0) console.log(`Deleted ${gone} security events past their 30 days`);
      })(),
    );
  },
} satisfies ExportedHandler<Env>;

// The run that makes one video (bound as GENERATION_WORKFLOW in wrangler.jsonc).
export { GenerationWorkflow } from './generations/entry';
