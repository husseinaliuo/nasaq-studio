import { forwardRef, useState } from 'react';
import {
  StyleSheet,
  TextInput,
  View,
  type TextInputInstance,
  type TextInputProps,
} from 'react-native';
import { colors, fontSize, fonts, radius, space, touchTarget } from '@/theme';
import { AppText } from './AppText';

export interface TextFieldProps extends TextInputProps {
  label: string;
  hint?: string;
  error?: string | null;
  /** Numbers and codes read left to right, even inside an Arabic screen. */
  ltr?: boolean;
  /** Written on Paper: a script line in the screenplay face, on the light sheet. */
  paper?: boolean;
}

/** A labelled input with a hint and an error under it, both read out by screen readers. */
export const TextField = forwardRef<TextInputInstance, TextFieldProps>(function TextField(
  { label, hint, error, ltr, paper, style, onFocus, onBlur, ...rest },
  ref,
) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.field}>
      <AppText variant="label" nativeID={`${label}-label`} style={paper && paperStyles.muted}>
        {label}
      </AppText>
      <TextInput
        ref={ref}
        accessibilityLabel={label}
        accessibilityHint={error ?? hint}
        placeholderTextColor={paper ? colors.paperMuted : colors.inkSubtle}
        selectionColor={colors.accent}
        cursorColor={colors.accent}
        {...rest}
        onFocus={(e) => {
          setFocused(true);
          onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocused(false);
          onBlur?.(e);
        }}
        style={[
          styles.input,
          ltr && styles.ltr,
          paper && paperStyles.input,
          focused && (paper ? paperStyles.focused : styles.focused),
          !!error && (paper ? paperStyles.invalid : styles.invalid),
          style,
        ]}
      />
      {error ? (
        <AppText
          variant="small"
          tone="danger"
          accessibilityLiveRegion="polite"
          style={paper && paperStyles.warn}
        >
          {error}
        </AppText>
      ) : hint ? (
        <AppText variant="small" style={paper && paperStyles.muted}>
          {hint}
        </AppText>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  field: { gap: space[2] },
  input: {
    minHeight: touchTarget + 4,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.control,
    backgroundColor: colors.surfaceRaised,
    paddingHorizontal: space[4],
    paddingVertical: space[3],
    fontFamily: fonts.regular,
    fontSize: fontSize.md,
    color: colors.ink,
  },
  // iOS lays out the digits left to right; Android does the same for a run of digits.
  ltr: { writingDirection: 'ltr', letterSpacing: 0.5 },
  focused: { borderColor: colors.focus, borderWidth: 2 },
  invalid: { borderColor: colors.danger, borderWidth: 2 },
});

const paperStyles = StyleSheet.create({
  input: {
    backgroundColor: 'transparent',
    borderColor: 'rgba(26, 25, 22, 0.16)',
    color: colors.paperInk,
    fontFamily: fonts.display,
    fontSize: fontSize.xl,
    lineHeight: 30,
  },
  focused: { borderColor: colors.paperInk, borderWidth: 1.5 },
  invalid: { borderColor: colors.paperWarn, borderWidth: 1.5 },
  muted: { color: colors.paperMuted },
  warn: { color: colors.paperWarn },
});
