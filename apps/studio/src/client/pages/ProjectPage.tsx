import {
  isActiveGeneration,
  type LineProblem,
  type ProjectShot,
  type ProjectView,
  type TierEstimate,
  type TierId,
} from '@nasaq/api';
import { t } from '@nasaq/i18n';
import { Alert, Button, cx, IconNext, Spinner } from '@nasaq/ui';
import { useEffect, useId, useState } from 'react';
import { pickShape, usePickedShape } from '../make/draft';
import { ShapePicker } from '../make/ShapePicker';
import { navigate, onLinkClick } from '../router';
import { api, projectErrorMessage } from '../session/api';
import { useSession } from '../session/SessionProvider';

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

/** The line shown in a field: the user's change if there is one, else the saved line. */
const lineOf = (edits: Record<number, string>, shot: ProjectShot) =>
  edits[shot.n] ?? shot.line ?? '';

/**
 * A written scenario, as in the app: its lines can be changed, and it shows what making the
 * video costs at each quality, with the balance, the shape and the music, before it starts.
 */
export function ProjectPage({ id }: { id: string }) {
  const { expire, refreshCredits } = useSession();
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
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

  useEffect(() => {
    let live = true;
    void api.projects.get(id).then((r) => {
      if (!live) return;
      if (r.ok) setLoad({ status: 'ready', project: r.data.project });
      else if (r.code === 'SIGNED_OUT') expire();
      else setLoad({ status: 'error', message: projectErrorMessage(r.code) });
    });
    return () => {
      live = false;
    };
  }, [attempt, expire, id]);

  const reload = () => {
    setLoad({ status: 'loading' });
    setAttempt((a) => a + 1);
  };

  const project = load.status === 'ready' ? load.project : undefined;
  const changed = project
    ? project.shots.filter((s) => s.kind === 'talk' && lineOf(edits, s) !== s.line)
    : [];

  async function save() {
    if (!project || changed.length === 0 || saving) return;
    setSaving(true);
    setSaveError(null);
    setSaved(false);
    const r = await api.projects.editLines(
      project.id,
      changed.map((s) => ({ n: s.n, line: lineOf(edits, s) })),
    );
    setSaving(false);
    if (r.ok) {
      setLoad({ status: 'ready', project: r.data.project });
      setEdits({});
      setProblems([]);
      setSaved(true);
    } else if (r.code === 'SIGNED_OUT') {
      expire();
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
      refreshCredits();
      navigate(`/video/${r.data.generation.id}`);
    } else if (r.code === 'SIGNED_OUT') expire();
    else setStartError(projectErrorMessage(r.code));
  }

  if (load.status === 'loading') return <Spinner label={t('project.loading')} />;
  if (load.status === 'error') {
    return (
      <Alert
        tone="danger"
        action={
          <Button variant="secondary" onClick={reload}>
            {t('project.retry')}
          </Button>
        }
      >
        {load.message}
      </Alert>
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
      <div className="stack">
        <h1>{t('project.title')}</h1>
        <p className="muted">{p.idea}</p>
        <Alert tone={p.status === 'writing' ? 'info' : 'danger'}>{message}</Alert>
        {p.status === 'writing' ? (
          <Button variant="secondary" onClick={reload}>
            {t('project.retry')}
          </Button>
        ) : (
          <Button onClick={() => navigate('/new')}>{t('project.newIdea')}</Button>
        )}
      </div>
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

  let action;
  if (changed.length > 0) {
    action = (
      <Button loading={saving} onClick={() => void save()} fullWidth>
        {t('project.save')}
      </Button>
    );
  } else if (running) {
    action = (
      <Button onClick={() => navigate(`/video/${running.id}`)} fullWidth>
        {t('project.openVideo')}
      </Button>
    );
  } else if (chosen) {
    action = (
      <Button
        loading={starting}
        disabled={!affordable}
        onClick={() => void generate(chosen)}
        fullWidth
      >
        {t('project.generateFor', { count: chosen.credits })}
      </Button>
    );
  }

  return (
    <>
      <div className="page-intro">
        <h1>{p.title}</h1>
        {p.logline && <p>{p.logline}</p>}
      </div>

      {p.generation && (
        <a
          href={`/video/${p.generation.id}`}
          onClick={onLinkClick}
          className="link-row link-row--card"
        >
          <span className="link-row__label">
            {running
              ? t('project.videoRunning')
              : p.generation.removed
                ? t('project.videoRemoved')
                : p.generation.status === 'done'
                  ? t('project.videoDone')
                  : t('project.videoFailed')}
          </span>
          <IconNext />
        </a>
      )}

      {saveError && <Alert tone="danger">{saveError}</Alert>}
      {saved && <Alert tone="success">{t('project.saved')}</Alert>}

      <section className="paper" aria-label={t('project.title')}>
        {p.shots.map((shot) =>
          shot.kind === 'talk' ? (
            <TalkLine
              key={shot.n}
              shot={shot}
              name={names.get(shot.speaker ?? '') ?? ''}
              value={lineOf(edits, shot)}
              problem={problems.find((x) => x.n === shot.n)}
              onChange={(value) => {
                setSaved(false);
                setEdits((e) => ({ ...e, [shot.n]: value }));
              }}
            />
          ) : (
            <p key={shot.n} className="paper__direction">
              {t('project.silentShot', { n: shot.n, seconds: shot.seconds })}
            </p>
          ),
        )}
      </section>

      {p.estimate && (
        <section className="section" aria-labelledby="cost-title">
          <h2 id="cost-title" className="label-heading">
            {t('project.costTitle')}
          </h2>
          <TierChoice
            tiers={tiers}
            chosen={chosen?.id}
            balance={balance}
            disabled={starting}
            onPick={(next) => {
              setStartError(null);
              setTier(next);
            }}
          />
          <p className="muted">{t('project.balance', { count: balance })}</p>
          <div className="stack">
            <ShapePicker
              value={shape}
              onChange={pickShape}
              legend={t('shapes.title')}
              disabled={starting}
            />
            <p className="muted">{t('shapes.hint')}</p>
          </div>
          <MusicChoice music={music} onChange={setMusic} disabled={starting} />
          {changed.length > 0 && <p className="muted">{t('project.saveFirst')}</p>}
          {startError && <Alert tone="danger">{startError}</Alert>}
          <p className="muted">{t('project.costNote')}</p>
        </section>
      )}

      {action && <div className="page-action">{action}</div>}
    </>
  );
}

/** Each quality with its cost; one is picked, and the ones the balance doesn't cover say so. */
function TierChoice({
  tiers,
  chosen,
  balance,
  disabled,
  onPick,
}: {
  tiers: TierEstimate[];
  chosen: TierId | undefined;
  balance: number;
  disabled: boolean;
  onPick: (id: TierId) => void;
}) {
  const group = useId();
  return (
    <fieldset className="choice-list" disabled={disabled}>
      <legend className="nasaq-visually-hidden">{t('project.costTitle')}</legend>
      {tiers.map((option) => {
        const name = t(`project.tiers.${option.id}`);
        const cost = t('credits.balanceValue', { count: option.credits });
        const note = option.overLimit
          ? t('project.overLimit')
          : option.credits > balance
            ? t('project.notEnough')
            : null;
        return (
          <label key={option.id} className={cx('choice', option.id === chosen && 'choice--on')}>
            <input
              type="radio"
              name={group}
              checked={option.id === chosen}
              onChange={() => onPick(option.id)}
              aria-label={t('common.pair', { first: name, second: cost })}
            />
            <span className="choice__text" aria-hidden="true">
              <span>{name}</span>
              {note && <span className="choice__warn">{note}</span>}
            </span>
            <span className="choice__amount" aria-hidden="true">
              {cost}
            </span>
          </label>
        );
      })}
    </fieldset>
  );
}

/** No music unless they ask for it; quiet music under the talk otherwise, at the same price. */
function MusicChoice({
  music,
  onChange,
  disabled,
}: {
  music: boolean;
  onChange: (on: boolean) => void;
  disabled: boolean;
}) {
  const group = useId();
  const options = [
    { on: false, label: t('project.music.off') },
    { on: true, label: t('project.music.on') },
  ];
  return (
    <fieldset className="segmented" disabled={disabled}>
      <legend className="shapes__legend">{t('project.music.label')}</legend>
      <p className="muted">{t('project.music.hint')}</p>
      <div className="segmented__options">
        {options.map((o) => (
          <label key={String(o.on)} className={cx('segment', music === o.on && 'segment--on')}>
            <input
              type="radio"
              name={group}
              checked={music === o.on}
              onChange={() => onChange(o.on)}
              className="segment__input"
            />
            {o.label}
          </label>
        ))}
      </div>
    </fieldset>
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
  const field = useId();
  const words = countWords(value);
  const max = shot.maxWords ?? 0;
  const error = problem
    ? problemText(problem)
    : words > max
      ? t('project.words', { count: words, max })
      : null;
  return (
    <div className="paper__shot">
      <p className="paper__direction">
        {t('project.shotLabel', { n: shot.n, seconds: shot.seconds })}
      </p>
      <label htmlFor={field} className="paper__name">
        {t('project.lineLabel', { name })}
      </label>
      <textarea
        id={field}
        className={cx('paper__line', error && 'paper__line--bad')}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        maxLength={240}
        rows={2}
        aria-invalid={error ? true : undefined}
        aria-describedby={`${field}-note`}
      />
      <p id={`${field}-note`} className={error ? 'paper__warn' : 'paper__hint'}>
        {error ?? t('project.words', { count: words, max })}
      </p>
    </div>
  );
}
