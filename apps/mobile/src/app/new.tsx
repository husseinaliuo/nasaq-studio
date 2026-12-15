import {
  DEFAULT_TEMPLATE_ID,
  IDEA_MAX_CHARS,
  TEMPLATE_CAST_MAX,
  TEMPLATE_IDS,
  TEMPLATE_OWN_LINES,
  isTemplateId,
  type OwnProblem,
  type ProjectFailureCode,
  type ProjectView,
  type ScenarioPreviewEvent,
  type TemplateId,
} from '@nasaq/api';
import { t } from '@nasaq/i18n';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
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
import {
  buildOwn,
  emptyDraft,
  OwnFields,
  ownProblemMessage,
  problemPlace,
  type OwnDraft,
  type PlacedProblem,
} from '@/projects';
import { api, projectErrorMessage, useSession } from '@/session';
import { colors, space } from '@/theme';

type Writing =
  | { status: 'idle' }
  | { status: 'writing'; preview?: ScenarioPreviewEvent }
  | { status: 'error'; message: string };

type Mode = 'own' | 'ready';
const MODES: Mode[] = ['own', 'ready'];

/**
 * A new scenario. By default the user writes it: the place, the characters and every line. Or,
 * for about a credit, they give an idea in one sentence and the scenario shows here line by line
 * while it is written.
 */
export default function NewIdeaScreen() {
  const router = useRouter();
  const { expire } = useSession();
  const params = useLocalSearchParams<{ template?: string; mode?: string }>();
  const [mode, setMode] = useState<Mode>(params.mode === 'ready' ? 'ready' : 'own');
  const [templateId, setTemplateId] = useState<TemplateId>(
    isTemplateId(params.template) ? params.template : DEFAULT_TEMPLATE_ID,
  );
  const castMax = TEMPLATE_CAST_MAX[templateId];
  const [idea, setIdea] = useState('');
  const [touched, setTouched] = useState(false);
  const [writing, setWriting] = useState<Writing>({ status: 'idle' });
  const [draft, setDraft] = useState<OwnDraft>(() => emptyDraft(templateId));
  const [problems, setProblems] = useState<PlacedProblem[]>([]);
  const saved = useCharacters();
  const [castIds, setCastIds] = useState<string[]>([]);
  const [castFull, setCastFull] = useState(false);
  const characters = saved.status === 'loading' ? [] : (saved.characters ?? []);
  const toggle = (id: string) => {
    setCastFull(false);
    if (castIds.includes(id)) setCastIds(castIds.filter((c) => c !== id));
    else if (castIds.length < castMax) setCastIds([...castIds, id]);
    else setCastFull(true);
  };
  const pickTemplate = (id: TemplateId) => {
    setTemplateId(id);
    setCastFull(false);
    setProblems([]);
    // A template for one person keeps only the first character picked.
    setCastIds((ids) => ids.slice(0, TEMPLATE_CAST_MAX[id]));
    // Lines over the new template's limit are dropped, and short drafts get the lines they need.
    setDraft((d) => {
      const { min, max } = TEMPLATE_OWN_LINES[id];
      const lines = d.lines.slice(0, max);
      const blank = emptyDraft(id).lines;
      for (let i = lines.length; i < min; i += 1) {
        lines.push({ ...blank[i]!, key: Math.max(-1, ...lines.map((l) => l.key)) + 1 });
      }
      return { ...d, lines };
    });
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
  // Only characters still saved: one deleted on the other screen is left out.
  const liveCast = castIds.filter((id) => characters.some((c) => c.id === id));
  const savedNames = liveCast.map((id) => characters.find((c) => c.id === id)?.name ?? '');
  const speakers = [
    ...savedNames,
    ...draft.fresh
      .slice(0, Math.max(0, castMax - liveCast.length))
      .map((c) => c.name.trim())
      .filter(Boolean),
  ].slice(0, castMax);

  const failed = async (result: {
    code: ProjectFailureCode;
    project?: ProjectView;
  }): Promise<void> => {
    if (result.code === 'SIGNED_OUT') {
      await expire();
    } else if (result.code === 'CONSENT_REQUIRED') {
      // Nothing was sent to a model. Ask first, then write it on the way back.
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
  };

  async function writeOwn() {
    if (busy) return;
    const built = buildOwn(draft, liveCast, templateId, castMax);
    const place = (list: OwnProblem[]) =>
      list.map((p) => ({
        place: problemPlace(p, built.refs, draft.lines),
        message: ownProblemMessage(p),
      }));
    if (built.problems.length) {
      setProblems(place(built.problems));
      setWriting({ status: 'error', message: t('own.fixFirst') });
      return;
    }
    setProblems([]);
    setWriting({ status: 'writing' });
    const result = await api.projects.writeOwn(built.input);
    if (result.ok) {
      setWriting({ status: 'idle' });
      router.replace({ pathname: '/project/[id]', params: { id: result.data.project.id } });
    } else if (result.code === 'INVALID_OWN' && result.ownProblems?.length) {
      setProblems(place(result.ownProblems));
      setWriting({ status: 'error', message: t('own.fixFirst') });
    } else {
      await failed(result);
    }
  }

  async function write() {
    if (mode === 'own') return writeOwn();
    setTouched(true);
    if (!clean || tooLong || busy) return;
    const controller = new AbortController();
    stop.current = controller;
    setWriting({ status: 'writing' });
    const result = await api.projects.write(clean, {
      templateId,
      castIds: liveCast,
      signal: controller.signal,
      onPreview: (preview) => setWriting({ status: 'writing', preview }),
    });
    if (controller.signal.aborted) return;
    if (result.ok) {
      setWriting({ status: 'idle' });
      router.replace({ pathname: '/project/[id]', params: { id: result.data.id } });
    } else {
      await failed(result);
    }
  }

  useEffect(() => {
    writeRef.current = write;
  });

  const preview = writing.status === 'writing' ? writing.preview : undefined;
  const names = new Map(preview?.characters.map((c) => [c.id, c.name]));

  const castPanel = (
    <>
      <AppText variant="label" accessibilityRole="header">
        {mode === 'own' ? t('own.charactersTitle') : t('characters.pickTitle')}
      </AppText>
      <AppText variant="small">
        {mode === 'own'
          ? castMax === 1
            ? t('own.charactersHintOne')
            : t('own.charactersHint')
          : !characters.length
            ? t('characters.pickNone')
            : castMax === 1
              ? t('characters.pickHintOne')
              : t('characters.pickHint')}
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
      {castFull && (
        <Notice tone="warning">
          {castMax === 1 ? t('characters.pickMaxOne') : t('characters.pickMax')}
        </Notice>
      )}
    </>
  );

  const label =
    mode === 'own'
      ? busy
        ? t('own.writing')
        : t('own.write')
      : busy
        ? t('idea.writing')
        : t('idea.write');

  return (
    <Screen footer={<Button label={label} busy={busy} onPress={() => void write()} />}>
      <Stack.Screen options={{ title: t('idea.title') }} />
      <AppText variant="label" accessibilityRole="header">
        {t('own.modeTitle')}
      </AppText>
      <Panel padded={false}>
        {MODES.map((m, i) => (
          <RadioRow
            key={m}
            divider={i < MODES.length - 1}
            label={m === 'own' ? t('own.modeOwn') : t('own.modeReady')}
            meta={m === 'own' ? t('own.modeOwnMeta') : t('own.modeReadyMeta')}
            selected={mode === m}
            onPress={() => {
              if (busy) return;
              setMode(m);
              setWriting({ status: 'idle' });
            }}
          />
        ))}
      </Panel>

      <AppText variant="label" accessibilityRole="header">
        {t('idea.kindTitle')}
      </AppText>
      <Panel padded={false}>
        {TEMPLATE_IDS.map((id, i) => (
          <RadioRow
            key={id}
            divider={i < TEMPLATE_IDS.length - 1}
            label={t(`templates.${id}.name`)}
            meta={t(`templates.${id}.meta`)}
            selected={templateId === id}
            onPress={() => !busy && pickTemplate(id)}
          />
        ))}
      </Panel>

      {mode === 'own' ? (
        <>
          {castPanel}
          <OwnFields
            templateId={templateId}
            castMax={castMax}
            savedCount={liveCast.length}
            speakers={speakers}
            draft={draft}
            onChange={(d) => {
              setDraft(d);
              if (writing.status === 'error') setWriting({ status: 'idle' });
            }}
            problems={problems}
            busy={busy}
          />
          <AppText variant="small">{t('own.free')}</AppText>
        </>
      ) : (
        <>
          <TextField
            label={t('idea.label')}
            hint={`${templateId === 'talking' ? t('idea.hintTalking') : t('idea.hint')} ${t('idea.counter', { count: clean.length, max: IDEA_MAX_CHARS })}`}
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
          {castPanel}
        </>
      )}

      {writing.status === 'error' && <Notice tone="danger">{writing.message}</Notice>}

      {busy && mode === 'own' && (
        <View accessibilityLiveRegion="polite" style={styles.thinking}>
          <ActivityIndicator color={colors.inkMuted} />
          <AppText variant="muted" style={styles.flex}>
            {t('own.thinking')}
          </AppText>
        </View>
      )}

      {busy && mode === 'ready' && (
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
