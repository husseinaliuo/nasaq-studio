import { t } from '@nasaq/i18n';
import * as SecureStore from 'expo-secure-store';
import { fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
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

beforeEach(() => {
  store.clear();
  server = installFakeServer();
  store.set('nasaq.session.token', TOKEN);
  store.set('nasaq.session.user', JSON.stringify(USER));
});

async function writeIdea(idea = 'واحد ينتظر الوطنية بعز الصيف') {
  await renderRouter(app, { initialUrl: '/new?mode=ready' });
  await fireEvent.changeText(await screen.findByLabelText(t('idea.label')), idea);
  await fireEvent.press(screen.getByRole('button', { name: t('idea.write') }));
}

describe('a new idea', () => {
  it('is reached from the start screen', async () => {
    await renderRouter(app);
    await fireEvent.press(await screen.findByText(t('start.newProject')));
    expect(await screen.findByLabelText(t('own.placeLabel'))).toBeTruthy();
  });

  it('becomes a scenario with its lines and what each choice costs', async () => {
    await writeIdea();
    expect(await screen.findByText(DRAFT.title!)).toBeTruthy();
    expect(screen.getByDisplayValue('شغّلت المبردة والسبلت والغسالة!')).toBeTruthy();
    expect(screen.getByText(t('project.tiers.fast'))).toBeTruthy();
    expect(screen.getByText(t('credits.balanceValue', { count: 14 }))).toBeTruthy();
    // 20 credits is more than the 16 the user has.
    expect(screen.getByText(t('project.notEnough'))).toBeTruthy();
    const call = server.calls.find((c) => c.path === '/api/projects');
    expect(call).toMatchObject({ method: 'POST', body: { idea: 'واحد ينتظر الوطنية بعز الصيف' } });
  });

  it('asks for an idea before writing, and keeps it short', async () => {
    await renderRouter(app, { initialUrl: '/new?mode=ready' });
    await fireEvent.press(await screen.findByRole('button', { name: t('idea.write') }));
    expect(await screen.findByText(t('idea.empty'))).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText(t('idea.label')), 'ب'.repeat(301));
    expect(screen.getByText(t('idea.tooLong', { max: 300 }))).toBeTruthy();
    expect(server.calls.some((c) => c.path === '/api/projects')).toBe(false);
  });

  it('says why when the idea is refused', async () => {
    server.writeEvents = [
      {
        type: 'error',
        code: 'SCENARIO_REFUSED',
        project: { ...DRAFT, status: 'refused', refusalReason: 'real_person', shots: [] },
      },
    ];
    await writeIdea('نكتة عن مطرب مشهور');
    expect(await screen.findByText(t('project.refusal.real_person'))).toBeTruthy();
  });

  it('explains the daily limit', async () => {
    server.override((path) =>
      path === '/api/projects'
        ? new Response(JSON.stringify({ error: { code: 'TOO_MANY_SCENARIOS' } }), {
            status: 429,
            headers: { 'content-type': 'application/json' },
          })
        : undefined,
    );
    await writeIdea();
    expect(await screen.findByText(t('project.errors.TOO_MANY_SCENARIOS'))).toBeTruthy();
  });

  it('says so when the connection drops while writing', async () => {
    server.writeEvents = [{ type: 'started', id: 'p1' }];
    await writeIdea();
    expect(await screen.findByText(t('auth.errors.network'))).toBeTruthy();
  });
});

describe('a scenario', () => {
  it('saves a changed line', async () => {
    await renderRouter(app, { initialUrl: '/project/p1' });
    const field = await screen.findByDisplayValue('إجت وشافتنا، ورجعت.');
    await fireEvent.changeText(field, 'إجت، وراحت.');
    await fireEvent.press(screen.getByRole('button', { name: t('project.save') }));
    expect(await screen.findByText(t('project.saved'))).toBeTruthy();
    const call = server.calls.find((c) => c.path === '/api/projects/p1/lines');
    expect(call).toMatchObject({
      method: 'PATCH',
      body: { lines: [{ n: 4, line: 'إجت، وراحت.' }] },
    });
  });

  it('shows what is wrong with a line the server refuses', async () => {
    server.override((path) =>
      path === '/api/projects/p1/lines'
        ? new Response(
            JSON.stringify({
              error: {
                code: 'INVALID_LINES',
                problems: [{ n: 2, code: 'TOO_LONG', needsSeconds: 6.1, seconds: 4, maxWords: 5 }],
              },
            }),
            { status: 400, headers: { 'content-type': 'application/json' } },
          )
        : undefined,
    );
    await renderRouter(app, { initialUrl: '/project/p1' });
    await fireEvent.changeText(
      await screen.findByDisplayValue('شغّلت المبردة والسبلت والغسالة!'),
      'شغّلت المبردة والسبلت والغسالة والثلاجة والتلفزيون!',
    );
    await fireEvent.press(screen.getByRole('button', { name: t('project.save') }));
    expect(
      await screen.findByText(t('project.problems.TOO_LONG', { needs: 6.1, seconds: 4, max: 5 })),
    ).toBeTruthy();
    expect(screen.getByText(t('project.errors.INVALID_LINES'))).toBeTruthy();
  });

  it('warns while typing when a line has more words than its shot holds', async () => {
    await renderRouter(app, { initialUrl: '/project/p1' });
    await fireEvent.changeText(
      await screen.findByDisplayValue('إجت وشافتنا، ورجعت.'),
      'وحدة ثنين ثلاثة أربعة خمسة ستة',
    );
    await waitFor(() =>
      expect(screen.getAllByText(t('project.words', { count: 6, max: 5 })).length).toBe(1),
    );
  });
});
