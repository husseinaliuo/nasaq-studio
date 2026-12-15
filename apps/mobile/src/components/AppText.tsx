import { StyleSheet, Text, type TextProps } from 'react-native';
import { colors, fontSize, fonts, leading } from '@/theme';

type Variant = 'body' | 'muted' | 'small' | 'meta' | 'label' | 'heading' | 'title' | 'display';

export interface AppTextProps extends TextProps {
  variant?: Variant;
  tone?: 'ink' | 'muted' | 'accent' | 'danger' | 'success' | 'onAccent';
}

/** Text in the design system's fonts and sizes. Every string passed in comes from t(). */
export function AppText({ variant = 'body', tone, style, ...rest }: AppTextProps) {
  return (
    <Text
      {...rest}
      style={[styles.base, styles[variant], tone && { color: toneColor[tone] }, style]}
    />
  );
}

const toneColor = {
  ink: colors.ink,
  muted: colors.inkMuted,
  accent: colors.accent,
  danger: colors.danger,
  success: colors.success,
  onAccent: colors.onAccent,
} as const;

const line = (size: number, height: number) => ({
  fontSize: size,
  lineHeight: Math.round(size * height),
});

const styles = StyleSheet.create({
  base: { color: colors.ink, fontFamily: fonts.regular, textAlign: 'auto' },
  body: line(fontSize.md, leading.body),
  muted: { ...line(fontSize.md, leading.body), color: colors.inkMuted },
  small: { ...line(fontSize.sm, leading.body), color: colors.inkMuted },
  // Meta only: dates, counts, small print. Never the main content of a screen.
  meta: { ...line(fontSize.xs, 1.4), color: colors.inkSubtle },
  label: { ...line(fontSize.sm, leading.tight), fontFamily: fonts.medium, color: colors.inkMuted },
  heading: { ...line(fontSize.lg, leading.tight), fontFamily: fonts.semibold },
  title: { ...line(fontSize['2xl'], leading.tight), fontFamily: fonts.display },
  // The one big number or line on a screen, like the balance.
  display: { ...line(56, 1.1), fontFamily: fonts.display },
});
