import { StyleSheet, Text, type TextProps } from 'react-native';
import { colors, fontSize, fonts } from '@/theme';

type Variant =
  'body' | 'muted' | 'small' | 'meta' | 'label' | 'heading' | 'title' | 'display' | 'mono';

export interface AppTextProps extends TextProps {
  variant?: Variant;
  tone?: 'ink' | 'muted' | 'accent' | 'danger' | 'success' | 'onAccent' | 'secondary';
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
  secondary: colors.secondary,
} as const;

const line = (size: number, height: number) => ({ fontSize: size, lineHeight: height });

const styles = StyleSheet.create({
  base: { color: colors.ink, fontFamily: fonts.regular, textAlign: 'auto' },
  // Almarai for reading: body 16/24, secondary 14/22, meta 12/18. Almarai puts the dots of a
  // final ي far below the line, so any Almarai text needs a line about 1.5 times its size or
  // Android cuts the dots off and ي reads as ى.
  body: line(fontSize.md, 24),
  muted: { ...line(fontSize.md, 24), color: colors.inkMuted },
  small: { ...line(fontSize.sm, 22), color: colors.inkMuted },
  // Meta only: dates, counts, small print. Never the main content of a screen.
  meta: { ...line(fontSize.xs, 18), color: colors.inkSubtle },
  label: { ...line(fontSize.sm, 22), fontFamily: fonts.medium, color: colors.inkMuted },
  // Changa for headlines: 20/28, 24/32, and 40/48 for the one big number of a screen.
  heading: { ...line(fontSize.xl, 28), fontFamily: fonts.display },
  title: { ...line(fontSize['2xl'], 32), fontFamily: fonts.display },
  display: { ...line(40, 48), fontFamily: fonts.displayBold },
  // Times, sizes and codes: JetBrains Mono, Latin digits that line up.
  mono: {
    ...line(13, 18),
    fontFamily: fonts.mono,
    fontVariant: ['tabular-nums'],
    writingDirection: 'ltr',
  },
});
