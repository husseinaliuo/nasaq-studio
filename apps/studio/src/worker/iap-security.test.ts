import type { IapVerifyResponse } from '@nasaq/api';
import type { SqlDatabase } from '@nasaq/gateway';
import { appMigrations, sqliteDatabase } from '@nasaq/gateway/testing';
import { Hono } from 'hono';
import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryOtpSender } from './auth/otp-sender';
import { AuthService, LIMITS } from './auth/service';
import { CreditService } from './credits/service';
import { lookupAppleTransaction } from './iap/apple';
import { verifyGooglePurchase } from './iap/google';
import { createAuthRoutes } from './routes/auth';
import { createIapRoutes, type IapRouteOptions } from './routes/iap';

const SECRET = 'test-auth-secret-0123456789abcdef';
const PHONE_A = '9647701234567';
const PHONE_B = '9647709998887';
const PACK_30 = 'com.nasaq.studio.credits.30';

let db: SqlDatabase;

beforeEach(async () => {
  db = await sqliteDatabase(await appMigrations());
});

function makeApp(options?: IapRouteOptions) {
  const sender = new MemoryOtpSender();
  const app = new Hono()
    .route(
      '/api/auth',
      createAuthRoutes(() => sender),
    )
    .route('/api/iap', createIapRoutes(options));
  const env: Record<string, unknown> = { DB: db, AUTH_SECRET: SECRET, APP_ENV: 'staging' };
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
  return ((await res.json()) as { token: string }).token;
}

function deleteAccount(app: Hono, env: Record<string, unknown>, token: string) {
  return app.fetch(
    new Request('https://x/api/auth/account', {
      method: 'DELETE',
      headers: { Authorization: 'Bearer ' + token, 'x-nasaq-client': 'native' },
    }),
    env,
  );
}

function verify(app: Hono, env: Record<string, unknown>, token: string, body: unknown) {
  return app.fetch(
    new Request('https://x/api/iap/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify(body),
    }),
    env,
  );
}

function makeFakeJws(payload: Record<string, unknown>): string {
  const enc = (obj: unknown) =>
    btoa(JSON.stringify(obj)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  return enc({ alg: 'ES256', typ: 'JWT' }) + '.' + enc(payload) + '.sig';
}

function appleNotification(type: string, transactionId: string, bundleId = 'com.nasaq.studio') {
  return makeFakeJws({
    notificationType: type,
    data: {
      bundleId,
      environment: 'Production',
      signedTransactionInfo: makeFakeJws({
        transactionId,
        bundleId,
        productId: PACK_30,
        environment: 'Production',
      }),
    },
  });
}

function postApple(app: Hono, env: Record<string, unknown>, signedPayload: unknown) {
  return app.fetch(
    new Request('https://x/api/iap/webhooks/apple', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ signedPayload }),
    }),
    env,
  );
}

const appleOk: NonNullable<IapRouteOptions['verifyApple']> = async ({
  transactionId,
  productId,
}) => ({
  ok: true,
  purchase: { storeTransactionId: transactionId, productId, environment: 'production' },
});

function appleLookup(revoked: boolean): NonNullable<IapRouteOptions['lookupApple']> {
  return async (transactionId) => ({
    ok: true,
    transaction: {
      transactionId,
      bundleId: 'com.nasaq.studio',
      environment: 'production',
      revoked,
    },
  });
}

async function userId(phone: string) {
  const row = await db
    .prepare('SELECT id FROM users WHERE phone = ?1')
    .bind(phone)
    .first<{ id: string }>();
  return row!.id;
}

async function balanceOf(phone: string) {
  return new CreditService({ db, secret: SECRET }).balance(await userId(phone));
}

async function exportPkcs8Pem(key: CryptoKey): Promise<string> {
  const der = new Uint8Array((await crypto.subtle.exportKey('pkcs8', key)) as ArrayBuffer);
  let bin = '';
  for (const b of der) bin += String.fromCharCode(b);
  const b64 =
    btoa(bin)
      .match(/.{1,64}/g)
      ?.join('\n') ?? '';
  return '-----BEGIN PRIVATE KEY-----\n' + b64 + '\n-----END PRIVATE KEY-----';
}

async function applePem() {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ])) as CryptoKeyPair;
  return exportPkcs8Pem(pair.privateKey);
}

describe('Apple refund webhook authentication', () => {
  async function setup(lookup?: IapRouteOptions['lookupApple']) {
    const made = makeApp({ verifyApple: appleOk, ...(lookup ? { lookupApple: lookup } : {}) });
    const token = await signIn(made.app, made.env, made.sender, PHONE_A);
    const res = await verify(made.app, made.env, token, {
      platform: 'ios',
      productId: PACK_30,
      transactionId: 'tx-sec-1',
    });
    expect(res.status).toBe(200);
    return made;
  }

  it('rejects with 503 when Apple API credentials are not configured', async () => {
    const { app, env } = await setup();
    const res = await postApple(app, env, appleNotification('REFUND', 'tx-sec-1'));
    expect(res.status).toBe(503);
    expect(await balanceOf(PHONE_A)).toBe(46);
  });

  it('does not claw back a forged REFUND when Apple says the purchase is not revoked', async () => {
    const { app, env } = await setup(appleLookup(false));
    const res = await postApple(app, env, appleNotification('REFUND', 'tx-sec-1'));
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: { code: 'REFUND_NOT_CONFIRMED' } });
    expect(await balanceOf(PHONE_A)).toBe(46);
    const row = await db
      .prepare('SELECT status FROM iap_purchases WHERE store_transaction_id = ?1')
      .bind('tx-sec-1')
      .first<{ status: string }>();
    expect(row!.status).toBe('fulfilled');
  });

  it('claws back only when Apple confirms the revocation', async () => {
    const { app, env } = await setup(appleLookup(true));
    const res = await postApple(app, env, appleNotification('REVOKE', 'tx-sec-1'));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, handled: true, deducted: 30 });
    expect(await balanceOf(PHONE_A)).toBe(16);
  });

  it('rejects notifications Apple does not know (401), malformed payloads (401) and other apps (403)', async () => {
    const { app, env } = await setup(async () => ({ ok: false, code: 'NOT_FOUND' }));
    expect((await postApple(app, env, appleNotification('REFUND', 'tx-sec-1'))).status).toBe(401);
    expect((await postApple(app, env, 'not-a-jws')).status).toBe(401);
    expect((await postApple(app, env, makeFakeJws({ notificationType: 'REFUND' }))).status).toBe(
      403,
    );
    expect(
      (await postApple(app, env, appleNotification('REFUND', 'tx-sec-1', 'com.other.app'))).status,
    ).toBe(403);
    expect((await postApple(app, env, 42)).status).toBe(400);
    expect(await balanceOf(PHONE_A)).toBe(46);
  });

  it('answers 502 (so Apple retries) when the App Store Server API is unavailable', async () => {
    const { app, env } = await setup(async () => ({
      ok: false,
      code: 'VERIFICATION_UNAVAILABLE',
    }));
    expect((await postApple(app, env, appleNotification('REFUND', 'tx-sec-1'))).status).toBe(502);
    expect(await balanceOf(PHONE_A)).toBe(46);
  });

  it('rejects a refund notification without a transaction id', async () => {
    const { app, env } = await setup(appleLookup(true));
    const payload = makeFakeJws({
      notificationType: 'REFUND',
      data: { bundleId: 'com.nasaq.studio', environment: 'Production' },
    });
    expect((await postApple(app, env, payload)).status).toBe(401);
  });

  it('restores clawed-back credits on a confirmed REFUND_REVERSED, once', async () => {
    let revoked = true;
    const { app, env } = await setup(async (transactionId) => ({
      ok: true,
      transaction: {
        transactionId,
        bundleId: 'com.nasaq.studio',
        environment: 'production',
        revoked,
      },
    }));
    expect((await postApple(app, env, appleNotification('REFUND', 'tx-sec-1'))).status).toBe(200);
    expect(await balanceOf(PHONE_A)).toBe(16);

    // Forged reversal while Apple still shows the refund: rejected.
    const forged = await postApple(app, env, appleNotification('REFUND_REVERSED', 'tx-sec-1'));
    expect(forged.status).toBe(403);
    expect(await balanceOf(PHONE_A)).toBe(16);

    revoked = false;
    const reversed = await postApple(app, env, appleNotification('REFUND_REVERSED', 'tx-sec-1'));
    expect(reversed.status).toBe(200);
    expect(await reversed.json()).toEqual({ ok: true, handled: true, restored: 30 });
    expect(await balanceOf(PHONE_A)).toBe(46);

    const again = await postApple(app, env, appleNotification('REFUND_REVERSED', 'tx-sec-1'));
    expect(await again.json()).toMatchObject({ handled: false });
    expect(await balanceOf(PHONE_A)).toBe(46);

    // A second real refund after the reversal claws back again.
    revoked = true;
    const second = await postApple(app, env, appleNotification('REFUND', 'tx-sec-1'));
    expect(await second.json()).toEqual({ ok: true, handled: true, deducted: 30 });
    expect(await balanceOf(PHONE_A)).toBe(16);
  });

  it('lookupAppleTransaction reads revocationDate from the App Store Server API', async () => {
    const pem = await applePem();
    const config = {
      issuerId: 'issuer-1',
      keyId: 'key-1',
      privateKeyPem: pem,
      bundleIds: ['com.nasaq.studio'],
      allowSandbox: false,
    };
    const respond = (tx: Record<string, unknown>): typeof fetch => {
      return async (_input, init) => {
        expect(String((init?.headers as Record<string, string>).Authorization)).toMatch(/^Bearer /);
        return new Response(JSON.stringify({ signedTransactionInfo: makeFakeJws(tx) }), {
          status: 200,
        });
      };
    };
    const base = { transactionId: 'tx-9', bundleId: 'com.nasaq.studio', productId: PACK_30 };
    expect(await lookupAppleTransaction('tx-9', config, respond(base))).toMatchObject({
      ok: true,
      transaction: { revoked: false },
    });
    expect(
      await lookupAppleTransaction('tx-9', config, respond({ ...base, revocationDate: 1_700_000 })),
    ).toMatchObject({ ok: true, transaction: { revoked: true } });
    expect(
      await lookupAppleTransaction('tx-9', config, respond({ ...base, bundleId: 'com.other' })),
    ).toMatchObject({ ok: false, code: 'NOT_FOUND' });
    const missing: typeof fetch = async () => new Response('{}', { status: 404 });
    expect(await lookupAppleTransaction('tx-9', config, missing)).toMatchObject({
      ok: false,
      code: 'NOT_FOUND',
    });
    const down: typeof fetch = async () => new Response('{}', { status: 500 });
    expect(await lookupAppleTransaction('tx-9', config, down)).toMatchObject({
      ok: false,
      code: 'VERIFICATION_UNAVAILABLE',
    });
  });
});

describe('Google Play refund webhook authentication', () => {
  const googleOk: NonNullable<IapRouteOptions['verifyGoogle']> = async ({
    productId,
    purchaseToken,
  }) => ({
    ok: true,
    purchase: {
      storeTransactionId: 'GPA.5555-0000-0001',
      productId,
      environment: 'production',
      purchaseToken,
    },
  });
  const rtdn = btoa(
    JSON.stringify({
      packageName: 'com.nasaq.studio',
      voidedPurchaseNotification: { purchaseToken: 'g-tok-1', orderId: 'GPA.5555-0000-0001' },
    }),
  );
  const post = (app: Hono, env: Record<string, unknown>, query = '') =>
    app.fetch(
      new Request('https://x/api/iap/webhooks/google' + query, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: { data: rtdn } }),
      }),
      env,
    );

  async function setup() {
    const made = makeApp({ verifyGoogle: googleOk });
    const token = await signIn(made.app, made.env, made.sender, PHONE_A);
    const res = await verify(made.app, made.env, token, {
      platform: 'android',
      productId: PACK_30,
      purchaseToken: 'g-tok-1',
    });
    expect(res.status).toBe(200);
    return made;
  }

  it('fails closed when GOOGLE_PLAY_WEBHOOK_TOKEN is missing or empty', async () => {
    const { app, env } = await setup();
    expect((await post(app, env, '?token=anything')).status).toBe(503);
    expect((await post(app, env)).status).toBe(503);
    expect((await post(app, { ...env, GOOGLE_PLAY_WEBHOOK_TOKEN: '   ' })).status).toBe(503);
    expect(await balanceOf(PHONE_A)).toBe(46);
  });

  it('rejects wrong or missing tokens and accepts the right one (query or bearer)', async () => {
    const { app, env } = await setup();
    const secure = { ...env, GOOGLE_PLAY_WEBHOOK_TOKEN: 'hook-secret' };
    expect((await post(app, secure)).status).toBe(401);
    expect((await post(app, secure, '?token=hook-secre')).status).toBe(401);
    expect((await post(app, secure, '?token=hook-secretX')).status).toBe(401);
    const bearer = await app.fetch(
      new Request('https://x/api/iap/webhooks/google', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer hook-secret' },
        body: JSON.stringify({ message: { data: rtdn } }),
      }),
      secure,
    );
    expect(bearer.status).toBe(200);
    expect(await bearer.json()).toEqual({ ok: true, handled: true, deducted: 30 });
    expect(await balanceOf(PHONE_A)).toBe(16);
  });

  it('falls back to the purchase token when the orderId does not match any purchase', async () => {
    const made = makeApp({
      verifyGoogle: async ({ productId, purchaseToken }) => ({
        ok: true,
        purchase: {
          // Google returned no orderId, so the token became the transaction id.
          storeTransactionId: purchaseToken,
          productId,
          environment: 'production',
          purchaseToken,
        },
      }),
    });
    const token = await signIn(made.app, made.env, made.sender, PHONE_A);
    await verify(made.app, made.env, token, {
      platform: 'android',
      productId: PACK_30,
      purchaseToken: 'g-tok-1',
    });
    const res = await post(
      made.app,
      { ...made.env, GOOGLE_PLAY_WEBHOOK_TOKEN: 'hook-secret' },
      '?token=hook-secret',
    );
    expect(await res.json()).toEqual({ ok: true, handled: true, deducted: 30 });
  });
});

describe('replay protection and idempotent fulfillment', () => {
  it('refuses an Apple transaction again after the buyer deleted the account and re-registered', async () => {
    const { app, env, sender } = makeApp({ verifyApple: appleOk });
    const tokenA = await signIn(app, env, sender, PHONE_A);
    const first = (await (
      await verify(app, env, tokenA, {
        platform: 'ios',
        productId: PACK_30,
        transactionId: 'tx-del-1',
      })
    ).json()) as IapVerifyResponse;
    expect(first.creditsAdded).toBe(30);

    expect((await deleteAccount(app, env, tokenA)).status).toBe(200);
    const kept = await db
      .prepare('SELECT user_id FROM iap_purchases WHERE store_transaction_id = ?1')
      .bind('tx-del-1')
      .first<{ user_id: string | null }>();
    expect(kept).toEqual({ user_id: null });

    const tokenA2 = await signIn(app, env, sender, PHONE_A);
    const replay = await verify(app, env, tokenA2, {
      platform: 'ios',
      productId: PACK_30,
      transactionId: 'tx-del-1',
    });
    expect(replay.status).toBe(409);
    expect(await replay.json()).toEqual({ error: { code: 'PURCHASE_OWNED_BY_OTHER' } });

    const tokenB = await signIn(app, env, sender, PHONE_B);
    const other = await verify(app, env, tokenB, {
      platform: 'ios',
      productId: PACK_30,
      transactionId: 'tx-del-1',
    });
    expect(other.status).toBe(409);
    // The trial is once per number, so the re-registered account has no credits at all.
    expect(await balanceOf(PHONE_A)).toBe(0);
    expect(await balanceOf(PHONE_B)).toBe(16);
  });

  it('refuses a Google purchase token again after account deletion', async () => {
    const { app, env, sender } = makeApp({
      verifyGoogle: async ({ productId, purchaseToken }) => ({
        ok: true,
        purchase: {
          storeTransactionId: 'GPA.7777-0000-0001',
          productId,
          environment: 'production',
          purchaseToken,
        },
      }),
    });
    const tokenA = await signIn(app, env, sender, PHONE_A);
    await verify(app, env, tokenA, {
      platform: 'android',
      productId: PACK_30,
      purchaseToken: 'g-del',
    });
    expect((await deleteAccount(app, env, tokenA)).status).toBe(200);
    const tokenB = await signIn(app, env, sender, PHONE_B);
    const replay = await verify(app, env, tokenB, {
      platform: 'android',
      productId: PACK_30,
      purchaseToken: 'g-del',
    });
    expect(replay.status).toBe(409);
    expect(await balanceOf(PHONE_B)).toBe(16);
  });

  it('never uses the client orderId, and credits a Google purchase token only once', async () => {
    // Google returns no orderId: the key falls back to the purchase token, not the client's orderId.
    const { app, env, sender } = makeApp({
      verifyGoogle: async ({ productId, purchaseToken }) => ({
        ok: true,
        purchase: {
          storeTransactionId: purchaseToken,
          productId,
          environment: 'production',
          purchaseToken,
        },
      }),
    });
    const tokenA = await signIn(app, env, sender, PHONE_A);
    const tokenB = await signIn(app, env, sender, PHONE_B);
    const first = (await (
      await verify(app, env, tokenA, {
        platform: 'android',
        productId: PACK_30,
        purchaseToken: 'g-same',
        orderId: 'client-made-1',
      })
    ).json()) as IapVerifyResponse;
    expect(first.creditsAdded).toBe(30);

    // Same token, different invented orderId: still the same purchase.
    const retry = (await (
      await verify(app, env, tokenA, {
        platform: 'android',
        productId: PACK_30,
        purchaseToken: 'g-same',
        orderId: 'client-made-2',
      })
    ).json()) as IapVerifyResponse;
    expect(retry.purchaseId).toBe(first.purchaseId);
    expect(retry.creditsAdded).toBe(0);
    expect(await balanceOf(PHONE_A)).toBe(46);

    const hijack = await verify(app, env, tokenB, {
      platform: 'android',
      productId: PACK_30,
      purchaseToken: 'g-same',
      orderId: 'client-made-3',
    });
    expect(hijack.status).toBe(409);
    const rows = await db
      .prepare('SELECT store_transaction_id FROM iap_purchases')
      .all<{ store_transaction_id: string }>();
    expect(rows.results).toEqual([{ store_transaction_id: 'g-same' }]);
  });

  it('enforces UNIQUE (platform, purchase_token) in the database', async () => {
    const uid = crypto.randomUUID();
    await db
      .prepare('INSERT INTO users (id, phone, created_at, updated_at) VALUES (?1, ?2, ?3, ?3)')
      .bind(uid, PHONE_A, 'now')
      .run();
    const insert = (id: string, tx: string, token: string | null) =>
      db
        .prepare(
          "INSERT INTO iap_purchases (id, user_id, platform, environment, store_transaction_id, product_id, pack_id, credits, price_usd, status, purchase_token, created_at) VALUES (?1, ?2, 'android', 'production', ?3, ?4, 'pack_30', 30, 4.99, 'fulfilled', ?5, 'now')",
        )
        .bind(id, uid, tx, PACK_30, token)
        .run();
    await insert('p1', 'GPA.1', 'tok-x');
    await expect(insert('p2', 'GPA.2', 'tok-x')).rejects.toThrow();
    // Apple rows have no token; several NULLs are fine.
    await insert('p3', 'A.3', null);
    await insert('p4', 'A.4', null);
  });

  it('repairs a purchase that was recorded but never credited', async () => {
    const { app, env, sender } = makeApp({ verifyApple: appleOk });
    const tokenA = await signIn(app, env, sender, PHONE_A);
    const uid = await userId(PHONE_A);
    // Simulate a crash between inserting the purchase and writing the ledger credit.
    await db
      .prepare(
        "INSERT INTO iap_purchases (id, user_id, platform, environment, store_transaction_id, product_id, pack_id, credits, price_usd, status, created_at) VALUES ('lost-1', ?1, 'ios', 'production', 'tx-lost', ?2, 'pack_30', 30, 4.99, 'fulfilled', 'now')",
      )
      .bind(uid, PACK_30)
      .run();
    expect(await balanceOf(PHONE_A)).toBe(16);

    const repaired = (await (
      await verify(app, env, tokenA, {
        platform: 'ios',
        productId: PACK_30,
        transactionId: 'tx-lost',
      })
    ).json()) as IapVerifyResponse;
    expect(repaired).toMatchObject({ purchaseId: 'lost-1', creditsAdded: 30, balance: 46 });

    const again = (await (
      await verify(app, env, tokenA, {
        platform: 'ios',
        productId: PACK_30,
        transactionId: 'tx-lost',
      })
    ).json()) as IapVerifyResponse;
    expect(again).toMatchObject({ creditsAdded: 0, balance: 46, alreadyFulfilled: true });
  });

  it('does not re-credit a refunded purchase on retry', async () => {
    const { app, env, sender } = makeApp({ verifyApple: appleOk, lookupApple: appleLookup(true) });
    const tokenA = await signIn(app, env, sender, PHONE_A);
    await verify(app, env, tokenA, { platform: 'ios', productId: PACK_30, transactionId: 'tx-r' });
    await postApple(app, env, appleNotification('REFUND', 'tx-r'));
    expect(await balanceOf(PHONE_A)).toBe(16);
    const retry = (await (
      await verify(app, env, tokenA, { platform: 'ios', productId: PACK_30, transactionId: 'tx-r' })
    ).json()) as IapVerifyResponse;
    expect(retry).toMatchObject({ creditsAdded: 0, alreadyFulfilled: true });
    expect(await balanceOf(PHONE_A)).toBe(16);
  });

  it('finishes a clawback that was left undone after the row was marked refunded', async () => {
    const { app, env, sender } = makeApp({ verifyApple: appleOk, lookupApple: appleLookup(true) });
    const tokenA = await signIn(app, env, sender, PHONE_A);
    await verify(app, env, tokenA, {
      platform: 'ios',
      productId: PACK_30,
      transactionId: 'tx-half',
    });
    await db
      .prepare(
        "UPDATE iap_purchases SET status = 'refunded', refunded_at = 'now' WHERE store_transaction_id = 'tx-half'",
      )
      .run();
    const res = await postApple(app, env, appleNotification('REFUND', 'tx-half'));
    expect(await res.json()).toEqual({ ok: true, handled: true, deducted: 30 });
    expect(await balanceOf(PHONE_A)).toBe(16);
    const replay = await postApple(app, env, appleNotification('REFUND', 'tx-half'));
    expect(await replay.json()).toEqual({ ok: true, handled: false, deducted: 0 });
  });

  it('marks a deleted account purchase refunded without failing', async () => {
    const { app, env, sender } = makeApp({ verifyApple: appleOk, lookupApple: appleLookup(true) });
    const tokenA = await signIn(app, env, sender, PHONE_A);
    await verify(app, env, tokenA, {
      platform: 'ios',
      productId: PACK_30,
      transactionId: 'tx-gone',
    });
    await deleteAccount(app, env, tokenA);
    const res = await postApple(app, env, appleNotification('REFUND', 'tx-gone'));
    expect(res.status).toBe(200);
    const row = await db
      .prepare('SELECT status FROM iap_purchases WHERE store_transaction_id = ?1')
      .bind('tx-gone')
      .first<{ status: string }>();
    expect(row!.status).toBe('refunded');
  });
});

describe('Google Play test purchases', () => {
  async function googlePem() {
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
    return exportPkcs8Pem(pair.privateKey);
  }

  function fakeGoogle(purchase: Record<string, unknown>, calls: string[]): typeof fetch {
    return async (input, init) => {
      const u = String(input);
      calls.push((init?.method ?? 'GET') + ' ' + u);
      if (u.includes('oauth2.googleapis.com/token')) {
        return new Response(JSON.stringify({ access_token: 'ya29.test' }), { status: 200 });
      }
      if (u.endsWith(':consume')) return new Response('', { status: 204 });
      return new Response(JSON.stringify(purchase), { status: 200 });
    };
  }

  it('rejects license-tester purchases in production before consuming them', async () => {
    const pem = await googlePem();
    const calls: string[] = [];
    const res = await verifyGooglePurchase(
      { productId: PACK_30, purchaseToken: 't-1' },
      {
        serviceAccountEmail: 'iap@example.iam.gserviceaccount.com',
        privateKeyPem: pem,
        packageNames: ['com.nasaq.studio'],
        rejectTestPurchases: true,
      },
      fakeGoogle({ purchaseState: 0, consumptionState: 0, purchaseType: 0 }, calls),
    );
    expect(res).toMatchObject({ ok: false, code: 'TEST_PURCHASE_REJECTED' });
    expect(calls.some((c) => c.endsWith(':consume'))).toBe(false);
  });

  it('allows test purchases outside production and real purchases in production', async () => {
    const pem = await googlePem();
    const base = {
      serviceAccountEmail: 'iap@example.iam.gserviceaccount.com',
      privateKeyPem: pem,
      packageNames: ['com.nasaq.studio'],
    };
    const test = await verifyGooglePurchase(
      { productId: PACK_30, purchaseToken: 't-2' },
      base,
      fakeGoogle({ purchaseState: 0, consumptionState: 1, purchaseType: 0 }, []),
    );
    expect(test).toMatchObject({ ok: true, purchase: { environment: 'sandbox' } });
    const real = await verifyGooglePurchase(
      { productId: PACK_30, purchaseToken: 't-3' },
      { ...base, rejectTestPurchases: true },
      fakeGoogle({ purchaseState: 0, consumptionState: 1, orderId: 'GPA.1' }, []),
    );
    expect(real).toMatchObject({ ok: true, purchase: { storeTransactionId: 'GPA.1' } });
  });

  it('ignores a client-supplied orderId when Google returns none', async () => {
    const pem = await googlePem();
    const res = await verifyGooglePurchase(
      { productId: PACK_30, purchaseToken: 't-4', orderId: 'client-invented' },
      {
        serviceAccountEmail: 'iap@example.iam.gserviceaccount.com',
        privateKeyPem: pem,
        packageNames: ['com.nasaq.studio'],
      },
      fakeGoogle({ purchaseState: 0, consumptionState: 1 }, []),
    );
    expect(res).toMatchObject({ ok: true, purchase: { storeTransactionId: 't-4' } });
  });
});

describe('OTP wrong-guess limit', () => {
  it('counts parallel wrong guesses atomically so the limit cannot be bypassed', async () => {
    const sender = new MemoryOtpSender();
    const auth = new AuthService({ db, sender, secret: SECRET });
    await auth.requestCode(PHONE_A, '1.1.1.1');
    const code = sender.sent.get(PHONE_A)!;
    const wrong = code === '000000' ? '111111' : '000000';

    const results = await Promise.all(
      Array.from({ length: 12 }, () =>
        auth.verifyCode(PHONE_A, wrong).then(
          () => 'ok',
          (err: { code: string }) => err.code,
        ),
      ),
    );
    expect(results.filter((r) => r === 'WRONG_CODE')).toHaveLength(LIMITS.wrongGuesses - 1);
    expect(results.filter((r) => r === 'ok')).toHaveLength(0);
    const row = await db
      .prepare('SELECT attempts FROM otp_codes WHERE phone = ?1')
      .bind(PHONE_A)
      .first<{ attempts: number }>();
    expect(row!.attempts).toBe(LIMITS.wrongGuesses);
    await expect(auth.verifyCode(PHONE_A, code)).rejects.toMatchObject({
      code: 'TOO_MANY_GUESSES',
    });
  });

  it('still accepts the right code after a few wrong guesses', async () => {
    const sender = new MemoryOtpSender();
    const auth = new AuthService({ db, sender, secret: SECRET });
    await auth.requestCode(PHONE_A, '1.1.1.1');
    const code = sender.sent.get(PHONE_A)!;
    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < LIMITS.wrongGuesses - 1; i += 1) {
      await expect(auth.verifyCode(PHONE_A, wrong)).rejects.toMatchObject({ code: 'WRONG_CODE' });
    }
    await expect(auth.verifyCode(PHONE_A, code)).resolves.toMatchObject({ isNew: true });
  });
});
