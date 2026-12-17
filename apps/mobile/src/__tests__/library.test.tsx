import { formatDate, t } from '@nasaq/i18n';
import type { ProjectSummary } from '@nasaq/api';
import * as SecureStore from 'expo-secure-store';
import { fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import { DRAFT, installFakeServer, TOKEN, USER, type FakeServer } from '@/test/fakeServer';
import TabsLayout from '@/app/(tabs)/_layout';
import LibraryScreen from '@/app/(tabs)/library';
import RootLayout from '@/app/_layout';
import AccountScreen from '@/app/(tabs)/account';
import CreditsScreen from '@/app/(tabs)/credits';
import StartScreen from '@/app/(tabs)/index';
import NewIdeaScreen from '@/app/new';
import ProjectScreen from '@/app/project/[id]';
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
  new: NewIdeaScreen,
  'project/[id]': ProjectScreen,
};

const store = (SecureStore as unknown as { __store: Map<string, string> }).__store;
let server: FakeServer;

const SAVED: ProjectSummary[] = [
  {
    id: DRAFT.id,
    idea: DRAFT.idea,
    templateId: 'tahshish',
    status: 'draft',
    title: DRAFT.title,
    totalSeconds: 15,
    createdAt: '2026-12-15T10:00:00.000Z',
  },
  {
    id: 'p0',
    idea: 'فكرة ما اكتملت',
    templateId: 'talking',
    status: 'failed',
    createdAt: '2026-12-14T10:00:00.000Z',
  },
];

beforeEach(() => {
  store.clear();
  server = installFakeServer();
  store.set('nasaq.session.token', TOKEN);
  store.set('nasaq.session.user', JSON.stringify(USER));
});

describe('the library', () => {
  it('lists every scenario with its state, and a row opens it', async () => {
    server.projects = SAVED;
    await renderRouter(app, { initialUrl: '/library' });
    // Each poster says its state in a badge and its day under the title, and is read out whole.
    const row = t('library.row', {
      status: t('library.status.draft'),
      date: formatDate(new Date(SAVED[0]!.createdAt)),
    });
    expect(
      await screen.findByLabelText(t('common.pair', { first: DRAFT.title!, second: row })),
    ).toBeTruthy();
    expect(screen.getAllByText(t('library.status.draft')).length).toBeGreaterThan(0);
    expect(screen.getByText(formatDate(new Date(SAVED[0]!.createdAt)))).toBeTruthy();
    // A scenario without a title yet goes by its idea.
    expect(screen.getByText('فكرة ما اكتملت')).toBeTruthy();
    expect(screen.getAllByText(t('library.status.failed')).length).toBeGreaterThan(0);
    const call = server.calls.find((c) => c.path === '/api/projects');
    expect(call).toMatchObject({ method: 'GET', auth: `Bearer ${TOKEN}` });

    await fireEvent.press(screen.getByText(DRAFT.title!));
    expect(await screen.findByDisplayValue('شغّلت المبردة والسبلت والغسالة!')).toBeTruthy();
  });

  it('points to the first video when there is nothing yet', async () => {
    await renderRouter(app, { initialUrl: '/library' });
    expect(await screen.findByText(t('library.emptyTitle'))).toBeTruthy();
    await fireEvent.press(screen.getByText(t('start.newProject')));
    expect(await screen.findByLabelText(t('script.label'))).toBeTruthy();
  });

  it('says why and offers a retry when the list cannot load', async () => {
    let failing = true;
    server.override((path, init) =>
      path === '/api/projects' && (init.method ?? 'GET') === 'GET' && failing
        ? new Response(JSON.stringify({ error: { code: 'SERVER' } }), { status: 500 })
        : undefined,
    );
    server.projects = SAVED;
    await renderRouter(app, { initialUrl: '/library' });
    const retry = await screen.findByText(t('library.retry'));
    expect(screen.queryByText(DRAFT.title!)).toBeNull();
    failing = false;
    await fireEvent.press(retry);
    expect(await screen.findByText(DRAFT.title!)).toBeTruthy();
  });

  it('is one tap away from the start screen, which shows the newest scenarios', async () => {
    server.projects = SAVED;
    await renderRouter(app);
    expect(await screen.findByText(t('start.recentTitle'))).toBeTruthy();
    expect(screen.getByText(DRAFT.title!)).toBeTruthy();
    await fireEvent.press(screen.getByText(t('tabs.library')));
    expect(await screen.findByText('فكرة ما اكتملت')).toBeTruthy();
  });
});
