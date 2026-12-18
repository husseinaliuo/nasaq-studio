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
import { parseAppleNotificationDetailed, type AppleIapConfig } from '../iap/apple';
import { parseGoogleRtdn, type GooglePlayConfig } from '../iap/google';
import { IapError, IapService, type IapDeps } from '../iap/service';
import { safeEqual } from '../security';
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
    rejectTestPurchases: env.APP_ENV === 'production',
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
  lookupApple?: IapDeps['lookupApple'];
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
      lookupApple: options.lookupApple,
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
    if (!apple && !options.lookupApple) {
      return c.json({ error: { code: 'IAP_NOT_CONFIGURED' } }, 503);
    }
    let body: { signedPayload?: unknown };
    try {
      body = (await c.req.json()) as { signedPayload?: unknown };
    } catch {
      return c.json({ error: { code: 'BAD_REQUEST' } }, 400);
    }
    if (typeof body?.signedPayload !== 'string' || !body.signedPayload) {
      return c.json({ error: { code: 'BAD_REQUEST' } }, 400);
    }
    const expectedBundles = apple?.bundleIds ?? [DEFAULT_BUNDLE_ID];
    const parsed = parseAppleNotificationDetailed(body.signedPayload, expectedBundles);
    if (!parsed.ok) {
      return parsed.reason === 'bundle_mismatch'
        ? c.json({ error: { code: 'BUNDLE_MISMATCH' } }, 403)
        : c.json({ error: { code: 'INVALID_NOTIFICATION' } }, 401);
    }
    const event = parsed.event;

    const isRefund = event.notificationType === 'REFUND' || event.notificationType === 'REVOKE';
    const isReversal = event.notificationType === 'REFUND_REVERSED';
    if (!isRefund && !isReversal) return c.json({ ok: true, handled: false });
    if (!event.transactionId) {
      return c.json({ error: { code: 'INVALID_NOTIFICATION' } }, 401);
    }

    // The signedPayload is only decoded, not signature-checked, so confirm with Apple directly
    // through the authenticated App Store Server API before touching anyone's credits.
    const service = makeService(env);
    const confirmed = await service.confirmAppleRevocation(event.transactionId);
    if (!confirmed.ok) {
      return c.json({ error: { code: confirmed.code } }, confirmed.status);
    }
    if (isRefund) {
      if (!confirmed.revoked) {
        return c.json({ error: { code: 'REFUND_NOT_CONFIRMED' } }, 403);
      }
      const outcome = await service.handleRefund('ios', {
        storeTransactionId: event.transactionId,
      });
      return c.json({ ok: true, ...outcome });
    }
    if (confirmed.revoked) {
      return c.json({ error: { code: 'REVERSAL_NOT_CONFIRMED' } }, 403);
    }
    const outcome = await service.handleRefundReversed('ios', {
      storeTransactionId: event.transactionId,
    });
    return c.json({ ok: true, ...outcome });
  });

  iap.post('/webhooks/google', async (c) => {
    const env = c.env as Env & AuthSecrets & IapSecrets;
    const google = googleConfigFromEnv(env);
    if (!google && !options.verifyGoogle) {
      return c.json({ error: { code: 'IAP_NOT_CONFIGURED' } }, 503);
    }
    // Fail closed: without a configured secret nobody can be authenticated.
    const expectedToken = env.GOOGLE_PLAY_WEBHOOK_TOKEN?.trim();
    if (!expectedToken) {
      return c.json({ error: { code: 'WEBHOOK_NOT_CONFIGURED' } }, 503);
    }
    const supplied =
      c.req.query('token') ?? c.req.header('authorization')?.replace(/^Bearer\s+/i, '') ?? '';
    if (!safeEqual(supplied, expectedToken)) {
      return c.json({ error: { code: 'UNAUTHORIZED' } }, 401);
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
