import { t } from '@nasaq/i18n';
import { Pressable, StyleSheet, View, type PressableProps } from 'react-native';
import { colors, space, touchTarget } from '@/theme';
import { AppText } from './AppText';

export interface LinkRowProps extends Omit<PressableProps, 'children' | 'style'> {
  label: string;
  /** A quieter second line, such as a status and a date. */
  meta?: string;
}

/** A row in a Panel that opens another screen. The whole row is the target. */
export function LinkRow({ label, meta, ...rest }: LinkRowProps) {
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={meta ? t('common.pair', { first: label, second: meta }) : label}
      {...rest}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <View style={styles.text}>
        <AppText numberOfLines={2}>{label}</AppText>
        {meta ? <AppText variant="meta">{meta}</AppText> : null}
      </View>
      <View style={styles.chevron} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: touchTarget + 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    paddingHorizontal: space[4],
  },
  pressed: { backgroundColor: colors.surfaceHigh },
  text: { flex: 1, gap: space[1], paddingVertical: space[3] },
  // A thin "<" drawn with two borders; in RTL it points the way the screen opens.
  chevron: {
    width: 8,
    height: 8,
    borderStartWidth: 1.5,
    borderBottomWidth: 1.5,
    borderColor: colors.inkSubtle,
    transform: [{ rotate: '45deg' }],
  },
});
