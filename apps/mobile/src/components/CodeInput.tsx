import { CODE_LENGTH, normalizeCode } from '@nasaq/api';
import { forwardRef, useState } from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  View,
  type TextInputInstance,
} from 'react-native';
import { colors, fontSize, fonts, radius, space } from '@/theme';
import { AppText } from './AppText';

export interface CodeInputProps {
  value: string;
  onChange: (code: string) => void;
  /** Called once all 6 digits are in, typed, pasted or filled from the SMS. */
  onComplete?: (code: string) => void;
  label: string;
  invalid?: boolean;
  editable?: boolean;
}

/**
 * The 6-digit code as six boxes. One real (invisible) input sits on top, so the keyboard,
 * paste, iOS's code suggestion and Android's SMS autofill all work as with a normal field.
 * The boxes read left to right, like the code in the message.
 */
export const CodeInput = forwardRef<TextInputInstance, CodeInputProps>(function CodeInput(
  { value, onChange, onComplete, label, invalid, editable = true },
  ref,
) {
  const [focused, setFocused] = useState(false);
  const active = Math.min(value.length, CODE_LENGTH - 1);
  return (
    <Pressable
      accessible={false}
      onPress={() => (ref && typeof ref === 'object' ? ref.current?.focus() : undefined)}
    >
      <View style={styles.row} testID="code-boxes">
        {Array.from({ length: CODE_LENGTH }, (_, i) => (
          <View
            key={i}
            style={[
              styles.box,
              focused && i === active && styles.boxActive,
              invalid && styles.boxInvalid,
            ]}
          >
            <AppText style={styles.digit} maxFontSizeMultiplier={1.4}>
              {value[i] ?? ''}
            </AppText>
          </View>
        ))}
      </View>
      <TextInput
        ref={ref}
        testID="code-input"
        value={value}
        onChangeText={(text) => {
          const code = normalizeCode(text);
          onChange(code);
          if (code.length === CODE_LENGTH) onComplete?.(code);
        }}
        editable={editable}
        accessibilityLabel={label}
        keyboardType="number-pad"
        inputMode="numeric"
        textContentType="oneTimeCode"
        autoComplete={Platform.OS === 'android' ? 'sms-otp' : 'one-time-code'}
        maxLength={CODE_LENGTH}
        caretHidden
        contextMenuHidden={false}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={styles.hidden}
      />
    </Pressable>
  );
});

const styles = StyleSheet.create({
  // A code reads left to right whatever the screen's direction.
  row: { flexDirection: 'row', direction: 'ltr', justifyContent: 'center', gap: space[2] },
  box: {
    flex: 1,
    maxWidth: 52,
    aspectRatio: 0.85,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.control,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxActive: { borderColor: colors.focus, borderWidth: 2 },
  boxInvalid: { borderColor: colors.danger, borderWidth: 2 },
  digit: { fontFamily: fonts.bold, fontSize: fontSize['2xl'], lineHeight: 36 },
  // Covers the boxes so a tap anywhere focuses it; nearly transparent so iOS still offers the code.
  hidden: { ...StyleSheet.absoluteFill, opacity: 0.015, color: 'transparent' },
});
