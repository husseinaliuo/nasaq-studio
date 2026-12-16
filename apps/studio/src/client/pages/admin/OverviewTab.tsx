import { STATS_PERIODS, type AdminStats, type StatsPeriod } from '@nasaq/api';
import { formatDayLong, formatNumber, formatTime, hasMessage, t } from '@nasaq/i18n';
import { Button, Card, Spinner, cx } from '@nasaq/ui';
import { useState } from 'react';
import { admin } from '../../admin';
import { ColumnChart, RankedBars, SegmentBar, Sparkline, type Series } from './charts';
import { Failed } from './Failed';
import { useCall } from './useCall';

/*
 * The numbers tab (owner, 16 Dec 2026): today against yesterday, then the chosen period by
 * Baghdad day. What things cost, the budget and the credits come only for admins: the server
 * leaves them out for everyone else.
 */

type Money = NonNullable<AdminStats['money']>;

const usd = (amount: number) => amount.toFixed(2);
const usdText = (amount: number) => t('admin.numbers.usd', { amount: usd(amount) });
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
const share = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);
const templateName = (id: string) => {
  const key = `templates.${id}.name`;
  return hasMessage(key) ? t(key) : id;
};
const failureName = (reason: string) => {
  const key = `admin.numbers.failures.${reason}`;
  return hasMessage(key) ? t(key) : reason;
};
const costOf = (day: AdminStats['days'][number]) =>
  day.costUsd ? day.costUsd.userVideos + day.costUsd.scenarios + day.costUsd.tests : 0;

export function OverviewTab() {
  const [period, setPeriod] = useState<StatsPeriod>(7);
  const { state, busy, reload } = useCall(() => admin.stats(period), `stats:${period}`);
  if (state.kind === 'loading') return <Spinner />;
  if (state.kind === 'error') return <Failed network={state.network} retry={reload} />;
  const stats = state.data.stats;
  const money = stats.money;

  return (
    <div className="numbers" aria-busy={busy || undefined}>
      <div className="numbers__bar">
        <p className="muted">{t('admin.numbers.updated', { time: formatTime(state.at) })}</p>
        <Button variant="secondary" loading={busy} onClick={reload}>
          {t('admin.numbers.refresh')}
        </Button>
      </div>

      {money && <Budget budget={money.budget} />}

      <section className="numbers__section">
        <h2 className="numbers__heading">
          {t('admin.numbers.today')} <span>{formatDayLong(stats.today)}</span>
        </h2>
        <Today stats={stats} />
        <ul className="numbers__now">
          <Chip warn={false} text={t('admin.numbers.now.running', { count: stats.now.running })} />
          <Chip
            warn={stats.now.stuck > 0}
            text={t('admin.numbers.now.stuck', { count: stats.now.stuck })}
          />
          <Chip
            warn={stats.now.openReports > 0}
            text={t('admin.numbers.now.openReports', { count: stats.now.openReports })}
          />
          {money && (
            <Chip warn={false} text={t('admin.numbers.now.held', { count: money.credits.held })} />
          )}
        </ul>
      </section>

      <section className="numbers__section">
        <div className="numbers__period">
          <h2 className="numbers__heading">
            {t('admin.numbers.period')} <span>{t('admin.numbers.periodHint')}</span>
          </h2>
          <div className="numbers__switch" role="group" aria-label={t('admin.numbers.period')}>
            {STATS_PERIODS.map((p) => (
              <button
                key={p}
                type="button"
                aria-pressed={p === period}
                onClick={() => setPeriod(p)}
              >
                {t(`admin.numbers.periods.${p}`)}
              </button>
            ))}
          </div>
        </div>
        <Period stats={stats} />
      </section>
    </div>
  );
}

function Chip({ text, warn }: { text: string; warn: boolean }) {
  return <li className={cx('numbers__chip', warn && 'numbers__chip--warn')}>{text}</li>;
}

function Budget({ budget }: { budget: Money['budget'] }) {
  const used = share(budget.usedUsd, budget.totalUsd);
  const tone = used >= 80 ? 'danger' : used >= 50 ? 'warning' : 'success';
  return (
    <Card className={cx('budget', `budget--${tone}`)}>
      <div className="budget__grid">
        <div>
          <p className="budget__title">
            {t('admin.numbers.budget.title')}
            {tone === 'danger' && (
              <span className="budget__badge">{t('admin.numbers.budget.low')}</span>
            )}
          </p>
          <p className="budget__left">
            {t('admin.numbers.budget.left', { amount: usd(budget.leftUsd) })}
          </p>
        </div>
        <div className="stack">
          <div className="budget__line">
            <span>
              {t('admin.numbers.budget.used', {
                used: usd(budget.usedUsd),
                total: formatNumber(budget.totalUsd),
              })}
            </span>
            <strong className="admin-number">
              {t('admin.numbers.budget.share', { share: used })}
            </strong>
          </div>
          <div
            className="budget__meter"
            role="meter"
            aria-label={t('admin.numbers.budget.title')}
            aria-valuemin={0}
            aria-valuemax={budget.totalUsd}
            aria-valuenow={budget.usedUsd}
            aria-valuetext={t('admin.numbers.budget.share', { share: used })}
          >
            <span style={{ inlineSize: `${Math.min(100, used)}%` }} />
          </div>
          <p className="muted">
            {budget.secondsLeft !== null &&
              `${t('admin.numbers.budget.secondsLeft', { seconds: budget.secondsLeft })} `}
            {t('admin.numbers.budget.split', {
              videos: usd(budget.userVideosUsd),
              tests: usd(budget.testsUsd),
            })}
          </p>
          {tone === 'danger' && <p className="muted">{t('admin.numbers.budget.raise')}</p>}
        </div>
      </div>
    </Card>
  );
}

function Tile({
  label,
  value,
  unit,
  sub,
  values,
}: {
  label: string;
  value: string;
  unit?: string;
  sub: string;
  values: number[];
}) {
  return (
    <div className="tile">
      <p className="tile__label">{label}</p>
      <div className="tile__row">
        <p className="tile__value admin-number">
          {value}
          {unit && <small>{unit}</small>}
        </p>
        <Sparkline values={values} />
      </div>
      <p className="tile__sub">{sub}</p>
    </div>
  );
}

function Today({ stats }: { stats: AdminStats }) {
  const week = stats.days.slice(-7);
  const today = week.at(-1)!;
  const yesterday = week.at(-2) ?? today;
  const series = (pick: (d: AdminStats['days'][number]) => number) => week.map(pick);
  const before = (value: string) => t('admin.numbers.yesterday', { value });
  const count = (n: number) => formatNumber(n);
  const accounts = (
    <Tile
      label={t('admin.numbers.tiles.accounts')}
      value={count(today.newAccounts)}
      sub={t('admin.numbers.tiles.accountsTotal', { count: stats.now.accounts })}
      values={series((d) => d.newAccounts)}
    />
  );
  const videos = (
    <Tile
      label={t('admin.numbers.tiles.videos')}
      value={count(today.videosDone)}
      sub={before(count(yesterday.videosDone))}
      values={series((d) => d.videosDone)}
    />
  );
  if (!stats.money) {
    return (
      <div className="tiles">
        {videos}
        <Tile
          label={t('admin.numbers.tiles.failed')}
          value={count(today.videosFailed)}
          sub={before(count(yesterday.videosFailed))}
          values={series((d) => d.videosFailed)}
        />
        {accounts}
        <Tile
          label={t('admin.numbers.tiles.scenarios')}
          value={count(today.scenarios)}
          sub={before(count(yesterday.scenarios))}
          values={series((d) => d.scenarios)}
        />
      </div>
    );
  }
  return (
    <div className="tiles">
      {videos}
      <Tile
        label={t('admin.numbers.tiles.cost')}
        value={usd(costOf(today))}
        unit={t('admin.numbers.tiles.usdUnit')}
        sub={before(usd(costOf(yesterday)))}
        values={series(costOf)}
      />
      {accounts}
      <Tile
        label={t('admin.numbers.tiles.credits')}
        value={count(today.creditsSpent ?? 0)}
        sub={before(count(yesterday.creditsSpent ?? 0))}
        values={series((d) => d.creditsSpent ?? 0)}
      />
    </div>
  );
}

function Period({ stats }: { stats: AdminStats }) {
  const { days, videos, scenarios, money } = stats;
  const dayIds = days.map((d) => d.day);
  const done = days.map((d) => d.videosDone);
  const failed = days.map((d) => d.videosFailed);
  const made = sum(done) + sum(failed);
  const cost: Series[] = money
    ? [
        {
          key: 'userVideos',
          label: t('admin.numbers.userVideos'),
          color: 'var(--color-chart-1)',
          ink: 'var(--color-on-accent)',
          values: days.map((d) => d.costUsd?.userVideos ?? 0),
        },
        {
          key: 'tests',
          label: t('admin.numbers.tests'),
          color: 'var(--color-chart-2)',
          ink: 'var(--color-ink)',
          values: days.map((d) => d.costUsd?.tests ?? 0),
        },
        {
          key: 'scenarios',
          label: t('admin.numbers.scenarios'),
          color: 'var(--color-chart-3)',
          ink: 'var(--color-on-accent)',
          values: days.map((d) => d.costUsd?.scenarios ?? 0),
        },
      ]
    : [];
  const costTotal = sum(cost.map((s) => sum(s.values)));

  return (
    <div className="numbers__grid">
      <Card
        title={t('admin.numbers.videosChart')}
        footer={
          <p className="muted">
            {made > 0 && sum(failed) === 0
              ? t('common.pair', {
                  first: t('admin.numbers.videosSum', { count: made }),
                  second: t('admin.numbers.allDone'),
                })
              : t('admin.numbers.videosSum', { count: made })}
          </p>
        }
      >
        <ColumnChart
          title={t('admin.numbers.videosChart')}
          days={dayIds}
          whole
          format={formatNumber}
          series={[
            {
              key: 'done',
              label: t('admin.numbers.done'),
              color: 'var(--color-success)',
              values: done,
            },
            {
              key: 'failed',
              label: t('admin.numbers.failed'),
              color: 'var(--color-danger)',
              values: failed,
            },
          ]}
        />
      </Card>

      {money && (
        <Card
          title={t('admin.numbers.costChart')}
          footer={<p className="muted">{t('admin.numbers.usdSum', { amount: usd(costTotal) })}</p>}
        >
          <ColumnChart
            title={t('admin.numbers.costChart')}
            days={dayIds}
            whole={false}
            format={usd}
            series={cost}
          />
        </Card>
      )}

      {money && <CostSplit parts={cost} total={costTotal} period={stats.period} />}

      <Card title={t('admin.numbers.videosPeriod')}>
        <ul className="status-list">
          <Row label={t('admin.numbers.videosTotal')} value={formatNumber(videos.total)} />
          <Row
            label={t('admin.numbers.videosDone')}
            value={t('admin.numbers.videosDoneShare', {
              count: videos.done,
              share: share(videos.done, videos.total),
            })}
          />
          <Row label={t('admin.numbers.videosFailed')} value={formatNumber(videos.failed)} />
          <Row
            label={t('admin.numbers.avgMinutes')}
            value={
              videos.avgMinutes === null
                ? t('admin.numbers.none')
                : t('admin.numbers.minutes', { count: Math.round(videos.avgMinutes * 10) / 10 })
            }
          />
          <Row
            label={t('admin.numbers.avgSeconds')}
            value={
              videos.avgSeconds === null
                ? t('admin.numbers.none')
                : t('admin.numbers.seconds', { count: Math.round(videos.avgSeconds) })
            }
          />
          {money && (
            <>
              <Row
                label={t('admin.numbers.avgCost')}
                value={
                  money.videoCostUsd.average === null
                    ? t('admin.numbers.none')
                    : usdText(money.videoCostUsd.average)
                }
              />
              <Row
                label={t('admin.numbers.perSecond')}
                value={
                  money.videoCostUsd.perSecond === null
                    ? t('admin.numbers.none')
                    : t('admin.numbers.usd', { amount: money.videoCostUsd.perSecond.toFixed(3) })
                }
              />
            </>
          )}
        </ul>
        {videos.failures.length > 0 && (
          <div className="stack numbers__why">
            <h4>{t('admin.numbers.why')}</h4>
            <ul className="status-list">
              {videos.failures.map((f) => (
                <Row key={f.reason} label={failureName(f.reason)} value={formatNumber(f.count)} />
              ))}
            </ul>
          </div>
        )}
      </Card>

      <Card title={t('admin.numbers.byTemplate')}>
        {videos.byTemplate.length > 0 ? (
          <RankedBars
            rows={videos.byTemplate.map((r) => ({
              key: r.templateId,
              label: templateName(r.templateId),
              count: r.count,
            }))}
          />
        ) : (
          <p className="muted">{t('admin.numbers.noVideos')}</p>
        )}
        {scenarios.total > 0 && (
          <div className="stack numbers__note">
            <p className="muted">
              {scenarios.avgWriteSeconds === null
                ? t('admin.numbers.scenariosNoteUntimed', { count: scenarios.total })
                : t('admin.numbers.scenariosNote', {
                    count: scenarios.total,
                    seconds: Math.round(scenarios.avgWriteSeconds),
                  })}
            </p>
            {scenarios.byTemplate.length > 1 && (
              <p className="muted">
                {scenarios.byTemplate
                  .filter((r) => r.avgWriteSeconds !== null)
                  .map((r) =>
                    t('admin.numbers.scenarioTemplate', {
                      template: templateName(r.templateId),
                      count: r.count,
                      seconds: Math.round(r.avgWriteSeconds!),
                    }),
                  )
                  .join(' · ')}
              </p>
            )}
          </div>
        )}
      </Card>

      {money && (
        <Card title={t('admin.numbers.credits')}>
          <ul className="status-list">
            <Row label={t('admin.numbers.trial')} value={formatNumber(money.credits.trial)} />
            <Row label={t('admin.numbers.granted')} value={formatNumber(money.credits.granted)} />
            <Row label={t('admin.numbers.spent')} value={formatNumber(money.credits.spent)} />
            <Row label={t('admin.numbers.held')} value={formatNumber(money.credits.held)} />
            <Row
              label={t('admin.numbers.inAccounts')}
              value={formatNumber(money.credits.inAccounts)}
            />
          </ul>
        </Card>
      )}
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <li>
      <span>{label}</span>
      <strong className="admin-number">{value}</strong>
    </li>
  );
}

function CostSplit({
  parts,
  total,
  period,
}: {
  parts: Series[];
  total: number;
  period: StatsPeriod;
}) {
  const sums = parts.map((p) => ({ part: p, value: sum(p.values) }));
  const biggest = [...sums].sort((a, b) => b.value - a.value)[0];
  const periodName = t(`admin.numbers.periodName.${period}`);
  return (
    <Card title={t('admin.numbers.costSplit')}>
      {total > 0 ? (
        <div className="stack">
          <p className="split__total admin-number">
            {t('admin.numbers.costSplitTotal', { amount: usd(total), period: periodName })}
          </p>
          <SegmentBar label={t('admin.numbers.costSplit')} parts={parts} />
          <ul className="split__legend">
            {sums.map(({ part, value }) => (
              <li key={part.key}>
                <span
                  className="chart__swatch"
                  style={{ background: part.color }}
                  aria-hidden="true"
                />
                <span>{part.label}</span>
                <strong className="admin-number">{usd(value)}</strong>
              </li>
            ))}
          </ul>
          {biggest && (
            <p className="split__insight">
              {t('admin.numbers.costInsight', {
                biggest: biggest.part.label,
                share: share(biggest.value, total),
              })}
            </p>
          )}
        </div>
      ) : (
        <p className="muted">{t('admin.numbers.noCost')}</p>
      )}
    </Card>
  );
}
