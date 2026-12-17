import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { colors, fonts, space } from '@/theme';
import { AppText } from './AppText';

/**
 * A row of words that filters a list, like the sections of a film site: the one picked is light
 * with a gold line under it, the rest are muted. It scrolls sideways when the words don't fit.
 */
export function FilterTabs<K extends string>({
  options,
  value,
  onChange,
  accessibilityLabel,
}: {
  options: { key: K; label: string }[];
  value: K;
  onChange: (key: K) => void;
  accessibilityLabel: string;
}) {
  return (
    <View style={styles.wrap}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        accessibilityLabel={accessibilityLabel}
        contentContainerStyle={styles.row}
      >
        {options.map((o) => {
          const on = o.key === value;
          return (
            <Pressable
              key={o.key}
              accessibilityRole="button"
              accessibilityLabel={o.label}
              accessibilityState={{ selected: on }}
              onPress={() => onChange(o.key)}
              hitSlop={6}
              style={[styles.tab, on && styles.on]}
            >
              <AppText style={[styles.text, on && styles.textOn]} numberOfLines={1}>
                {o.label}
              </AppText>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  row: { gap: space[5], paddingHorizontal: space[4] },
  tab: {
    paddingTop: space[1],
    paddingBottom: space[2],
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  on: { borderBottomColor: colors.accent },
  text: { fontFamily: fonts.medium, fontSize: 13, lineHeight: 22, color: colors.inkSubtle },
  textOn: { color: colors.ink },
});
