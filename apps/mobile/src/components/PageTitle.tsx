import { useRouter } from 'expo-router';
import { t } from '@nasaq/i18n';
import { Pressable, StyleSheet, View } from 'react-native';
import { colors, fonts, radius, space } from '@/theme';
import { AppText } from './AppText';
import { Icon } from './Icon';

/**
 * The big title at the top of a main place, in heavy Changa like a film title, with an optional
 * back arrow (pointing right, as Arabic reads) and a line under it.
 */
export function PageTitle({
  title,
  subtitle,
  back = false,
}: {
  title: string;
  subtitle?: string;
  back?: boolean;
}) {
  const router = useRouter();
  return (
    <View style={styles.row}>
      {back && router.canGoBack() ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('common.back')}
          onPress={() => router.back()}
          hitSlop={8}
          style={styles.back}
        >
          <Icon name="chevron-right" size={26} color={colors.ink} />
        </Pressable>
      ) : null}
      <View style={styles.words}>
        <AppText accessibilityRole="header" style={styles.title}>
          {title}
        </AppText>
        {subtitle ? (
          <AppText variant="meta" style={styles.subtitle}>
            {subtitle}
          </AppText>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  back: {
    width: 40,
    height: 40,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    marginStart: -space[2],
  },
  words: { flex: 1 },
  title: { fontFamily: fonts.displayHeavy, fontSize: 30, lineHeight: 42, color: colors.ink },
  subtitle: { color: colors.inkMuted },
});
