import { t } from '@nasaq/i18n';
import { useRouter } from 'expo-router';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppText, Icon, type IconName } from '@/components';
import { colors, fonts, gradients, radius, space, touchTarget } from '@/theme';

/** The places in the bar, and the one action among them. */
const PLACES: Record<string, { label: () => string; icon: IconName }> = {
  index: { label: () => t('tabs.home'), icon: 'home' },
  videos: { label: () => t('tabs.videos'), icon: 'video-library' },
  library: { label: () => t('tabs.library'), icon: 'folder' },
};

/**
 * The bottom bar of "Full-Bleed Cinema": Home and My videos, a round gold "Create" button that
 * floats above the bar's edge in the middle, and My projects. The tab you are on is gold; the
 * others are muted.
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
    const ink = on ? colors.accent : colors.inkSubtle;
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
        <Icon name={icon} size={24} color={ink} />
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
      <View style={styles.createSlot}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('tabs.create')}
          onPress={() => router.push('/new')}
          style={({ pressed }) => [styles.create, pressed && styles.createPressed]}
        >
          <Icon name="add" size={30} color={colors.onAccent} />
        </Pressable>
      </View>
      {place('library')}
    </View>
  );
}

const CREATE = 56;

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-around',
    paddingTop: space[2],
    paddingHorizontal: space[2],
    backgroundColor: colors.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  place: {
    minWidth: touchTarget + 16,
    minHeight: touchTarget,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    paddingHorizontal: space[1],
  },
  // Tall enough for the dots under Arabic letters, like the last ي of فيديوهاتي.
  placeLabel: { fontSize: 11, lineHeight: 20, fontFamily: fonts.medium },
  createSlot: { width: CREATE + space[4], alignItems: 'center', alignSelf: 'stretch' },
  create: {
    position: 'absolute',
    top: -space[6],
    width: CREATE + 10,
    height: CREATE + 10,
    borderRadius: radius.pill,
    backgroundColor: colors.accent,
    backgroundImage: gradients.gold,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 5,
    borderColor: colors.surface,
    shadowColor: colors.accent,
    shadowOpacity: 0.35,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
  createPressed: { backgroundColor: colors.accentStrong, backgroundImage: undefined },
});
