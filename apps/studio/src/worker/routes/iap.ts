/**
 * /api/iap routes:
 * - GET  /api/iap/catalog         Credit packs and store readiness status.
 * - POST /api/iap/verify          Authenticated receipt/token verification & idempotent credit fulfillment.
 * - POST /api/iap/webhooks/apple  App Store Server Notifications v2 (refunds/revocations).
 * - POST /api/iap/webhooks/google Google Play RTDN via Cloud Pub/Sub push (voided/canceled purchases).
 */
import type { IapVerifyRequest } from '@nasaq/api';
import { Hono } from 'hono';
import { MemoryOtpSender } from '../auth/otp-sender';
import { AuthService } from '../auth/service';
import { sql } from '../budget';
import { CreditService } from '../credits/service';
import { parseAppleNotification, type AppleIapConfig } from '../iap/apple';
import { parseGoogleRtdn, type GooglePlayConfig } from '../iap/google';
import { IapError, IapService, type IapDeps } from '../iap/service';
import { sessionToken, type AuthSecrets } from './auth';

export interface IapSecrets {
  APPLE_IAP_ISSUER_ID?: string;
  APPLE_IAP_KEY_ID?: string;
  APPLE_IAP_PRIVATE_KEY?: string;
  APPLE_IAP_BUNDLE_ID?: string;
  GOOGLE_PLAY_SERVICE_ACCOUNT_EMAIL?: string;
  GOOGLE_PLAY_PRIVATE_KEY?: string;
  GOOGLE_PLAY_PACKAGE_NAME?: string;
  GOOGLE_PLAY_WEBHOOK_TOKEN?: string;
}

const DEFAULT_BUNDLE_ID = 'com.nasaq.studio';

function appleConfigFromEnv(env: Env & IapSecrets): AppleIapConfig | undefined {
  if (!env.APPLE_IAP_ISSUER_ID || !env.APPLE_IAP_KEY_ID || !env.APPLE_IAP_PRIVATE_KEY) {
    return undefined;
  }
  const primary = env.APPLE_IAP_BUNDLE_ID || DEFAULT_BUNDLE_ID;
  const allowSandbox = env.APP_ENV !== 'production';
  const bundleIds = allowSandbox
    ? [primary, `${primary}.preview`, `${primary}.development`]
    : [primary];
  return {
    issuerId: env.APPLE_IAP_ISSUER_ID,
    keyId: env.APPLE_IAP_KEY_ID,
    privateKeyPem: env.APPLE_IAP_PRIVATE_KEY,
    bundleIds,
    allowSandbox,
  };
}

function googleConfigFromEnv(env: Env & IapSecrets): GooglePlayConfig | undefined {
  if (!env.GOOGLE_PLAY_SERVICE_ACCOUNT_EMAIL || !env.GOOGLE_PLAY_PRIVATE_KEY) {
    return undefined;
  }
  const primary = env.GOOGLE_PLAY_PACKAGE_NAME || DEFAULT_BUNDLE_ID;
  const packageNames =
    env.APP_ENV !== 'production'
      ? [primary, `${primary}.preview`, `${primary}.development`]
      : [primary];
  return {
    serviceAccountEmail: env.GOOGLE_PLAY_SERVICE_ACCOUNT_EMAIL,
    privateKeyPem: env.GOOGLE_PLAY_PRIVATE_KEY,
    packageNames,
  };
}

function parseVerifyBody(raw: unknown): IapVerifyRequest | null {
  if (!raw || typeof raw !== 'object') return null;
  const b = raw as Record<string, unknown>;
  if (typeof b.productId !== 'string' || !b.productId.trim()) return null;
  if (b.platform === 'ios') {
    if (typeof b.transactionId !== 'string' || !b.transactionId.trim()) return null;
    return {
      platform: 'ios',
      productId: b.productId.trim(),
      transactionId: b.transactionId.trim(),
      ...(typeof b.signedTransactionInfo === 'string'
        ? { signedTransactionInfo: b.signedTransactionInfo }
        : {}),
    };
  }
  if (b.platform === 'android') {
    if (typeof b.purchaseToken !== 'string' || !b.purchaseToken.trim()) return null;
    return {
      platform: 'android',
      productId: b.productId.trim(),
      purchaseToken: b.purchaseToken.trim(),
      ...(typeof b.orderId === 'string' && b.orderId.trim() ? { orderId: b.orderId.trim() } : {}),
    };
  }
  return null;
}

export interface IapRouteOptions {
  verifyApple?: IapDeps['verifyApple'];
  verifyGoogle?: IapDeps['verifyGoogle'];
}

export function createIapRoutes(options: IapRouteOptions = {}) {
  const iap = new Hono<{ Bindings: Env }>();

  const makeService = (env: Env & AuthSecrets & IapSecrets) => {
    const db = sql(env);
    const credits = new CreditService({ db, secret: env.AUTH_SECRET ?? '' });
    return new IapService({
      db,
      credits,
      apple: appleConfigFromEnv(env),
      google: googleConfigFromEnv(env),
      verifyApple: options.verifyApple,
      verifyGoogle: options.verifyGoogle,
    });
  };

  iap.get('/catalog', (c) => {
    const env = c.env as Env & AuthSecrets & IapSecrets;
    c.header('Cache-Control', 'no-store');
    const service = makeService(env);
    return c.json(service.catalog());
  });

  iap.post('/verify', async (c) => {
    const env = c.env as Env & AuthSecrets & IapSecrets;
    c.header('Cache-Control', 'no-store');
    if (!env.AUTH_SECRET) return c.json({ error: { code: 'NOT_CONFIGURED' } }, 503);
    const db = sql(env);
    const auth = new AuthService({ db, sender: new MemoryOtpSender(), secret: env.AUTH_SECRET });
    const user = await auth.userOf(sessionToken(c));
    if (!user) return c.json({ error: { code: 'SIGNED_OUT' } }, 401);

    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: { code: 'BAD_REQUEST' } }, 400);
    }
    const parsed = parseVerifyBody(body);
    if (!parsed) return c.json({ error: { code: 'BAD_REQUEST' } }, 400);

    const service = makeService(env);
    try {
      const result = await service.verifyAndFulfill(user.id, parsed);
      return c.json(result);
    } catch (err) {
      if (err instanceof IapError) {
        return c.json({ error: { code: err.code } }, err.status);
      }
      throw err;
    }
  });

  iap.post('/webhooks/apple', async (c) => {
    const env = c.env as Env & AuthSecrets & IapSecrets;
    const apple = appleConfigFromEnv(env);
    if (!apple && !options.verifyApple) {
      return c.json({ error: { code: 'IAP_NOT_CONFIGURED' } }, 503);
    }
    let body: { signedPayload?: unknown };
    try {
      body = (await c.req.json()) as { signedPayload?: unknown };
    } catch {
      return c.json({ error: { code: 'BAD_REQUEST' } }, 400);
    }
    if (typeof body.signedPayload !== 'string') {
      return c.json({ error: { code: 'BAD_REQUEST' } }, 400);
    }
    const expectedBundles = apple?.bundleIds ?? [DEFAULT_BUNDLE_ID];
    const event = parseAppleNotification(body.signedPayload, expectedBundles);
    if (!event) return c.json({ error: { code: 'INVALID_RECEIPT' } }, 400);

    if (
      (event.notificationType === 'REFUND' || event.notificationType === 'REVOKE') &&
      event.transactionId
    ) {
      const service = makeService(env);
      const outcome = await service.handleRefund('ios', {
        storeTransactionId: event.transactionId,
      });
      return c.json({ ok: true, ...outcome });
    }
    return c.json({ ok: true, handled: false });
  });

  iap.post('/webhooks/google', async (c) => {
    const env = c.env as Env & AuthSecrets & IapSecrets;
    const google = googleConfigFromEnv(env);
    if (!google && !options.verifyGoogle) {
      return c.json({ error: { code: 'IAP_NOT_CONFIGURED' } }, 503);
    }
    if (env.GOOGLE_PLAY_WEBHOOK_TOKEN) {
      const supplied =
        c.req.query('token') ?? c.req.header('authorization')?.replace(/^Bearer\s+/i, '');
      if (supplied !== env.GOOGLE_PLAY_WEBHOOK_TOKEN) {
        return c.json({ error: { code: 'UNAUTHORIZED' } }, 401);
      }
    }
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: { code: 'BAD_REQUEST' } }, 400);
    }
    const expectedPackages = google?.packageNames ?? [DEFAULT_BUNDLE_ID];
    const event = parseGoogleRtdn(body, expectedPackages);
    if (!event) return c.json({ error: { code: 'BAD_REQUEST' } }, 400);

    // Voided purchase OR one-time product canceled (notificationType === 2).
    if (
      event.kind === 'voided_purchase' ||
      (event.kind === 'one_time_product' && event.notificationType === 2)
    ) {
      const service = makeService(env);
      const outcome = await service.handleRefund('android', {
        storeTransactionId: event.orderId,
        purchaseToken: event.purchaseToken,
      });
      return c.json({ ok: true, ...outcome });
    }
    return c.json({ ok: true, handled: false });
  });

  return iap;
}
