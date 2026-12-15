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
}

/** A labelled input with a hint and an error under it, both read out by screen readers. */
export const TextField = forwardRef<TextInputInstance, TextFieldProps>(function TextField(
  { label, hint, error, ltr, style, onFocus, onBlur, ...rest },
  ref,
) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.field}>
      <AppText variant="label" nativeID={`${label}-label`}>
        {label}
      </AppText>
      <TextInput
        ref={ref}
        accessibilityLabel={label}
        accessibilityHint={error ?? hint}
        placeholderTextColor={colors.inkMuted}
        selectionColor={colors.lapis}
        cursorColor={colors.lapis}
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
          focused && styles.focused,
          !!error && styles.invalid,
          style,
        ]}
      />
      {error ? (
        <AppText variant="small" tone="danger" accessibilityLiveRegion="polite">
          {error}
        </AppText>
      ) : hint ? (
        <AppText variant="small">{hint}</AppText>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  field: { gap: space[2] },
  input: {
    minHeight: touchTarget + 4,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.control,
    backgroundColor: colors.surfaceRaised,
    paddingHorizontal: space[4],
    paddingVertical: space[2],
    fontFamily: fonts.medium,
    fontSize: fontSize.lg,
    color: colors.ink,
  },
  // iOS lays out the digits left to right; Android does the same for a run of digits.
  ltr: { writingDirection: 'ltr', letterSpacing: 0.5 },
  focused: { borderColor: colors.focus, borderWidth: 2 },
  invalid: { borderColor: colors.danger, borderWidth: 2 },
});
