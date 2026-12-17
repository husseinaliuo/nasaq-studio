import { t } from '@nasaq/i18n';
import { Tabs } from 'expo-router/js-tabs';
import { TabBar } from '@/chrome';
import { colors, fonts } from '@/theme';

/**
 * The main places. The bar shows Home, My videos, "Create" and My projects; the
 * credits and the account open from the header, so they have no place in the bar.
 */
export default function TabsLayout() {
  return (
    <Tabs
      tabBar={(props) => <TabBar {...props} />}
      screenOptions={{
        sceneStyle: { backgroundColor: colors.surface },
        headerStyle: { backgroundColor: colors.surface },
        headerShadowVisible: false,
        headerTintColor: colors.accent,
        headerTitleStyle: { fontFamily: fonts.displayBold, fontSize: 20, color: colors.ink },
        headerTitleAlign: 'center',
      }}
    >
      <Tabs.Screen name="index" options={{ title: t('tabs.home'), headerShown: false }} />
      <Tabs.Screen name="videos" options={{ title: t('videos.title'), headerShown: false }} />
      <Tabs.Screen name="library" options={{ title: t('library.title'), headerShown: false }} />
      <Tabs.Screen name="credits" options={{ title: t('credits.title'), headerShown: false }} />
      <Tabs.Screen name="account" options={{ title: t('account.title') }} />
    </Tabs>
  );
}
