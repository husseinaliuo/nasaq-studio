import { t } from '@nasaq/i18n';
import { Tabs } from 'expo-router/js-tabs';
import { StyleSheet } from 'react-native';
import { colors, fonts } from '@/theme';

/**
 * The four places a signed-in user moves between. Words only, no icons: each label says where
 * it goes, and the one you are on is in the accent colour.
 */
export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        sceneStyle: { backgroundColor: colors.surface },
        headerStyle: { backgroundColor: colors.surface },
        headerShadowVisible: false,
        headerTintColor: colors.ink,
        headerTitleStyle: { fontFamily: fonts.semibold, color: colors.ink },
        headerTitleAlign: 'center',
        tabBarStyle: styles.bar,
        tabBarActiveTintColor: colors.accent,
        tabBarInactiveTintColor: colors.inkSubtle,
        tabBarLabelStyle: styles.label,
        tabBarIconStyle: styles.noIcon,
        tabBarIcon: () => null,
      }}
    >
      <Tabs.Screen name="index" options={{ title: t('tabs.home'), headerShown: false }} />
      <Tabs.Screen
        name="library"
        options={{ title: t('library.title'), tabBarLabel: t('tabs.library') }}
      />
      <Tabs.Screen
        name="credits"
        options={{ title: t('credits.title'), tabBarLabel: t('tabs.credits') }}
      />
      <Tabs.Screen
        name="account"
        options={{ title: t('account.title'), tabBarLabel: t('tabs.account') }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  bar: {
    backgroundColor: colors.surface,
    borderTopColor: colors.border,
    borderTopWidth: StyleSheet.hairlineWidth,
    elevation: 0,
  },
  label: { fontFamily: fonts.medium, fontSize: 14 },
  noIcon: { display: 'none' },
});
