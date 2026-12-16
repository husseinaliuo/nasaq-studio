import { t } from '@nasaq/i18n';
import { Pressable, StyleSheet, View, type PressableProps } from 'react-native';
import { colors, radius, space, touchTarget } from '@/theme';
import { AppText } from './AppText';
import { Icon, type IconName } from './Icon';

export interface LinkRowProps extends Omit<PressableProps, 'children' | 'style'> {
  label: string;
  /** A quieter second line, such as a status and a date. */
  meta?: string;
  /** A small picture in a soft crimson square at the row's start, as in the design. */
  icon?: IconName;
}

/** A row in a Panel that opens another screen. The whole row is the target. */
export function LinkRow({ label, meta, icon, ...rest }: LinkRowProps) {
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={meta ? t('common.pair', { first: label, second: meta }) : label}
      {...rest}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      {icon ? (
        <View style={styles.badge}>
          <Icon name={icon} size={20} color={colors.accent} />
        </View>
      ) : null}
      <View style={styles.text}>
        <AppText numberOfLines={2}>{label}</AppText>
        {meta ? <AppText variant="meta">{meta}</AppText> : null}
      </View>
      <Icon name="chevron-left" size={22} color={colors.inkSubtle} />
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
  badge: {
    width: 40,
    height: 40,
    borderRadius: radius.control,
    backgroundColor: colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { backgroundColor: colors.surfaceHigh },
  text: { flex: 1, gap: space[1], paddingVertical: space[3] },
});
