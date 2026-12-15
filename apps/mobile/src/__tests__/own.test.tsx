import type { CharacterView } from '@nasaq/api';
import { t } from '@nasaq/i18n';
import * as SecureStore from 'expo-secure-store';
import { fireEvent, renderRouter, screen } from 'expo-router/testing-library';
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

const typeScript = async (text: string) =>
  fireEvent.changeText(await screen.findByLabelText(t('script.label')), text);

describe('a scenario the user writes in one box', () => {
  it('goes to the scenario with the lines as written, two people talking', async () => {
    await renderRouter(app, { initialUrl: '/new' });
    await typeScript(
      'المكان: بيت ببغداد بالصيف\nأبو حمودي: إجت الوطنية!\nحمودي: شغّلت المبردة والسبلت والغسالة!',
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

  it('takes as many people as the customer writes, in the order they first speak', async () => {
    await renderRouter(app, { initialUrl: '/new' });
    await typeScript(
      'أبو علي: منو شغّل المبردة؟\nأم علي: مو آني.\nزينب: آني بس شحنت الموبايل!\nأبو علي: يا ربي.',
    );
    await write();
    expect(await screen.findByText(DRAFT.title!)).toBeTruthy();
    expect(ownCall()).toMatchObject({
      body: {
        templateId: 'tahshish',
        characters: [{ name: 'أبو علي' }, { name: 'أم علي' }, { name: 'زينب' }],
        lines: [
          { speaker: 'a', line: 'منو شغّل المبردة؟' },
          { speaker: 'b', line: 'مو آني.' },
          { speaker: 'c', line: 'آني بس شحنت الموبايل!' },
          { speaker: 'a', line: 'يا ربي.' },
        ],
      },
    });
  });

  it('makes one person talking to the camera, with no place, voice or style to pick', async () => {
    await renderRouter(app, { initialUrl: '/new' });
    await typeScript('أم علي: گطعوها!\nأم علي: صيانة،\nگالوا ساعتين!');
    expect(screen.queryByRole('radio')).toBeNull();
    await write();
    expect(await screen.findByText(DRAFT.title!)).toBeTruthy();
    expect(ownCall()!.body).toEqual({
      templateId: 'talking',
      place: '',
      characters: [{ name: 'أم علي' }],
      lines: [
        { speaker: 'a', line: 'گطعوها!' },
        { speaker: 'a', line: 'صيانة، گالوا ساعتين!' },
      ],
    });
  });

  it('points at the row to fix before asking the server', async () => {
    await renderRouter(app, { initialUrl: '/new' });
    await screen.findByLabelText(t('script.label'));
    await write();
    expect(await screen.findByText(t('own.fixFirst'))).toBeTruthy();
    expect(screen.getByText(t('script.problems.SCRIPT_EMPTY'))).toBeTruthy();

    await typeScript('هلو شلونك\nعلي: هلو\nحسن: زين\nزينب: وآني؟\nسارة: هلا\nعمر: يلا\nنور: باي');
    await write();
    expect(
      await screen.findByText(
        t('script.row', { row: 1, message: t('script.problems.NO_SPEAKER') }),
      ),
    ).toBeTruthy();
    expect(
      screen.getByText(
        t('script.row', { row: 7, message: t('script.problems.TOO_MANY_PEOPLE', { max: 5 }) }),
      ),
    ).toBeTruthy();
    expect(ownCall()).toBeUndefined();
  });

  it('shows what the server found next to the row and the name it is about', async () => {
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
    await renderRouter(app, { initialUrl: '/new' });
    await typeScript('Ali: هلو\n\nAli: جملة طويلة');
    await write();
    expect(
      await screen.findByText(
        t('script.named', { name: 'Ali', message: t('project.ownProblems.NAME_NOT_ARABIC') }),
      ),
    ).toBeTruthy();
    expect(
      screen.getByText(
        t('script.row', {
          row: 3,
          message: t('project.ownProblems.LINE_TOO_LONG', { needs: 9.5, seconds: 6, max: 8 }),
        }),
      ),
    ).toBeTruthy();
  });

  it('keeps the look of a saved character whose name is in the scenario', async () => {
    server.characters = [saved('c1', 'أبو جاسم')];
    await renderRouter(app, { initialUrl: '/new' });
    await typeScript('أبو جاسم: بيش الطماطة؟\nجاسم: بألفين.\nأبو جاسم: البارحة بألف!');
    await write();
    expect(await screen.findByText(DRAFT.title!)).toBeTruthy();
    expect(ownCall()!.body).toMatchObject({
      characters: [{ castId: 'c1' }, { name: 'جاسم' }],
      lines: [
        { speaker: 'a', line: 'بيش الطماطة؟' },
        { speaker: 'b', line: 'بألفين.' },
        { speaker: 'a', line: 'البارحة بألف!' },
      ],
    });
  });

  it('asks for consent first, then writes it on the way back', async () => {
    server.consented = false;
    await renderRouter(app, { initialUrl: '/new' });
    await typeScript('أم علي: گطعوها!\nأم علي: صيانة!');
    await write();
    expect(await screen.findByText(t('consent.who.body'))).toBeTruthy();
    await fireEvent.press(await screen.findByRole('button', { name: t('consent.agree') }));
    expect(await screen.findByText(DRAFT.title!)).toBeTruthy();
    // Refused once before they agreed (nothing reached a model), written once after.
    expect(server.calls.filter((c) => c.path === '/api/projects/own')).toHaveLength(2);
  });

  it('suggests the Iraqi word when a line has a fusha one, without blocking', async () => {
    await renderRouter(app, { initialUrl: '/new' });
    await typeScript('علي: ماذا تريد الآن؟');
    const tip = t('script.row', {
      row: 1,
      message: t('own.fushaHint', { word: 'ماذا', say: 'شنو' }),
    });
    expect(screen.getByText(tip)).toBeTruthy();
    await typeScript('علي: شتريد هسه؟');
    expect(screen.queryByText(tip)).toBeNull();
  });

  it('has no ready-made scenario, idea box or voice picker any more', async () => {
    await renderRouter(app, { initialUrl: '/new' });
    await screen.findByLabelText(t('script.label'));
    expect(screen.queryByRole('radio', { name: /سيناريو جاهز/u })).toBeNull();
    expect(screen.queryByLabelText(t('idea.label'))).toBeNull();
    expect(screen.queryByText(t('voices.items.woman-sharp'))).toBeNull();
  });
});
