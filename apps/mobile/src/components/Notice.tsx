import { StyleSheet, View } from 'react-native';
import { colors, radius, space } from '@/theme';
import { AppText } from './AppText';

type Tone = 'info' | 'success' | 'warning' | 'danger';

/** A message on a quiet panel. Screen readers announce it as soon as it appears. */
export function Notice({ tone = 'info', children }: { tone?: Tone; children: string }) {
  const look = looks[tone];
  return (
    <View
      accessibilityRole={tone === 'danger' ? 'alert' : 'text'}
      accessibilityLiveRegion={tone === 'danger' ? 'assertive' : 'polite'}
      style={[styles.box, { backgroundColor: look.background, borderColor: look.border }]}
    >
      <AppText style={{ color: look.text }}>{children}</AppText>
    </View>
  );
}

const looks = {
  info: { background: colors.surfaceRaised, border: colors.border, text: colors.ink },
  success: { background: colors.successSoft, border: colors.successSoft, text: colors.success },
  warning: { background: colors.warningSoft, border: colors.warningSoft, text: colors.warning },
  danger: { background: colors.dangerSoft, border: colors.dangerSoft, text: colors.danger },
} as const;

const styles = StyleSheet.create({
  box: {
    borderRadius: radius.control,
    borderWidth: 1,
    paddingHorizontal: space[4],
    paddingVertical: space[3],
  },
});
