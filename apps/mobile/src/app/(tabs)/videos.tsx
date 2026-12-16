import { isActiveGeneration, type VideoListItem } from '@nasaq/api';
import { formatDate, t } from '@nasaq/i18n';
import { Link, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { AppText, Button, Icon, Notice, Panel, Screen } from '@/components';
import { api, projectErrorMessage, useSession } from '@/session';
import { colors, radius, space, touchTarget } from '@/theme';
import { clock, ratioNumber, shapeOf } from '@/video';

type State =
  | { status: 'loading' }
  | { status: 'ready'; videos: VideoListItem[] }
  | { status: 'error'; message: string; videos?: VideoListItem[] };

/**
 * "My videos": every video the user made, newest first, done or still being made, to watch or
 * share again whenever they like. Read again each time the tab comes back into view.
 */
export default function VideosScreen() {
  const router = useRouter();
  const { expire } = useSession();
  const [state, setState] = useState<State>({ status: 'loading' });
  const last = useRef<VideoListItem[] | undefined>(undefined);

  const load = useCallback(() => {
    let alive = true;
    void (async () => {
      const r = await api.generations.list();
      if (!alive) return;
      if (r.ok) {
        last.current = r.data.videos;
        setState({ status: 'ready', videos: r.data.videos });
      } else if (r.code === 'SIGNED_OUT') {
        await expire();
      } else {
        setState({ status: 'error', message: projectErrorMessage(r.code), videos: last.current });
      }
    })();
    return () => {
      alive = false;
    };
  }, [expire]);
  useFocusEffect(load);

  const videos = state.status === 'loading' ? undefined : state.videos;

  return (
    <Screen edges={[]}>
      {state.status === 'loading' && (
        <ActivityIndicator
          color={colors.inkMuted}
          accessibilityLabel={t('videos.loading')}
          style={styles.spinner}
        />
      )}

      {state.status === 'error' && (
        <>
          <Notice tone="danger">{state.message}</Notice>
          <Button
            label={t('videos.retry')}
            variant="secondary"
            onPress={() => {
              setState(
                last.current ? { status: 'ready', videos: last.current } : { status: 'loading' },
              );
              load();
            }}
          />
        </>
      )}

      {videos && videos.length > 0 && (
        <>
          <AppText variant="small" tone="muted">
            {t('videos.count', { count: videos.length })}
          </AppText>
          <Panel padded={false}>
            {videos.map((v) => (
              <VideoRow key={v.generation.id} video={v} />
            ))}
          </Panel>
        </>
      )}

      {state.status === 'ready' && videos?.length === 0 && (
        <View style={styles.empty}>
          <View style={styles.emptyMark}>
            <Icon name="video-library" size={32} color={colors.accent} />
          </View>
          <AppText variant="heading" accessibilityRole="header">
            {t('videos.emptyTitle')}
          </AppText>
          <AppText variant="muted">{t('videos.emptyBody')}</AppText>
          <Button
            icon="movie-creation"
            label={t('start.newProject')}
            onPress={() => router.push('/new')}
          />
        </View>
      )}
    </Screen>
  );
}

/** One video: a frame of its shape, its title, whether it is ready, its day and its length. */
function VideoRow({ video }: { video: VideoListItem }) {
  const g = video.generation;
  const making = isActiveGeneration(g.status);
  const shape = shapeOf(g.aspectRatio);
  const title = video.title ?? t('videos.untitled');
  const ratio = ratioNumber(g.aspectRatio);
  return (
    <Link href={{ pathname: '/generation/[id]', params: { id: g.id } }} asChild>
      <Pressable
        accessibilityLabel={t('videos.open', { title })}
        style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      >
        <View style={styles.thumbBox}>
          <View
            style={[
              styles.thumb,
              ratio < 1
                ? { height: THUMB, width: THUMB * ratio }
                : { width: THUMB, height: THUMB / ratio },
            ]}
          >
            {making ? (
              <ActivityIndicator size="small" color={colors.accent} />
            ) : (
              <Icon name="play-arrow" size={22} color={colors.onAccent} />
            )}
          </View>
        </View>
        <View style={styles.words}>
          <AppText variant="label" numberOfLines={2}>
            {title}
          </AppText>
          <AppText variant="meta" tone="muted">
            {t('videos.row', {
              status: t(making ? 'videos.status.making' : 'videos.status.done'),
              date: formatDate(new Date(g.createdAt)),
            })}
          </AppText>
          <View style={styles.tags}>
            <View style={styles.tag}>
              <Icon name={shape.icon} size={14} color={colors.inkMuted} />
              <AppText variant="mono" style={styles.tagText}>
                {shape.ratio}
              </AppText>
            </View>
            {g.seconds > 0 && (
              <View style={styles.tag}>
                <Icon name="schedule" size={14} color={colors.inkMuted} />
                <AppText variant="mono" style={styles.tagText}>
                  {clock(g.seconds)}
                </AppText>
              </View>
            )}
          </View>
        </View>
        <Icon name="chevron-left" size={24} color={colors.inkSubtle} />
      </Pressable>
    </Link>
  );
}

const THUMB = 64;

const styles = StyleSheet.create({
  spinner: { paddingVertical: space[6] },
  empty: { gap: space[3], paddingTop: space[4], alignItems: 'flex-start' },
  emptyMark: {
    width: 64,
    height: 64,
    borderRadius: radius.card,
    backgroundColor: colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  row: {
    minHeight: touchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    padding: space[4],
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  pressed: { backgroundColor: colors.surfaceHigh },
  thumbBox: { width: THUMB, height: THUMB, alignItems: 'center', justifyContent: 'center' },
  thumb: {
    borderRadius: radius.sm,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  words: { flex: 1, gap: space[1] },
  tags: { flexDirection: 'row', gap: space[2], flexWrap: 'wrap' },
  tag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: space[2],
    paddingVertical: 2,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceContainer,
  },
  tagText: { fontSize: 11, lineHeight: 14, color: colors.inkMuted },
});
