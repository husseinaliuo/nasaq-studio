import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { colors, fontSize, fonts, radius, space } from '@/theme';

/**
 * A sheet of paper for script lines, so a scenario reads like a printed screenplay.
 * The one light surface in the dark app. Text on it uses paperText.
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
    lineHeight: 20,
  },
  line: {
    color: colors.paperInk,
    fontFamily: fonts.display,
    fontSize: fontSize.xl,
    lineHeight: 30,
  },
  direction: { color: colors.paperMuted, fontSize: fontSize.sm, lineHeight: 22 },
  title: { color: colors.paperInk, fontFamily: fonts.display, fontSize: 26, lineHeight: 32 },
  warn: { color: colors.paperWarn },
});

const styles = StyleSheet.create({
  paper: {
    backgroundColor: colors.paper,
    borderRadius: radius.card,
    paddingHorizontal: space[5],
    paddingVertical: space[6],
    gap: space[5],
  },
});
