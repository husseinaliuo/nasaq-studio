import { t } from '@nasaq/i18n';
import * as SecureStore from 'expo-secure-store';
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
import RootLayout from '@/app/_layout';
import GenerationScreen, { POLL_MS } from '@/app/generation/[id]';
import ProjectScreen from '@/app/project/[id]';
import SignInScreen from '@/app/sign-in';

const app = {
  _layout: RootLayout,
  '(tabs)/_layout': TabsLayout,
  '(tabs)/index': StartScreen,
  'sign-in': SignInScreen,
  'project/[id]': ProjectScreen,
  'generation/[id]': GenerationScreen,
};

const store = (SecureStore as unknown as { __store: Map<string, string> }).__store;
let server: FakeServer;

beforeEach(() => {
  store.clear();
  server = installFakeServer();
  store.set('nasaq.session.token', TOKEN);
  store.set('nasaq.session.user', JSON.stringify(USER));
});

afterEach(() => {
  jest.useRealTimers();
});

const generateButton = (count: number) =>
  screen.findByRole('button', { name: t('project.generateFor', { count }) });

describe('making the video of a draft', () => {
  it('picks the quality the balance covers, holds it and shows the progress', async () => {
    await renderRouter(app, { initialUrl: `/project/${DRAFT.id}` });
    // 14 for fast fits the 16 the user has; 20 for best does not.
    const fast = await screen.findByRole('radio', {
      name: t('common.pair', {
        first: t('project.tiers.fast'),
        second: t('credits.balanceValue', { count: 14 }),
      }),
    });
    expect(fast.props.accessibilityState).toMatchObject({ checked: true });
    await fireEvent.press(await generateButton(14));

    expect(server.calls.find((c) => c.path.endsWith('/generate'))).toMatchObject({
      method: 'POST',
    });
    expect(server.calls.find((c) => c.path.endsWith('/generate'))?.body).toEqual({ tier: 'fast' });
    expect(await screen.findByText(t('generation.steps.image'))).toBeTruthy();
    expect(screen.getByText(t('generation.held', { count: 14 }))).toBeTruthy();
  });

  it('sends no music by default, and quiet music when the user picks it', async () => {
    await renderRouter(app, { initialUrl: `/project/${DRAFT.id}` });
    const off = await screen.findByRole('radio', { name: t('project.music.off') });
    expect(off.props.accessibilityState).toMatchObject({ checked: true });
    await fireEvent.press(screen.getByRole('radio', { name: t('project.music.on') }));
    await fireEvent.press(await generateButton(14));
    expect(server.calls.find((c) => c.path.endsWith('/generate'))?.body).toEqual({
      tier: 'fast',
      music: true,
    });
  });

  it('does not start a quality the balance does not cover', async () => {
    await renderRouter(app, { initialUrl: `/project/${DRAFT.id}` });
    await fireEvent.press(
      await screen.findByRole('radio', {
        name: t('common.pair', {
          first: t('project.tiers.best'),
          second: t('credits.balanceValue', { count: 20 }),
        }),
      }),
    );
    const button = await generateButton(20);
    expect(button.props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(button);
    expect(server.calls.some((c) => c.path.endsWith('/generate'))).toBe(false);
  });

  it('says when a scenario is too long for a quality, and does not start it', async () => {
    server.project = {
      ...DRAFT,
      estimate: {
        ...DRAFT.estimate!,
        tiers: DRAFT.estimate!.tiers.map((x) => ({ ...x, overLimit: true as const })),
      },
    };
    await renderRouter(app, { initialUrl: `/project/${DRAFT.id}` });
    expect((await screen.findAllByText(t('project.overLimit'))).length).toBe(2);
    const button = await generateButton(14);
    expect(button.props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(button);
    expect(server.calls.some((c) => c.path.endsWith('/generate'))).toBe(false);
  });

  it('explains when making videos is switched off', async () => {
    server.paused = true;
    await renderRouter(app, { initialUrl: `/project/${DRAFT.id}` });
    await fireEvent.press(await generateButton(14));
    expect(await screen.findByText(t('generation.errors.GENERATION_PAUSED'))).toBeTruthy();
  });

  it('sends a project whose video is being made to its progress', async () => {
    server.project = { ...DRAFT, generation: { ...GENERATION, status: 'video' } };
    await renderRouter(app, { initialUrl: `/project/${DRAFT.id}` });
    expect(await screen.findByText(t('project.videoRunning'))).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: t('project.openVideo') }));
    expect(await screen.findByText(t('generation.steps.video'))).toBeTruthy();
  });
});

describe('the video screen', () => {
  it('follows the video until it is done, then plays it', async () => {
    jest.useFakeTimers();
    server.generations = [
      { ...GENERATION, status: 'video' },
      {
        ...GENERATION,
        status: 'done',
        videoUrl: 'https://api.test/api/media/videos/g1.mp4?e=1&s=x',
        finishedAt: '2026-12-15T10:09:00.000Z',
      },
    ];
    await renderRouter(app, { initialUrl: `/generation/${GENERATION.id}` });
    expect(await screen.findByText(t('generation.steps.video'))).toBeTruthy();
    await act(async () => {
      jest.advanceTimersByTime(POLL_MS);
    });
    expect(await screen.findByText(t('generation.done'))).toBeTruthy();
    expect(screen.getByTestId('video').props.accessibilityHint).toBe(
      'https://api.test/api/media/videos/g1.mp4?e=1&s=x',
    );
    expect(screen.getByText(t('generation.charged', { count: 14 }))).toBeTruthy();
  });

  it('plays the parts of a long video one after another when they come apart', async () => {
    const parts = ['p1', 'p2', 'p3'].map((n) => `https://api.test/api/media/videos/g1/${n}.mp4`);
    server.generations = [{ ...GENERATION, status: 'done', videoUrl: parts[0]!, partUrls: parts }];
    await renderRouter(app, { initialUrl: `/generation/${GENERATION.id}` });
    expect(await screen.findByText(t('generation.done'))).toBeTruthy();
    expect(screen.getByTestId('video').props.accessibilityHint).toBe(parts[0]);
    const results = (useVideoPlayer as jest.Mock).mock.results;
    const player = results[results.length - 1]!.value as {
      source: string;
      play: jest.Mock;
      emit: (name: string) => void;
    };
    await act(async () => player.emit('playToEnd'));
    expect(player.source).toBe(parts[1]);
    await act(async () => player.emit('playToEnd'));
    expect(player.source).toBe(parts[2]);
    // Once when it opens, then once for each part after the first.
    expect(player.play).toHaveBeenCalledTimes(3);
    expect(screen.getByText(t('player.part', { n: 3, total: 3 }))).toBeTruthy();
    await act(async () => player.emit('playToEnd'));
    expect(player.source).toBe(parts[0]);
    expect(player.play).toHaveBeenCalledTimes(3);
    expect(screen.getByRole('button', { name: t('player.replay') })).toBeTruthy();
  });

  it('plays inside the app with its own controls: pause, play, sound, time and replay', async () => {
    const url = 'https://api.test/api/media/videos/g1.mp4?e=1&s=x';
    server.generations = [{ ...GENERATION, status: 'done', videoUrl: url }];
    await renderRouter(app, { initialUrl: `/generation/${GENERATION.id}` });
    expect(await screen.findByText(t('generation.done'))).toBeTruthy();
    const results = (useVideoPlayer as jest.Mock).mock.results;
    const player = results[results.length - 1]!.value as {
      play: jest.Mock;
      pause: jest.Mock;
      muted: boolean;
      currentTime: number;
      emit: (name: string, payload?: object) => void;
    };
    // It starts by itself, with no player window of the phone's own.
    expect(player.play).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('video').props.nativeControls).toBe(false);
    await act(async () => player.emit('statusChange', { status: 'readyToPlay' }));
    await act(async () => player.emit('playingChange', { isPlaying: true }));
    await act(async () => player.emit('timeUpdate', { currentTime: 7.6 }));
    expect(screen.getByText('00:07 / 00:15')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: t('player.pause') }));
    expect(player.pause).toHaveBeenCalledTimes(1);
    await act(async () => player.emit('playingChange', { isPlaying: false }));
    await fireEvent.press(screen.getByRole('button', { name: t('player.play') }));
    expect(player.play).toHaveBeenCalledTimes(2);

    await fireEvent.press(screen.getByRole('button', { name: t('player.mute') }));
    expect(player.muted).toBe(true);
    expect(screen.getByRole('button', { name: t('player.unmute') })).toBeTruthy();

    await act(async () => player.emit('playingChange', { isPlaying: false }));
    await act(async () => player.emit('playToEnd'));
    await fireEvent.press(screen.getByRole('button', { name: t('player.replay') }));
    expect(player.currentTime).toBe(0);
    expect(player.play).toHaveBeenCalledTimes(3);
  });

  it('says so when the video cannot play, and tries again', async () => {
    const url = 'https://api.test/api/media/videos/g1.mp4?e=1&s=x';
    server.generations = [{ ...GENERATION, status: 'done', videoUrl: url }];
    await renderRouter(app, { initialUrl: `/generation/${GENERATION.id}` });
    expect(await screen.findByText(t('generation.done'))).toBeTruthy();
    const results = (useVideoPlayer as jest.Mock).mock.results;
    const player = results[results.length - 1]!.value as {
      replace: jest.Mock;
      emit: (name: string, payload?: object) => void;
    };
    await act(async () => player.emit('statusChange', { status: 'error' }));
    expect(screen.getByText(t('player.error'))).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: t('player.retry') }));
    expect(player.replace).toHaveBeenCalledWith(url);
  });

  it('says plainly when a video was removed after a report, with nothing to play', async () => {
    server.generations = [{ ...GENERATION, status: 'done', removed: true }];
    await renderRouter(app, { initialUrl: `/generation/${GENERATION.id}` });
    expect(await screen.findByText(t('generation.removed'))).toBeTruthy();
    expect(screen.queryByTestId('video')).toBeNull();
  });

  it('marks a removed video on its project', async () => {
    server.project = { ...DRAFT, generation: { ...GENERATION, status: 'done', removed: true } };
    await renderRouter(app, { initialUrl: `/project/${DRAFT.id}` });
    expect(await screen.findByText(t('project.videoRemoved'))).toBeTruthy();
  });

  it('says why it failed and that the credits came back', async () => {
    server.generations = [{ ...GENERATION, status: 'failed', failure: 'blocked' }];
    await renderRouter(app, { initialUrl: `/generation/${GENERATION.id}` });
    expect(await screen.findByText(t('generation.failed.blocked'))).toBeTruthy();
    expect(screen.getByText(t('generation.refunded', { count: 14 }))).toBeTruthy();
  });

  it('offers to try again when it cannot be reached', async () => {
    server.offline = true;
    await renderRouter(app, { initialUrl: `/generation/${GENERATION.id}` });
    const retry = await screen.findByRole('button', { name: t('generation.retry') });
    server.offline = false;
    await fireEvent.press(retry);
    expect(await screen.findByText(t('generation.steps.queued'))).toBeTruthy();
  });
});
