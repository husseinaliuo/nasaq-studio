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

const SCRIPT = 'أبو حمودي: إجت الوطنية!\nحمودي: شغّلت المبردة والسبلت والغسالة!';
const json = (body: unknown, status: number) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

async function writeScript(script = SCRIPT) {
  await renderRouter(app, { initialUrl: '/new' });
  await fireEvent.changeText(await screen.findByLabelText(t('script.label')), script);
  await fireEvent.press(screen.getByRole('button', { name: t('own.write') }));
}

describe('a new video', () => {
  it('is reached from the start screen', async () => {
    await renderRouter(app);
    await fireEvent.press(await screen.findByRole('button', { name: t('tabs.create') }));
    expect(await screen.findByLabelText(t('script.label'))).toBeTruthy();
  });

  it('becomes a scenario with its lines and what each choice costs', async () => {
    await writeScript();
    expect(await screen.findByText(DRAFT.title!)).toBeTruthy();
    expect(screen.getByDisplayValue('شغّلت المبردة والسبلت والغسالة!')).toBeTruthy();
    expect(screen.getByText(t('project.tiers.fast'))).toBeTruthy();
    expect(screen.getByText(t('credits.balanceValue', { count: 14 }))).toBeTruthy();
    // 20 credits is more than the 16 the user has.
    expect(screen.getByText(t('project.notEnough'))).toBeTruthy();
    const call = server.calls.find((c) => c.path === '/api/projects/text');
    expect(call).toMatchObject({ method: 'POST', body: { text: expect.any(String) } });
  });

  it('asks for a scenario before writing', async () => {
    await renderRouter(app, { initialUrl: '/new' });
    await screen.findByLabelText(t('script.label'));
    await fireEvent.press(screen.getByRole('button', { name: t('own.write') }));
    expect(await screen.findByText(t('script.problems.SCRIPT_EMPTY'))).toBeTruthy();
    expect(server.calls.some((c) => c.path.startsWith('/api/projects'))).toBe(false);
  });

  it('says why when the scenario is refused', async () => {
    server.override((path) =>
      path === '/api/projects/text'
        ? json(
            {
              error: {
                code: 'SCENARIO_REFUSED',
                project: { ...DRAFT, status: 'refused', refusalReason: 'real_person', shots: [] },
              },
            },
            422,
          )
        : undefined,
    );
    await writeScript('مطرب مشهور: هلو');
    expect(await screen.findByText(t('project.refusal.real_person'))).toBeTruthy();
  });

  it('explains the daily limit', async () => {
    server.override((path) =>
      path === '/api/projects/text'
        ? json({ error: { code: 'TOO_MANY_SCENARIOS' } }, 429)
        : undefined,
    );
    await writeScript();
    expect(await screen.findByText(t('project.errors.TOO_MANY_SCENARIOS'))).toBeTruthy();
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
