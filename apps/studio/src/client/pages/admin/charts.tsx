import { formatDayLong, formatNumber, t } from '@nasaq/i18n';
import { useId, useState, type KeyboardEvent } from 'react';

/*
 * The numbers tab's charts, drawn with plain HTML and CSS (no chart library). Time runs from
 * right to left, as Arabic is read: the oldest day is on the right and today on the left.
 * Every chart can be shown as a table, and the keyboard moves from day to day.
 */

export interface Series {
  key: string;
  label: string;
  /** A colour token, such as var(--color-chart-1). */
  color: string;
  /** Text on the colour, where a share is written inside it. */
  ink?: string;
  values: number[];
}

/** Joins two or more short texts the Arabic way (with «،»). */
export const joined = (items: string[]) =>
  items.reduce((all, item) => t('common.pair', { first: all, second: item }));

/** Axis steps that read well: 1, 2, 2.5 or 5 times a power of ten (whole steps for counts). */
export function scaleOf(max: number, whole: boolean): { top: number; ticks: number[] } {
  if (!(max > 0)) return { top: 1, ticks: [0, 1] };
  const rough = max / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  let step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= rough) ?? 10 * power;
  if (whole) step = Math.max(1, Math.ceil(step));
  const top = Math.ceil(max / step - 1e-9) * step;
  const ticks: number[] = [];
  for (let i = 0; i * step <= top + 1e-9; i += 1) ticks.push(Number((i * step).toFixed(6)));
  return { top, ticks };
}

/** "15/12", or "today" for the last day. */
const shortDay = (day: string, today: boolean) =>
  today ? t('admin.numbers.today') : `${Number(day.slice(8, 10))}/${Number(day.slice(5, 7))}`;

/** One day label in every few, so a month or three still fit under the chart. */
const strideOf = (count: number) => (count <= 7 ? 1 : count <= 31 ? 5 : 15);

const percent = (value: number, top: number) => `${(value / top) * 100}%`;

export function ColumnChart({
  title,
  days,
  series,
  format,
  whole,
}: {
  title: string;
  days: string[];
  series: Series[];
  format: (value: number) => string;
  /** Counts, so the axis only has whole numbers. */
  whole: boolean;
}) {
  const [active, setActive] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const hintId = useId();
  const last = days.length - 1;
  const totals = days.map((_, i) => series.reduce((sum, s) => sum + (s.values[i] ?? 0), 0));
  const max = Math.max(0, ...totals);
  const peak = totals.indexOf(max);
  const { top, ticks } = scaleOf(max, whole);
  const stride = strideOf(days.length);
  const shown = active ?? last;

  const describe = (i: number) =>
    t('admin.numbers.chart.readout', {
      day: i === last ? t('admin.numbers.today') : formatDayLong(days[i]!),
      values: joined(
        series.map((s) =>
          t('admin.numbers.chart.value', { label: s.label, value: format(s.values[i] ?? 0) }),
        ),
      ),
    });

  // The newest day is on the left: the left arrow goes forward in time, the right one back.
  const onKey = (event: KeyboardEvent) => {
    const to: Record<string, number> = {
      ArrowLeft: Math.min(last, shown + 1),
      ArrowRight: Math.max(0, shown - 1),
      Home: 0,
      End: last,
    };
    if (event.key in to) {
      event.preventDefault();
      setActive(to[event.key]!);
    }
  };

  return (
    <div className="chart">
      {series.length > 1 && (
        <ul className="chart__legend">
          {series.map((s) => (
            <li key={s.key}>
              <span className="chart__swatch" style={{ background: s.color }} aria-hidden="true" />
              {s.label}
            </li>
          ))}
        </ul>
      )}
      {table ? (
        <div className="chart__scroll">
          <table className="chart__table">
            <caption className="nasaq-visually-hidden">{title}</caption>
            <thead>
              <tr>
                <th scope="col">{t('admin.numbers.chart.date')}</th>
                {series.map((s) => (
                  <th scope="col" key={s.key}>
                    {s.label}
                  </th>
                ))}
                {series.length > 1 && <th scope="col">{t('admin.numbers.chart.total')}</th>}
              </tr>
            </thead>
            <tbody>
              {days
                .map((day, i) => ({ day, i }))
                .reverse()
                .map(({ day, i }) => (
                  <tr key={day}>
                    <th scope="row">{formatDayLong(day)}</th>
                    {series.map((s) => (
                      <td key={s.key}>{format(s.values[i] ?? 0)}</td>
                    ))}
                    {series.length > 1 && <td>{format(totals[i]!)}</td>}
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      ) : (
        <>
          <p className="chart__readout" aria-live="polite">
            {describe(shown)}
          </p>
          <div className="chart__frame">
            <div className="chart__ticks" aria-hidden="true">
              {ticks.map((v) => (
                <span key={v} style={{ insetBlockEnd: percent(v, top) }}>
                  {format(v)}
                </span>
              ))}
            </div>
            <div
              className="chart__plot"
              role="group"
              aria-label={title}
              aria-describedby={hintId}
              tabIndex={0}
              onKeyDown={onKey}
              onBlur={() => setActive(null)}
              onMouseLeave={() => setActive(null)}
            >
              {ticks.slice(1).map((v) => (
                <span key={v} className="chart__grid" style={{ insetBlockEnd: percent(v, top) }} />
              ))}
              {days.map((day, i) => (
                <div
                  key={day}
                  className="chart__col"
                  data-active={i === active || undefined}
                  onMouseEnter={() => setActive(i)}
                  aria-hidden="true"
                >
                  <div className="chart__stack">
                    {series
                      .filter((s) => (s.values[i] ?? 0) > 0)
                      .map((s) => (
                        <span
                          key={s.key}
                          className="chart__bar"
                          style={{ blockSize: percent(s.values[i]!, top), background: s.color }}
                        />
                      ))}
                  </div>
                  {(i === last || i === peak) && totals[i]! > 0 && (
                    <span
                      className="chart__label"
                      style={{ insetBlockEnd: `calc(${percent(totals[i]!, top)} + 2px)` }}
                    >
                      {format(totals[i]!)}
                    </span>
                  )}
                </div>
              ))}
            </div>
            <span />
            <div className="chart__axis" aria-hidden="true">
              {days.map((day, i) => (
                <span key={day} className="chart__day" data-today={i === last || undefined}>
                  {(last - i) % stride === 0 && <span>{shortDay(day, i === last)}</span>}
                </span>
              ))}
            </div>
          </div>
          <p id={hintId} className="nasaq-visually-hidden">
            {t('admin.numbers.chart.hint')}
          </p>
        </>
      )}
      <button type="button" className="link-button" onClick={() => setTable((v) => !v)}>
        {table ? t('admin.numbers.chart.showChart') : t('admin.numbers.chart.showTable')}
      </button>
    </div>
  );
}

/** The last days as a small line, today's point in the accent colour. Only a picture. */
export function Sparkline({ values }: { values: number[] }) {
  const width = 84;
  const height = 26;
  const max = Math.max(1, ...values);
  const x = (i: number) => width - 3 - (i * (width - 6)) / Math.max(1, values.length - 1);
  const y = (v: number) => height - 4 - (v / max) * (height - 8);
  const points = values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const end = values.length - 1;
  return (
    <svg
      className="sparkline"
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      aria-hidden="true"
    >
      <polyline className="sparkline__line" points={points} />
      <circle className="sparkline__now" cx={x(end)} cy={y(values[end] ?? 0)} r={3.5} />
    </svg>
  );
}

/** Parts of one whole, side by side: the share is written inside a part wide enough for it. */
export function SegmentBar({ label, parts }: { label: string; parts: Series[] }) {
  const sums = parts.map((p) => p.values.reduce((a, b) => a + b, 0));
  const total = sums.reduce((a, b) => a + b, 0);
  if (!(total > 0)) return null;
  return (
    <div className="segbar" role="img" aria-label={label}>
      {parts.map((p, i) => {
        const share = Math.round((sums[i]! / total) * 100);
        return sums[i]! > 0 ? (
          <span
            key={p.key}
            style={{ flex: `${sums[i]} 1 0`, background: p.color, color: p.ink }}
            aria-hidden="true"
          >
            {share >= 12 ? t('admin.numbers.budget.share', { share }) : ''}
          </span>
        ) : null;
      })}
    </div>
  );
}

/** Things ranked by a count, the longest bar first. */
export function RankedBars({ rows }: { rows: { key: string; label: string; count: number }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.count));
  return (
    <ul className="ranked">
      {rows.map((r) => (
        <li key={r.key}>
          <span className="ranked__name">{r.label}</span>
          <span className="ranked__track">
            <span
              className="ranked__bar"
              style={{ inlineSize: percent(r.count, max) }}
              aria-hidden="true"
            />
            <b className="admin-number">{formatNumber(r.count)}</b>
          </span>
        </li>
      ))}
    </ul>
  );
}
