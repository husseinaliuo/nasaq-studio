import { t } from '@nasaq/i18n';
import { Pressable, StyleSheet, View } from 'react-native';
import { colors, radius, space, touchTarget } from '@/theme';
import { AppText } from './AppText';

/** One choice of a list where one is picked (or, with `multiple`, several), thumb-sized. */
export function RadioRow({
  label,
  meta,
  selected,
  onPress,
  divider = true,
  multiple = false,
}: {
  label: string;
  /** A quieter second line. */
  meta?: string;
  selected: boolean;
  onPress: () => void;
  /** A hairline under the row; the last row of a panel has none. */
  divider?: boolean;
  /** A tick box: any number of rows can be on. */
  multiple?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole={multiple ? 'checkbox' : 'radio'}
      accessibilityState={{ checked: selected }}
      accessibilityLabel={meta ? t('common.pair', { first: label, second: meta }) : label}
      onPress={onPress}
      style={({ pressed }) => [styles.row, divider && styles.divider, pressed && styles.pressed]}
    >
      <View style={[styles.radio, multiple && styles.box, selected && styles.radioOn]}>
        {selected && <View style={[styles.dot, multiple && styles.tick]} />}
      </View>
      <View style={styles.flex}>
        <AppText>{label}</AppText>
        {meta ? <AppText variant="meta">{meta}</AppText> : null}
      </View>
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
    paddingVertical: space[3],
  },
  divider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  pressed: { backgroundColor: colors.surfaceHigh },
  radio: {
    width: 22,
    height: 22,
    borderRadius: radius.pill,
    borderWidth: 2,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioOn: { borderColor: colors.accent },
  dot: { width: 10, height: 10, borderRadius: radius.pill, backgroundColor: colors.accent },
  box: { borderRadius: 4 },
  tick: { borderRadius: 2 },
  flex: { flex: 1 },
});
