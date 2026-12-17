import { t } from '@nasaq/i18n';
import { useRouter } from 'expo-router';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppText, Icon } from '@/components';
import { useCredits } from '@/credits';
import { colors, fonts, glass, radius, space, touchTarget } from '@/theme';
import sunMark from '../../assets/images/header-mark.png';

/**
 * The header of the main places: Utu's sun mark and the name on one side; on the other, the
 * credit balance in a gold pill (opens the credits) and the account button. The mark is the
 * icon without its rays, like the web favicon: at 36 points the rays would only blur.
 *
 * Over a picture (overlay), it has no page behind it and its pills turn to dark glass, so the
 * home hero runs to the top of the screen like a film poster.
 */
export function AppHeader({ overlay = false }: { overlay?: boolean }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const credits = useCredits();
  const balance = credits.status === 'loading' ? undefined : credits.data?.balance;
  return (
    <View
      style={[
        styles.header,
        overlay ? styles.overlay : styles.solid,
        { paddingTop: insets.top + space[3] },
      ]}
    >
      <View style={styles.brand}>
        <Image source={sunMark} style={styles.mark} accessibilityIgnoresInvertColors />
        <View>
          <AppText variant="heading" accessibilityRole="header" style={styles.name}>
            {t('start.wordmark')}
          </AppText>
          <AppText variant="meta" style={styles.tagline}>
            {t('start.tagline')}
          </AppText>
        </View>
      </View>
      <View style={styles.side}>
        {balance !== undefined && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('credits.balanceValue', { count: balance })}
            onPress={() => router.push('/credits')}
            hitSlop={8}
            style={({ pressed }) => [styles.credits, pressed && styles.pressed]}
          >
            <Icon name="bolt" size={16} color={colors.accentGradientStart} />
            <AppText variant="label" style={styles.creditsText}>
              {t('credits.balanceValue', { count: balance })}
            </AppText>
          </Pressable>
        )}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('start.account')}
          onPress={() => router.push('/account')}
          hitSlop={6}
          style={({ pressed }) => [styles.account, pressed && styles.accountPressed]}
        >
          <Icon name="person" size={20} color={colors.ink} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space[2],
    paddingHorizontal: space[4],
    paddingBottom: space[3],
  },
  solid: { backgroundColor: colors.surface },
  overlay: { position: 'absolute', top: 0, start: 0, end: 0, zIndex: 5 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: space[2], flexShrink: 1 },
  // The picture has its own rounded corners.
  mark: { width: 36, height: 36 },
  name: { fontSize: 21, lineHeight: 28, fontFamily: fonts.displayBold },
  tagline: { color: colors.inkMuted },
  side: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  credits: {
    minHeight: 34,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[1],
    paddingHorizontal: space[3],
    borderRadius: radius.pill,
    borderWidth: 1,
    backgroundColor: glass.backgroundColor,
    borderColor: 'rgba(245,183,62,0.45)',
  },
  creditsText: { color: colors.accentGradientStart, fontSize: 12, lineHeight: 20 },
  pressed: { opacity: 0.85 },
  account: {
    width: touchTarget - 10,
    height: touchTarget - 10,
    borderRadius: radius.pill,
    borderWidth: 1,
    ...glass,
    alignItems: 'center',
    justifyContent: 'center',
  },
  accountPressed: { backgroundColor: colors.surfaceHigh },
});
