import type { AspectRatio } from '@nasaq/api';
import { t } from '@nasaq/i18n';
import { Pressable, StyleSheet, View } from 'react-native';
import { AppText, Icon } from '@/components';
import { colors, radius, space, touchTarget } from '@/theme';
import { SHAPES } from './shape';

/**
 * The video's shape: tall for reels and stories, square for posts, or wide for YouTube. Each
 * option shows its frame, its name and its ratio; the picked one is gold.
 */
export function ShapePicker({
  value,
  onChange,
  compact = false,
  disabled = false,
}: {
  value: AspectRatio;
  onChange: (ratio: AspectRatio) => void;
  /** On the home screen: name and ratio only, without what it suits. */
  compact?: boolean;
  disabled?: boolean;
}) {
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={t('shapes.title')}
      style={[styles.row, compact && styles.segment]}
    >
      {SHAPES.map((shape) => {
        const on = shape.ratio === value;
        const name = t(`shapes.${shape.key}.name`);
        const use = t(`shapes.${shape.key}.use`);
        const ink = on ? colors.onAccent : colors.inkMuted;
        return (
          <Pressable
            key={shape.ratio}
            accessibilityRole="radio"
            accessibilityLabel={t('shapes.option', { name, ratio: shape.ratio, use })}
            accessibilityState={{ checked: on, disabled }}
            disabled={disabled}
            onPress={() => onChange(shape.ratio)}
            style={({ pressed }) => [
              styles.option,
              compact && styles.compact,
              on && styles.on,
              pressed && !on && styles.pressed,
            ]}
          >
            <Icon name={shape.icon} size={compact ? 18 : 24} color={ink} />
            <View style={styles.words}>
              <AppText variant="label" style={[styles.name, { color: ink }]} numberOfLines={1}>
                {name}
              </AppText>
              <AppText variant="mono" style={[styles.ratio, { color: ink }]} numberOfLines={1}>
                {shape.ratio}
              </AppText>
            </View>
            {!compact && (
              <AppText
                variant="meta"
                style={[styles.use, { color: on ? colors.onAccent : colors.inkSubtle }]}
                numberOfLines={2}
              >
                {use}
              </AppText>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: space[2] },
  option: {
    flex: 1,
    minHeight: touchTarget,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space[1],
    paddingVertical: space[3],
    paddingHorizontal: space[2],
    borderRadius: radius.poster,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceRaised,
  },
  // On home: a segmented control, a dark tray with the picked shape in gold.
  segment: {
    gap: 2,
    padding: 3,
    borderRadius: radius.chip + 3,
    backgroundColor: colors.surface,
  },
  compact: {
    flexDirection: 'row',
    minHeight: 36,
    paddingVertical: space[1],
    paddingHorizontal: space[1],
    borderRadius: radius.chip,
    borderWidth: 0,
    backgroundColor: 'transparent',
  },
  on: { backgroundColor: colors.accent, borderColor: colors.accent },
  pressed: { backgroundColor: colors.surfaceHigh },
  words: { flexDirection: 'row', alignItems: 'baseline', gap: space[1] },
  name: { includeFontPadding: false },
  ratio: { fontSize: 11, lineHeight: 14, includeFontPadding: false },
  use: { textAlign: 'center', fontSize: 12, lineHeight: 20 },
});
