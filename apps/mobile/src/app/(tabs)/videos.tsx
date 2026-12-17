import { type VideoListItem } from '@nasaq/api';
import { t } from '@nasaq/i18n';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppText, Button, Icon, Notice, PageTitle, Screen } from '@/components';
import { api, projectErrorMessage, useSession } from '@/session';
import { colors, fonts, glass, radius, space } from '@/theme';
import { ReelFeed } from '@/video';

type State =
  | { status: 'loading' }
  | { status: 'ready'; videos: VideoListItem[] }
  | { status: 'error'; message: string; videos?: VideoListItem[] };

/**
 * "My videos": every video the user made, newest first, done or still being made, to watch or
 * share again whenever they like. Like Reels, each video fills the screen whole at its own
 * shape and plays by itself; a swipe brings the next. Read again each time the tab comes back.
 */
export default function VideosScreen() {
  const router = useRouter();
  const { expire } = useSession();
  const [state, setState] = useState<State>({ status: 'loading' });
  const last = useRef<VideoListItem[] | undefined>(undefined);
  // Nothing plays while another screen is on top of this one.
  const [focused, setFocused] = useState(true);
  const insets = useSafeAreaInsets();

  const load = useCallback(() => {
    let alive = true;
    setFocused(true);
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
      setFocused(false);
    };
  }, [expire]);
  useFocusEffect(load);

  const videos = state.status === 'loading' ? undefined : state.videos;
  const retry = () => {
    setState(last.current ? { status: 'ready', videos: last.current } : { status: 'loading' });
    load();
  };

  if (videos && videos.length > 0) {
    return (
      <View style={styles.full}>
        <ReelFeed
          videos={videos}
          focused={focused}
          onOpen={(id) => router.push({ pathname: '/generation/[id]', params: { id } })}
        />
        <View style={[styles.top, { paddingTop: insets.top + space[2] }]} pointerEvents="box-none">
          <View style={styles.topRow} pointerEvents="none">
            <AppText accessibilityRole="header" style={styles.title}>
              {t('videos.title')}
            </AppText>
            <View style={styles.count}>
              <AppText variant="meta" style={styles.light}>
                {t('videos.count', { count: videos.length })}
              </AppText>
            </View>
          </View>
          {state.status === 'error' && (
            <View style={styles.notice}>
              <Notice tone="danger">{state.message}</Notice>
              <Button label={t('videos.retry')} variant="secondary" onPress={retry} />
            </View>
          )}
        </View>
      </View>
    );
  }

  return (
    <Screen edges={['top']}>
      <PageTitle title={t('videos.title')} />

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
          <Button label={t('videos.retry')} variant="secondary" onPress={retry} />
        </>
      )}

      {state.status === 'ready' && (
        <View style={styles.empty}>
          <View style={styles.emptyMark}>
            <Icon name="video-library" size={32} color={colors.accent} />
          </View>
          <AppText variant="heading">{t('videos.emptyTitle')}</AppText>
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

const styles = StyleSheet.create({
  full: { flex: 1, backgroundColor: colors.surfaceDim },
  top: { position: 'absolute', top: 0, start: 0, end: 0, paddingHorizontal: space[4], gap: 2 },
  light: { color: colors.inverseInk },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: {
    fontFamily: fonts.displayBold,
    fontSize: 22,
    lineHeight: 32,
    color: colors.inverseInk,
    textShadowColor: 'rgba(0,0,0,0.6)',
    textShadowRadius: 8,
  },
  count: {
    paddingHorizontal: space[3],
    paddingVertical: 2,
    borderRadius: radius.pill,
    borderWidth: 1,
    ...glass,
  },
  notice: { gap: space[2], paddingTop: space[2] },
  spinner: { paddingVertical: space[6] },
  empty: { gap: space[3], paddingTop: space[4], alignItems: 'flex-start' },
  emptyMark: {
    width: 72,
    height: 72,
    borderRadius: radius.lg,
    backgroundColor: colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
