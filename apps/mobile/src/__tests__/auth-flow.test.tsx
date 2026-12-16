import { AI_CONSENT_VERSION } from '@nasaq/api';
import { t } from '@nasaq/i18n';
import * as SecureStore from 'expo-secure-store';
import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { Alert } from 'react-native';
import { GOOD_CODE, installFakeServer, TOKEN, USER, type FakeServer } from '@/test/fakeServer';
import TabsLayout from '@/app/(tabs)/_layout';
import CreditsScreen from '@/app/(tabs)/credits';
import LibraryScreen from '@/app/(tabs)/library';
import RootLayout from '@/app/_layout';
import AccountScreen from '@/app/(tabs)/account';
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
});

async function signInAs(phone = '07701234567') {
  await fireEvent.changeText(await screen.findByTestId('phone-input'), phone);
  await fireEvent.press(screen.getByRole('checkbox', { name: t('auth.agreeLabel') }));
  await fireEvent.press(screen.getByText(t('auth.sendCode')));
  return screen.findByTestId('code-input');
}

function saveSignedIn() {
  store.set('nasaq.session.token', TOKEN);
  store.set('nasaq.session.user', JSON.stringify(USER));
}

describe('signing in', () => {
  it('opens on the sign-in screen when no session is saved', async () => {
    const router = await renderRouter(app);
    expect(await screen.findByText(t('auth.title'))).toBeTruthy();
    expect(router.getPathname()).toBe('/sign-in');
  });

  it('asks for the AI consent on the same screen, and keeps it with the sign-in', async () => {
    server.consented = false;
    await renderRouter(app);
    await fireEvent.changeText(await screen.findByTestId('phone-input'), '07701234567');
    await fireEvent.press(screen.getByText(t('auth.sendCode')));
    expect(await screen.findByText(t('auth.agreeFirst'))).toBeTruthy();
    expect(server.calls).toHaveLength(0);

    // What is sent, and to whom, opens under the tick.
    await fireEvent.press(screen.getByRole('button', { name: t('auth.agreeDetails') }));
    expect(screen.getByText(t('consent.who.body'))).toBeTruthy();

    await fireEvent.press(screen.getByRole('checkbox', { name: t('auth.agreeLabel') }));
    expect(screen.queryByText(t('auth.agreeFirst'))).toBeNull();
    await fireEvent.press(screen.getByText(t('auth.sendCode')));
    await fireEvent.changeText(await screen.findByTestId('code-input'), GOOD_CODE);
    await waitFor(() =>
      expect(server.calls.find((c) => c.path === '/api/auth/verify')?.body).toMatchObject({
        aiConsentVersion: AI_CONSENT_VERSION,
      }),
    );
    expect(server.consented).toBe(true);
  });

  it('refuses a number that is not an Iraqi mobile, before asking the server', async () => {
    await renderRouter(app);
    await fireEvent.changeText(await screen.findByTestId('phone-input'), '0612345');
    await fireEvent.press(screen.getByText(t('auth.sendCode')));
    expect(await screen.findByText(t('auth.errors.INVALID_PHONE'))).toBeTruthy();
    expect(server.calls).toHaveLength(0);
  });

  it('keeps the number one unbroken run of western digits, so it reads right in RTL', async () => {
    await renderRouter(app);
    const field = await screen.findByTestId('phone-input');
    await fireEvent.changeText(field, '٠٧٧٠ ١٢٣ ٤٥٦٧');
    expect(screen.getByTestId('phone-input').props.value).toBe('07701234567');
  });

  it('sends the code, signs in with it and keeps the session on the device', async () => {
    const router = await renderRouter(app);
    const code = await signInAs('٠٧٧٠١٢٣٤٥٦٧');
    expect(router.getPathname()).toBe('/verify');
    expect(server.calls[0]).toMatchObject({
      path: '/api/auth/code',
      body: { phone: '07701234567' },
    });
    expect(screen.getByText(t('auth.codeSent', { phone: USER.phone }))).toBeTruthy();

    // The sixth digit sends it; no button press needed.
    await fireEvent.changeText(code, GOOD_CODE);
    expect(await screen.findByText(t('start.greeting'))).toBeTruthy();
    expect(router.getPathname()).toBe('/');
    expect(store.get('nasaq.session.token')).toBe(TOKEN);
    expect(server.calls.map((c) => c.path)).toContain('/api/auth/verify');
  });

  it('shows the server error for a wrong code and clears the boxes', async () => {
    await renderRouter(app);
    const code = await signInAs();
    await fireEvent.changeText(code, '000000');
    expect(await screen.findByText(t('auth.errors.WRONG_CODE'))).toBeTruthy();
    expect(screen.getByTestId('code-input').props.value).toBe('');
    expect(store.has('nasaq.session.token')).toBe(false);
  });

  it('says so in Arabic when there is no connection', async () => {
    await renderRouter(app);
    server.offline = true;
    await fireEvent.changeText(await screen.findByTestId('phone-input'), '07701234567');
    await fireEvent.press(screen.getByRole('checkbox', { name: t('auth.agreeLabel') }));
    await fireEvent.press(screen.getByText(t('auth.sendCode')));
    expect(await screen.findByText(t('auth.errors.network'))).toBeTruthy();
  });
});

describe('a saved session', () => {
  it('opens straight on the start screen and checks the session with the server', async () => {
    saveSignedIn();
    const router = await renderRouter(app);
    expect(await screen.findByText(t('start.greeting'))).toBeTruthy();
    expect(router.getPathname()).toBe('/');
    await waitFor(() =>
      expect(server.calls[0]).toMatchObject({ path: '/api/auth/me', auth: `Bearer ${TOKEN}` }),
    );
  });

  it('stays signed in without a connection', async () => {
    saveSignedIn();
    server.offline = true;
    await renderRouter(app);
    expect(await screen.findByText(t('start.greeting'))).toBeTruthy();
    await waitFor(() => expect(server.calls.map((c) => c.path)).toContain('/api/auth/me'));
    // The balance can't load offline either, and says so without ending the session.
    expect(await screen.findByText(t('auth.errors.network'))).toBeTruthy();
    expect(store.get('nasaq.session.token')).toBe(TOKEN);
  });

  it('goes back to sign-in, with a note, when the server has ended the session', async () => {
    store.set('nasaq.session.token', 'b'.repeat(43));
    store.set('nasaq.session.user', JSON.stringify(USER));
    await renderRouter(app);
    expect(await screen.findByText(t('auth.sessionExpired'))).toBeTruthy();
    expect(store.has('nasaq.session.token')).toBe(false);
  });
});

describe('the account screen', () => {
  async function openAccount() {
    saveSignedIn();
    const router = await renderRouter(app);
    await fireEvent.press(await screen.findByRole('button', { name: t('start.account') }));
    expect(await screen.findByText(t('account.dangerTitle'))).toBeTruthy();
    expect(router.getPathname()).toBe('/account');
    return router;
  }

  /** Presses a button of the confirmation dialog the screen opened. */
  async function confirm(label: string) {
    const buttons = jest.mocked(Alert.alert).mock.calls.at(-1)?.[2] ?? [];
    const button = buttons.find((b) => b.text === label);
    if (!button) throw new Error(`No "${label}" button in the dialog`);
    await act(async () => {
      button.onPress?.();
    });
  }

  beforeEach(() => {
    jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  });

  it('shows the number signed in', async () => {
    await openAccount();
    expect(screen.getByText(t('account.phoneValue', { phone: USER.phone }))).toBeTruthy();
  });

  it('signs out of this device', async () => {
    const router = await openAccount();
    await fireEvent.press(screen.getByText(t('auth.signOut')));
    expect(await screen.findByText(t('auth.title'))).toBeTruthy();
    expect(router.getPathname()).toBe('/sign-in');
    expect(store.has('nasaq.session.token')).toBe(false);
  });

  it('signs out of every device after asking first', async () => {
    await openAccount();
    await fireEvent.press(screen.getByText(t('auth.signOutEverywhere')));
    expect(Alert.alert).toHaveBeenCalledWith(
      t('auth.signOutEverywhereTitle'),
      t('auth.signOutEverywhereBody'),
      expect.any(Array),
    );
    expect(server.calls.some((c) => c.path === '/api/auth/sign-out-everywhere')).toBe(false);
    await confirm(t('auth.signOutEverywhere'));
    expect(await screen.findByText(t('auth.signedOutEverywhere'))).toBeTruthy();
  });

  it('deletes the account only after the destructive confirmation', async () => {
    await openAccount();
    await fireEvent.press(screen.getByText(t('auth.deleteAccount')));
    await confirm(t('common.cancel'));
    expect(server.calls.some((c) => c.method === 'DELETE')).toBe(false);

    await fireEvent.press(screen.getByText(t('auth.deleteAccount')));
    await confirm(t('auth.deleteAction'));
    expect(await screen.findByText(t('auth.deleted'))).toBeTruthy();
    expect(server.calls.at(-1)).toMatchObject({ path: '/api/auth/account', method: 'DELETE' });
    expect(store.has('nasaq.session.token')).toBe(false);
  });

  it('keeps the account and shows why when deleting fails', async () => {
    await openAccount();
    server.override((path) =>
      path === '/api/auth/account'
        ? new Response(JSON.stringify({ error: { code: 'X' } }), { status: 500 })
        : undefined,
    );
    await fireEvent.press(screen.getByText(t('auth.deleteAccount')));
    await confirm(t('auth.deleteAction'));
    expect(await screen.findByText(t('auth.errors.server'))).toBeTruthy();
    expect(store.get('nasaq.session.token')).toBe(TOKEN);
  });
});
