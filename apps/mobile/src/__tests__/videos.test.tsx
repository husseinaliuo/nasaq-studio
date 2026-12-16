import { t } from '@nasaq/i18n';
import * as SecureStore from 'expo-secure-store';
import * as Sharing from 'expo-sharing';
import { File } from 'expo-file-system';
import { router } from 'expo-router';
import { useVideoPlayer } from 'expo-video';
import { act, fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import {
  DRAFT,
  GENERATION,
  installFakeServer,
  TOKEN,
  USER,
  type FakeServer,
} from '@/test/fakeServer';
import TabsLayout from '@/app/(tabs)/_layout';
import StartScreen from '@/app/(tabs)/index';
import LibraryScreen from '@/app/(tabs)/library';
import VideosScreen from '@/app/(tabs)/videos';
import RootLayout from '@/app/_layout';
import GenerationScreen from '@/app/generation/[id]';
import ProjectScreen from '@/app/project/[id]';
import NewIdeaScreen from '@/app/new';
import { forgetVideos } from '@/video/local';
import { lengthOf, pickShape } from '@/video';

const app = {
  _layout: RootLayout,
  '(tabs)/_layout': TabsLayout,
  '(tabs)/index': StartScreen,
  '(tabs)/videos': VideosScreen,
  '(tabs)/library': LibraryScreen,
  new: NewIdeaScreen,
  'project/[id]': ProjectScreen,
  'generation/[id]': GenerationScreen,
};

const store = (SecureStore as unknown as { __store: Map<string, string> }).__store;
const URL = 'https://api.test/api/media/videos/g1.mp4?e=1&s=x';
let server: FakeServer;

beforeEach(() => {
  store.clear();
  server = installFakeServer();
  store.set('nasaq.session.token', TOKEN);
  store.set('nasaq.session.user', JSON.stringify(USER));
  pickShape('9:16');
  forgetVideos();
  (File.downloadFileAsync as jest.Mock).mockClear();
  (Sharing.shareAsync as jest.Mock).mockClear();
});

const lastPlayer = () => {
  const results = (useVideoPlayer as jest.Mock).mock.results;
  return results[results.length - 1]!.value as {
    duration: number;
    emit: (name: string, payload?: object) => void;
  };
};

describe('the size of the video', () => {
  it('offers tall, square and wide on the home screen, and makes the video at the one picked', async () => {
    await renderRouter(app);
    const tall = await screen.findByRole('radio', {
      name: t('shapes.option', {
        name: t('shapes.tall.name'),
        ratio: '9:16',
        use: t('shapes.tall.use'),
      }),
    });
    expect(tall.props.accessibilityState).toMatchObject({ checked: true });
    expect(screen.getByRole('button', { name: t('start.make') })).toBeTruthy();
    await fireEvent.press(
      screen.getByRole('radio', {
        name: t('shapes.option', {
          name: t('shapes.square.name'),
          ratio: '1:1',
          use: t('shapes.square.use'),
        }),
      }),
    );

    await act(async () => {
      router.push(`/project/${DRAFT.id}`);
    });
    const square = await screen.findByRole('radio', {
      name: t('shapes.option', {
        name: t('shapes.square.name'),
        ratio: '1:1',
        use: t('shapes.square.use'),
      }),
    });
    expect(square.props.accessibilityState).toMatchObject({ checked: true });
    await fireEvent.press(
      await screen.findByRole('button', { name: t('project.generateFor', { count: 14 }) }),
    );
    expect(server.calls.find((c) => c.path.endsWith('/generate'))?.body).toEqual({
      tier: 'fast',
      aspectRatio: '1:1',
    });
  });
});

describe('my videos', () => {
  it('shows each video whole, like Reels, playing by itself, and opens its details', async () => {
    server.generations = [{ ...GENERATION, status: 'done', videoUrl: URL }];
    server.videos = [
      {
        generation: { ...GENERATION, status: 'done', videoUrl: URL, aspectRatio: '16:9' },
        title: 'عرس بالكرادة',
      },
      {
        generation: { ...GENERATION, id: 'g2', status: 'video', videoUrl: undefined },
        title: 'خبز حار من التنور',
      },
    ];
    await renderRouter(app, { initialUrl: '/videos' });
    expect(await screen.findByText('عرس بالكرادة')).toBeTruthy();
    expect(screen.getByText(t('videos.count', { count: 2 }))).toBeTruthy();
    expect(screen.getByLabelText(t('videos.position', { n: 1, total: 2 }))).toBeTruthy();
    // The first video plays on the screen itself, whole, with no player window of the phone's.
    const video = screen.getByTestId('video');
    expect(video.props.accessibilityHint).toBe(URL);
    expect(video.props.contentFit).toBe('contain');
    expect(video.props.nativeControls).toBe(false);
    const player = lastPlayer() as unknown as { play: jest.Mock; pause: jest.Mock; muted: boolean };
    expect(player.play).toHaveBeenCalled();

    // A tap on the picture pauses it, and the sound is one switch.
    await fireEvent.press(screen.getByRole('button', { name: t('player.pause') }));
    expect(player.pause).toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: t('player.mute') }));
    expect(player.muted).toBe(true);

    // The one still being made says so.
    expect(screen.getByText('خبز حار من التنور')).toBeTruthy();
    expect(screen.getByText(t('videos.makingBody'))).toBeTruthy();

    await fireEvent.press(
      screen.getByRole('button', { name: t('videos.open', { title: 'عرس بالكرادة' }) }),
    );
    expect(await screen.findByText(t('generation.done'))).toBeTruthy();
  });

  it('shares a video straight from the list', async () => {
    server.videos = [{ generation: { ...GENERATION, status: 'done', videoUrl: URL } }];
    await renderRouter(app, { initialUrl: '/videos' });
    await fireEvent.press(await screen.findByRole('button', { name: t('generation.share') }));
    expect(Sharing.shareAsync).toHaveBeenCalledWith(
      'file:///cache/nasaq-g1.mp4',
      expect.anything(),
    );
    expect(screen.getByText(t('videos.untitled'))).toBeTruthy();
  });

  it('says what the place is for before the first video, and starts one', async () => {
    await renderRouter(app, { initialUrl: '/videos' });
    expect(await screen.findByText(t('videos.emptyTitle'))).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: t('start.newProject') }));
    expect(await screen.findByLabelText(t('script.label'))).toBeTruthy();
  });

  it('has its own place in the bar at the bottom', async () => {
    await renderRouter(app);
    await fireEvent.press(await screen.findByRole('tab', { name: t('tabs.videos') }));
    expect(await screen.findByText(t('videos.emptyTitle'))).toBeTruthy();
  });
});

describe('the finished video', () => {
  it('shows the real length even when the file reports a wrong one', async () => {
    server.generations = [{ ...GENERATION, status: 'done', videoUrl: URL }];
    await renderRouter(app, { initialUrl: `/generation/${GENERATION.id}` });
    expect(await screen.findByText(t('generation.done'))).toBeTruthy();
    const player = lastPlayer();
    player.duration = 1;
    await act(async () => player.emit('sourceLoad', { duration: 1, availableVideoTracks: [] }));
    await act(async () => player.emit('statusChange', { status: 'readyToPlay' }));
    await act(async () => player.emit('timeUpdate', { currentTime: 5 }));
    expect(screen.getByText('00:05 / 00:15')).toBeTruthy();
  });

  it('gets the video ready when it opens, so sharing opens at once from the same file', async () => {
    server.generations = [{ ...GENERATION, status: 'done', videoUrl: URL }];
    await renderRouter(app, { initialUrl: `/generation/${GENERATION.id}` });
    expect(await screen.findByText(t('generation.done'))).toBeTruthy();
    expect(File.downloadFileAsync).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByRole('button', { name: t('generation.share') }));
    await fireEvent.press(screen.getByRole('button', { name: t('generation.share') }));
    expect(File.downloadFileAsync).toHaveBeenCalledTimes(1);
    expect(Sharing.shareAsync).toHaveBeenCalledWith(
      'file:///cache/nasaq-g1.mp4',
      expect.anything(),
    );
  });
});

describe('the length of a video', () => {
  it('trusts the file unless it is plainly wrong', () => {
    expect(lengthOf(15, 3, 15)).toBe(15);
    expect(lengthOf(1, 18, 15)).toBe(18);
    expect(lengthOf(1, 0, 15)).toBe(15);
    expect(lengthOf(Number.NaN, 2, 0)).toBe(2);
    expect(lengthOf(30, 4, 0)).toBe(30);
  });
});
