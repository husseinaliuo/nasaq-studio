import { isActiveGeneration, type VideoListItem } from '@nasaq/api';
import { formatDate, t } from '@nasaq/i18n';
import { useVideoPlayer, VideoView, type VideoPlayer as Player } from 'expo-video';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
  type ListViewToken,
} from 'react-native';
import { AppText, Icon, type IconName } from '@/components';
import { colors, fonts, glass, gradients, radius, space, touchTarget } from '@/theme';
import { shapeOf } from './shape';
import { shareVideo } from './share';
import { clock } from './VideoPlayer';

/**
 * "My videos" like Reels: one video to a screen, shown whole at its own shape, playing by
 * itself. A swipe up brings the next one. Only the video on the screen plays; the ones next to
 * it are loaded and paused so a swipe shows them at once, and the rest wait as plain frames. The
 * sound is one switch for the whole list.
 */
export function ReelFeed({
  videos,
  focused,
  onOpen,
}: {
  videos: VideoListItem[];
  /** False while another screen covers this one, so nothing plays behind it. */
  focused: boolean;
  onOpen: (id: string) => void;
}) {
  const window = useWindowDimensions();
  const [height, setHeight] = useState(window.height);
  const [active, setActive] = useState(0);
  const [muted, setMuted] = useState(false);
  const onViewable = useCallback(({ viewableItems }: { viewableItems: ListViewToken[] }) => {
    const first = viewableItems.find((v) => v.isViewable && v.index != null);
    if (first?.index != null) setActive(first.index);
  }, []);

  return (
    <View
      style={styles.feed}
      onLayout={(e) => {
        const next = Math.round(e.nativeEvent.layout.height);
        if (next > 0) setHeight(next);
      }}
    >
      <FlatList
        data={videos}
        keyExtractor={(v) => v.generation.id}
        pagingEnabled
        snapToInterval={height}
        snapToAlignment="start"
        decelerationRate="fast"
        showsVerticalScrollIndicator={false}
        getItemLayout={(_, index) => ({ length: height, offset: height * index, index })}
        onViewableItemsChanged={onViewable}
        viewabilityConfig={VIEWABLE}
        initialNumToRender={2}
        maxToRenderPerBatch={2}
        windowSize={3}
        renderItem={({ item, index }) => (
          <Reel
            video={item}
            height={height}
            index={index}
            total={videos.length}
            near={Math.abs(index - active) <= 1}
            playing={focused && index === active}
            muted={muted}
            onMute={() => setMuted((m) => !m)}
            onOpen={onOpen}
          />
        )}
      />
    </View>
  );
}

const VIEWABLE = { itemVisiblePercentThreshold: 60 };

function Reel({
  video,
  height,
  index,
  total,
  near,
  playing,
  muted,
  onMute,
  onOpen,
}: {
  video: VideoListItem;
  height: number;
  index: number;
  total: number;
  near: boolean;
  playing: boolean;
  muted: boolean;
  onMute: () => void;
  onOpen: (id: string) => void;
}) {
  const g = video.generation;
  const title = video.title ?? t('videos.untitled');
  const making = isActiveGeneration(g.status);
  const url = g.videoUrl;
  const parts = g.partUrls && g.partUrls.length > 1 ? g.partUrls : url ? [url] : [];
  const shape = shapeOf(g.aspectRatio);
  const [sharing, setSharing] = useState(false);
  const [shareFailed, setShareFailed] = useState(false);

  const share = async () => {
    if (!url) return;
    setSharing(true);
    setShareFailed(false);
    try {
      await shareVideo(g.id, url);
    } catch {
      setShareFailed(true);
    } finally {
      setSharing(false);
    }
  };

  return (
    <View
      style={[styles.reel, { height }]}
      accessibilityLabel={t('videos.position', { n: index + 1, total })}
    >
      {parts.length > 0 && near ? (
        <ReelVideo parts={parts} playing={playing} muted={muted} />
      ) : making ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.inverseInk} size="large" />
          <AppText variant="label" style={styles.light}>
            {t('videos.status.making')}
          </AppText>
          <AppText variant="small" style={[styles.dim, styles.middle]}>
            {t('videos.makingBody')}
          </AppText>
        </View>
      ) : (
        <View style={styles.center}>
          <Icon name={shape.icon} size={48} color={colors.inverseInk} />
        </View>
      )}

      <View style={styles.shadeTop} pointerEvents="none" />
      <View style={styles.shadeBottom} pointerEvents="none" />
      <View style={styles.words} pointerEvents="box-none">
        <AppText style={styles.title} numberOfLines={2}>
          {title}
        </AppText>
        <AppText variant="meta" style={styles.dim}>
          {t('videos.row', {
            status: t(making ? 'videos.status.making' : 'videos.status.done'),
            date: formatDate(new Date(g.createdAt)),
          })}
        </AppText>
        <View style={styles.tags}>
          <Tag icon={shape.icon} text={shape.ratio} />
          {g.seconds > 0 && <Tag icon="schedule" text={clock(g.seconds)} />}
        </View>
        {shareFailed && (
          <AppText variant="small" style={styles.light}>
            {t('generation.shareFailed')}
          </AppText>
        )}
      </View>

      <View style={styles.side}>
        {url && !making && (
          <>
            <Round
              icon={muted ? 'volume-off' : 'volume-up'}
              label={muted ? t('player.unmute') : t('player.mute')}
              onPress={onMute}
            />
            <Round
              icon="file-download"
              label={sharing ? t('generation.sharing') : t('generation.share')}
              caption={t('generation.share')}
              busy={sharing}
              gold
              onPress={share}
            />
          </>
        )}
        <Round
          icon="info-outline"
          label={t('videos.open', { title })}
          caption={t('videos.details')}
          onPress={() => onOpen(g.id)}
        />
      </View>
    </View>
  );
}

/**
 * The video of one screen, whole and at its own shape. It plays while it is the one on the
 * screen and loops; a tap pauses it. A long video in parts plays them one after another.
 */
function ReelVideo({
  parts,
  playing,
  muted,
}: {
  parts: string[];
  playing: boolean;
  muted: boolean;
}) {
  const key = parts.join('\n');
  const player = useVideoPlayer(parts[0]!, (p) => {
    p.loop = parts.length < 2;
    p.muted = muted;
  });
  const [paused, setPaused] = useState(false);
  const [ready, setReady] = useState(false);
  const running = playing && !paused;

  useEffect(() => {
    if (running) player.play();
    else player.pause();
  }, [player, running]);

  useEffect(() => {
    muteOn(player, muted);
  }, [player, muted]);

  useEffect(() => {
    const list = key.split('\n');
    let at = 0;
    const subs = [
      player.addListener('statusChange', ({ status }) => setReady(status === 'readyToPlay')),
      player.addListener('playToEnd', () => {
        if (list.length < 2) return;
        at = (at + 1) % list.length;
        player.replace(list[at]!);
        player.play();
      }),
    ];
    return () => subs.forEach((s) => s.remove());
  }, [player, key]);

  return (
    <Pressable
      style={StyleSheet.absoluteFill}
      accessibilityRole="button"
      accessibilityLabel={running ? t('player.pause') : t('player.play')}
      onPress={() => setPaused((p) => !p)}
    >
      <VideoView
        player={player}
        style={StyleSheet.absoluteFill}
        contentFit="contain"
        nativeControls={false}
        allowsPictureInPicture={false}
      />
      {!ready && playing && (
        <View style={styles.center} pointerEvents="none">
          <ActivityIndicator color={colors.inverseInk} size="large" />
        </View>
      )}
      {!running && playing && (
        <View style={styles.center} pointerEvents="none">
          <View style={styles.playMark}>
            <Icon name="play-arrow" size={40} color={colors.onAccent} />
          </View>
        </View>
      )}
    </Pressable>
  );
}

function Round({
  icon,
  label,
  caption,
  busy,
  gold = false,
  onPress,
}: {
  icon: IconName;
  label: string;
  caption?: string;
  busy?: boolean;
  /** The main action of the reel, in Utu's gold. */
  gold?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ busy: !!busy }}
      disabled={busy}
      hitSlop={4}
      onPress={onPress}
      style={styles.roundBox}
    >
      <View style={[styles.round, gold && styles.roundGold]}>
        {busy ? (
          <ActivityIndicator color={gold ? colors.onAccent : colors.inverseInk} />
        ) : (
          <Icon name={icon} size={22} color={gold ? colors.onAccent : colors.inverseInk} />
        )}
      </View>
      {caption && (
        <AppText variant="meta" style={styles.caption} numberOfLines={1}>
          {caption}
        </AppText>
      )}
    </Pressable>
  );
}

function Tag({ icon, text }: { icon: IconName; text: string }) {
  return (
    <View style={styles.tag}>
      <Icon name={icon} size={14} color={colors.inverseInk} />
      <AppText variant="mono" style={styles.tagText}>
        {text}
      </AppText>
    </View>
  );
}

function muteOn(player: Player, muted: boolean) {
  player.muted = muted;
}

const styles = StyleSheet.create({
  feed: { flex: 1, backgroundColor: colors.surfaceDim },
  reel: { backgroundColor: colors.surfaceDim, overflow: 'hidden' },
  center: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space[3],
    padding: space[6],
  },
  middle: { textAlign: 'center' },
  light: { color: colors.inverseInk },
  dim: { color: '#d9d4c9' },
  title: {
    fontFamily: fonts.displayHeavy,
    fontSize: 26,
    lineHeight: 36,
    color: colors.inverseInk,
    textShadowColor: 'rgba(0,0,0,0.6)',
    textShadowRadius: 12,
  },
  shadeTop: {
    position: 'absolute',
    top: 0,
    start: 0,
    end: 0,
    height: 150,
    backgroundImage: gradients.reelTop,
  },
  shadeBottom: {
    position: 'absolute',
    bottom: 0,
    start: 0,
    end: 0,
    height: 340,
    backgroundImage: gradients.reelBottom,
  },
  caption: {
    color: colors.inverseInk,
    fontFamily: fonts.medium,
    fontSize: 11,
    textShadowColor: 'rgba(0,0,0,0.7)',
    textShadowRadius: 4,
  },
  words: {
    position: 'absolute',
    start: 0,
    end: touchTarget + space[5],
    bottom: 0,
    paddingHorizontal: space[4],
    paddingTop: space[4],
    paddingBottom: space[5],
    gap: space[1],
  },
  tags: { flexDirection: 'row', gap: space[2], flexWrap: 'wrap', paddingTop: space[1] },
  tag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: space[2],
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
    backgroundColor: 'rgba(255,255,255,0.1)',
    borderColor: 'rgba(255,255,255,0.14)',
  },
  tagText: { fontSize: 12, lineHeight: 18, color: colors.inverseInk },
  side: {
    position: 'absolute',
    end: space[3],
    bottom: space[5],
    gap: space[3],
    alignItems: 'center',
  },
  roundBox: { alignItems: 'center', gap: 2 },
  round: {
    width: touchTarget,
    height: touchTarget,
    borderRadius: radius.pill,
    borderWidth: 1,
    ...glass,
    alignItems: 'center',
    justifyContent: 'center',
  },
  roundGold: {
    backgroundColor: colors.accent,
    backgroundImage: gradients.gold,
    borderColor: 'transparent',
  },
  playMark: {
    width: 72,
    height: 72,
    borderRadius: radius.pill,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
