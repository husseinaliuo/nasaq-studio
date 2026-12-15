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
import { projectErrorMessage } from '@/session';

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

const json = (body: unknown, status: number) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

beforeEach(() => {
  store.clear();
  server = installFakeServer();
  store.set('nasaq.session.token', TOKEN);
  store.set('nasaq.session.user', JSON.stringify(USER));
});

const textCall = () => server.calls.find((c) => c.path === '/api/projects/text');
const write = () => fireEvent.press(screen.getByRole('button', { name: t('own.write') }));

const typeScript = async (text: string) =>
  fireEvent.changeText(await screen.findByLabelText(t('script.label')), text);

describe('a scenario the user writes in one box', () => {
  it('sends what they typed as it is, two people talking', async () => {
    const typed =
      'المكان: بيت ببغداد بالصيف\nأبو حمودي: إجت الوطنية!\nحمودي: شغّلت المبردة والسبلت والغسالة!';
    await renderRouter(app, { initialUrl: '/new' });
    await typeScript(typed);
    await write();
    expect(await screen.findByText(DRAFT.title!)).toBeTruthy();
    expect(textCall()).toMatchObject({ method: 'POST', body: { text: typed } });
  });

  it('takes any shape and any number of people, with no red errors', async () => {
    const typed = [
      'المشهد الأول',
      'الوصف البصري: شارع بغدادي بالليل، والكهرباء طافية.',
      'هلو شلونك',
      'علي: هلو',
      'حسن: زين',
      'زينب: وآني؟',
      'سارة: هلا',
      'عمر: يلا',
      'نور: باي',
    ].join('\n');
    await renderRouter(app, { initialUrl: '/new' });
    await typeScript(typed);
    expect(
      screen.queryByText(t('script.problems.TOO_MANY_PEOPLE', { max: 5 }), { exact: false }),
    ).toBeNull();
    await write();
    expect(await screen.findByText(DRAFT.title!)).toBeTruthy();
    expect(textCall()!.body).toEqual({ text: typed });
    expect(screen.queryByText(t('own.fixFirst'))).toBeNull();
  });

  it('asks for something written before sending', async () => {
    await renderRouter(app, { initialUrl: '/new' });
    await screen.findByLabelText(t('script.label'));
    await write();
    expect(await screen.findByText(t('script.problems.SCRIPT_EMPTY'))).toBeTruthy();
    expect(textCall()).toBeUndefined();
  });

  it('shows why when the scenario could not be read', async () => {
    server.override((path) =>
      path === '/api/projects/text' ? json({ error: { code: 'SCENARIO_FAILED' } }, 502) : undefined,
    );
    await renderRouter(app, { initialUrl: '/new' });
    await typeScript('قصة طويلة عن يوم بالسوق');
    await write();
    expect(await screen.findByText(projectErrorMessage('SCENARIO_FAILED'))).toBeTruthy();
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
    expect(server.calls.filter((c) => c.path === '/api/projects/text')).toHaveLength(2);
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
