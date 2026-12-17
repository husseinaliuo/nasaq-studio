import { Children, Fragment, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { colors, radius, shadow, space } from '@/theme';

/**
 * A white L1 card for a list or a group: a hairline frame, a soft warm shadow, and a hairline
 * between rows.
 */
export function Panel({ children, padded = true }: { children: ReactNode; padded?: boolean }) {
  const rows = Children.toArray(children).filter(Boolean);
  return (
    <View style={styles.panel}>
      {rows.map((row, i) => (
        <Fragment key={i}>
          {i > 0 && <View style={styles.rule} />}
          <View style={padded && styles.row}>{row}</View>
        </Fragment>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    backgroundColor: colors.surfaceRaised,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.poster,
    ...shadow,
  },
  row: { paddingHorizontal: space[4], paddingVertical: space[4] },
  rule: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
    marginHorizontal: space[4],
  },
});
