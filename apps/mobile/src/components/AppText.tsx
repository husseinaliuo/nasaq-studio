import { StyleSheet, Text, type TextProps } from 'react-native';
import { colors, fontSize, fonts, leading } from '@/theme';

type Variant = 'body' | 'muted' | 'small' | 'label' | 'heading' | 'title';

export interface AppTextProps extends TextProps {
  variant?: Variant;
  tone?: 'ink' | 'lapis' | 'danger' | 'success' | 'onLapis';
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
  lapis: colors.lapis,
  danger: colors.danger,
  success: colors.success,
  onLapis: colors.onLapis,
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
  label: { ...line(fontSize.sm, leading.tight), fontFamily: fonts.medium },
  heading: { ...line(fontSize.xl, leading.tight), fontFamily: fonts.bold },
  title: {
    ...line(fontSize['2xl'], leading.tight),
    fontFamily: fonts.display,
    color: colors.lapis,
  },
});
