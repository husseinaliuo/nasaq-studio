import { PRICING } from '@nasaq/api';
import { formatNumber, t } from '@nasaq/i18n';
import { setIapStoreForTesting, type IapStore, type StorePurchase } from '@/iap';
import * as SecureStore from 'expo-secure-store';
import { fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { installFakeServer, TOKEN, USER, type FakeServer } from '@/test/fakeServer';
import TabsLayout from '@/app/(tabs)/_layout';
import LibraryScreen from '@/app/(tabs)/library';
import RootLayout from '@/app/_layout';
import AccountScreen from '@/app/(tabs)/account';
import CreditsScreen from '@/app/(tabs)/credits';
import StartScreen from '@/app/(tabs)/index';
import SignInScreen from '@/app/sign-in';
import VerifyScreen from '@/app/verify';

const app = {
  _layout: RootLayout,
  '(tabs)/_layout': TabsLayout,
  '(tabs)/index': StartScreen,
  '(tabs)/library': LibraryScreen,
  'sign-in': SignInScreen,
  verify: VerifyScreen,
  '(tabs)/account': AccountScreen,
  '(tabs)/credits': CreditsScreen,
};

const store = (SecureStore as unknown as { __store: Map<string, string> }).__store;
let server: FakeServer;

beforeEach(() => {
  store.clear();
  server = installFakeServer();
  store.set('nasaq.session.token', TOKEN);
  store.set('nasaq.session.user', JSON.stringify(USER));
});

const balanceText = (count: number) => t('credits.balanceValue', { count });

describe('credits', () => {
  it('shows the balance on the start screen', async () => {
    await renderRouter(app);
    expect(await screen.findByText(balanceText(16))).toBeTruthy();
    const call = server.calls.find((c) => c.path === '/api/credits');
    expect(call).toMatchObject({ method: 'GET', auth: `Bearer ${TOKEN}` });
  });

  it('lists every change, newest first, with what it was for', async () => {
    server.credits = {
      balance: 13,
      history: [
        {
          id: 'l3',
          delta: 2,
          reason: 'settle',
          item: 'scenario',
          balanceAfter: 13,
          createdAt: '2026-12-15T10:05:00.000Z',
        },
        {
          id: 'l2',
          delta: -5,
          reason: 'hold',
          item: 'video',
          balanceAfter: 11,
          createdAt: '2026-12-15T10:00:00.000Z',
        },
        {
          id: 'l1',
          delta: 16,
          reason: 'trial',
          item: 'video',
          balanceAfter: 16,
          createdAt: '2026-12-15T09:00:00.000Z',
        },
      ],
    };
    const router = await renderRouter(app);
    await fireEvent.press(await screen.findByRole('button', { name: balanceText(13) }));
    await waitFor(() => expect(router.getPathname()).toBe('/credits'));

    const reasons = await screen.findAllByText(
      new RegExp(
        [
          t('credits.reasonsScenario.settle'),
          t('credits.reasons.hold'),
          t('credits.reasons.trial'),
        ].join('|'),
      ),
    );
    expect(reasons.map((r) => r.props.children)).toEqual([
      t('credits.reasonsScenario.settle'),
      t('credits.reasons.hold'),
      t('credits.reasons.trial'),
    ]);
    expect(screen.getByText(`−${formatNumber(5)}`)).toBeTruthy();
    expect(screen.getByText(`+${formatNumber(16)}`)).toBeTruthy();
  });

  it('says so plainly when there is nothing yet', async () => {
    server.credits = { balance: 0, history: [] };
    await renderRouter(app, { initialUrl: '/credits' });
    expect(await screen.findByText(t('credits.empty'))).toBeTruthy();
    expect(screen.getByText(balanceText(0))).toBeTruthy();
  });

  it('shows a clear message without a connection, and loads on retry', async () => {
    server.offline = true;
    await renderRouter(app, { initialUrl: '/credits' });
    expect(await screen.findByText(t('auth.errors.network'))).toBeTruthy();

    server.offline = false;
    await fireEvent.press(screen.getByText(t('credits.retry')));
    expect(await screen.findByText(balanceText(16))).toBeTruthy();
    expect(screen.queryByText(t('auth.errors.network'))).toBeNull();
  });

  it('goes back to sign-in when the server says the session is gone', async () => {
    server.override((path) =>
      path === '/api/credits'
        ? new Response(JSON.stringify({ error: { code: 'SIGNED_OUT' } }), { status: 401 })
        : undefined,
    );
    const router = await renderRouter(app);
    expect(await screen.findByText(t('auth.sessionExpired'))).toBeTruthy();
    expect(router.getPathname()).toBe('/sign-in');
    expect(store.get('nasaq.session.token')).toBeUndefined();
  });
  it('shows all credit packs with USD fallback prices and a preview notice when stores are not active yet', async () => {
    await renderRouter(app, { initialUrl: '/credits' });
    expect(await screen.findByText(t('credits.packsTitle'))).toBeTruthy();
    expect(screen.getByText(t('credits.packBuy', { price: '$4.99' }))).toBeTruthy();
    expect(screen.getByText(t('credits.packBuy', { price: '$14.99' }))).toBeTruthy();
    expect(screen.getByText(t('credits.packBuy', { price: '$29.99' }))).toBeTruthy();
    expect(screen.getByText(t('credits.badges.popular'))).toBeTruthy();
    expect(screen.getByText(t('credits.badges.bestValue'))).toBeTruthy();
    expect(screen.getByText(t('credits.iap.previewNotice'))).toBeTruthy();

    await fireEvent.press(screen.getByText(t('credits.packBuy', { price: '$4.99' })));
    expect(await screen.findByText(t('credits.iap.errors.IAP_NOT_CONFIGURED'))).toBeTruthy();
  });

  it('completes an in-app purchase, verifies with backend, finishes transaction, and updates balance', async () => {
    server.iapCatalog = { packs: PRICING.packs, configured: { ios: true, android: true } };
    let onUpdate: ((p: StorePurchase) => void) | undefined;
    const finishTransaction = jest.fn(async () => undefined);
    const fakeStore: IapStore = {
      connect: jest.fn(async () => true),
      disconnect: jest.fn(async () => undefined),
      fetchProducts: jest.fn(async () => [
        { productId: 'com.nasaq.studio.credits.30', displayPrice: 'USD 4.99' },
        { productId: 'com.nasaq.studio.credits.110', displayPrice: 'USD 14.99' },
        { productId: 'com.nasaq.studio.credits.240', displayPrice: 'USD 29.99' },
      ]),
      getAvailablePurchases: jest.fn(async () => []),
      requestPurchase: jest.fn(async (productId) => {
        onUpdate?.({
          productId,
          transactionId: 'ios-tx-777',
          raw: { productId } as StorePurchase['raw'],
        });
      }),
      finishTransaction,
      onPurchaseUpdated: (fn) => {
        onUpdate = fn;
        return () => undefined;
      },
      onPurchaseError: () => () => undefined,
    };
    setIapStoreForTesting(fakeStore);

    await renderRouter(app, { initialUrl: '/credits' });
    const buyBtn = await screen.findByText(t('credits.packBuy', { price: 'USD 4.99' }));
    await fireEvent.press(buyBtn);

    expect(await screen.findByText(t('credits.iap.success', { count: 30 }))).toBeTruthy();
    expect(await screen.findByText(balanceText(46))).toBeTruthy();
    expect(finishTransaction).toHaveBeenCalledTimes(1);
    expect(server.calls.some((c) => c.path === '/api/iap/verify' && c.method === 'POST')).toBe(
      true,
    );
  });

  it('recovers unfinished consumable purchases on mount and credits the account', async () => {
    server.iapCatalog = { packs: PRICING.packs, configured: { ios: true, android: true } };
    const finishTransaction = jest.fn(async () => undefined);
    const pending: StorePurchase = {
      productId: 'com.nasaq.studio.credits.110',
      transactionId: 'ios-tx-recover-1',
      raw: { productId: 'com.nasaq.studio.credits.110' } as StorePurchase['raw'],
    };
    setIapStoreForTesting({
      connect: jest.fn(async () => true),
      disconnect: jest.fn(async () => undefined),
      fetchProducts: jest.fn(async () => []),
      getAvailablePurchases: jest.fn(async () => [pending]),
      requestPurchase: jest.fn(async () => undefined),
      finishTransaction,
      onPurchaseUpdated: () => () => undefined,
      onPurchaseError: () => () => undefined,
    });

    await renderRouter(app, { initialUrl: '/credits' });
    expect(await screen.findByText(t('credits.iap.restored', { count: 110 }))).toBeTruthy();
    expect(await screen.findByText(balanceText(126))).toBeTruthy();
    expect(finishTransaction).toHaveBeenCalledWith(pending);
  });
});
