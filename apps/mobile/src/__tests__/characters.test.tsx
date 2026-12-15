import type { CharacterView } from '@nasaq/api';
import { t } from '@nasaq/i18n';
import * as SecureStore from 'expo-secure-store';
import { fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { installFakeServer, TOKEN, USER, type FakeServer } from '@/test/fakeServer';
import TabsLayout from '@/app/(tabs)/_layout';
import LibraryScreen from '@/app/(tabs)/library';
import RootLayout from '@/app/_layout';
import AccountScreen from '@/app/(tabs)/account';
import CreditsScreen from '@/app/(tabs)/credits';
import StartScreen from '@/app/(tabs)/index';
import CharactersScreen from '@/app/characters/index';
import CharacterScreen from '@/app/characters/[id]';
import NewIdeaScreen from '@/app/new';
import ProjectScreen from '@/app/project/[id]';
import SignInScreen from '@/app/sign-in';
import VerifyScreen from '@/app/verify';

const app = {
  _layout: RootLayout,
  '(tabs)/_layout': TabsLayout,
  '(tabs)/index': StartScreen,
  '(tabs)/library': LibraryScreen,
  '(tabs)/account': AccountScreen,
  '(tabs)/credits': CreditsScreen,
  'sign-in': SignInScreen,
  verify: VerifyScreen,
  new: NewIdeaScreen,
  'project/[id]': ProjectScreen,
  'characters/index': CharactersScreen,
  'characters/[id]': CharacterScreen,
};

const store = (SecureStore as unknown as { __store: Map<string, string> }).__store;
let server: FakeServer;

const saved = (id: string, name: string, hasLook = false): CharacterView => ({
  id,
  name,
  description: 'رجال بالخمسين، شوارب بيض',
  style: 'realistic',
  hasLook,
  createdAt: '2026-12-15T09:00:00.000Z',
  updatedAt: '2026-12-15T09:00:00.000Z',
});

beforeEach(() => {
  store.clear();
  server = installFakeServer();
  store.set('nasaq.session.token', TOKEN);
  store.set('nasaq.session.user', JSON.stringify(USER));
});

describe('saved characters', () => {
  it('are reached from the library, and a new one is saved and listed', async () => {
    await renderRouter(app, { initialUrl: '/library' });
    await fireEvent.press(await screen.findByText(t('library.characters')));
    expect(await screen.findByText(t('characters.emptyTitle'))).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: t('characters.add') }));
    await fireEvent.press(await screen.findByRole('button', { name: t('characters.save') }));
    expect(await screen.findByText(t('characters.nameEmpty'))).toBeTruthy();
    expect(server.calls.some((c) => c.method === 'POST')).toBe(false);

    await fireEvent.changeText(screen.getByLabelText(t('characters.nameLabel')), 'أبو حسن');
    await fireEvent.changeText(
      screen.getByLabelText(t('characters.descriptionLabel')),
      '  رجال بالخمسين،   چبير  ',
    );
    await fireEvent.press(screen.getByRole('radio', { name: t('characters.styles.cartoon') }));
    await fireEvent.press(screen.getByRole('button', { name: t('characters.save') }));

    expect(await screen.findByText('أبو حسن')).toBeTruthy();
    const call = server.calls.find((c) => c.path === '/api/characters' && c.method === 'POST');
    expect(call?.body).toEqual({
      name: 'أبو حسن',
      description: 'رجال بالخمسين، چبير',
      style: 'cartoon',
    });
    expect(
      screen.getByText(t('characters.row', { style: t('characters.styles.cartoon') })),
    ).toBeTruthy();
  });

  it('keeps a voice picked for a character, and lets it go back to the automatic one', async () => {
    server.characters = [saved('c1', 'أبو حسن')];
    await renderRouter(app, { initialUrl: '/characters/c1' });
    await screen.findByDisplayValue('أبو حسن');
    expect(
      screen.getByRole('radio', { name: t('voices.auto') }).props.accessibilityState,
    ).toMatchObject({
      checked: true,
    });
    await fireEvent.press(screen.getByRole('radio', { name: t('voices.items.old-man') }));
    await fireEvent.press(screen.getByRole('button', { name: t('characters.save') }));
    await waitFor(() => expect(server.characters[0]?.voiceId).toBe('old-man'));
    const call = server.calls.find((c) => c.path === '/api/characters/c1' && c.method === 'PATCH');
    expect(call?.body).toMatchObject({ voiceId: 'old-man' });

    await fireEvent.press(await screen.findByText('أبو حسن'));
    const picked = await screen.findByRole('radio', { name: t('voices.items.old-man') });
    expect(picked.props.accessibilityState).toMatchObject({ checked: true });
    await fireEvent.press(screen.getByRole('radio', { name: t('voices.auto') }));
    await fireEvent.press(screen.getByRole('button', { name: t('characters.save') }));
    await waitFor(() => expect(server.characters[0]?.voiceId).toBeUndefined());
  });

  it('changes one, and deletes it only on a second press', async () => {
    server.characters = [saved('c1', 'أبو حسن', true)];
    await renderRouter(app, { initialUrl: '/characters' });
    await fireEvent.press(await screen.findByText('أبو حسن'));
    const name = await screen.findByDisplayValue('أبو حسن');
    expect(screen.getByText(t('characters.redrawNote'))).toBeTruthy();
    await fireEvent.changeText(name, 'أبو علي');
    await fireEvent.press(screen.getByRole('button', { name: t('characters.save') }));
    expect(await screen.findByText('أبو علي')).toBeTruthy();
    // A new name keeps the look; it is still listed as drawn.
    expect(
      screen.getByText(t('characters.rowDrawn', { style: t('characters.styles.realistic') })),
    ).toBeTruthy();

    await fireEvent.press(screen.getByText('أبو علي'));
    await fireEvent.press(await screen.findByRole('button', { name: t('characters.delete') }));
    expect(server.calls.some((c) => c.method === 'DELETE')).toBe(false);
    await fireEvent.press(screen.getByRole('button', { name: t('characters.deleteConfirm') }));
    expect(await screen.findByText(t('characters.emptyTitle'))).toBeTruthy();
    expect(server.characters).toEqual([]);
  });

  it('are cast in a new idea, two at most', async () => {
    server.characters = [saved('c1', 'أبو حسن'), saved('c2', 'حمودي'), saved('c3', 'أم علي')];
    await renderRouter(app, { initialUrl: '/new?mode=ready' });
    const pick = async (name: string) =>
      fireEvent.press(
        await screen.findByRole('checkbox', {
          name: t('common.pair', { first: name, second: t('characters.styles.realistic') }),
        }),
      );
    await pick('أبو حسن');
    await pick('حمودي');
    await pick('أم علي');
    expect(screen.getByText(t('characters.pickMax'))).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText(t('idea.label')), 'واحد ينتظر الوطنية');
    await fireEvent.press(screen.getByRole('button', { name: t('idea.write') }));
    await waitFor(() =>
      expect(
        server.calls.find((c) => c.path === '/api/projects' && c.method === 'POST')?.body,
      ).toEqual({ idea: 'واحد ينتظر الوطنية', templateId: 'tahshish', castIds: ['c1', 'c2'] }),
    );
  });

  it('are one at most when one person talks to the camera', async () => {
    server.characters = [saved('c1', 'أبو حسن'), saved('c2', 'حمودي')];
    await renderRouter(app, { initialUrl: '/new?mode=ready' });
    const pick = async (name: string) =>
      fireEvent.press(
        await screen.findByRole('checkbox', {
          name: t('common.pair', { first: name, second: t('characters.styles.realistic') }),
        }),
      );
    await pick('أبو حسن');
    await pick('حمودي');
    await fireEvent.press(
      screen.getByRole('radio', {
        name: t('common.pair', {
          first: t('templates.talking.name'),
          second: t('templates.talking.meta'),
        }),
      }),
    );
    expect(screen.getByText(t('characters.pickHintOne'))).toBeTruthy();
    await pick('حمودي');
    expect(screen.getByText(t('characters.pickMaxOne'))).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText(t('idea.label')), 'وحدة تشتكي من المولدة');
    await fireEvent.press(screen.getByRole('button', { name: t('idea.write') }));
    await waitFor(() =>
      expect(
        server.calls.find((c) => c.path === '/api/projects' && c.method === 'POST')?.body,
      ).toEqual({ idea: 'وحدة تشتكي من المولدة', templateId: 'talking', castIds: ['c1'] }),
    );
  });

  it('explains a cast the server refuses', async () => {
    server.characters = [saved('c1', 'أبو حسن')];
    server.override((path, init) =>
      path === '/api/projects' && init.method === 'POST'
        ? new Response(JSON.stringify({ error: { code: 'INVALID_CAST' } }), {
            status: 400,
            headers: { 'content-type': 'application/json' },
          })
        : undefined,
    );
    await renderRouter(app, { initialUrl: '/new?mode=ready' });
    await fireEvent.press(await screen.findByRole('checkbox', { checked: false }));
    await fireEvent.changeText(screen.getByLabelText(t('idea.label')), 'فكرة');
    await fireEvent.press(screen.getByRole('button', { name: t('idea.write') }));
    expect(await screen.findByText(t('characters.errors.INVALID_CAST'))).toBeTruthy();
  });
});
