import type { ReactNode } from 'react';
import {
  Image,
  Pressable,
  StyleSheet,
  View,
  type ImageSourcePropType,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { colors, fonts, gradients, radius, space } from '@/theme';
import { AppText } from './AppText';

export interface PosterProps extends Omit<PressableProps, 'children' | 'style'> {
  /** The picture that fills the card. Without one, the card is lit by its backdrop gradient. */
  picture?: ImageSourcePropType;
  /** A CSS gradient behind everything, for a card with no picture yet. */
  backdrop?: string;
  /** What else fills the card above the picture, like a playing clip or a spinner. */
  fill?: ReactNode;
  /** The big corner number of a template, like 01. */
  number?: string;
  /** A small mono tag in the other top corner: a length like 00:15, or a shape like 9:16. */
  tag?: string;
  /** A status badge at the top. */
  badge?: ReactNode;
  /** A small gold line above the title: the kind, or a date. */
  kicker?: string;
  title?: string;
  /** A quieter line under the title. */
  meta?: string;
  /** At the bottom, under the words, such as a "try" pill or a progress bar. */
  footer?: ReactNode;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * A card of "Full-Bleed Cinema": the picture fills it like a film poster, a dark gradient rises
 * from the bottom and the words sit on it in Changa. Templates, projects and videos all use it.
 */
export function Poster({
  picture,
  backdrop,
  fill,
  number,
  tag,
  badge,
  kicker,
  title,
  meta,
  footer,
  style,
  onPress,
  ...rest
}: PosterProps) {
  return (
    <Pressable
      disabled={!onPress}
      onPress={onPress}
      {...rest}
      style={({ pressed }) => [
        styles.card,
        backdrop ? { backgroundImage: backdrop } : null,
        pressed && styles.pressed,
        style,
      ]}
    >
      {picture ? (
        <Image
          source={picture}
          resizeMode="cover"
          style={StyleSheet.absoluteFill}
          accessibilityIgnoresInvertColors
        />
      ) : null}
      {fill}
      <View style={styles.shade} pointerEvents="none" />
      <View style={styles.top} pointerEvents="none">
        {number ? <AppText style={styles.number}>{number}</AppText> : badge ? badge : <View />}
        {tag ? (
          <View style={styles.tag}>
            <AppText variant="mono" style={styles.tagText}>
              {tag}
            </AppText>
          </View>
        ) : null}
      </View>
      {number && badge ? (
        <View style={styles.badgeUnder} pointerEvents="none">
          {badge}
        </View>
      ) : null}
      <View style={styles.words} pointerEvents="box-none">
        {kicker ? (
          <AppText variant="meta" style={styles.kicker} numberOfLines={1}>
            {kicker}
          </AppText>
        ) : null}
        {title ? (
          <AppText style={styles.title} numberOfLines={2}>
            {title}
          </AppText>
        ) : null}
        {meta ? (
          <AppText variant="meta" style={styles.meta} numberOfLines={1}>
            {meta}
          </AppText>
        ) : null}
        {footer}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    overflow: 'hidden',
    borderRadius: radius.poster,
    backgroundColor: colors.surfaceRaised,
    justifyContent: 'flex-end',
  },
  pressed: { opacity: 0.85, transform: [{ scale: 0.98 }] },
  shade: { ...StyleSheet.absoluteFill, backgroundImage: gradients.poster },
  top: {
    position: 'absolute',
    top: space[2],
    start: space[2],
    end: space[2],
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },
  badgeUnder: { position: 'absolute', top: 44, start: space[2] },
  number: {
    fontFamily: fonts.displayHeavy,
    fontSize: 22,
    lineHeight: 28,
    color: colors.ink,
    opacity: 0.9,
    textShadowColor: 'rgba(0,0,0,0.6)',
    textShadowRadius: 6,
  },
  tag: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 6,
    backgroundColor: 'rgba(5,5,8,0.6)',
  },
  tagText: { fontSize: 10, lineHeight: 16, color: colors.ink },
  words: { padding: space[3], paddingTop: space[6], gap: 2 },
  kicker: {
    color: colors.accentGradientStart,
    fontFamily: fonts.medium,
    fontSize: 10,
    lineHeight: 16,
  },
  title: {
    fontFamily: fonts.displayBold,
    fontSize: 15,
    lineHeight: 22,
    color: colors.ink,
    textShadowColor: 'rgba(0,0,0,0.5)',
    textShadowRadius: 8,
  },
  meta: { color: colors.inkMuted, fontSize: 11, lineHeight: 18 },
});
