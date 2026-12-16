import type { AspectRatio } from '@nasaq/api';
import { t } from '@nasaq/i18n';
import { useVideoPlayer, VideoView, type VideoPlayer as Player } from 'expo-video';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  I18nManager,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { AppText, Button, Icon, type IconName } from '@/components';
import { colors, radius, shadow, space, touchTarget } from '@/theme';
import { ratioNumber } from './shape';

/** A tall video takes at most this share of the screen's height, so its controls stay in view. */
const MOST_OF_HEIGHT = 0.6;

/** 75.4 seconds reads 01:15. */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * How long the video is. The player's own figure comes first, but a file can carry a wrong one
 * (a video that says it lasts a second while it plays for fifteen), so it is never shorter than
 * where the video has got to, and the length the server made is the fallback.
 */
export function lengthOf(reported: number, at: number, made = 0): number {
  const known = Number.isFinite(reported) && reported > 0 ? reported : 0;
  if (known >= at && (known >= made * 0.5 || made === 0)) return known;
  return Math.max(at, made);
}

/**
 * The finished video, part of the page: it sits in a rounded frame of its own shape, and its
 * controls are the app's, below it on the page (play, where it is, sound, full screen), not a
 * dark bar over the picture. A tap on the picture plays or pauses it. It starts by itself. A
 * long video whose parts could not be joined comes as several files: they play one after
 * another, and the first comes back when the last ends.
 */
export function VideoPlayer({
  urls,
  aspectRatio = '9:16',
  seconds = 0,
}: {
  urls: string[];
  /** The shape it was made at, until the file says its own. */
  aspectRatio?: AspectRatio;
  /** How long it was made to be, for when the file's own length is wrong. */
  seconds?: number;
}) {
  const key = urls.join('\n');
  const view = useRef<VideoView>(null);
  const window = useWindowDimensions();
  const player = useVideoPlayer(urls[0]!, (p) => {
    p.loop = false;
    p.timeUpdateEventInterval = 0.25;
    p.play();
  });
  const [playing, setPlaying] = useState(true);
  const [status, setStatus] = useState<'loading' | 'readyToPlay' | 'error' | 'idle'>('loading');
  const [time, setTime] = useState(0);
  const [reported, setReported] = useState(0);
  const [muted, setMuted] = useState(false);
  const [ended, setEnded] = useState(false);
  const [part, setPart] = useState(0);
  const [fullscreen, setFullscreen] = useState(false);
  const [barWidth, setBarWidth] = useState(0);
  const [shape, setShape] = useState(() => ratioNumber(aspectRatio));

  const parts = key.split('\n');

  useEffect(() => {
    const list = key.split('\n');
    let at = 0;
    const subs = [
      player.addListener('playingChange', ({ isPlaying }) => setPlaying(isPlaying)),
      player.addListener('statusChange', ({ status: next }) => {
        setStatus(next);
        if (next === 'readyToPlay') setReported(player.duration);
      }),
      player.addListener('sourceLoad', ({ duration, availableVideoTracks }) => {
        setReported(duration);
        // The frame takes the shape of the file itself.
        const size = availableVideoTracks?.[0]?.size;
        if (size?.width && size.height) setShape(size.width / size.height);
      }),
      player.addListener('timeUpdate', ({ currentTime }) => {
        setTime(currentTime);
        if (player.duration) setReported(player.duration);
      }),
      player.addListener('mutedChange', ({ muted: next }) => setMuted(next)),
      player.addListener('playToEnd', () => {
        if (list.length < 2) {
          setEnded(true);
          return;
        }
        at = (at + 1) % list.length;
        setPart(at);
        setTime(0);
        player.replace(list[at]!);
        if (at > 0) player.play();
        else setEnded(true);
      }),
    ];
    return () => subs.forEach((s) => s.remove());
  }, [player, key]);

  // A long video in parts: each part's length is its own, so the hint is spread over them.
  const length = lengthOf(reported, time, parts.length > 1 ? 0 : seconds);
  const toggle = () => {
    if (ended) {
      setEnded(false);
      seekTo(player, 0);
      player.play();
    } else if (playing) player.pause();
    else player.play();
  };
  const seek = (x: number) => {
    if (!barWidth || !length) return;
    const along = Math.min(1, Math.max(0, x / barWidth));
    // Right to left, the bar fills from the right like the rest of the screen.
    const to = (I18nManager.isRTL ? 1 - along : along) * length;
    seekTo(player, to);
    setTime(to);
    setEnded(false);
  };
  const progress = length ? Math.min(1, time / length) : 0;
  const icon: IconName = ended ? 'replay' : playing ? 'pause' : 'play-arrow';
  const label = ended ? t('player.replay') : playing ? t('player.pause') : t('player.play');
  // Tall videos are kept short enough that the controls under them stay on the screen.
  const frame = { aspectRatio: shape, maxWidth: window.height * MOST_OF_HEIGHT * shape };

  if (status === 'error') {
    return (
      <View style={[styles.frame, frame, styles.center]}>
        <Icon name="error-outline" size={40} color={colors.accent} />
        <AppText style={styles.centered}>{t('player.error')}</AppText>
        <Button
          label={t('player.retry')}
          variant="secondary"
          onPress={() => {
            setStatus('loading');
            player.replace(parts[part]!);
            player.play();
          }}
        />
      </View>
    );
  }

  return (
    <View style={styles.player}>
      <View style={[styles.frame, frame]}>
        <VideoView
          ref={view}
          player={player}
          style={StyleSheet.absoluteFill}
          contentFit="contain"
          nativeControls={fullscreen}
          fullscreenOptions={{ enable: true }}
          onFullscreenEnter={() => setFullscreen(true)}
          onFullscreenExit={() => setFullscreen(false)}
          accessibilityLabel={t('generation.title')}
        />
        {/* A tap on the picture plays or pauses it; the button below says the same aloud. */}
        <Pressable
          accessible={false}
          onPress={toggle}
          style={[StyleSheet.absoluteFill, styles.center]}
        >
          {status === 'loading' ? (
            <ActivityIndicator color={colors.accent} accessibilityLabel={t('player.loading')} />
          ) : (
            (!playing || ended) && (
              <View style={styles.big}>
                <Icon name={icon} size={36} color={colors.onAccent} />
              </View>
            )
          )}
        </Pressable>
        {parts.length > 1 && (
          <View style={styles.partPill} pointerEvents="none">
            <AppText variant="meta" style={styles.partText}>
              {t('player.part', { n: part + 1, total: parts.length })}
            </AppText>
          </View>
        )}
      </View>

      <View style={styles.controls}>
        <Pressable
          accessibilityRole="adjustable"
          accessibilityLabel={t('player.seek')}
          accessibilityValue={{
            text: t('player.time', { now: clock(time), total: clock(length) }),
          }}
          onLayout={(e: LayoutChangeEvent) => setBarWidth(e.nativeEvent.layout.width)}
          onPress={(e) => seek(e.nativeEvent.locationX)}
          hitSlop={{ top: 14, bottom: 14 }}
          style={styles.track}
        >
          <View style={[styles.fill, { width: `${progress * 100}%` }]} />
        </Pressable>
        <View style={styles.row}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={label}
            onPress={toggle}
            style={({ pressed }) => [styles.play, pressed && styles.playPressed]}
          >
            <Icon name={icon} size={28} color={colors.onAccent} />
          </Pressable>
          <AppText variant="mono" style={styles.time}>
            {`${clock(time)} / ${clock(length)}`}
          </AppText>
          <View style={styles.spacer} />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={muted ? t('player.unmute') : t('player.mute')}
            onPress={() => {
              muteOn(player, !muted);
              setMuted(!muted);
            }}
            hitSlop={4}
            style={({ pressed }) => [styles.round, pressed && styles.roundPressed]}
          >
            <Icon name={muted ? 'volume-off' : 'volume-up'} size={22} color={colors.accent} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('player.fullscreen')}
            onPress={() => void view.current?.enterFullscreen()}
            hitSlop={4}
            style={({ pressed }) => [styles.round, pressed && styles.roundPressed]}
          >
            <Icon name="fullscreen" size={24} color={colors.accent} />
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  player: { gap: space[3] },
  frame: {
    width: '100%',
    alignSelf: 'center',
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceContainer,
    overflow: 'hidden',
  },
  center: { alignItems: 'center', justifyContent: 'center', gap: space[3], padding: space[5] },
  centered: { textAlign: 'center' },
  big: {
    width: 64,
    height: 64,
    borderRadius: radius.pill,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadow,
  },
  partPill: {
    position: 'absolute',
    top: space[3],
    start: space[3],
    paddingHorizontal: space[3],
    paddingVertical: space[1],
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceRaised,
  },
  partText: { color: colors.ink },
  controls: {
    gap: space[3],
    padding: space[4],
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceRaised,
  },
  track: {
    height: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceHigh,
    overflow: 'hidden',
  },
  fill: { height: '100%', borderRadius: radius.pill, backgroundColor: colors.accent },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  play: {
    width: touchTarget + 4,
    height: touchTarget + 4,
    borderRadius: radius.pill,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playPressed: { backgroundColor: colors.accentStrong },
  time: { color: colors.ink, fontSize: 13, lineHeight: 18 },
  spacer: { flex: 1 },
  round: {
    width: touchTarget,
    height: touchTarget,
    borderRadius: radius.pill,
    backgroundColor: colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  roundPressed: { backgroundColor: colors.surfaceHigh },
});

// The player is a native object that is changed by setting its fields, as expo-video documents.
function seekTo(player: Player, seconds: number) {
  player.currentTime = seconds;
}
function muteOn(player: Player, muted: boolean) {
  player.muted = muted;
}
