import { formatNumber, t } from '@nasaq/i18n';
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
});
