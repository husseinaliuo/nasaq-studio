import { ActivityIndicator, Pressable, StyleSheet, View, type PressableProps } from 'react-native';
import { colors, fontSize, fonts, radius, space, touchTarget } from '@/theme';
import { AppText } from './AppText';

type Variant = 'primary' | 'secondary' | 'danger' | 'quiet';

export interface ButtonProps extends Omit<PressableProps, 'children' | 'style'> {
  label: string;
  variant?: Variant;
  busy?: boolean;
}

/** A full-width button with a thumb-sized target. While busy it shows a spinner and can't be pressed twice. */
export function Button({
  label,
  variant = 'primary',
  busy = false,
  disabled,
  ...rest
}: ButtonProps) {
  const inactive = disabled || busy;
  const look = looks[variant];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!inactive, busy }}
      disabled={inactive}
      hitSlop={4}
      {...rest}
      style={({ pressed }) => [
        styles.base,
        { backgroundColor: pressed ? look.pressed : look.background, borderColor: look.border },
        inactive && !busy && styles.disabled,
      ]}
    >
      <View style={styles.row}>
        {busy && <ActivityIndicator color={look.text} />}
        <AppText style={[styles.label, { color: look.text }]} numberOfLines={2}>
          {label}
        </AppText>
      </View>
    </Pressable>
  );
}

const looks = {
  primary: {
    background: colors.lapis,
    pressed: colors.lapisStrong,
    border: colors.lapis,
    text: colors.onLapis,
  },
  secondary: {
    background: colors.surfaceRaised,
    pressed: colors.lapisSoft,
    border: colors.borderStrong,
    text: colors.lapis,
  },
  danger: {
    background: colors.danger,
    pressed: colors.dangerStrong,
    border: colors.danger,
    text: colors.onLapis,
  },
  quiet: {
    background: 'transparent',
    pressed: colors.lapisSoft,
    border: 'transparent',
    text: colors.lapis,
  },
} as const;

const styles = StyleSheet.create({
  base: {
    minHeight: touchTarget,
    borderRadius: radius.control,
    borderWidth: 1,
    paddingHorizontal: space[4],
    paddingVertical: space[2],
    justifyContent: 'center',
  },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space[2] },
  label: { fontFamily: fonts.medium, fontSize: fontSize.md, lineHeight: 24, textAlign: 'center' },
  disabled: { opacity: 0.5 },
});
