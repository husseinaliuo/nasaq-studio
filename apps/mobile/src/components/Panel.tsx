import { Children, Fragment, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { colors, radius, space } from '@/theme';

/**
 * A quiet L1 surface for a list or a group: one step up from the page, a hairline frame,
 * and a hairline between rows. No shadow, no colour fill.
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
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.card,
    overflow: 'hidden',
  },
  row: { paddingHorizontal: space[4], paddingVertical: space[4] },
  rule: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border },
});
