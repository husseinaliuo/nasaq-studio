import { isActiveGeneration, type GenerationStatus, type GenerationView } from '@nasaq/api';
import { t } from '@nasaq/i18n';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { AppText, Button, Chip, Icon, Notice, Panel, Screen } from '@/components';
import { api, projectErrorMessage, useSession } from '@/session';
import { colors, radius, space } from '@/theme';
import { fetchVideo, shapeOf, VideoPlayer } from '@/video';

/** How often the screen asks where the video is, while it is being made. */
export const POLL_MS = 4000;

const STEPS = ['queued', 'image', 'video', 'saving'] as const;

type Load =
  | { status: 'loading' }
  | { status: 'ready'; generation: GenerationView }
  | { status: 'error'; message: string };

/** One video: its progress while it is made, then the video itself, or why it failed. */
export default function GenerationScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { expire } = useSession();
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ask = async () => {
      const r = await api.generations.get(String(id));
      if (!live) return;
      if (r.ok) {
        setLoad({ status: 'ready', generation: r.data.generation });
        if (isActiveGeneration(r.data.generation.status)) timer = setTimeout(ask, POLL_MS);
      } else if (r.code === 'SIGNED_OUT') {
        await expire();
      } else {
        setLoad({ status: 'error', message: projectErrorMessage(r.code) });
      }
    };
    void ask();
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
    };
  }, [attempt, expire, id]);

  if (load.status !== 'ready') {
    return (
      <Screen>
        <Stack.Screen options={{ title: t('generation.title') }} />
        {load.status === 'loading' ? (
          <ActivityIndicator color={colors.inkMuted} accessibilityLabel={t('generation.loading')} />
        ) : (
          <>
            <Notice tone="danger">{load.message}</Notice>
            <Button
              label={t('generation.retry')}
              variant="secondary"
              onPress={() => {
                setLoad({ status: 'loading' });
                setAttempt((a) => a + 1);
              }}
            />
          </>
        )}
      </Screen>
    );
  }

  const g = load.generation;
  const back = () =>
    router.canGoBack() ? router.back() : router.replace(`/project/${g.projectId}`);

  if (g.removed) {
    return (
      <Screen footer={<Button label={t('generation.backToScript')} onPress={back} />}>
        <Stack.Screen options={{ title: t('generation.title') }} />
        <Notice tone="warning">{t('generation.removed')}</Notice>
      </Screen>
    );
  }

  if (g.status === 'done' && g.videoUrl) {
    return (
      <Screen
        footer={<Button label={t('generation.backToScript')} variant="secondary" onPress={back} />}
      >
        <Stack.Screen options={{ title: t('generation.title') }} />
        <AppText variant="title" accessibilityRole="header">
          {t('generation.done')}
        </AppText>
        <VideoPlayer
          urls={g.partUrls ?? [g.videoUrl]}
          aspectRatio={g.aspectRatio}
          seconds={g.seconds}
        />
        <ShareButton id={g.id} url={g.videoUrl} />
        <View style={styles.facts}>
          <Chip icon="auto-awesome" label={t('generation.aiMade')} />
          <Chip icon={shapeOf(g.aspectRatio).icon} label={shapeLabel(g)} />
          <Chip icon="record-voice-over" label={t('start.dialect')} />
        </View>
        <AppText variant="small">{t('generation.charged', { count: g.credits })}</AppText>
        <Button
          label={t('generation.myVideos')}
          icon="video-library"
          variant="secondary"
          onPress={() => router.navigate('/videos')}
        />
        <Button
          label={t('generation.report')}
          variant="quiet"
          onPress={() => router.push(`/report/${g.id}`)}
        />
      </Screen>
    );
  }

  if (g.status === 'failed') {
    return (
      <Screen footer={<Button label={t('generation.backToScript')} onPress={back} />}>
        <Stack.Screen options={{ title: t('generation.title') }} />
        <Notice tone="danger">{t(`generation.failed.${g.failure ?? 'internal'}`)}</Notice>
        <AppText>{t('generation.refunded', { count: g.credits })}</AppText>
      </Screen>
    );
  }

  const now = (STEPS as readonly GenerationStatus[]).indexOf(g.status);
  return (
    <Screen>
      <Stack.Screen options={{ title: t('generation.title') }} />
      <Panel>
        {STEPS.map((step, i) => {
          const state = i < now ? 'done' : i === now ? 'now' : 'next';
          return (
            <View
              key={step}
              style={styles.step}
              accessible
              accessibilityLabel={t('common.pair', {
                first: t(`generation.steps.${step}`),
                second: t(`generation.stepState.${state}`),
              })}
            >
              <View style={[styles.dot, state === 'done' && styles.dotDone]}>
                {state === 'now' && <ActivityIndicator size="small" color={colors.accent} />}
                {state === 'done' && <Icon name="check" size={16} color={colors.onAccent} />}
              </View>
              <AppText tone={state === 'next' ? 'muted' : undefined}>
                {t(`generation.steps.${step}`)}
              </AppText>
            </View>
          );
        })}
      </Panel>
      <AppText variant="small">{t('generation.working')}</AppText>
      <AppText variant="small">{t('generation.held', { count: g.credits })}</AppText>
    </Screen>
  );
}

/** "Tall 9:16": the shape the video was made at. */
const shapeLabel = (g: GenerationView) => {
  const shape = shapeOf(g.aspectRatio);
  return t('shapes.chip', { name: t(`shapes.${shape.key}.name`), ratio: shape.ratio });
};

/**
 * Opens the share sheet, where they can keep the video on the phone or send it on. The file is
 * fetched to the phone as soon as the video shows, so the sheet opens at once when they tap.
 */
function ShareButton({ id, url }: { id: string; url: string }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    // Ahead of the tap. A failure here shows only if they tap and it fails again.
    fetchVideo(id, url).catch(() => undefined);
  }, [id, url]);
  const share = async () => {
    setBusy(true);
    setFailed(false);
    try {
      const uri = await fetchVideo(id, url);
      await Sharing.shareAsync(uri, {
        mimeType: 'video/mp4',
        UTI: 'public.mpeg-4',
        dialogTitle: t('generation.share'),
      });
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Button
        label={busy ? t('generation.sharing') : t('generation.share')}
        icon="ios-share"
        busy={busy}
        onPress={share}
      />
      {failed && <Notice tone="danger">{t('generation.shareFailed')}</Notice>}
    </>
  );
}

const styles = StyleSheet.create({
  facts: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[2] },
  step: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  dot: {
    width: 22,
    height: 22,
    borderRadius: radius.pill,
    borderWidth: 2,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dotDone: { backgroundColor: colors.success, borderColor: colors.success },
});
