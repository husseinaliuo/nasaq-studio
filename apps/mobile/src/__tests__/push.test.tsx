import { t } from '@nasaq/i18n';
import * as SecureStore from 'expo-secure-store';
import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { DRAFT, installFakeServer, TOKEN, USER, type FakeServer } from '@/test/fakeServer';
import TabsLayout from '@/app/(tabs)/_layout';
import AccountScreen from '@/app/(tabs)/account';
import CreditsScreen from '@/app/(tabs)/credits';
import LibraryScreen from '@/app/(tabs)/library';
import StartScreen from '@/app/(tabs)/index';
import RootLayout from '@/app/_layout';
import GenerationScreen from '@/app/generation/[id]';
import NewIdeaScreen from '@/app/new';
import ProjectScreen from '@/app/project/[id]';
import SignInScreen from '@/app/sign-in';
import { onTap, phonePush } from '@/push/device';
import { pushTarget } from '@/push';

const app = {
  _layout: RootLayout,
  '(tabs)/_layout': TabsLayout,
  '(tabs)/index': StartScreen,
  '(tabs)/library': LibraryScreen,
  '(tabs)/account': AccountScreen,
  '(tabs)/credits': CreditsScreen,
  'sign-in': SignInScreen,
  new: NewIdeaScreen,
  'project/[id]': ProjectScreen,
  'generation/[id]': GenerationScreen,
};

const PHONE = 'ExponentPushToken[phone1234567890]';
const store = (SecureStore as unknown as { __store: Map<string, string> }).__store;
const askedWith = () => (phonePush as jest.Mock).mock.calls.map((c) => c[0] as boolean);
const pushCalls = () => server.calls.filter((c) => c.path === '/api/push/token');
let server: FakeServer;

beforeEach(() => {
  store.clear();
  server = installFakeServer();
  store.set('nasaq.session.token', TOKEN);
  store.set('nasaq.session.user', JSON.stringify(USER));
  (phonePush as jest.Mock).mockReset().mockResolvedValue(null);
  (onTap as jest.Mock).mockReset().mockReturnValue(() => undefined);
});

describe('"your video is ready" notifications', () => {
  it('asks the phone when a video starts, and gives the server its token', async () => {
    (phonePush as jest.Mock).mockImplementation(async (ask: boolean) =>
      ask ? { token: PHONE, platform: 'android' } : null,
    );
    await renderRouter(app, { initialUrl: `/project/${DRAFT.id}` });
    // At launch only a phone that already allowed is refreshed: nothing is asked yet.
    await waitFor(() => expect(askedWith()).toEqual([false]));
    expect(pushCalls()).toEqual([]);

    await fireEvent.press(
      await screen.findByRole('button', { name: t('project.generateFor', { count: 14 }) }),
    );
    await waitFor(() =>
      expect(pushCalls()).toEqual([
        expect.objectContaining({
          method: 'POST',
          body: { token: PHONE, platform: 'android' },
          auth: `Bearer ${TOKEN}`,
        }),
      ]),
    );
    expect(askedWith()).toEqual([false, true]);
    expect(store.get('nasaq.push.token')).toBe(PHONE);
    expect(await screen.findByText(t('generation.steps.image'))).toBeTruthy();
  });

  it('makes the video all the same when the user says no', async () => {
    await renderRouter(app, { initialUrl: `/project/${DRAFT.id}` });
    await fireEvent.press(
      await screen.findByRole('button', { name: t('project.generateFor', { count: 14 }) }),
    );
    expect(await screen.findByText(t('generation.steps.image'))).toBeTruthy();
    expect(askedWith()).toContain(true);
    expect(pushCalls()).toEqual([]);
  });

  it('opens the project of a tapped notification', async () => {
    let tap: ((data: unknown) => void) | undefined;
    (onTap as jest.Mock).mockImplementation((handler: (data: unknown) => void) => {
      tap = handler;
      return () => undefined;
    });
    const router = await renderRouter(app);
    await waitFor(() => expect(tap).toBeDefined());
    await act(async () => tap!({ kind: 'generation', projectId: DRAFT.id, generationId: 'g1' }));
    await waitFor(() => expect(router.getPathname()).toBe(`/project/${DRAFT.id}`));
  });

  it('stops the notifications on sign-out, before the session ends', async () => {
    store.set('nasaq.push.token', PHONE);
    const router = await renderRouter(app);
    await fireEvent.press(await screen.findByRole('button', { name: t('start.account') }));
    await fireEvent.press(await screen.findByText(t('auth.signOut')));
    await waitFor(() => expect(router.getPathname()).toBe('/sign-in'));
    const removal = server.calls.findIndex((c) => c.path === '/api/push/token');
    const signOut = server.calls.findIndex((c) => c.path === '/api/auth/sign-out');
    expect(server.calls[removal]).toMatchObject({
      method: 'DELETE',
      body: { token: PHONE },
      auth: `Bearer ${TOKEN}`,
    });
    expect(removal).toBeLessThan(signOut);
    expect(store.has('nasaq.push.token')).toBe(false);
  });

  it('opens only what our own notifications carry', () => {
    expect(pushTarget({ kind: 'generation', projectId: 'p1', generationId: 'g1' })).toEqual({
      kind: 'generation',
      projectId: 'p1',
      generationId: 'g1',
    });
    expect(pushTarget({ kind: 'other', projectId: 'p1', generationId: 'g1' })).toBeNull();
    expect(pushTarget({ kind: 'generation', projectId: '../x', generationId: 'g1' })).toBeNull();
    expect(pushTarget(null)).toBeNull();
    expect(pushTarget('p1')).toBeNull();
  });
});

describe('notifications from the team', () => {
  it.each([
    ['home', '/'],
    ['new', '/new'],
    ['credits', '/credits'],
  ] as const)('opens the screen a tapped one names: %s', async (name, path) => {
    let tap: ((data: unknown) => void) | undefined;
    (onTap as jest.Mock).mockImplementation((handler: (data: unknown) => void) => {
      tap = handler;
      return () => undefined;
    });
    const router = await renderRouter(app, { initialUrl: '/library' });
    await waitFor(() => expect(tap).toBeDefined());
    await act(async () => tap!({ kind: 'announcement', id: 'a1-b2', screen: name }));
    await waitFor(() => expect(router.getPathname()).toBe(path));
  });

  it('reads only the screens it knows', () => {
    expect(pushTarget({ kind: 'announcement', id: 'a1', screen: 'credits' })).toEqual({
      kind: 'announcement',
      id: 'a1',
      screen: 'credits',
    });
    expect(pushTarget({ kind: 'announcement', id: 'a1', screen: 'admin' })).toBeNull();
    expect(pushTarget({ kind: 'announcement', id: '../x', screen: 'home' })).toBeNull();
    expect(pushTarget({ kind: 'announcement', screen: 'home' })).toBeNull();
  });
});

describe('offers by notification', () => {
  const offers = () => screen.findByRole('switch', { name: t('account.offers') });
  const saves = () =>
    server.calls.filter((c) => c.path === '/api/push/preferences' && c.method === 'PUT');
  // The phone's own switch tells screen readers whether it is on and whether it can be used.
  const ready = async () => {
    const toggle = await offers();
    await waitFor(() => expect(toggle.props.disabled).toBe(false));
    return toggle;
  };

  it('stays off until the user turns it on, and asks the phone first', async () => {
    (phonePush as jest.Mock).mockImplementation(async (ask: boolean) =>
      ask ? { token: PHONE, platform: 'ios' } : null,
    );
    await renderRouter(app, { initialUrl: '/account' });
    const toggle = await ready();
    expect(toggle.props.value).toBe(false);

    await act(async () => fireEvent(toggle, 'valueChange', true));
    await waitFor(() =>
      expect(saves()).toEqual([expect.objectContaining({ body: { offers: true } })]),
    );
    expect(askedWith()).toEqual([false, true]);
    expect(pushCalls()).toEqual([
      expect.objectContaining({ method: 'POST', body: { token: PHONE, platform: 'ios' } }),
    ]);
    expect(server.offers).toBe(true);
    expect((await offers()).props.value).toBe(true);
  });

  it('says how to let notifications through when the phone blocks them, and saves nothing', async () => {
    await renderRouter(app, { initialUrl: '/account' });
    await act(async () => fireEvent(await ready(), 'valueChange', true));
    expect(await screen.findByText(t('account.offersBlocked'))).toBeTruthy();
    expect(saves()).toEqual([]);
    expect(server.offers).toBe(false);
    expect((await offers()).props.value).toBe(false);
  });

  it('turns them off without asking the phone anything', async () => {
    server.offers = true;
    await renderRouter(app, { initialUrl: '/account' });
    const toggle = await ready();
    expect(toggle.props.value).toBe(true);
    await act(async () => fireEvent(toggle, 'valueChange', false));
    await waitFor(() => expect(server.offers).toBe(false));
    expect(askedWith()).toEqual([false]);
    expect((await offers()).props.value).toBe(false);
  });

  it('keeps the choice as it was, and says so, when the server does not save it', async () => {
    server.offers = true;
    server.override((path, init) =>
      path === '/api/push/preferences' && init.method === 'PUT'
        ? new Response(JSON.stringify({ error: { code: 'INTERNAL' } }), { status: 500 })
        : undefined,
    );
    await renderRouter(app, { initialUrl: '/account' });
    await act(async () => fireEvent(await ready(), 'valueChange', false));
    expect(await screen.findByText(t('account.offersFailed'))).toBeTruthy();
    expect(server.offers).toBe(true);
    expect((await offers()).props.value).toBe(true);
  });
});
