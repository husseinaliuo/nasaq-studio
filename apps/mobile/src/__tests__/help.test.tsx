import { SUPPORT_EMAIL } from '@nasaq/api';
import { t } from '@nasaq/i18n';
import * as SecureStore from 'expo-secure-store';
import { fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import { Linking } from 'react-native';
import { installFakeServer, TOKEN, USER } from '@/test/fakeServer';
import TabsLayout from '@/app/(tabs)/_layout';
import AccountScreen from '@/app/(tabs)/account';
import StartScreen from '@/app/(tabs)/index';
import RootLayout from '@/app/_layout';
import HelpScreen from '@/app/help';
import SignInScreen from '@/app/sign-in';

const app = {
  _layout: RootLayout,
  '(tabs)/_layout': TabsLayout,
  '(tabs)/index': StartScreen,
  '(tabs)/account': AccountScreen,
  'sign-in': SignInScreen,
  help: HelpScreen,
};

const store = (SecureStore as unknown as { __store: Map<string, string> }).__store;

beforeEach(() => {
  store.clear();
  installFakeServer();
});

afterEach(() => jest.restoreAllMocks());

describe('help and support', () => {
  it('opens from the sign-in screen, before any code arrives', async () => {
    await renderRouter(app, { initialUrl: '/sign-in' });
    await fireEvent.press(await screen.findByRole('button', { name: t('auth.needHelp') }));
    expect(await screen.findByText(t('help.questions.credits.q'))).toBeTruthy();
    expect(screen.getByText(t('help.email', { email: SUPPORT_EMAIL }))).toBeTruthy();
  });

  it('opens from the account and writes to the team by email', async () => {
    store.set('nasaq.session.token', TOKEN);
    store.set('nasaq.session.user', JSON.stringify(USER));
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await renderRouter(app, { initialUrl: '/account' });
    await fireEvent.press(await screen.findByRole('link', { name: t('account.help') }));
    await fireEvent.press(await screen.findByRole('button', { name: t('help.contactAction') }));
    expect(open).toHaveBeenCalledWith(
      `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(t('help.mailSubject'))}`,
    );
    expect(screen.queryByText(t('help.mailFailed', { email: SUPPORT_EMAIL }))).toBeNull();
  });

  it('shows the address when no mail app opens', async () => {
    jest.spyOn(Linking, 'openURL').mockRejectedValue(new Error('no mail app'));
    await renderRouter(app, { initialUrl: '/help' });
    await fireEvent.press(await screen.findByRole('button', { name: t('help.contactAction') }));
    expect(await screen.findByText(t('help.mailFailed', { email: SUPPORT_EMAIL }))).toBeTruthy();
  });
});
