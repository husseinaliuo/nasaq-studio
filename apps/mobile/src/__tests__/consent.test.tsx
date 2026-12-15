import { AI_CONSENT_VERSION } from '@nasaq/api';
import { t } from '@nasaq/i18n';
import * as SecureStore from 'expo-secure-store';
import { fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import { DRAFT, installFakeServer, TOKEN, USER, type FakeServer } from '@/test/fakeServer';
import TabsLayout from '@/app/(tabs)/_layout';
import AccountScreen from '@/app/(tabs)/account';
import StartScreen from '@/app/(tabs)/index';
import RootLayout from '@/app/_layout';
import ConsentScreen from '@/app/consent';
import NewIdeaScreen from '@/app/new';
import ProjectScreen from '@/app/project/[id]';

const app = {
  _layout: RootLayout,
  '(tabs)/_layout': TabsLayout,
  '(tabs)/index': StartScreen,
  '(tabs)/account': AccountScreen,
  consent: ConsentScreen,
  new: NewIdeaScreen,
  'project/[id]': ProjectScreen,
};

const store = (SecureStore as unknown as { __store: Map<string, string> }).__store;
let server: FakeServer;

beforeEach(() => {
  store.clear();
  server = installFakeServer();
  store.set('nasaq.session.token', TOKEN);
  store.set('nasaq.session.user', JSON.stringify(USER));
});

const writes = () =>
  server.calls.filter((c) => c.path === '/api/projects/text' && c.method === 'POST').length;

describe('consent to the AI providers', () => {
  it('asks before the first scenario, then writes it once they agree', async () => {
    server.consented = false;
    await renderRouter(app, { initialUrl: '/new' });
    await fireEvent.changeText(
      await screen.findByLabelText(t('script.label')),
      'علي: وين الوطنية؟',
    );
    await fireEvent.press(screen.getByRole('button', { name: t('own.write') }));

    expect(await screen.findByText(t('consent.who.body'))).toBeTruthy();
    await fireEvent.press(await screen.findByRole('button', { name: t('consent.agree') }));

    expect(server.calls.find((c) => c.path === '/api/consents/ai')).toMatchObject({
      method: 'POST',
      body: { version: AI_CONSENT_VERSION },
    });
    expect(await screen.findByText(DRAFT.title!)).toBeTruthy();
    // Refused once before they agreed (nothing reached the writer), written once after.
    expect(writes()).toBe(2);
  });

  it('writes nothing when they leave without agreeing', async () => {
    server.consented = false;
    await renderRouter(app, { initialUrl: '/new' });
    await fireEvent.changeText(await screen.findByLabelText(t('script.label')), 'علي: هلو');
    await fireEvent.press(screen.getByRole('button', { name: t('own.write') }));
    await fireEvent.press(await screen.findByRole('button', { name: t('consent.notNow') }));
    expect(await screen.findByLabelText(t('script.label'))).toBeTruthy();
    expect(writes()).toBe(1);
    expect(server.consented).toBe(false);
  });

  it('can be taken back from the account screen', async () => {
    await renderRouter(app, { initialUrl: '/account' });
    await fireEvent.press(await screen.findByText(t('account.aiConsent')));
    expect(await screen.findByText(t('consent.granted'))).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: t('consent.withdraw') }));
    expect(await screen.findByRole('button', { name: t('consent.agree') })).toBeTruthy();
    expect(server.consented).toBe(false);
  });
});
