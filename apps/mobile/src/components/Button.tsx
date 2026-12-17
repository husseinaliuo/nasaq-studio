import { ActivityIndicator, Pressable, StyleSheet, View, type PressableProps } from 'react-native';
import { colors, fontSize, fonts, gradients, radius, space, touchTarget } from '@/theme';
import { AppText } from './AppText';
import { Icon, type IconName } from './Icon';

type Variant = 'primary' | 'secondary' | 'danger' | 'quiet';

export interface ButtonProps extends Omit<PressableProps, 'children' | 'style'> {
  label: string;
  variant?: Variant;
  busy?: boolean;
  /** A Material icon before the label, like the sparkle on "make the video". */
  icon?: IconName;
}

/**
 * A full-width pill button with a thumb-sized target. While busy it shows a spinner and can't be
 * pressed twice.
 */
export function Button({
  label,
  variant = 'primary',
  busy = false,
  icon,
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
        variant === 'primary' && !pressed && styles.gold,
        inactive && !busy && styles.disabled,
      ]}
    >
      <View style={styles.row}>
        {busy ? (
          <ActivityIndicator color={look.text} />
        ) : (
          icon && <Icon name={icon} size={20} color={look.text} />
        )}
        <AppText style={[styles.label, { color: look.text }]} numberOfLines={2}>
          {label}
        </AppText>
      </View>
    </Pressable>
  );
}

const looks = {
  primary: {
    background: colors.accent,
    pressed: colors.accentStrong,
    border: colors.accent,
    text: colors.onAccent,
  },
  secondary: {
    background: colors.surfaceRaised,
    pressed: colors.surfaceHigh,
    border: colors.border,
    text: colors.accent,
  },
  danger: {
    background: colors.danger,
    pressed: colors.dangerStrong,
    border: colors.danger,
    text: colors.onAccent,
  },
  quiet: {
    background: 'transparent',
    pressed: colors.accentSoft,
    border: 'transparent',
    text: colors.accent,
  },
} as const;

const styles = StyleSheet.create({
  base: {
    minHeight: touchTarget + 4,
    borderRadius: radius.pill,
    borderWidth: 1,
    paddingHorizontal: space[5],
    paddingVertical: space[2],
    justifyContent: 'center',
  },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space[2] },
  label: {
    fontFamily: fonts.displayBold,
    fontSize: fontSize.md,
    lineHeight: 24,
    textAlign: 'center',
  },
  disabled: { opacity: 0.5 },
  // The gold of Utu's sun, lit from its top corner like the create button.
  gold: { backgroundImage: gradients.gold },
});
