import { t } from '@nasaq/i18n';
import * as SecureStore from 'expo-secure-store';
import * as Sharing from 'expo-sharing';
import { fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import { GENERATION, installFakeServer, TOKEN, USER, type FakeServer } from '@/test/fakeServer';
import RootLayout from '@/app/_layout';
import GenerationScreen from '@/app/generation/[id]';
import ReportScreen from '@/app/report/[id]';

const app = {
  _layout: RootLayout,
  'generation/[id]': GenerationScreen,
  'report/[id]': ReportScreen,
};

const store = (SecureStore as unknown as { __store: Map<string, string> }).__store;
const URL = 'https://api.test/api/media/videos/g1.mp4?e=1&s=x';
let server: FakeServer;

beforeEach(() => {
  store.clear();
  server = installFakeServer();
  store.set('nasaq.session.token', TOKEN);
  store.set('nasaq.session.user', JSON.stringify(USER));
  server.generations = [{ ...GENERATION, status: 'done', videoUrl: URL }];
});

describe('a finished video', () => {
  it('says it was made with AI and opens the share sheet with the saved file', async () => {
    await renderRouter(app, { initialUrl: `/generation/${GENERATION.id}` });
    expect(await screen.findByText(t('generation.aiMade'))).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: t('generation.share') }));
    expect(Sharing.shareAsync).toHaveBeenCalledWith(
      'file:///cache/nasaq-g1.mp4',
      expect.objectContaining({ mimeType: 'video/mp4' }),
    );
  });

  it('explains when the video cannot be readied for sharing', async () => {
    (Sharing.shareAsync as jest.Mock).mockRejectedValueOnce(new Error('offline'));
    await renderRouter(app, { initialUrl: `/generation/${GENERATION.id}` });
    await fireEvent.press(await screen.findByRole('button', { name: t('generation.share') }));
    expect(await screen.findByText(t('generation.shareFailed'))).toBeTruthy();
  });

  it('reports the video with a reason and a note', async () => {
    await renderRouter(app, { initialUrl: `/generation/${GENERATION.id}` });
    await fireEvent.press(await screen.findByRole('button', { name: t('generation.report') }));
    const send = await screen.findByRole('button', { name: t('report.send') });
    // Nothing is sent before a reason is picked.
    expect(send.props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(screen.getByRole('radio', { name: t('report.reasons.real_person') }));
    await fireEvent.changeText(screen.getByLabelText(t('report.noteLabel')), ' يشبه مذيع ');
    await fireEvent.press(screen.getByRole('button', { name: t('report.send') }));
    expect(await screen.findByText(t('report.sent'))).toBeTruthy();
    expect(server.calls.find((c) => c.path.endsWith('/report'))).toMatchObject({
      method: 'POST',
      body: { reason: 'real_person', note: 'يشبه مذيع' },
    });
  });
});
