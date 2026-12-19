import { Hono } from 'hono';
import { secureHeaders } from 'hono/secure-headers';
import type { ApiError } from '../shared/health';
import { health } from './routes/health';
import { createAdminRoutes } from './routes/admin';
import { createAuthRoutes } from './routes/auth';
import { createCharacterRoutes } from './routes/characters';
import { createConsentRoutes } from './routes/consents';
import { createCreditRoutes } from './routes/credits';
import { createIapRoutes } from './routes/iap';
import { createGenerationRoutes } from './routes/generations';
import { createPhotoRoutes } from './routes/photos';
import { createPushRoutes } from './routes/push';
import { createProjectRoutes } from './routes/projects';
import { bodyCap, httpsOnly, rateLimit, sameOrigin } from './shield';
import { internal } from './routes/internal';
import { media } from './routes/media';

export type AppBindings = { Bindings: Env };

export const app = new Hono<AppBindings>().basePath('/api');

// Every answer: HTTPS for a year (subdomains too), never inside a frame, and no page content.
app.use(
  '*',
  secureHeaders({
    strictTransportSecurity: 'max-age=31536000; includeSubDomains',
    xFrameOptions: 'DENY',
    contentSecurityPolicy: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] },
  }),
);
// The owner's security review (19 Dec 2026): see shield.ts.
app.use('*', httpsOnly);
app.use('*', sameOrigin);
app.use('*', rateLimit);
app.use('*', bodyCap);

app.route('/health', health);
app.route('/auth', createAuthRoutes());
app.route('/credits', createCreditRoutes());
app.route('/iap', createIapRoutes());
app.route('/consents', createConsentRoutes());
app.route('/characters', createCharacterRoutes());
app.route('/photos', createPhotoRoutes());
app.route('/push', createPushRoutes());
app.route('/projects', createProjectRoutes());
app.route('/generations', createGenerationRoutes());
app.route('/admin', createAdminRoutes());
app.route('/internal', internal);
// Signed links to the test files (staging only).
app.route('/media', media);

app.notFound((c) => c.json<ApiError>({ error: { code: 'NOT_FOUND' } }, 404));

app.onError((err, c) => {
  console.error('Unhandled API error', err);
  return c.json<ApiError>({ error: { code: 'INTERNAL' } }, 500);
});
