import { PRICING, type IapCatalogResponse, type IapVerifyResponse } from '@nasaq/api';
import type { SqlDatabase } from '@nasaq/gateway';
import { appMigrations, sqliteDatabase } from '@nasaq/gateway/testing';
import { Hono } from 'hono';
import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryOtpSender } from './auth/otp-sender';
import { CreditService } from './credits/service';
import { parseAppleNotification, verifyAppleTransaction } from './iap/apple';
import { parseGoogleRtdn, verifyGooglePurchase } from './iap/google';
import { createAuthRoutes } from './routes/auth';
import { createCreditRoutes } from './routes/credits';
import { createIapRoutes, type IapRouteOptions } from './routes/iap';

const SECRET = 'test-auth-secret-0123456789abcdef';
const PHONE_A = '9647701234567';
const PHONE_B = '9647709998887';

let db: SqlDatabase;
let now: number;

beforeEach(async () => {
  db = await sqliteDatabase(await appMigrations());
  now = Date.parse('2026-12-18T08:00:00Z');
});

function makeApp(options?: IapRouteOptions) {
  const sender = new MemoryOtpSender();
  const app = new Hono()
    .route(
      '/api/auth',
      createAuthRoutes(() => sender),
    )
    .route('/api/credits', createCreditRoutes())
    .route('/api/iap', createIapRoutes(options));
  const env = { DB: db, AUTH_SECRET: SECRET, APP_ENV: 'staging' };
  return { app, env, sender };
}

async function signIn(
  app: Hono,
  env: Record<string, unknown>,
  sender: MemoryOtpSender,
  phone: string,
): Promise<string> {
  const headers = { 'Content-Type': 'application/json', 'x-nasaq-client': 'native' };
  await app.fetch(
    new Request('https://x/api/auth/code', {
      method: 'POST',
      headers,
      body: JSON.stringify({ phone }),
    }),
    env,
  );
  const code = sender.sent.get(phone) ?? '';
  const res = await app.fetch(
    new Request('https://x/api/auth/verify', {
      method: 'POST',
      headers,
      body: JSON.stringify({ phone, code }),
    }),
    env,
  );
  const body = (await res.json()) as { token: string };
  return body.token;
}

function makeFakeJws(payload: Record<string, unknown>): string {
  const enc = (obj: unknown) =>
    btoa(JSON.stringify(obj)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  return `${enc({ alg: 'ES256', typ: 'JWT' })}.${enc(payload)}.sig`;
}

async function exportPkcs8Pem(key: CryptoKey): Promise<string> {
  const der = new Uint8Array((await crypto.subtle.exportKey('pkcs8', key)) as ArrayBuffer);
  let bin = '';
  for (const b of der) bin += String.fromCharCode(b);
  const b64 =
    btoa(bin)
      .match(/.{1,64}/g)
      ?.join('\n') ?? '';
  return `-----BEGIN PRIVATE KEY-----\n${b64}\n-----END PRIVATE KEY-----`;
}

describe('IAP routes & idempotent credit fulfillment', () => {
  it('returns the pack catalog and reports unconfigured stores cleanly', async () => {
    const { app, env, sender } = makeApp();
    const catRes = await app.fetch(new Request('https://x/api/iap/catalog'), env);
    expect(catRes.status).toBe(200);
    const catalog = (await catRes.json()) as IapCatalogResponse;
    expect(catalog.packs).toEqual(PRICING.packs);
    expect(catalog.configured).toEqual({ ios: false, android: false });

    const token = await signIn(app, env, sender, PHONE_A);
    const verifyRes = await app.fetch(
      new Request('https://x/api/iap/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          platform: 'ios',
          productId: 'com.nasaq.studio.credits.30',
          transactionId: 'tx-1001',
        }),
      }),
      env,
    );
    expect(verifyRes.status).toBe(503);
    expect(await verifyRes.json()).toEqual({ error: { code: 'IAP_NOT_CONFIGURED' } });
  });

  it('fulfills an Apple purchase idempotently and blocks another user from claiming the same receipt', async () => {
    const { app, env, sender } = makeApp({
      verifyApple: async ({ transactionId, productId }) => ({
        ok: true,
        purchase: {
          storeTransactionId: transactionId,
          productId,
          environment: 'sandbox',
          currency: 'USD',
          priceMinor: 4990,
        },
      }),
    });

    const tokenA = await signIn(app, env, sender, PHONE_A);
    const tokenB = await signIn(app, env, sender, PHONE_B);

    // First verification credits 30 on top of the 16 trial credits.
    const firstRes = await app.fetch(
      new Request('https://x/api/iap/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
        body: JSON.stringify({
          platform: 'ios',
          productId: 'com.nasaq.studio.credits.30',
          transactionId: 'apple-tx-99',
        }),
      }),
      env,
    );
    expect(firstRes.status).toBe(200);
    const first = (await firstRes.json()) as IapVerifyResponse;
    expect(first.packId).toBe('pack_30');
    expect(first.creditsAdded).toBe(30);
    expect(first.balance).toBe(PRICING.trialCredits + 30);
    expect(first.alreadyFulfilled).toBe(false);

    // Retry for the same user succeeds idempotently without double-crediting.
    const retryRes = await app.fetch(
      new Request('https://x/api/iap/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
        body: JSON.stringify({
          platform: 'ios',
          productId: 'com.nasaq.studio.credits.30',
          transactionId: 'apple-tx-99',
        }),
      }),
      env,
    );
    expect(retryRes.status).toBe(200);
    const retry = (await retryRes.json()) as IapVerifyResponse;
    expect(retry.purchaseId).toBe(first.purchaseId);
    expect(retry.creditsAdded).toBe(0);
    expect(retry.balance).toBe(PRICING.trialCredits + 30);
    expect(retry.alreadyFulfilled).toBe(true);

    // Another user cannot claim the same receipt.
    const hijackRes = await app.fetch(
      new Request('https://x/api/iap/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenB}` },
        body: JSON.stringify({
          platform: 'ios',
          productId: 'com.nasaq.studio.credits.30',
          transactionId: 'apple-tx-99',
        }),
      }),
      env,
    );
    expect(hijackRes.status).toBe(409);
    expect(await hijackRes.json()).toEqual({ error: { code: 'PURCHASE_OWNED_BY_OTHER' } });

    // Ledger history shows the purchase line with item: 'pack'.
    const creditsRes = await app.fetch(
      new Request('https://x/api/credits', { headers: { Authorization: `Bearer ${tokenA}` } }),
      env,
    );
    const creditsBody = (await creditsRes.json()) as {
      balance: number;
      history: { reason: string; item: string; delta: number }[];
    };
    expect(creditsBody.balance).toBe(PRICING.trialCredits + 30);
    expect(creditsBody.history[0]).toMatchObject({ reason: 'purchase', item: 'pack', delta: 30 });
  });

  it('rejects unknown products and pending purchases', async () => {
    const { app, env, sender } = makeApp({
      verifyGoogle: async () => ({ ok: false, code: 'PURCHASE_NOT_COMPLETED' }),
    });
    const token = await signIn(app, env, sender, PHONE_A);

    const unknownRes = await app.fetch(
      new Request('https://x/api/iap/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          platform: 'android',
          productId: 'com.nasaq.studio.credits.9999',
          purchaseToken: 'tok-1',
        }),
      }),
      env,
    );
    expect(unknownRes.status).toBe(400);
    expect(await unknownRes.json()).toEqual({ error: { code: 'UNKNOWN_PRODUCT' } });

    const pendingRes = await app.fetch(
      new Request('https://x/api/iap/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          platform: 'android',
          productId: 'com.nasaq.studio.credits.110',
          purchaseToken: 'tok-pending',
        }),
      }),
      env,
    );
    expect(pendingRes.status).toBe(409);
    expect(await pendingRes.json()).toEqual({ error: { code: 'PURCHASE_NOT_COMPLETED' } });
  });

  it('claws back unused credits on Apple REFUND webhook without going below zero', async () => {
    const { app, env, sender } = makeApp({
      verifyApple: async ({ transactionId, productId }) => ({
        ok: true,
        purchase: { storeTransactionId: transactionId, productId, environment: 'production' },
      }),
      // Apple confirms the transaction was refunded.
      lookupApple: async (transactionId) => ({
        ok: true,
        transaction: {
          transactionId,
          bundleId: 'com.nasaq.studio',
          environment: 'production',
          revoked: true,
        },
      }),
    });
    const token = await signIn(app, env, sender, PHONE_A);

    // Buy pack_30 (+30 -> balance 46).
    await app.fetch(
      new Request('https://x/api/iap/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          platform: 'ios',
          productId: 'com.nasaq.studio.credits.30',
          transactionId: 'tx-refund-1',
        }),
      }),
      env,
    );

    // User spends 36 credits (leaving 10).
    const userRow = await db
      .prepare('SELECT id FROM users WHERE phone = ?1')
      .bind(PHONE_A)
      .first<{ id: string }>();
    const cs = new CreditService({ db, secret: SECRET, now: () => now });
    const hold = await cs.hold(userRow!.id, 36, 'gen-spent');
    await cs.settle(hold.id, 36);
    expect(await cs.balance(userRow!.id)).toBe(10);

    // Apple sends REFUND webhook for tx-refund-1: only remaining 10 credits are clawed back.
    const signedTx = makeFakeJws({
      transactionId: 'tx-refund-1',
      bundleId: 'com.nasaq.studio',
      productId: 'com.nasaq.studio.credits.30',
      environment: 'Production',
    });
    const signedPayload = makeFakeJws({
      notificationType: 'REFUND',
      data: {
        bundleId: 'com.nasaq.studio',
        environment: 'Production',
        signedTransactionInfo: signedTx,
      },
    });
    const whRes = await app.fetch(
      new Request('https://x/api/iap/webhooks/apple', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ signedPayload }),
      }),
      env,
    );
    expect(whRes.status).toBe(200);
    expect(await whRes.json()).toEqual({ ok: true, handled: true, deducted: 10 });
    expect(await cs.balance(userRow!.id)).toBe(0);

    // Replaying the webhook is a no-op.
    const whRes2 = await app.fetch(
      new Request('https://x/api/iap/webhooks/apple', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ signedPayload }),
      }),
      env,
    );
    expect(await whRes2.json()).toEqual({ ok: true, handled: false, deducted: 0 });
  });

  it('handles Google Play RTDN voided purchase webhook with token check', async () => {
    const { app, env, sender } = makeApp({
      verifyGoogle: async ({ productId, purchaseToken }) => ({
        ok: true,
        purchase: {
          storeTransactionId: 'GPA.1234-5678-9012',
          productId,
          environment: 'production',
          purchaseToken,
        },
      }),
    });
    const secureEnv = { ...env, GOOGLE_PLAY_WEBHOOK_TOKEN: 'secret-pubsub-tok' };
    const token = await signIn(app, secureEnv, sender, PHONE_A);

    await app.fetch(
      new Request('https://x/api/iap/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          platform: 'android',
          productId: 'com.nasaq.studio.credits.30',
          purchaseToken: 'gplay-tok-42',
        }),
      }),
      secureEnv,
    );

    const rtdnData = btoa(
      JSON.stringify({
        packageName: 'com.nasaq.studio',
        voidedPurchaseNotification: {
          purchaseToken: 'gplay-tok-42',
          orderId: 'GPA.1234-5678-9012',
        },
      }),
    );

    // Wrong token rejected.
    const unauth = await app.fetch(
      new Request('https://x/api/iap/webhooks/google?token=wrong', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: { data: rtdnData } }),
      }),
      secureEnv,
    );
    expect(unauth.status).toBe(401);

    // Valid token claws back 30 credits, leaving the 16 trial credits intact.
    const ok = await app.fetch(
      new Request('https://x/api/iap/webhooks/google?token=secret-pubsub-tok', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: { data: rtdnData } }),
      }),
      secureEnv,
    );
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ ok: true, handled: true, deducted: 30 });
  });
});

describe('Apple & Google store verifiers (Web Crypto)', () => {
  it('signs ES256 JWT and falls back to Apple sandbox on 404 when allowed', async () => {
    const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
      'sign',
      'verify',
    ])) as CryptoKeyPair;
    const pem = await exportPkcs8Pem(pair.privateKey);
    const urls: string[] = [];
    const signedTx = makeFakeJws({
      transactionId: '2000001',
      bundleId: 'com.nasaq.studio',
      productId: 'com.nasaq.studio.credits.110',
      environment: 'Sandbox',
      currency: 'USD',
      price: 14990,
    });
    const fakeFetch: typeof fetch = async (input) => {
      const u = String(input);
      urls.push(u);
      if (u.includes('api.storekit.itunes.apple.com')) {
        return new Response(JSON.stringify({ errorCode: 4040010 }), { status: 404 });
      }
      return new Response(JSON.stringify({ signedTransactionInfo: signedTx }), { status: 200 });
    };

    const res = await verifyAppleTransaction(
      { transactionId: '2000001', productId: 'com.nasaq.studio.credits.110' },
      {
        issuerId: 'issuer-1',
        keyId: 'key-1',
        privateKeyPem: pem,
        bundleIds: ['com.nasaq.studio'],
        allowSandbox: true,
      },
      fakeFetch,
    );
    expect(urls.length).toBe(2);
    expect(res).toEqual({
      ok: true,
      purchase: {
        storeTransactionId: '2000001',
        productId: 'com.nasaq.studio.credits.110',
        environment: 'sandbox',
        currency: 'USD',
        priceMinor: 14990,
      },
    });
  });

  it('signs RS256 OAuth2 JWT, verifies Google Play purchase, and consumes it', async () => {
    const pair = (await crypto.subtle.generateKey(
      {
        name: 'RSASSA-PKCS1-v1_5',
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: 'SHA-256',
      },
      true,
      ['sign', 'verify'],
    )) as CryptoKeyPair;
    const pem = await exportPkcs8Pem(pair.privateKey);
    const calls: string[] = [];
    const fakeFetch: typeof fetch = async (input, init) => {
      const u = String(input);
      calls.push(`${init?.method ?? 'GET'} ${u}`);
      if (u.includes('oauth2.googleapis.com/token')) {
        return new Response(JSON.stringify({ access_token: 'ya29.test' }), { status: 200 });
      }
      if (u.endsWith(':consume')) {
        return new Response('', { status: 204 });
      }
      return new Response(
        JSON.stringify({
          purchaseState: 0,
          consumptionState: 0,
          orderId: 'GPA.9999-0000-1111',
        }),
        { status: 200 },
      );
    };

    const res = await verifyGooglePurchase(
      { productId: 'com.nasaq.studio.credits.240', purchaseToken: 'ptok-abc' },
      {
        serviceAccountEmail: 'iap@nasaq.iam.gserviceaccount.com',
        privateKeyPem: pem,
        packageNames: ['com.nasaq.studio'],
      },
      fakeFetch,
    );
    expect(res).toEqual({
      ok: true,
      purchase: {
        storeTransactionId: 'GPA.9999-0000-1111',
        productId: 'com.nasaq.studio.credits.240',
        environment: 'production',
        purchaseToken: 'ptok-abc',
      },
    });
    expect(calls.some((c) => c.startsWith('POST ') && c.endsWith(':consume'))).toBe(true);
  });

  it('rejects notifications for mismatched bundle/package IDs', () => {
    const apple = parseAppleNotification(
      makeFakeJws({ notificationType: 'REFUND', data: { bundleId: 'com.other.app' } }),
      ['com.nasaq.studio'],
    );
    expect(apple).toBeNull();

    const google = parseGoogleRtdn(
      {
        message: {
          data: btoa(JSON.stringify({ packageName: 'com.other.app', testNotification: {} })),
        },
      },
      ['com.nasaq.studio'],
    );
    expect(google).toBeNull();
  });
});
