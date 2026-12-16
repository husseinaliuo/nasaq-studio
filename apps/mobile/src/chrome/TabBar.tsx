import { t } from '@nasaq/i18n';
import { useRouter } from 'expo-router';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppText, Icon, type IconName } from '@/components';
import { colors, radius, shadow, space, touchTarget } from '@/theme';

/** The places in the bar, and the one action among them. */
const PLACES: Record<string, { label: () => string; icon: IconName }> = {
  index: { label: () => t('tabs.home'), icon: 'home' },
  videos: { label: () => t('tabs.videos'), icon: 'video-library' },
  library: { label: () => t('tabs.library'), icon: 'description' },
};

/**
 * The bottom bar: Home and My videos, a crimson "Create" pill that opens a new video, and My
 * projects. The tab you are on is crimson; the others are muted.
 */
export function TabBar({ state, navigateToTab }: BottomTabBarProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const current = state.routes[state.index]?.name;
  const place = (name: 'index' | 'videos' | 'library') => {
    const route = state.routes.find((r) => r.name === name);
    if (!route) return null;
    const on = current === name;
    const { label, icon } = PLACES[name]!;
    const ink = on ? colors.accent : colors.inkMuted;
    return (
      <Pressable
        key={name}
        accessibilityRole="tab"
        accessibilityLabel={label()}
        accessibilityState={{ selected: on }}
        onPress={() => {
          if (!on) navigateToTab(route.key);
        }}
        style={styles.place}
      >
        <Icon name={icon} size={26} color={ink} />
        <AppText variant="meta" style={[styles.placeLabel, { color: ink }]}>
          {label()}
        </AppText>
      </Pressable>
    );
  };
  return (
    <View
      accessibilityRole="tablist"
      accessibilityLabel={t('tabs.nav')}
      style={[styles.bar, { paddingBottom: Math.max(insets.bottom, space[2]) }]}
    >
      {place('index')}
      {place('videos')}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('tabs.create')}
        onPress={() => router.push('/new')}
        style={({ pressed }) => [styles.create, pressed && styles.createPressed]}
      >
        <Icon name="add-circle" size={22} color={colors.onAccent} />
        <AppText variant="label" tone="onAccent">
          {t('tabs.create')}
        </AppText>
      </Pressable>
      {place('library')}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingTop: space[2],
    paddingHorizontal: space[2],
    backgroundColor: colors.surfaceRaised,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  place: {
    minWidth: touchTarget + 8,
    minHeight: touchTarget,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    paddingHorizontal: space[2],
  },
  // Tall enough for the dots under Arabic letters, like the last ي of فيديوهاتي.
  placeLabel: { fontSize: 12, lineHeight: 20 },
  create: {
    minHeight: touchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[1],
    paddingHorizontal: space[4],
    borderRadius: radius.pill,
    backgroundColor: colors.accent,
    ...shadow,
  },
  createPressed: { backgroundColor: colors.accentStrong },
});
