import { app } from './app';

// Static files (the React app) are served by Cloudflare before this Worker runs.
// Only /api/* reaches here (see run_worker_first in wrangler.jsonc).
export default {
  fetch: app.fetch,
} satisfies ExportedHandler<Env>;
