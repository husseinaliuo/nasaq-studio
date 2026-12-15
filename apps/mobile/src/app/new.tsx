import { CAST_MAX, IDEA_MAX_CHARS, type ScenarioPreviewEvent } from '@nasaq/api';
import { t } from '@nasaq/i18n';
import { Stack, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import {
  AppText,
  Button,
  LinkRow,
  Notice,
  Panel,
  Paper,
  paperText,
  RadioRow,
  Screen,
  TextField,
} from '@/components';
import { useCharacters } from '@/characters';
import { api, projectErrorMessage, useSession } from '@/session';
import { colors, space } from '@/theme';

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
  const saved = useCharacters();
  const [castIds, setCastIds] = useState<string[]>([]);
  const [castFull, setCastFull] = useState(false);
  const characters = saved.status === 'loading' ? [] : (saved.characters ?? []);
  const toggle = (id: string) => {
    setCastFull(false);
    if (castIds.includes(id)) setCastIds(castIds.filter((c) => c !== id));
    else if (castIds.length < CAST_MAX) setCastIds([...castIds, id]);
    else setCastFull(true);
  };
  const stop = useRef<AbortController | null>(null);
  useEffect(() => () => stop.current?.abort(), []);
  // Sent to the consent screen by the first idea: write it when they come back having agreed.
  const waitingForConsent = useRef(false);
  const writeRef = useRef<() => Promise<void>>(async () => undefined);
  useFocusEffect(
    useCallback(() => {
      if (!waitingForConsent.current) return;
      waitingForConsent.current = false;
      void (async () => {
        const r = await api.consents.get();
        if (r.ok && r.data.aiProcessing.granted) await writeRef.current();
      })();
    }, []),
  );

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
    // Only characters still saved: one deleted on the other screen is left out.
    const cast = castIds.filter((id) => characters.some((c) => c.id === id));
    const result = await api.projects.write(clean, {
      castIds: cast,
      signal: controller.signal,
      onPreview: (preview) => setWriting({ status: 'writing', preview }),
    });
    if (controller.signal.aborted) return;
    if (result.ok) {
      setWriting({ status: 'idle' });
      router.replace({ pathname: '/project/[id]', params: { id: result.data.id } });
    } else if (result.code === 'SIGNED_OUT') {
      await expire();
    } else if (result.code === 'CONSENT_REQUIRED') {
      // Nothing was sent to the writer. Ask first, then write it on the way back.
      setWriting({ status: 'idle' });
      waitingForConsent.current = true;
      router.push('/consent');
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

  useEffect(() => {
    writeRef.current = write;
  });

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

      <AppText variant="label">{t('characters.pickTitle')}</AppText>
      <AppText variant="small">
        {characters.length ? t('characters.pickHint') : t('characters.pickNone')}
      </AppText>
      <Panel padded={false}>
        {characters.map((c) => (
          <RadioRow
            key={c.id}
            multiple
            label={c.name}
            meta={t(`characters.styles.${c.style}`)}
            selected={castIds.includes(c.id)}
            onPress={() => !busy && toggle(c.id)}
          />
        ))}
        <LinkRow
          label={characters.length ? t('characters.manage') : t('characters.add')}
          onPress={() => router.push('/characters')}
          disabled={busy}
        />
      </Panel>
      {castFull && <Notice tone="warning">{t('characters.pickMax')}</Notice>}

      {writing.status === 'error' && <Notice tone="danger">{writing.message}</Notice>}

      {busy && (
        <View accessibilityLiveRegion="polite">
          {preview?.title ? (
            <Paper>
              <AppText accessibilityRole="header" style={paperText.title}>
                {preview.title}
              </AppText>
              {preview.answer > 1 && (
                <AppText style={paperText.direction}>{t('idea.retrying')}</AppText>
              )}
              {preview.lines.map((line) => (
                <View key={`${preview.answer}-${line.n}`} style={styles.line}>
                  <AppText style={paperText.speaker}>{names.get(line.speaker) ?? ''}</AppText>
                  <AppText style={paperText.line}>{line.line}</AppText>
                </View>
              ))}
            </Paper>
          ) : (
            <View style={styles.thinking}>
              <ActivityIndicator color={colors.inkMuted} />
              <AppText variant="muted" style={styles.flex}>
                {t('idea.thinking')}
              </AppText>
            </View>
          )}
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
});
