import { StyleSheet, View } from 'react-native';
import { colors, fonts, space } from '@/theme';
import { AppText } from './AppText';

export type BadgeTone = 'done' | 'draft' | 'working' | 'failed';

/**
 * A small status label that sits on a picture: green when ready, gold when it waits for you,
 * violet while it is being made, red when it did not work. A dot comes before the word.
 */
export function Badge({ label, tone }: { label: string; tone: BadgeTone }) {
  const look = looks[tone];
  return (
    <View style={[styles.badge, { backgroundColor: look.fill, borderColor: look.line }]}>
      <View style={[styles.dot, { backgroundColor: look.ink }]} />
      <AppText style={[styles.text, { color: look.ink }]} numberOfLines={1}>
        {label}
      </AppText>
    </View>
  );
}

const looks = {
  done: { fill: 'rgba(16,41,31,0.88)', line: 'rgba(61,220,151,0.4)', ink: colors.success },
  draft: {
    fill: 'rgba(46,38,21,0.9)',
    line: 'rgba(245,183,62,0.45)',
    ink: colors.accentGradientStart,
  },
  working: { fill: 'rgba(30,27,58,0.9)', line: 'rgba(139,123,255,0.5)', ink: '#c3baff' },
  failed: { fill: 'rgba(46,21,25,0.9)', line: 'rgba(255,107,122,0.45)', ink: colors.dangerStrong },
} as const;

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    paddingHorizontal: space[2],
    borderRadius: 6,
    borderWidth: 1,
  },
  dot: { width: 6, height: 6, borderRadius: 3 },
  text: { fontFamily: fonts.medium, fontSize: 11, lineHeight: 20 },
});
