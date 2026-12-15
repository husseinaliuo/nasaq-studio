import { Pressable, StyleSheet, View } from 'react-native';
import { colors, radius, space, touchTarget } from '@/theme';
import { AppText } from './AppText';

/** A short row of options where one is picked, such as who says a line. */
export function Choices({
  label,
  options,
  selected,
  onSelect,
  disabled = false,
}: {
  /** Read out for the group; not shown. */
  label: string;
  options: string[];
  selected: number;
  onSelect: (index: number) => void;
  disabled?: boolean;
}) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.row}>
      {options.map((option, i) => {
        const on = i === selected;
        return (
          <Pressable
            key={`${i}-${option}`}
            accessibilityRole="radio"
            accessibilityLabel={option}
            accessibilityState={{ checked: on, disabled }}
            disabled={disabled}
            onPress={() => onSelect(i)}
            style={({ pressed }) => [styles.option, on && styles.on, pressed && styles.pressed]}
          >
            <AppText variant="small" tone={on ? 'ink' : 'muted'} numberOfLines={1}>
              {option}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: space[2], flexWrap: 'wrap' },
  option: {
    minHeight: touchTarget,
    minWidth: touchTarget * 2,
    paddingHorizontal: space[4],
    borderRadius: radius.control,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  on: { borderColor: colors.accent, backgroundColor: colors.accentSoft },
  pressed: { backgroundColor: colors.surfaceHigh },
});
