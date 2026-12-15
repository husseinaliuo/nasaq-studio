import { Pressable, StyleSheet, View, type PressableProps } from 'react-native';
import { colors, space, touchTarget } from '@/theme';
import { AppText } from './AppText';

export interface LinkRowProps extends Omit<PressableProps, 'children' | 'style'> {
  label: string;
}

/** A row in a Panel that opens another screen. The whole row is the target. */
export function LinkRow({ label, ...rest }: LinkRowProps) {
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={label}
      {...rest}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <AppText style={styles.label}>{label}</AppText>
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
  label: { flex: 1 },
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
