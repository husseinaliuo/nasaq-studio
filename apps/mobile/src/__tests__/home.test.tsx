import { t } from '@nasaq/i18n';
import * as SecureStore from 'expo-secure-store';
import { fireEvent, renderRouter, screen } from 'expo-router/testing-library';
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

  it('gives every template its own picture', async () => {
    await renderRouter(app);
    for (const id of ['restaurant', 'coffee', 'lesson', 'greeting']) {
      const picture = await screen.findByTestId(`template-picture-${id}`);
      expect(picture.props.source).toBeTruthy();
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
