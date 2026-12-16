import { t } from '@nasaq/i18n';
import * as SecureStore from 'expo-secure-store';
import { act, fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import { useVideoPlayer } from 'expo-video';
import { AccessibilityInfo, StyleSheet } from 'react-native';
import { installFakeServer, TOKEN, USER } from '@/test/fakeServer';
import TabsLayout from '@/app/(tabs)/_layout';
import LibraryScreen from '@/app/(tabs)/library';
import RootLayout from '@/app/_layout';
import AccountScreen from '@/app/(tabs)/account';
import CreditsScreen from '@/app/(tabs)/credits';
import StartScreen from '@/app/(tabs)/index';
import NewIdeaScreen from '@/app/new';

const app = {
  _layout: RootLayout,
  '(tabs)/_layout': TabsLayout,
  '(tabs)/index': StartScreen,
  '(tabs)/library': LibraryScreen,
  '(tabs)/account': AccountScreen,
  '(tabs)/credits': CreditsScreen,
  new: NewIdeaScreen,
};

const store = (SecureStore as unknown as { __store: Map<string, string> }).__store;

afterEach(() => jest.restoreAllMocks());

beforeEach(() => {
  store.clear();
  installFakeServer();
  store.set('nasaq.session.token', TOKEN);
  store.set('nasaq.session.user', JSON.stringify(USER));
});

describe('the home screen', () => {
  it('fills the box with an idea, and carries what was written into a new video', async () => {
    await renderRouter(app);
    const box = await screen.findByLabelText(t('start.promptLabel'));
    await fireEvent.press(screen.getByRole('button', { name: t('start.inspire') }));
    expect(screen.getByDisplayValue(t('start.ideas.one'))).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: t('start.inspire') }));
    expect(screen.getByDisplayValue(t('start.ideas.two'))).toBeTruthy();

    await fireEvent.changeText(box, 'أم علي تسولف ويه جارتها عن الكهرباء');
    await fireEvent.press(screen.getByRole('button', { name: t('start.make') }));
    expect(await screen.findByDisplayValue('أم علي تسولف ويه جارتها عن الكهرباء')).toBeTruthy();
  });

  it('puts a template in the box when tried', async () => {
    await renderRouter(app);
    const name = t('homeTemplates.items.coffee.name');
    await fireEvent.press(
      await screen.findByRole('button', { name: t('start.tryLabel', { name }) }),
    );
    expect(screen.getByDisplayValue(t('homeTemplates.items.coffee.text'))).toBeTruthy();
  });

  it('lets the picture speak for itself: no title on a card, only its kind and the try line', async () => {
    await renderRouter(app);
    for (const id of ['restaurant', 'coffee', 'lesson', 'greeting']) {
      const name = t(`homeTemplates.items.${id}.name` as Parameters<typeof t>[0]);
      expect(
        await screen.findByRole('button', { name: t('start.tryLabel', { name }) }),
      ).toBeTruthy();
      expect(screen.queryByText(name)).toBeNull();
    }
    expect(screen.getAllByText(t('start.try'))).toHaveLength(4);
  });

  it('gives every template its own picture', async () => {
    await renderRouter(app);
    for (const id of ['restaurant', 'coffee', 'lesson', 'greeting']) {
      const picture = await screen.findByTestId(`template-picture-${id}`);
      expect(picture.props.source).toBeTruthy();
    }
  });

  it('plays real clips, muted and looping, in the restaurant and tea cards', async () => {
    await renderRouter(app);
    const clips = ['restaurant', 'coffee'];
    for (const id of clips)
      expect(await screen.findByTestId(`template-video-${id}`, HIDDEN)).toBeTruthy();
    for (const id of ['lesson', 'greeting']) {
      expect(screen.queryByTestId(`template-video-${id}`, HIDDEN)).toBeNull();
    }

    const players = playersMade();
    expect(players).toHaveLength(2);
    for (const p of players) {
      expect(p.loop).toBe(true);
      expect(p.muted).toBe(true);
      expect(p.play).toHaveBeenCalled();
    }

    // The clip stays hidden until its first frame is ready, so the card shows its picture.
    const opacity = () =>
      StyleSheet.flatten(screen.getByTestId('template-clip-restaurant', HIDDEN).props.style)
        .opacity;
    expect(opacity()).toBe(0);
    await act(async () =>
      players.forEach((p) => p.emit('statusChange', { status: 'readyToPlay' })),
    );
    expect(opacity()).toBeUndefined();
  });

  it('stops the clips while home is not on the screen', async () => {
    await renderRouter(app);
    await screen.findByTestId('template-video-restaurant', HIDDEN);
    const players = playersMade();
    await fireEvent.press(screen.getByRole('button', { name: t('start.make') }));
    await screen.findByLabelText(t('script.label'));
    for (const p of players) expect(p.pause).toHaveBeenCalled();
  });

  it('keeps the clips still when the phone asks for less motion', async () => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
    await renderRouter(app);
    await screen.findByTestId('template-video-coffee', HIDDEN);
    await act(async () => undefined);
    for (const p of playersMade()) {
      // Whatever it did first, the last word each clip got is to stay still.
      const last = (m: jest.Mock) => Math.max(0, ...m.mock.invocationCallOrder);
      expect(last(p.pause)).toBeGreaterThan(last(p.play));
    }
  });

  it('shows only the templates of the chosen kind', async () => {
    await renderRouter(app);
    const lesson = t('start.tryLabel', { name: t('homeTemplates.items.lesson.name') });
    const coffee = t('start.tryLabel', { name: t('homeTemplates.items.coffee.name') });
    expect(await screen.findByRole('button', { name: coffee })).toBeTruthy();
    await fireEvent.press(screen.getByText(t('homeTemplates.categories.edu')));
    expect(screen.getByRole('button', { name: lesson })).toBeTruthy();
    expect(screen.queryByRole('button', { name: coffee })).toBeNull();
  });

  it('moves between the two places from the bar at the bottom', async () => {
    await renderRouter(app);
    const tabs = await screen.findAllByRole('tab');
    expect(tabs).toHaveLength(2);
    expect(screen.getByRole('tab', { name: t('tabs.home') }).props.accessibilityState).toEqual({
      selected: true,
    });
    await fireEvent.press(screen.getByRole('tab', { name: t('tabs.library') }));
    expect(await screen.findByText(t('library.characters'))).toBeTruthy();
    expect(screen.getByRole('tab', { name: t('tabs.library') }).props.accessibilityState).toEqual({
      selected: true,
    });
  });
});

/** The clips are kept from screen readers, so tests look for them with the hidden views too. */
const HIDDEN = { includeHiddenElements: true };

type FakePlayer = {
  loop: boolean;
  muted: boolean;
  play: jest.Mock;
  pause: jest.Mock;
  emit: (name: string, payload: unknown) => void;
};

/** The players the home screen made, one for each clip. */
function playersMade(): FakePlayer[] {
  const made = (useVideoPlayer as unknown as jest.Mock).mock.results.map((r) => r.value);
  return [...new Set(made)] as FakePlayer[];
}
