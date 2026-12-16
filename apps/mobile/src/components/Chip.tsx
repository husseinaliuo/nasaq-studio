import { Pressable, StyleSheet, type PressableProps } from 'react-native';
import { colors, radius, space } from '@/theme';
import { AppText } from './AppText';
import { Icon, type IconName } from './Icon';

export interface ChipProps extends Omit<PressableProps, 'children' | 'style'> {
  label: string;
  icon?: IconName;
  /** Picked: crimson with white text. */
  selected?: boolean;
  /** Latin text like 9:16, in the mono face. */
  mono?: boolean;
}

/**
 * A small rounded label. Pressable when it filters or picks; plain when it only says a fact,
 * like the dialect or the video's shape.
 */
export function Chip({ label, icon, selected = false, mono = false, onPress, ...rest }: ChipProps) {
  const ink = selected ? colors.onAccent : colors.inkMuted;
  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : 'text'}
      accessibilityLabel={label}
      accessibilityState={onPress ? { selected } : undefined}
      disabled={!onPress}
      onPress={onPress}
      hitSlop={6}
      {...rest}
      style={({ pressed }) => [
        styles.chip,
        selected && styles.on,
        pressed && !selected && styles.pressed,
      ]}
    >
      {icon && <Icon name={icon} size={16} color={ink} />}
      <AppText
        variant={mono ? 'mono' : 'label'}
        style={[styles.text, { color: ink }]}
        numberOfLines={1}
      >
        {label}
      </AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: {
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[1],
    paddingHorizontal: space[3],
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceRaised,
  },
  on: { backgroundColor: colors.accent, borderColor: colors.accent },
  pressed: { backgroundColor: colors.surfaceHigh },
  text: { includeFontPadding: false },
});
