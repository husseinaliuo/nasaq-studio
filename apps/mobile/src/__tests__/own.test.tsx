import type { CharacterView } from '@nasaq/api';
import { t } from '@nasaq/i18n';
import * as SecureStore from 'expo-secure-store';
import { fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { DRAFT, installFakeServer, TOKEN, USER, type FakeServer } from '@/test/fakeServer';
import TabsLayout from '@/app/(tabs)/_layout';
import RootLayout from '@/app/_layout';
import StartScreen from '@/app/(tabs)/index';
import ConsentScreen from '@/app/consent';
import NewIdeaScreen from '@/app/new';
import ProjectScreen from '@/app/project/[id]';
import SignInScreen from '@/app/sign-in';

const app = {
  _layout: RootLayout,
  '(tabs)/_layout': TabsLayout,
  '(tabs)/index': StartScreen,
  'sign-in': SignInScreen,
  consent: ConsentScreen,
  new: NewIdeaScreen,
  'project/[id]': ProjectScreen,
};

const store = (SecureStore as unknown as { __store: Map<string, string> }).__store;
let server: FakeServer;

const saved = (id: string, name: string): CharacterView => ({
  id,
  name,
  description: 'رجال بالخمسين، شوارب بيض',
  style: 'realistic',
  hasLook: false,
  createdAt: '2026-12-15T10:00:00.000Z',
  updatedAt: '2026-12-15T10:00:00.000Z',
});

const json = (body: unknown, status: number) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

beforeEach(() => {
  store.clear();
  server = installFakeServer();
  store.set('nasaq.session.token', TOKEN);
  store.set('nasaq.session.user', JSON.stringify(USER));
});

const ownCall = () => server.calls.find((c) => c.path === '/api/projects/own');
const write = () => fireEvent.press(screen.getByRole('button', { name: t('own.write') }));

describe('a scenario the user writes', () => {
  it('is the default, and goes to the scenario with the lines as written', async () => {
    await renderRouter(app, { initialUrl: '/new' });
    await fireEvent.changeText(await screen.findByLabelText(t('own.nameFirst')), 'أبو حمودي');
    await fireEvent.changeText(screen.getByLabelText(t('own.nameSecond')), 'حمودي');
    await fireEvent.changeText(screen.getByLabelText(t('own.placeLabel')), 'بيت ببغداد بالصيف');
    await fireEvent.changeText(screen.getByLabelText(t('own.lineLabel', { n: 1 })), 'إجت الوطنية!');
    await fireEvent.changeText(
      screen.getByLabelText(t('own.lineLabel', { n: 2 })),
      'شغّلت المبردة والسبلت والغسالة!',
    );
    await write();
    expect(await screen.findByText(DRAFT.title!)).toBeTruthy();
    expect(ownCall()).toMatchObject({
      method: 'POST',
      body: {
        templateId: 'tahshish',
        place: 'بيت ببغداد بالصيف',
        characters: [{ name: 'أبو حمودي' }, { name: 'حمودي' }],
        lines: [
          { speaker: 'a', line: 'إجت الوطنية!' },
          { speaker: 'b', line: 'شغّلت المبردة والسبلت والغسالة!' },
        ],
      },
    });
  });

  it('sends the voice picked for a new character, and none when left automatic', async () => {
    await renderRouter(app, { initialUrl: '/new' });
    await fireEvent.changeText(await screen.findByLabelText(t('own.nameFirst')), 'أم علي');
    await fireEvent.changeText(screen.getByLabelText(t('own.nameSecond')), 'علي');
    await fireEvent.press(
      screen.getAllByRole('radio', { name: t('voices.items.woman-sharp') })[0]!,
    );
    await fireEvent.changeText(screen.getByLabelText(t('own.placeLabel')), 'مطبخ ببغداد');
    await fireEvent.changeText(screen.getByLabelText(t('own.lineLabel', { n: 1 })), 'وين الغاز؟');
    await fireEvent.changeText(screen.getByLabelText(t('own.lineLabel', { n: 2 })), 'خلص يمة!');
    await write();
    expect(await screen.findByText(DRAFT.title!)).toBeTruthy();
    expect(ownCall()?.body).toMatchObject({
      characters: [{ name: 'أم علي', voiceId: 'woman-sharp' }, { name: 'علي' }],
    });
    expect((ownCall()?.body as { characters: object[] }).characters[1]).not.toHaveProperty(
      'voiceId',
    );
  });

  it('points at what is missing before asking the server', async () => {
    await renderRouter(app, { initialUrl: '/new' });
    await screen.findByLabelText(t('own.placeLabel'));
    await write();
    expect(await screen.findByText(t('own.fixFirst'))).toBeTruthy();
    expect(screen.getByText(t('project.ownProblems.PLACE_EMPTY'))).toBeTruthy();
    expect(screen.getAllByText(t('project.ownProblems.LINE_EMPTY'))).toHaveLength(2);
    expect(
      screen.getByText(t('project.ownProblems.CHARACTER_COUNT', { min: 1, max: 2 })),
    ).toBeTruthy();
    expect(ownCall()).toBeUndefined();
  });

  it('shows what the server found under the line and the name it is about', async () => {
    server.override((path) =>
      path === '/api/projects/own'
        ? json(
            {
              error: {
                code: 'INVALID_OWN',
                problems: [
                  { code: 'NAME_NOT_ARABIC', index: 0 },
                  { code: 'LINE_TOO_LONG', index: 1, needsSeconds: 9.5, seconds: 6, maxWords: 8 },
                ],
              },
            },
            400,
          )
        : undefined,
    );
    await renderRouter(app, { initialUrl: '/new?template=talking' });
    await fireEvent.changeText(await screen.findByLabelText(t('own.nameOnly')), 'Ali');
    await fireEvent.changeText(screen.getByLabelText(t('own.placeLabel')), 'مطبخ');
    await fireEvent.changeText(screen.getByLabelText(t('own.lineLabel', { n: 1 })), 'هلو');
    await fireEvent.changeText(screen.getByLabelText(t('own.lineLabel', { n: 2 })), 'جملة طويلة');
    await write();
    expect(await screen.findByText(t('project.ownProblems.NAME_NOT_ARABIC'))).toBeTruthy();
    expect(
      screen.getByText(t('project.ownProblems.LINE_TOO_LONG', { needs: 9.5, seconds: 6, max: 8 })),
    ).toBeTruthy();
    // One person talking: nobody to pick for each line.
    expect(screen.queryByRole('radiogroup')).toBeNull();
  });

  it('casts a saved character, lets the user pick who says each line, and adds lines', async () => {
    server.characters = [saved('c1', 'أبو جاسم')];
    await renderRouter(app, { initialUrl: '/new' });
    await fireEvent.press(await screen.findByRole('checkbox', { name: /أبو جاسم/u }));
    // The saved one is the first character, so only the second is typed in.
    expect(screen.queryByLabelText(t('own.nameFirst'))).toBeNull();
    await fireEvent.changeText(screen.getByLabelText(t('own.nameSecond')), 'جاسم');
    await fireEvent.changeText(screen.getByLabelText(t('own.placeLabel')), 'محل خضرة');
    await fireEvent.press(screen.getByRole('button', { name: t('own.addLine') }));
    await fireEvent.changeText(screen.getByLabelText(t('own.lineLabel', { n: 1 })), 'بيش الطماطة؟');
    await fireEvent.changeText(screen.getByLabelText(t('own.lineLabel', { n: 2 })), 'بألفين.');
    await fireEvent.changeText(
      screen.getByLabelText(t('own.lineLabel', { n: 3 })),
      'البارحة بألف!',
    );
    // The third line goes to the first character.
    await fireEvent.press(screen.getAllByRole('radio', { name: 'أبو جاسم' })[2]!);
    await write();
    await waitFor(() => expect(ownCall()).toBeTruthy());
    expect(ownCall()!.body).toMatchObject({
      characters: [{ castId: 'c1' }, { name: 'جاسم' }],
      lines: [
        { speaker: 'a', line: 'بيش الطماطة؟' },
        { speaker: 'b', line: 'بألفين.' },
        { speaker: 'a', line: 'البارحة بألف!' },
      ],
    });
  });

  it('stops adding lines at the template limit and can remove the extra ones', async () => {
    await renderRouter(app, { initialUrl: '/new?template=talking' });
    await fireEvent.press(await screen.findByRole('button', { name: t('own.addLine') }));
    expect(screen.queryByRole('button', { name: t('own.addLine') })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: t('own.removeLine', { n: 3 }) }));
    expect(screen.queryByLabelText(t('own.lineLabel', { n: 3 }))).toBeNull();
    expect(screen.getByRole('button', { name: t('own.addLine') })).toBeTruthy();
  });

  it('asks for consent first, then writes it on the way back', async () => {
    server.consented = false;
    await renderRouter(app, { initialUrl: '/new?template=talking' });
    await fireEvent.changeText(await screen.findByLabelText(t('own.nameOnly')), 'أم علي');
    await fireEvent.changeText(screen.getByLabelText(t('own.placeLabel')), 'مطبخ');
    await fireEvent.changeText(screen.getByLabelText(t('own.lineLabel', { n: 1 })), 'گطعوها!');
    await fireEvent.changeText(screen.getByLabelText(t('own.lineLabel', { n: 2 })), 'صيانة!');
    await write();
    expect(await screen.findByText(t('consent.who.body'))).toBeTruthy();
    await fireEvent.press(await screen.findByRole('button', { name: t('consent.agree') }));
    expect(await screen.findByText(DRAFT.title!)).toBeTruthy();
    // Refused once before they agreed (nothing reached a model), written once after.
    expect(server.calls.filter((c) => c.path === '/api/projects/own')).toHaveLength(2);
  });

  it('suggests the Iraqi word when a line has a fusha one, without blocking', async () => {
    await renderRouter(app, { initialUrl: '/new' });
    await fireEvent.changeText(
      await screen.findByLabelText(t('own.lineLabel', { n: 1 })),
      'ماذا تريد الآن؟',
    );
    expect(screen.getByText(t('own.fushaHint', { word: 'ماذا', say: 'شنو' }))).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText(t('own.lineLabel', { n: 1 })), 'شتريد هسه؟');
    expect(screen.queryByText(t('own.fushaHint', { word: 'ماذا', say: 'شنو' }))).toBeNull();
  });

  it('still offers the ready-made scenario', async () => {
    await renderRouter(app, { initialUrl: '/new' });
    await fireEvent.press(await screen.findByRole('radio', { name: /سيناريو جاهز/u }));
    expect(screen.getByLabelText(t('idea.label'))).toBeTruthy();
    expect(screen.getByRole('button', { name: t('idea.write') })).toBeTruthy();
  });
});
