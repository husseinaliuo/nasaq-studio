import { IDEA_MAX_CHARS, type ScenarioPreviewEvent } from '@nasaq/api';
import { t } from '@nasaq/i18n';
import { Stack, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { AppText, Button, Notice, Screen, TextField } from '@/components';
import { api, projectErrorMessage, useSession } from '@/session';
import { colors, radius, space } from '@/theme';

type Writing =
  | { status: 'idle' }
  | { status: 'writing'; preview?: ScenarioPreviewEvent }
  | { status: 'error'; message: string };

/** The idea, in one sentence; the scenario shows here line by line while it is written. */
export default function NewIdeaScreen() {
  const router = useRouter();
  const { expire } = useSession();
  const [idea, setIdea] = useState('');
  const [touched, setTouched] = useState(false);
  const [writing, setWriting] = useState<Writing>({ status: 'idle' });
  const stop = useRef<AbortController | null>(null);
  useEffect(() => () => stop.current?.abort(), []);

  const clean = idea.replace(/\s+/gu, ' ').trim();
  const tooLong = clean.length > IDEA_MAX_CHARS;
  const fieldError = tooLong
    ? t('idea.tooLong', { max: IDEA_MAX_CHARS })
    : touched && !clean
      ? t('idea.empty')
      : null;
  const busy = writing.status === 'writing';

  async function write() {
    setTouched(true);
    if (!clean || tooLong || busy) return;
    const controller = new AbortController();
    stop.current = controller;
    setWriting({ status: 'writing' });
    const result = await api.projects.write(clean, {
      signal: controller.signal,
      onPreview: (preview) => setWriting({ status: 'writing', preview }),
    });
    if (controller.signal.aborted) return;
    if (result.ok) {
      setWriting({ status: 'idle' });
      router.replace({ pathname: '/project/[id]', params: { id: result.data.id } });
    } else if (result.code === 'SIGNED_OUT') {
      await expire();
    } else {
      const reason = result.project?.refusalReason;
      setWriting({
        status: 'error',
        message:
          result.code === 'SCENARIO_REFUSED' && reason
            ? t(`project.refusal.${reason}`)
            : projectErrorMessage(result.code),
      });
    }
  }

  const preview = writing.status === 'writing' ? writing.preview : undefined;
  const names = new Map(preview?.characters.map((c) => [c.id, c.name]));

  return (
    <Screen
      footer={
        <Button
          label={busy ? t('idea.writing') : t('idea.write')}
          busy={busy}
          onPress={() => void write()}
        />
      }
    >
      <Stack.Screen options={{ title: t('idea.title') }} />
      <TextField
        label={t('idea.label')}
        hint={`${t('idea.hint')} ${t('idea.counter', { count: clean.length, max: IDEA_MAX_CHARS })}`}
        error={fieldError}
        value={idea}
        onChangeText={setIdea}
        multiline
        maxLength={IDEA_MAX_CHARS + 50}
        editable={!busy}
        style={styles.idea}
        textAlignVertical="top"
        returnKeyType="done"
        submitBehavior="blurAndSubmit"
        onSubmitEditing={() => void write()}
      />
      <AppText variant="small">{t('idea.free')}</AppText>

      {writing.status === 'error' && <Notice tone="danger">{writing.message}</Notice>}

      {busy && (
        <View style={styles.card} accessibilityLiveRegion="polite">
          {preview?.title ? (
            <AppText variant="heading" accessibilityRole="header">
              {preview.title}
            </AppText>
          ) : (
            <View style={styles.thinking}>
              <ActivityIndicator color={colors.lapis} />
              <AppText variant="muted" style={styles.flex}>
                {t('idea.thinking')}
              </AppText>
            </View>
          )}
          {preview && preview.answer > 1 && <AppText variant="small">{t('idea.retrying')}</AppText>}
          {preview?.lines.map((line) => (
            <View key={`${preview.answer}-${line.n}`} style={styles.line}>
              <AppText variant="label">{names.get(line.speaker) ?? ''}</AppText>
              <AppText>{line.line}</AppText>
            </View>
          ))}
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  idea: { minHeight: 112 },
  flex: { flex: 1 },
  thinking: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  line: { gap: space[1] },
  card: {
    gap: space[4],
    backgroundColor: colors.surfaceRaised,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.card,
    padding: space[5],
  },
});
