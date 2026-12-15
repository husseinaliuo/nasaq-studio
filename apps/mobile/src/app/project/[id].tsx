import type { LineProblem, ProjectShot, ProjectView } from '@nasaq/api';
import { t } from '@nasaq/i18n';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { AppText, Button, Notice, Panel, Paper, paperText, Screen, TextField } from '@/components';
import { api, projectErrorMessage, useSession } from '@/session';
import { colors, space } from '@/theme';

type Load =
  | { status: 'loading' }
  | { status: 'ready'; project: ProjectView }
  | { status: 'error'; message: string };

/** Words in a line, counted as the server does: tokens with at least one letter. */
const countWords = (line: string) =>
  line.split(/\s+/u).filter((token) => /\p{L}/u.test(token)).length;

function problemText(p: LineProblem) {
  return t(`project.problems.${p.code}`, {
    needs: p.needsSeconds ?? 0,
    seconds: p.seconds ?? 0,
    max: p.maxWords ?? 0,
  });
}

/** A written scenario: its lines can be changed, and it shows what making it would cost. */
export default function ProjectScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { expire } = useSession();
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [edits, setEdits] = useState<Record<number, string>>({});
  const [problems, setProblems] = useState<LineProblem[]>([]);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    void api.projects.get(String(id)).then(async (r) => {
      if (!live) return;
      if (r.ok) setLoad({ status: 'ready', project: r.data.project });
      else if (r.code === 'SIGNED_OUT') await expire();
      else setLoad({ status: 'error', message: projectErrorMessage(r.code) });
    });
    return () => {
      live = false;
    };
  }, [attempt, expire, id]);

  function reload() {
    setLoad({ status: 'loading' });
    setAttempt((a) => a + 1);
  }

  const project = load.status === 'ready' ? load.project : undefined;
  const changed = project
    ? project.shots.filter((s) => s.kind === 'talk' && n(edits, s) !== s.line)
    : [];

  async function save() {
    if (!project || changed.length === 0 || saving) return;
    setSaving(true);
    setSaveError(null);
    setSaved(false);
    const r = await api.projects.editLines(
      project.id,
      changed.map((s) => ({ n: s.n, line: n(edits, s) })),
    );
    setSaving(false);
    if (r.ok) {
      setLoad({ status: 'ready', project: r.data.project });
      setEdits({});
      setProblems([]);
      setSaved(true);
    } else if (r.code === 'SIGNED_OUT') {
      await expire();
    } else {
      setProblems(r.problems ?? []);
      setSaveError(projectErrorMessage(r.code));
    }
  }

  if (load.status !== 'ready') {
    return (
      <Screen>
        <Stack.Screen options={{ title: t('project.title') }} />
        {load.status === 'loading' ? (
          <ActivityIndicator color={colors.inkMuted} accessibilityLabel={t('project.loading')} />
        ) : (
          <>
            <Notice tone="danger">{load.message}</Notice>
            <Button label={t('project.retry')} variant="secondary" onPress={reload} />
          </>
        )}
      </Screen>
    );
  }

  const p = load.project;
  if (p.status !== 'draft') {
    const message =
      p.status === 'writing'
        ? t('project.stillWriting')
        : p.status === 'refused' && p.refusalReason
          ? t(`project.refusal.${p.refusalReason}`)
          : t('project.failed');
    return (
      <Screen>
        <Stack.Screen options={{ title: t('project.title') }} />
        <AppText variant="muted">{p.idea}</AppText>
        <Notice tone={p.status === 'writing' ? 'info' : 'danger'}>{message}</Notice>
        {p.status === 'writing' ? (
          <Button label={t('project.retry')} variant="secondary" onPress={reload} />
        ) : (
          <Button label={t('project.newIdea')} onPress={() => router.replace('/new')} />
        )}
      </Screen>
    );
  }

  const names = new Map(p.characters.map((c) => [c.id, c.name]));
  return (
    <Screen
      footer={
        changed.length > 0 ? (
          <Button label={t('project.save')} busy={saving} onPress={() => void save()} />
        ) : undefined
      }
    >
      <Stack.Screen options={{ title: t('project.title') }} />
      <View style={styles.head}>
        <AppText variant="title" accessibilityRole="header">
          {p.title}
        </AppText>
        {p.logline ? <AppText variant="muted">{p.logline}</AppText> : null}
      </View>

      {saveError && <Notice tone="danger">{saveError}</Notice>}
      {saved && <Notice tone="success">{t('project.saved')}</Notice>}

      <Paper>
        {p.shots.map((shot) =>
          shot.kind === 'talk' ? (
            <TalkLine
              key={shot.n}
              shot={shot}
              name={names.get(shot.speaker ?? '') ?? ''}
              value={n(edits, shot)}
              problem={problems.find((x) => x.n === shot.n)}
              onChange={(text) => {
                setSaved(false);
                setEdits((e) => ({ ...e, [shot.n]: text }));
              }}
            />
          ) : (
            <AppText key={shot.n} style={paperText.direction}>
              {t('project.silentShot', { n: shot.n, seconds: shot.seconds })}
            </AppText>
          ),
        )}
      </Paper>

      {p.estimate && (
        <View style={styles.section}>
          <AppText variant="label" accessibilityRole="header">
            {t('project.costTitle')}
          </AppText>
          <Panel>
            {p.estimate.tiers.map((tier) => (
              <View key={tier.id} style={styles.tier} accessible>
                <View style={styles.flex}>
                  <AppText>{t(`project.tiers.${tier.id}`)}</AppText>
                  {tier.credits > p.estimate!.balance && (
                    <AppText variant="small" tone="danger">
                      {t('project.notEnough')}
                    </AppText>
                  )}
                </View>
                <AppText variant="heading" style={styles.amount}>
                  {t('credits.balanceValue', { count: tier.credits })}
                </AppText>
              </View>
            ))}
          </Panel>
          <AppText variant="small">{t('project.balance', { count: p.estimate.balance })}</AppText>
          <AppText variant="small">{t('project.costNote')}</AppText>
          <AppText variant="small">{t('project.generateSoon')}</AppText>
        </View>
      )}
    </Screen>
  );
}

/** The line shown in a field: the user's change if there is one, else the saved line. */
function n(edits: Record<number, string>, shot: ProjectShot) {
  return edits[shot.n] ?? shot.line ?? '';
}

function TalkLine({
  shot,
  name,
  value,
  problem,
  onChange,
}: {
  shot: ProjectShot;
  name: string;
  value: string;
  problem?: LineProblem;
  onChange: (text: string) => void;
}) {
  const words = countWords(value);
  const max = shot.maxWords ?? 0;
  return (
    <View style={styles.shot}>
      <AppText style={paperText.direction}>
        {t('project.shotLabel', { n: shot.n, seconds: shot.seconds })}
      </AppText>
      <TextField
        paper
        label={t('project.lineLabel', { name })}
        value={value}
        onChangeText={onChange}
        multiline
        maxLength={240}
        hint={t('project.words', { count: words, max })}
        error={
          problem
            ? problemText(problem)
            : words > max
              ? t('project.words', { count: words, max })
              : null
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  head: { gap: space[1] },
  shot: { gap: space[1] },
  flex: { flex: 1 },
  section: { gap: space[3] },
  tier: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  amount: { fontVariant: ['tabular-nums'] },
});
