import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { colors, fontSize, fonts, radius, shadow, space } from '@/theme';

/**
 * A white sheet for script lines, so a scenario reads like a printed screenplay.
 * Text on it uses paperText.
 */
export function Paper({ children }: { children: ReactNode }) {
  return <View style={styles.paper}>{children}</View>;
}

/** Text styles for things written on Paper. */
export const paperText = StyleSheet.create({
  speaker: {
    color: colors.paperMuted,
    fontFamily: fonts.semibold,
    fontSize: fontSize.sm,
    lineHeight: 22,
  },
  line: {
    color: colors.paperInk,
    fontFamily: fonts.regular,
    fontSize: fontSize.lg,
    lineHeight: 30,
  },
  direction: { color: colors.paperMuted, fontSize: fontSize.sm, lineHeight: 22 },
  title: { color: colors.paperInk, fontFamily: fonts.display, fontSize: 24, lineHeight: 32 },
  warn: { color: colors.paperWarn },
});

const styles = StyleSheet.create({
  paper: {
    backgroundColor: colors.paper,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadow,
    paddingHorizontal: space[5],
    paddingVertical: space[6],
    gap: space[5],
  },
});
