import {
  FREE_TEXT_MAX,
  fushaIn,
  parseScript,
  type ProjectFailureCode,
  type ProjectView,
} from '@nasaq/api';
import { t } from '@nasaq/i18n';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { AppText, Button, Notice, Screen, TextField } from '@/components';
import { CharacterPhotos, type PhotosByName } from '@/photos';
import { api, projectErrorMessage, useSession } from '@/session';
import { colors, space } from '@/theme';

type Writing = { status: 'idle' } | { status: 'writing' } | { status: 'error'; message: string };

/**
 * A new video (the owner's decision, 16 Dec 2026: "يستقبل كلشي بلا حدود"): the user writes the
 * scenario in one box, in any shape and any length, and nothing else. A dialogue, a story, scene
 * headings or notes all go; the lines written after a name and a colon reach the video word for
 * word. The model reads it into scenes, draws the people and gives them voices, and a name that
 * matches a saved character keeps that character's look. Under the box, the user may add a photo
 * for any person named in it. The price grows with the length, charged to their credits.
 */
export default function NewIdeaScreen() {
  const router = useRouter();
  const { expire } = useSession();
  // Home's box and its templates send what they wrote here, to carry on from.
  const sent = useLocalSearchParams<{ text?: string }>().text;
  const [text, setText] = useState(typeof sent === 'string' ? sent : '');
  const [writing, setWriting] = useState<Writing>({ status: 'idle' });
  const [photos, setPhotos] = useState<PhotosByName>({});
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
  // Only to offer a photo for each name and a tip on fusha words: nothing here blocks.
  const script = parseScript(text, {
    placeWords: [t('script.placeWord')],
    maxPeople: Number.POSITIVE_INFINITY,
  });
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
    if (!text.trim()) {
      setWriting({ status: 'error', message: t('script.problems.SCRIPT_EMPTY') });
      return;
    }
    const given = script.names.flatMap((name) =>
      photos[name] ? [{ name, photoId: photos[name].id }] : [],
    );
    setWriting({ status: 'writing' });
    const result = await api.projects.writeText({
      text,
      ...(given.length ? { photos: given } : {}),
    });
    if (result.ok) {
      setWriting({ status: 'idle' });
      router.replace({ pathname: '/project/[id]', params: { id: result.data.project.id } });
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
        }}
        multiline
        maxLength={FREE_TEXT_MAX}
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

      <CharacterPhotos names={script.names} photos={photos} onChange={setPhotos} disabled={busy} />

      {writing.status === 'error' && <Notice tone="danger">{writing.message}</Notice>}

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
  script: { minHeight: 260 },
  flex: { flex: 1 },
  thinking: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
});
