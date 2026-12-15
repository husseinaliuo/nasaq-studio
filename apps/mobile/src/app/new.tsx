import {
  fushaIn,
  parseScript,
  type OwnProblem,
  type OwnScenarioInput,
  type ParsedScript,
  type ProjectFailureCode,
  type ProjectView,
  type ScriptProblem,
  SPEAKER_IDS,
} from '@nasaq/api';
import { t } from '@nasaq/i18n';
import { Stack, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { AppText, Button, Notice, Screen, TextField } from '@/components';
import { useCharacters } from '@/characters';
import { CharacterPhotos, type PhotosByName } from '@/photos';
import { ownProblemMessage } from '@/projects';
import { api, projectErrorMessage, useSession } from '@/session';
import { colors, space } from '@/theme';

type Writing = { status: 'idle' } | { status: 'writing' } | { status: 'error'; message: string };

/** The most a scenario can be, in characters, so the box stays a scenario and not a book. */
const SCRIPT_MAX_CHARS = 1500;

const squash = (text: string) => text.replace(/\s+/gu, ' ').trim();

/** The script's own problems, each with the row it is on. */
function scriptMessage(p: ScriptProblem): string {
  const message = t(`script.problems.${p.code}`, { max: p.max ?? 0 });
  return p.row ? t('script.row', { row: p.row, message }) : message;
}

const LINE_CODES = new Set<OwnProblem['code']>([
  'UNKNOWN_SPEAKER',
  'LINE_EMPTY',
  'LINE_TOO_MANY_CHARS',
  'LINE_NOT_ARABIC',
  'LINE_DIGITS',
  'LINE_QUOTES',
  'LINE_TOO_LONG',
]);
const NAME_CODES = new Set<OwnProblem['code']>(['NAME_EMPTY', 'NAME_TOO_LONG', 'NAME_NOT_ARABIC']);

/** What the server found, pointed at the row or the name it is about. */
function serverMessage(p: OwnProblem, script: ParsedScript): string {
  const message = ownProblemMessage(p);
  if (p.index !== undefined && LINE_CODES.has(p.code)) {
    const line = script.lines[p.index];
    if (line) return t('script.row', { row: line.row, message });
  }
  if (p.index !== undefined && NAME_CODES.has(p.code)) {
    const name = script.names[p.index];
    if (name) return t('script.named', { name, message });
  }
  return message;
}

/**
 * A new video (the owner's decision, 15 Dec 2026): the user writes the scenario in one box, a
 * row per line, and nothing else. One person talks to the camera; two or more talk to each other,
 * as many as the customer writes (up to the five lines a video holds). The
 * model draws the people and gives them voices from the scenario, and a name that matches a
 * saved character keeps that character's look. Under the box, the user may add a photo for any
 * person, and the video draws them from it.
 */
export default function NewIdeaScreen() {
  const router = useRouter();
  const { expire } = useSession();
  const [text, setText] = useState('');
  const [writing, setWriting] = useState<Writing>({ status: 'idle' });
  const [problems, setProblems] = useState<string[]>([]);
  const [photos, setPhotos] = useState<PhotosByName>({});
  const saved = useCharacters();
  const characters = saved.status === 'loading' ? [] : (saved.characters ?? []);
  // Sent to the consent screen by the first scenario: write it when they come back having agreed.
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

  const busy = writing.status === 'writing';
  const script = parseScript(text, { placeWords: [t('script.placeWord')] });
  // A tip, never a block: the video says the line as written, so fusha comes out as fusha.
  const tips = script.lines.flatMap((l) => {
    const fusha = fushaIn(l.line)[0];
    return fusha
      ? [
          t('script.row', {
            row: l.row,
            message: t('own.fushaHint', { word: fusha.instead, say: fusha.say }),
          }),
        ]
      : [];
  });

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

  async function write() {
    if (busy) return;
    if (script.problems.length) {
      setProblems(script.problems.map(scriptMessage));
      setWriting({ status: 'error', message: t('own.fixFirst') });
      return;
    }
    const input: OwnScenarioInput = {
      templateId: script.names.length === 1 ? 'talking' : 'tahshish',
      place: script.place,
      characters: script.names.map((name) => {
        const match = characters.find((c) => squash(c.name) === name);
        const photo = photos[name] ? { photoId: photos[name].id } : {};
        return match ? { castId: match.id, ...photo } : { name, ...photo };
      }),
      lines: script.lines.map((l) => ({ speaker: SPEAKER_IDS[l.speaker]!, line: l.line })),
    };
    setProblems([]);
    setWriting({ status: 'writing' });
    const result = await api.projects.writeOwn(input);
    if (result.ok) {
      setWriting({ status: 'idle' });
      router.replace({ pathname: '/project/[id]', params: { id: result.data.project.id } });
    } else if (result.code === 'INVALID_OWN' && result.ownProblems?.length) {
      setProblems(result.ownProblems.map((p) => serverMessage(p, script)));
      setWriting({ status: 'error', message: t('own.fixFirst') });
    } else {
      await failed(result);
    }
  }

  useEffect(() => {
    writeRef.current = write;
  });

  return (
    <Screen
      footer={
        <Button
          label={busy ? t('own.writing') : t('own.write')}
          busy={busy}
          onPress={() => void write()}
        />
      }
    >
      <Stack.Screen options={{ title: t('idea.title') }} />
      <TextField
        label={t('script.label')}
        hint={t('script.hint')}
        placeholder={t('script.example')}
        value={text}
        onChangeText={(value) => {
          setText(value);
          if (writing.status === 'error') setWriting({ status: 'idle' });
          setProblems([]);
        }}
        multiline
        maxLength={SCRIPT_MAX_CHARS}
        editable={!busy}
        style={styles.script}
        textAlignVertical="top"
      />
      {tips.map((tip) => (
        <AppText key={tip} variant="small" tone="muted">
          {tip}
        </AppText>
      ))}
      <AppText variant="small">{t('script.free')}</AppText>

      <CharacterPhotos
        names={script.problems.length ? [] : script.names}
        photos={photos}
        onChange={setPhotos}
        disabled={busy}
      />

      {writing.status === 'error' && <Notice tone="danger">{writing.message}</Notice>}
      {problems.map((p) => (
        <AppText key={p} variant="small" tone="danger">
          {p}
        </AppText>
      ))}

      {busy && (
        <View accessibilityLiveRegion="polite" style={styles.thinking}>
          <ActivityIndicator color={colors.inkMuted} />
          <AppText variant="muted" style={styles.flex}>
            {t('own.thinking')}
          </AppText>
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  script: { minHeight: 220 },
  flex: { flex: 1 },
  thinking: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
});
