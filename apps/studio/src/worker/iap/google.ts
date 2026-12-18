/**
 * Google Play Developer API (Android Publisher v3) purchase verification, consumption,
 * and Real-Time Developer Notifications (RTDN) Pub/Sub parser.
 * Uses pure Web Crypto (RS256) for Google Service Account OAuth2 JWTs on Cloudflare Workers.
 */
import type { VerifiedStorePurchase } from './apple';

export interface GooglePlayConfig {
  serviceAccountEmail: string;
  /** PKCS#8 PEM private key from a Google Cloud service account with Play Android Publisher access. */
  privateKeyPem: string;
  /** Android package name(s), e.g. ['com.nasaq.studio'] (or '.preview' on staging). */
  packageNames: readonly string[];
  /** Production: refuse license-tester purchases (purchaseType 0), which cost nothing. */
  rejectTestPurchases?: boolean;
}

export type GoogleVerifyOutcome =
  | { ok: true; purchase: VerifiedStorePurchase }
  | {
      ok: false;
      code:
        | 'INVALID_RECEIPT'
        | 'PURCHASE_NOT_COMPLETED'
        | 'TEST_PURCHASE_REJECTED'
        | 'VERIFICATION_UNAVAILABLE';
      detail?: string;
    };

export interface GoogleRtdnEvent {
  packageName: string;
  kind: 'one_time_product' | 'voided_purchase' | 'test' | 'other';
  notificationType?: number;
  productId?: string;
  purchaseToken?: string;
  orderId?: string;
}

const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_PLAY_API = 'https://androidpublisher.googleapis.com/androidpublisher/v3/applications';
const PLAY_SCOPE = 'https://www.googleapis.com/auth/androidpublisher';

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function pemToDer(pem: string): ArrayBuffer {
  const body = pem
    .replace(/-----[^-]+-----/g, '')
    .replace(/\n/g, '')
    .replace(/\s+/g, '');
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

/** Signs an RS256 OAuth2 assertion JWT for Google's token endpoint. */
export async function signGoogleServiceAccountJwt(
  config: Pick<GooglePlayConfig, 'serviceAccountEmail' | 'privateKeyPem'>,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): Promise<string> {
  const header = toBase64Url(
    new TextEncoder().encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' })),
  );
  const payload = toBase64Url(
    new TextEncoder().encode(
      JSON.stringify({
        iss: config.serviceAccountEmail,
        scope: PLAY_SCOPE,
        aud: GOOGLE_TOKEN_URL,
        iat: nowSeconds,
        exp: nowSeconds + 3600,
      }),
    ),
  );
  const signingInput = `${header}.${payload}`;
  const key = await crypto.subtle.importKey(
    'pkcs8',
    pemToDer(config.privateKeyPem),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    key,
    new TextEncoder().encode(signingInput),
  );
  return `${signingInput}.${toBase64Url(new Uint8Array(sig))}`;
}

async function getGoogleAccessToken(
  config: Pick<GooglePlayConfig, 'serviceAccountEmail' | 'privateKeyPem'>,
  fetchFn: typeof fetch,
): Promise<string | null> {
  const assertion = await signGoogleServiceAccountJwt(config);
  const body = new URLSearchParams({
    grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
    assertion,
  });
  const res = await fetchFn(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { access_token?: string };
  return data.access_token ?? null;
}

interface GoogleProductPurchase {
  /** 0 = Purchased, 1 = Canceled, 2 = Pending */
  purchaseState?: number;
  /** 0 = Yet to be consumed, 1 = Consumed */
  consumptionState?: number;
  /** 0 = Test (sandbox), 1 = Promo, 2 = Rewarded; omitted for real paid orders */
  purchaseType?: number;
  orderId?: string;
}

/**
 * Verifies a consumable Android purchase with Google Play Developer API and consumes it
 * so the user can purchase the same credit pack again.
 */
export async function verifyGooglePurchase(
  input: { productId: string; purchaseToken: string; orderId?: string },
  config: GooglePlayConfig,
  fetchFn: typeof fetch = fetch,
): Promise<GoogleVerifyOutcome> {
  let token: string | null;
  try {
    token = await getGoogleAccessToken(config, fetchFn);
  } catch {
    return { ok: false, code: 'VERIFICATION_UNAVAILABLE', detail: 'google_auth_error' };
  }
  if (!token) {
    return { ok: false, code: 'VERIFICATION_UNAVAILABLE', detail: 'google_token_rejected' };
  }

  const packageName = config.packageNames[0];
  if (!packageName) {
    return { ok: false, code: 'VERIFICATION_UNAVAILABLE', detail: 'missing_package_name' };
  }

  const url = `${GOOGLE_PLAY_API}/${encodeURIComponent(packageName)}/purchases/products/${encodeURIComponent(input.productId)}/tokens/${encodeURIComponent(input.purchaseToken)}`;
  let res: Response;
  try {
    res = await fetchFn(url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    });
  } catch {
    return { ok: false, code: 'VERIFICATION_UNAVAILABLE', detail: 'network_error' };
  }

  if (res.status === 404 || res.status === 400 || res.status === 410) {
    return { ok: false, code: 'INVALID_RECEIPT', detail: `google_status_${res.status}` };
  }
  if (!res.ok) {
    return { ok: false, code: 'VERIFICATION_UNAVAILABLE', detail: `google_status_${res.status}` };
  }

  const data = (await res.json()) as GoogleProductPurchase;
  if (config.rejectTestPurchases && data.purchaseType === 0) {
    return { ok: false, code: 'TEST_PURCHASE_REJECTED', detail: 'test_purchase_in_production' };
  }

  if (data.purchaseState !== 0) {
    return {
      ok: false,
      code: 'PURCHASE_NOT_COMPLETED',
      detail: `purchase_state_${String(data.purchaseState)}`,
    };
  }

  // Consume on Google Play if not yet consumed so the user can buy the pack again.
  if (data.consumptionState === 0) {
    try {
      await fetchFn(`${url}:consume`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
    } catch {
      // Non-fatal: the client will also finish/consume the transaction locally.
    }
  }

  // Only Google's own orderId is trusted as the transaction id; the client's orderId is ignored
  // (it could be invented to dodge the idempotency check). Otherwise the purchase token is the key.
  const storeTransactionId = data.orderId || input.purchaseToken;
  return {
    ok: true,
    purchase: {
      storeTransactionId,
      productId: input.productId,
      environment: data.purchaseType === 0 ? 'sandbox' : 'production',
      purchaseToken: input.purchaseToken,
    },
  };
}

interface PubSubPushBody {
  message?: { data?: string };
}

interface DeveloperNotification {
  packageName?: string;
  testNotification?: unknown;
  oneTimeProductNotification?: {
    notificationType?: number;
    purchaseToken?: string;
    sku?: string;
  };
  voidedPurchaseNotification?: {
    purchaseToken?: string;
    orderId?: string;
  };
}

/** Parses a Google Cloud Pub/Sub push payload carrying a Play Real-Time Developer Notification. */
export function parseGoogleRtdn(
  body: unknown,
  expectedPackageNames: readonly string[],
): GoogleRtdnEvent | null {
  const b = body as PubSubPushBody | null;
  const encoded = b?.message?.data;
  if (typeof encoded !== 'string' || encoded.length === 0) return null;
  let parsed: DeveloperNotification;
  try {
    const raw = atob(encoded);
    parsed = JSON.parse(raw) as DeveloperNotification;
  } catch {
    return null;
  }
  if (!parsed.packageName) return null;
  if (expectedPackageNames.length > 0 && !expectedPackageNames.includes(parsed.packageName)) {
    return null;
  }
  if (parsed.voidedPurchaseNotification) {
    return {
      packageName: parsed.packageName,
      kind: 'voided_purchase',
      ...(parsed.voidedPurchaseNotification.purchaseToken
        ? { purchaseToken: parsed.voidedPurchaseNotification.purchaseToken }
        : {}),
      ...(parsed.voidedPurchaseNotification.orderId
        ? { orderId: parsed.voidedPurchaseNotification.orderId }
        : {}),
    };
  }
  if (parsed.oneTimeProductNotification) {
    return {
      packageName: parsed.packageName,
      kind: 'one_time_product',
      ...(typeof parsed.oneTimeProductNotification.notificationType === 'number'
        ? { notificationType: parsed.oneTimeProductNotification.notificationType }
        : {}),
      ...(parsed.oneTimeProductNotification.sku
        ? { productId: parsed.oneTimeProductNotification.sku }
        : {}),
      ...(parsed.oneTimeProductNotification.purchaseToken
        ? { purchaseToken: parsed.oneTimeProductNotification.purchaseToken }
        : {}),
    };
  }
  if (parsed.testNotification) {
    return { packageName: parsed.packageName, kind: 'test' };
  }
  return { packageName: parsed.packageName, kind: 'other' };
}
