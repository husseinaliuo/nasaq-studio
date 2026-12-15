import { t } from '@nasaq/i18n';
import { act, fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import { installFakeServer, type FakeServer } from '@/test/fakeServer';
import TabsLayout from '@/app/(tabs)/_layout';
import CreditsScreen from '@/app/(tabs)/credits';
import LibraryScreen from '@/app/(tabs)/library';
import RootLayout from '@/app/_layout';
import AccountScreen from '@/app/(tabs)/account';
import StartScreen from '@/app/(tabs)/index';
import SignInScreen from '@/app/sign-in';
import VerifyScreen from '@/app/verify';
import { RESEND_AFTER } from '@/session';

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

let server: FakeServer;

beforeEach(() => {
  jest.useFakeTimers();
  server = installFakeServer();
});

afterEach(() => {
  jest.useRealTimers();
});

it('waits a minute before another code can be asked for, then sends a new one', async () => {
  await renderRouter(app);
  await fireEvent.changeText(await screen.findByTestId('phone-input'), '07701234567');
  await fireEvent.press(screen.getByRole('checkbox', { name: t('auth.agreeLabel') }));
  await fireEvent.press(screen.getByText(t('auth.sendCode')));
  expect(await screen.findByText(t('auth.resendIn', { seconds: RESEND_AFTER }))).toBeTruthy();
  expect(screen.queryByText(t('auth.resend'))).toBeNull();

  for (let i = 0; i < RESEND_AFTER; i++) {
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
  }
  await fireEvent.press(screen.getByText(t('auth.resend')));
  expect(await screen.findByText(t('auth.resent'))).toBeTruthy();
  expect(server.calls.filter((c) => c.path === '/api/auth/code')).toHaveLength(2);
  // And the wait starts again.
  expect(screen.getByText(t('auth.resendIn', { seconds: RESEND_AFTER }))).toBeTruthy();
});
