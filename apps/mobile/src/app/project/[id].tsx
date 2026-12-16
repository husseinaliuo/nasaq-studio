import {
  isActiveGeneration,
  type LineProblem,
  type ProjectShot,
  type ProjectView,
  type TierEstimate,
  type TierId,
} from '@nasaq/api';
import { t } from '@nasaq/i18n';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import {
  AppText,
  Button,
  Choices,
  LinkRow,
  Notice,
  Panel,
  Paper,
  paperText,
  Screen,
  TextField,
} from '@/components';
import { enablePush } from '@/push';
import { api, projectErrorMessage, useSession } from '@/session';
import { colors, radius, space, touchTarget } from '@/theme';
import { pickShape, ShapePicker, usePickedShape } from '@/video';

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
  const [tier, setTier] = useState<TierId | null>(null);
  const [music, setMusic] = useState(false);
  const shape = usePickedShape();
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);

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

  async function generate(chosen: TierEstimate) {
    if (!project || starting) return;
    setStarting(true);
    setStartError(null);
    const r = await api.projects.generate(project.id, chosen.id, { music, aspectRatio: shape });
    setStarting(false);
    if (r.ok) {
      // The phone asks once whether it may say when the video is ready.
      void enablePush(true);
      router.push(`/generation/${r.data.generation.id}`);
    } else if (r.code === 'SIGNED_OUT') await expire();
    else setStartError(projectErrorMessage(r.code));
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
  const running = p.generation && isActiveGeneration(p.generation.status) ? p.generation : null;
  const balance = p.estimate?.balance ?? 0;
  const tiers = p.estimate?.tiers ?? [];
  // The user's pick, or else the first choice the balance covers.
  const chosen =
    tiers.find((x) => x.id === tier) ??
    tiers.find((x) => x.credits <= balance && !x.overLimit) ??
    tiers.find((x) => !x.overLimit) ??
    tiers[0];
  const affordable = !!chosen && chosen.credits <= balance && !chosen.overLimit;

  let footer;
  if (changed.length > 0) {
    footer = <Button label={t('project.save')} busy={saving} onPress={() => void save()} />;
  } else if (running) {
    footer = (
      <Button
        label={t('project.openVideo')}
        onPress={() => router.push(`/generation/${running.id}`)}
      />
    );
  } else if (chosen) {
    footer = (
      <Button
        label={t('project.generateFor', { count: chosen.credits })}
        busy={starting}
        disabled={!affordable}
        onPress={() => void generate(chosen)}
      />
    );
  }

  return (
    <Screen footer={footer}>
      <Stack.Screen options={{ title: t('project.title') }} />
      <View style={styles.head}>
        <AppText variant="title" accessibilityRole="header">
          {p.title}
        </AppText>
        {p.logline ? <AppText variant="muted">{p.logline}</AppText> : null}
      </View>

      {p.generation && (
        <Panel padded={false}>
          <LinkRow
            icon={running ? 'hourglass-top' : 'play-circle-outline'}
            label={
              running
                ? t('project.videoRunning')
                : p.generation.removed
                  ? t('project.videoRemoved')
                  : p.generation.status === 'done'
                    ? t('project.videoDone')
                    : t('project.videoFailed')
            }
            onPress={() => router.push(`/generation/${p.generation!.id}`)}
          />
        </Panel>
      )}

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
          <Panel padded={false}>
            {tiers.map((option) => (
              <TierRow
                key={option.id}
                tier={option}
                selected={option.id === chosen?.id}
                short={option.credits > balance}
                onPress={() => {
                  setStartError(null);
                  setTier(option.id);
                }}
              />
            ))}
          </Panel>
          <AppText variant="small">{t('project.balance', { count: balance })}</AppText>
          <View style={styles.music}>
            <AppText variant="label">{t('shapes.title')}</AppText>
            <AppText variant="small" tone="muted">
              {t('shapes.hint')}
            </AppText>
            <ShapePicker value={shape} onChange={pickShape} disabled={starting} />
          </View>
          <View style={styles.music}>
            <AppText variant="label">{t('project.music.label')}</AppText>
            <AppText variant="small" tone="muted">
              {t('project.music.hint')}
            </AppText>
            <Choices
              label={t('project.music.label')}
              options={[t('project.music.off'), t('project.music.on')]}
              selected={music ? 1 : 0}
              onSelect={(i) => setMusic(i === 1)}
              disabled={starting}
            />
          </View>
          {changed.length > 0 && <AppText variant="small">{t('project.saveFirst')}</AppText>}
          {startError && <Notice tone="danger">{startError}</Notice>}
          <AppText variant="small">{t('project.costNote')}</AppText>
        </View>
      )}
    </Screen>
  );
}

/** The line shown in a field: the user's change if there is one, else the saved line. */
function n(edits: Record<number, string>, shot: ProjectShot) {
  return edits[shot.n] ?? shot.line ?? '';
}

/** One quality to choose: its name, its cost, and whether the balance covers it. */
function TierRow({
  tier,
  selected,
  short,
  onPress,
}: {
  tier: TierEstimate;
  selected: boolean;
  short: boolean;
  onPress: () => void;
}) {
  const name = t(`project.tiers.${tier.id}`);
  const cost = t('credits.balanceValue', { count: tier.credits });
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={t('common.pair', { first: name, second: cost })}
      onPress={onPress}
      style={({ pressed }) => [styles.tier, pressed && styles.pressed]}
    >
      <View style={[styles.radio, selected && styles.radioOn]}>
        {selected && <View style={styles.radioDot} />}
      </View>
      <View style={styles.flex}>
        <AppText>{name}</AppText>
        {tier.overLimit ? (
          <AppText variant="small" tone="danger">
            {t('project.overLimit')}
          </AppText>
        ) : short ? (
          <AppText variant="small" tone="danger">
            {t('project.notEnough')}
          </AppText>
        ) : null}
      </View>
      <AppText variant="heading" style={styles.amount}>
        {cost}
      </AppText>
    </Pressable>
  );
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
  music: { gap: space[2] },
  tier: {
    minHeight: touchTarget + 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    paddingHorizontal: space[4],
    paddingVertical: space[3],
  },
  pressed: { backgroundColor: colors.surfaceHigh },
  radio: {
    width: 22,
    height: 22,
    borderRadius: radius.pill,
    borderWidth: 2,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioOn: { borderColor: colors.accent },
  radioDot: { width: 10, height: 10, borderRadius: radius.pill, backgroundColor: colors.accent },
  amount: { fontVariant: ['tabular-nums'] },
});
