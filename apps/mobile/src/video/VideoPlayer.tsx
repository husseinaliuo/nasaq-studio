import { t } from '@nasaq/i18n';
import { useVideoPlayer, VideoView, type VideoPlayer as Player } from 'expo-video';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  I18nManager,
  Pressable,
  StyleSheet,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { AppText, Button, Icon } from '@/components';
import { colors, radius, space, touchTarget } from '@/theme';

/** The controls fade away this long after the last touch while the video plays. */
const HIDE_AFTER_MS = 2500;

/** 75.4 seconds reads 01:15. */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * The finished video, played inside the app: vertical, edge to edge on a dark stage, with our own
 * controls on top (play and pause, where it is with a bar to jump, sound, full screen). It starts
 * by itself. A long video whose parts could not be joined comes as several files: they play one
 * after another, and the first comes back when the last ends.
 */
export function VideoPlayer({ urls }: { urls: string[] }) {
  const key = urls.join('\n');
  const view = useRef<VideoView>(null);
  const player = useVideoPlayer(urls[0]!, (p) => {
    p.loop = false;
    p.timeUpdateEventInterval = 0.25;
    p.play();
  });
  const [playing, setPlaying] = useState(true);
  const [status, setStatus] = useState<'loading' | 'readyToPlay' | 'error' | 'idle'>('loading');
  const [time, setTime] = useState(0);
  const [length, setLength] = useState(0);
  const [muted, setMuted] = useState(false);
  const [ended, setEnded] = useState(false);
  const [part, setPart] = useState(0);
  const [shown, setShown] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);
  const [barWidth, setBarWidth] = useState(0);
  const hide = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const parts = key.split('\n');

  // While it plays, the controls step aside after a moment; any touch brings them back.
  const poke = useCallback(() => {
    setShown(true);
    if (hide.current) clearTimeout(hide.current);
    hide.current = setTimeout(() => setShown(false), HIDE_AFTER_MS);
  }, []);
  useEffect(() => {
    // Paused, the controls stay put (see `visible`); playing, they hide after a moment.
    if (playing) hide.current = setTimeout(() => setShown(false), HIDE_AFTER_MS);
    return () => {
      if (hide.current) clearTimeout(hide.current);
    };
  }, [playing]);
  const visible = shown || !playing;

  useEffect(() => {
    const list = key.split('\n');
    let at = 0;
    const subs = [
      player.addListener('playingChange', ({ isPlaying }) => setPlaying(isPlaying)),
      player.addListener('statusChange', ({ status: next }) => {
        setStatus(next);
        if (next === 'readyToPlay') setLength(player.duration);
      }),
      player.addListener('timeUpdate', ({ currentTime }) => {
        setTime(currentTime);
        if (player.duration) setLength(player.duration);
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

  const toggle = () => {
    poke();
    if (ended) {
      setEnded(false);
      seekTo(player, 0);
      player.play();
    } else if (playing) player.pause();
    else player.play();
  };
  const seek = (x: number) => {
    if (!barWidth || !length) return;
    poke();
    const along = Math.min(1, Math.max(0, x / barWidth));
    // Right to left, the bar fills from the right like the rest of the screen.
    const at = (I18nManager.isRTL ? 1 - along : along) * length;
    seekTo(player, at);
    setTime(at);
    setEnded(false);
  };
  const progress = length ? Math.min(1, time / length) : 0;
  const bigIcon = ended ? 'replay' : playing ? 'pause' : 'play-arrow';
  const bigLabel = ended ? t('player.replay') : playing ? t('player.pause') : t('player.play');

  if (status === 'error') {
    return (
      <View style={[styles.stage, styles.center]}>
        <Icon name="error-outline" size={40} color={colors.inverseInk} />
        <AppText style={styles.onStage}>{t('player.error')}</AppText>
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
    <View style={styles.stage}>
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
      <Pressable
        accessible={false}
        onPress={() => (visible && playing ? setShown(false) : poke())}
        style={StyleSheet.absoluteFill}
      >
        {status === 'loading' && (
          <View style={[StyleSheet.absoluteFill, styles.center]}>
            <ActivityIndicator color={colors.inverseInk} accessibilityLabel={t('player.loading')} />
          </View>
        )}
        {visible && (
          <View style={[StyleSheet.absoluteFill, styles.veil]} pointerEvents="box-none">
            {parts.length > 1 && (
              <View style={styles.partPill}>
                <AppText variant="meta" style={styles.onStage}>
                  {t('player.part', { n: part + 1, total: parts.length })}
                </AppText>
              </View>
            )}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={bigLabel}
              onPress={toggle}
              style={({ pressed }) => [styles.big, pressed && styles.bigPressed]}
            >
              <Icon name={bigIcon} size={40} color={colors.onAccent} />
            </Pressable>
            <View style={styles.bar}>
              <Pressable
                accessibilityRole="adjustable"
                accessibilityLabel={t('player.seek')}
                accessibilityValue={{
                  text: t('player.time', { now: clock(time), total: clock(length) }),
                }}
                onLayout={(e: LayoutChangeEvent) => setBarWidth(e.nativeEvent.layout.width)}
                onPress={(e) => seek(e.nativeEvent.locationX)}
                hitSlop={{ top: 12, bottom: 12 }}
                style={styles.track}
              >
                <View style={[styles.fill, { width: `${progress * 100}%` }]} />
              </Pressable>
              <AppText variant="mono" style={styles.time}>
                {`${clock(time)} / ${clock(length)}`}
              </AppText>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={muted ? t('player.unmute') : t('player.mute')}
                onPress={() => {
                  poke();
                  muteOn(player, !muted);
                  setMuted(!muted);
                }}
                hitSlop={8}
                style={styles.small}
              >
                <Icon
                  name={muted ? 'volume-off' : 'volume-up'}
                  size={22}
                  color={colors.inverseInk}
                />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('player.fullscreen')}
                onPress={() => void view.current?.enterFullscreen()}
                hitSlop={8}
                style={styles.small}
              >
                <Icon name="fullscreen" size={24} color={colors.inverseInk} />
              </Pressable>
            </View>
          </View>
        )}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  stage: {
    width: '100%',
    aspectRatio: 9 / 16,
    alignSelf: 'center',
    borderRadius: radius.card,
    backgroundColor: colors.inverseSurface,
    overflow: 'hidden',
  },
  center: { alignItems: 'center', justifyContent: 'center', gap: space[3], padding: space[5] },
  onStage: { color: colors.inverseInk, textAlign: 'center' },
  veil: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(33, 26, 21, 0.28)',
  },
  partPill: {
    position: 'absolute',
    top: space[3],
    start: space[3],
    paddingHorizontal: space[3],
    paddingVertical: space[1],
    borderRadius: radius.pill,
    backgroundColor: 'rgba(33, 26, 21, 0.7)',
  },
  big: {
    width: 72,
    height: 72,
    borderRadius: radius.pill,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bigPressed: { backgroundColor: colors.accentStrong },
  bar: {
    position: 'absolute',
    start: 0,
    end: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    paddingHorizontal: space[3],
    paddingVertical: space[2],
    backgroundColor: 'rgba(33, 26, 21, 0.6)',
  },
  small: {
    minWidth: touchTarget - 8,
    minHeight: touchTarget - 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  track: {
    flex: 1,
    height: 6,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(253, 238, 229, 0.3)',
    overflow: 'hidden',
  },
  fill: { height: '100%', borderRadius: radius.pill, backgroundColor: colors.secondaryContainer },
  time: { color: colors.inverseInk, fontSize: 11, lineHeight: 14 },
});

// The player is a native object that is changed by setting its fields, as expo-video documents.
function seekTo(player: Player, seconds: number) {
  player.currentTime = seconds;
}
function muteOn(player: Player, muted: boolean) {
  player.muted = muted;
}
