import { t } from '@nasaq/i18n';
import * as SecureStore from 'expo-secure-store';
import { fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import { Alert } from 'react-native';
import { DRAFT, installFakeServer, TOKEN, USER, type FakeServer } from '@/test/fakeServer';
import TabsLayout from '@/app/(tabs)/_layout';
import RootLayout from '@/app/_layout';
import StartScreen from '@/app/(tabs)/index';
import NewIdeaScreen from '@/app/new';
import ProjectScreen from '@/app/project/[id]';
import { pickPhoto } from '@/photos/picker';

jest.mock('@/photos/picker', () => ({
  pickPhoto: jest.fn(),
  photoBody: jest.fn(async () => new Blob(['jpeg'])),
}));

const app = {
  _layout: RootLayout,
  '(tabs)/_layout': TabsLayout,
  '(tabs)/index': StartScreen,
  new: NewIdeaScreen,
  'project/[id]': ProjectScreen,
};

const store = (SecureStore as unknown as { __store: Map<string, string> }).__store;
let server: FakeServer;
let uploads: Headers[];
let deleted: string[];

/** Answers the rights question with yes, or no. */
const answerRights = (yes: boolean) =>
  jest.spyOn(Alert, 'alert').mockImplementation((_title, _body, buttons) => {
    const button = buttons?.find((b) => b.text === t(yes ? 'photos.rightsYes' : 'photos.rightsNo'));
    button?.onPress?.();
  });

beforeEach(() => {
  store.clear();
  server = installFakeServer();
  store.set('nasaq.session.token', TOKEN);
  store.set('nasaq.session.user', JSON.stringify(USER));
  uploads = [];
  deleted = [];
  let n = 0;
  server.override((path, init) => {
    if (path === '/api/photos' && init.method === 'POST') {
      uploads.push(new Headers(init.headers));
      n += 1;
      return new Response(
        JSON.stringify({ photo: { id: `p${n}`, expiresAt: '2027-01-14T10:00:00.000Z' } }),
        { status: 201, headers: { 'content-type': 'application/json' } },
      );
    }
    if (path.startsWith('/api/photos/') && init.method === 'DELETE') {
      deleted.push(path.slice('/api/photos/'.length));
      return new Response(JSON.stringify({ deleted: true }), {
        headers: { 'content-type': 'application/json' },
      });
    }
    return undefined;
  });
  jest.mocked(pickPhoto).mockResolvedValue({ uri: 'file:///ali.jpg', type: 'image/jpeg' });
});

afterEach(() => jest.restoreAllMocks());

const typeScript = async (text: string) =>
  fireEvent.changeText(await screen.findByLabelText(t('script.label')), text);
const SCRIPT = 'علي: وين الوطنية؟\nأبو جاسم: باچر تجي.';
const ownCall = () => server.calls.find((c) => c.path === '/api/projects/own');

describe('a photo for a person in the scenario', () => {
  it('uploads it after the user confirms their right, and sends it with that person', async () => {
    answerRights(true);
    await renderRouter(app, { initialUrl: '/new' });
    await typeScript(SCRIPT);
    await fireEvent.press(screen.getByRole('button', { name: t('photos.add', { name: 'علي' }) }));
    expect(await screen.findByLabelText(t('photos.added', { name: 'علي' }))).toBeTruthy();
    expect(screen.getByText(t('photos.cost'))).toBeTruthy();
    expect(uploads[0]!.get('x-photo-rights')).toBe('yes');
    expect(uploads[0]!.get('content-type')).toBe('image/jpeg');

    // Changing it deletes the old one.
    await fireEvent.press(
      screen.getByRole('button', { name: t('photos.change', { name: 'علي' }) }),
    );
    await screen.findByLabelText(t('photos.added', { name: 'علي' }));
    expect(deleted).toEqual(['p1']);

    await fireEvent.press(screen.getByRole('button', { name: t('own.write') }));
    expect(await screen.findByText(DRAFT.title!)).toBeTruthy();
    expect(ownCall()!.body).toMatchObject({
      characters: [{ name: 'علي', photoId: 'p2' }, { name: 'أبو جاسم' }],
    });
  });

  it('uploads nothing when the user does not confirm, and lets the model design them', async () => {
    answerRights(false);
    await renderRouter(app, { initialUrl: '/new' });
    await typeScript(SCRIPT);
    await fireEvent.press(screen.getByRole('button', { name: t('photos.add', { name: 'علي' }) }));
    expect(pickPhoto).not.toHaveBeenCalled();
    expect(uploads).toHaveLength(0);
    await fireEvent.press(screen.getByRole('button', { name: t('own.write') }));
    expect(await screen.findByText(DRAFT.title!)).toBeTruthy();
    expect(ownCall()!.body).toMatchObject({
      characters: [{ name: 'علي' }, { name: 'أبو جاسم' }],
    });
    expect(JSON.stringify(ownCall()!.body)).not.toContain('photoId');
  });

  it('says why when the photos permission is refused, or the server refuses the file', async () => {
    answerRights(true);
    jest.mocked(pickPhoto).mockResolvedValueOnce('denied');
    await renderRouter(app, { initialUrl: '/new' });
    await typeScript(SCRIPT);
    const add = () =>
      fireEvent.press(screen.getByRole('button', { name: t('photos.add', { name: 'علي' }) }));
    await add();
    expect(await screen.findByText(t('photos.permission'))).toBeTruthy();

    server.override((path, init) =>
      path === '/api/photos' && init.method === 'POST'
        ? new Response(JSON.stringify({ error: { code: 'PHOTO_TOO_BIG' } }), {
            status: 413,
            headers: { 'content-type': 'application/json' },
          })
        : undefined,
    );
    await add();
    expect(await screen.findByText(t('photos.errors.PHOTO_TOO_BIG'))).toBeTruthy();
  });
});
