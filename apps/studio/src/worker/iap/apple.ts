/**
 * Apple App Store Server API v1 transaction verification and Server Notifications v2 parser.
 * Uses pure Web Crypto (ES256) so it runs natively on Cloudflare Workers without Node crypto.
 */

export interface AppleIapConfig {
  issuerId: string;
  keyId: string;
  /** PKCS#8 PEM private key from App Store Connect (In-App Purchase API key, .p8 contents). */
  privateKeyPem: string;
  /** Expected app bundle ID(s), e.g. ['com.nasaq.studio'] (or also '.preview' on staging). */
  bundleIds: readonly string[];
  allowSandbox?: boolean;
}

export interface VerifiedStorePurchase {
  storeTransactionId: string;
  productId: string;
  environment: 'production' | 'sandbox';
  currency?: string;
  priceMinor?: number;
  purchaseToken?: string;
}

export type AppleVerifyOutcome =
  | { ok: true; purchase: VerifiedStorePurchase }
  | {
      ok: false;
      code: 'INVALID_RECEIPT' | 'PURCHASE_NOT_COMPLETED' | 'VERIFICATION_UNAVAILABLE';
      detail?: string;
    };

export interface AppleNotificationEvent {
  notificationType: string;
  subtype?: string;
  environment: 'production' | 'sandbox';
  bundleId?: string;
  transactionId?: string;
  originalTransactionId?: string;
  productId?: string;
}

const APPLE_PROD_API = 'https://api.storekit.itunes.apple.com';
const APPLE_SANDBOX_API = 'https://api.storekit-sandbox.itunes.apple.com';

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(input: string): Uint8Array {
  const padded =
    input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (input.length % 4)) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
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

/** Decodes the JSON payload of a compact JWS (header.payload.signature) without verifying external certs. */
export function decodeJwsPayload<T>(jws: string): T | null {
  const parts = jws.split('.');
  if (parts.length !== 3 || !parts[1]) return null;
  try {
    const json = new TextDecoder().decode(fromBase64Url(parts[1]));
    return JSON.parse(json) as T;
  } catch {
    return null;
  }
}

/** Signs an ES256 bearer JWT for Apple's App Store Server API. */
export async function signAppleApiJwt(
  config: Pick<AppleIapConfig, 'issuerId' | 'keyId' | 'privateKeyPem' | 'bundleIds'>,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): Promise<string> {
  const header = toBase64Url(
    new TextEncoder().encode(JSON.stringify({ alg: 'ES256', kid: config.keyId, typ: 'JWT' })),
  );
  const payload = toBase64Url(
    new TextEncoder().encode(
      JSON.stringify({
        iss: config.issuerId,
        iat: nowSeconds,
        exp: nowSeconds + 300,
        aud: 'appstoreconnect-v1',
        bid: config.bundleIds[0],
      }),
    ),
  );
  const signingInput = `${header}.${payload}`;
  const key = await crypto.subtle.importKey(
    'pkcs8',
    pemToDer(config.privateKeyPem),
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    key,
    new TextEncoder().encode(signingInput),
  );
  return `${signingInput}.${toBase64Url(new Uint8Array(sig))}`;
}

export type AppleLookupOutcome =
  | {
      ok: true;
      transaction: {
        transactionId: string;
        bundleId: string;
        environment: 'production' | 'sandbox';
        /** Set by Apple once the purchase was refunded or revoked. */
        revoked: boolean;
      };
    }
  | { ok: false; code: 'NOT_FOUND' | 'VERIFICATION_UNAVAILABLE'; detail?: string };

/**
 * Asks Apple's App Store Server API (authenticated with our ES256 key) for the current state of a
 * transaction. Used to confirm refund notifications instead of trusting their unverified JWS.
 * Tries production first, then sandbox when allowed and production does not know the transaction.
 */
export async function lookupAppleTransaction(
  transactionId: string,
  config: AppleIapConfig,
  fetchFn: typeof fetch = fetch,
): Promise<AppleLookupOutcome> {
  let jwt: string;
  try {
    jwt = await signAppleApiJwt(config);
  } catch {
    return { ok: false, code: 'VERIFICATION_UNAVAILABLE', detail: 'invalid_apple_key' };
  }

  let env: 'production' | 'sandbox' = 'production';
  let response: { status: number; signedTransactionInfo?: string; errorCode?: number };
  try {
    response = await fetchTransaction(APPLE_PROD_API, transactionId, jwt, fetchFn);
    if (response.status === 404 && config.allowSandbox) {
      env = 'sandbox';
      response = await fetchTransaction(APPLE_SANDBOX_API, transactionId, jwt, fetchFn);
    }
  } catch {
    return { ok: false, code: 'VERIFICATION_UNAVAILABLE', detail: 'network_error' };
  }

  if (response.status === 404 || response.status === 400) {
    return { ok: false, code: 'NOT_FOUND', detail: `apple_status_${response.status}` };
  }
  if (response.status < 200 || response.status >= 300 || !response.signedTransactionInfo) {
    return {
      ok: false,
      code: 'VERIFICATION_UNAVAILABLE',
      detail: `apple_status_${response.status}`,
    };
  }

  const tx = decodeJwsPayload<AppleTransactionPayload>(response.signedTransactionInfo);
  if (!tx || !tx.transactionId || !tx.bundleId) {
    return { ok: false, code: 'VERIFICATION_UNAVAILABLE', detail: 'malformed_jws' };
  }
  if (!config.bundleIds.includes(tx.bundleId)) {
    return { ok: false, code: 'NOT_FOUND', detail: 'bundle_mismatch' };
  }
  if (
    String(tx.transactionId) !== String(transactionId) &&
    String(tx.originalTransactionId ?? '') !== String(transactionId)
  ) {
    return { ok: false, code: 'NOT_FOUND', detail: 'tx_mismatch' };
  }
  return {
    ok: true,
    transaction: {
      transactionId: String(tx.transactionId),
      bundleId: tx.bundleId,
      environment: tx.environment?.toLowerCase() === 'sandbox' ? 'sandbox' : env,
      revoked: typeof tx.revocationDate === 'number' && tx.revocationDate > 0,
    },
  };
}

interface AppleTransactionPayload {
  transactionId?: string;
  originalTransactionId?: string;
  bundleId?: string;
  productId?: string;
  environment?: string;
  revocationDate?: number;
  currency?: string;
  price?: number;
}

async function fetchTransaction(
  baseUrl: string,
  transactionId: string,
  jwt: string,
  fetchFn: typeof fetch,
): Promise<{ status: number; signedTransactionInfo?: string; errorCode?: number }> {
  const res = await fetchFn(
    `${baseUrl}/inApps/v1/transactions/${encodeURIComponent(transactionId)}`,
    {
      method: 'GET',
      headers: { Authorization: `Bearer ${jwt}`, Accept: 'application/json' },
    },
  );
  let body: { signedTransactionInfo?: string; errorCode?: number };
  try {
    body = (await res.json()) as { signedTransactionInfo?: string; errorCode?: number };
  } catch {
    body = {};
  }
  return { status: res.status, ...body };
}

/**
 * Verifies a transaction directly against Apple's App Store Server API (production first,
 * then sandbox when allowSandbox is true and production returns 404).
 */
export async function verifyAppleTransaction(
  input: { transactionId: string; productId: string },
  config: AppleIapConfig,
  fetchFn: typeof fetch = fetch,
): Promise<AppleVerifyOutcome> {
  let jwt: string;
  try {
    jwt = await signAppleApiJwt(config);
  } catch {
    return { ok: false, code: 'VERIFICATION_UNAVAILABLE', detail: 'invalid_apple_key' };
  }

  let env: 'production' | 'sandbox' = 'production';
  let response: { status: number; signedTransactionInfo?: string; errorCode?: number };
  try {
    response = await fetchTransaction(APPLE_PROD_API, input.transactionId, jwt, fetchFn);
    if (response.status === 404 && config.allowSandbox) {
      env = 'sandbox';
      response = await fetchTransaction(APPLE_SANDBOX_API, input.transactionId, jwt, fetchFn);
    }
  } catch {
    return { ok: false, code: 'VERIFICATION_UNAVAILABLE', detail: 'network_error' };
  }

  if (response.status === 404 || response.status === 400) {
    return { ok: false, code: 'INVALID_RECEIPT', detail: `apple_status_${response.status}` };
  }
  if (response.status < 200 || response.status >= 300 || !response.signedTransactionInfo) {
    return {
      ok: false,
      code: 'VERIFICATION_UNAVAILABLE',
      detail: `apple_status_${response.status}`,
    };
  }

  const tx = decodeJwsPayload<AppleTransactionPayload>(response.signedTransactionInfo);
  if (!tx || !tx.transactionId || !tx.productId || !tx.bundleId) {
    return { ok: false, code: 'INVALID_RECEIPT', detail: 'malformed_jws' };
  }
  if (!config.bundleIds.includes(tx.bundleId)) {
    return { ok: false, code: 'INVALID_RECEIPT', detail: 'bundle_mismatch' };
  }
  if (
    tx.productId !== input.productId ||
    String(tx.transactionId) !== String(input.transactionId)
  ) {
    return { ok: false, code: 'INVALID_RECEIPT', detail: 'product_or_tx_mismatch' };
  }
  if (tx.revocationDate) {
    return { ok: false, code: 'PURCHASE_NOT_COMPLETED', detail: 'revoked' };
  }

  const resolvedEnv = tx.environment?.toLowerCase() === 'sandbox' ? 'sandbox' : env;
  return {
    ok: true,
    purchase: {
      storeTransactionId: String(tx.transactionId),
      productId: tx.productId,
      environment: resolvedEnv,
      ...(tx.currency ? { currency: tx.currency } : {}),
      ...(typeof tx.price === 'number' ? { priceMinor: tx.price } : {}),
    },
  };
}

interface AppleNotificationPayload {
  notificationType?: string;
  subtype?: string;
  data?: {
    bundleId?: string;
    environment?: string;
    signedTransactionInfo?: string;
  };
}

export type AppleNotificationParse =
  | { ok: true; event: AppleNotificationEvent }
  | { ok: false; reason: 'malformed' | 'bundle_mismatch' };

/** Parses an App Store Server Notifications v2 signedPayload, saying why it was rejected. */
export function parseAppleNotificationDetailed(
  signedPayload: string,
  expectedBundleIds: readonly string[],
): AppleNotificationParse {
  const outer = decodeJwsPayload<AppleNotificationPayload>(signedPayload);
  if (!outer?.notificationType) return { ok: false, reason: 'malformed' };
  const tx = outer.data?.signedTransactionInfo
    ? decodeJwsPayload<AppleTransactionPayload>(outer.data.signedTransactionInfo)
    : null;
  const bundleId = tx?.bundleId ?? outer.data?.bundleId;
  if (expectedBundleIds.length > 0 && (!bundleId || !expectedBundleIds.includes(bundleId))) {
    return { ok: false, reason: 'bundle_mismatch' };
  }
  const environment =
    (tx?.environment ?? outer.data?.environment)?.toLowerCase() === 'sandbox'
      ? 'sandbox'
      : 'production';
  return {
    ok: true,
    event: {
      notificationType: outer.notificationType,
      ...(outer.subtype ? { subtype: outer.subtype } : {}),
      environment,
      ...(bundleId ? { bundleId } : {}),
      ...(tx?.transactionId ? { transactionId: String(tx.transactionId) } : {}),
      ...(tx?.originalTransactionId
        ? { originalTransactionId: String(tx.originalTransactionId) }
        : {}),
      ...(tx?.productId ? { productId: tx.productId } : {}),
    },
  };
}

/** Parses an App Store Server Notifications v2 signedPayload. */
export function parseAppleNotification(
  signedPayload: string,
  expectedBundleIds: readonly string[],
): AppleNotificationEvent | null {
  const parsed = parseAppleNotificationDetailed(signedPayload, expectedBundleIds);
  return parsed.ok ? parsed.event : null;
}
