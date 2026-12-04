import type { Allocation, AllocationType, Breakdown } from '@dev-util/shared';
import type { ReactNode } from 'react';
import { num, titleCase } from '../format';

export const TYPE_LABEL: Record<AllocationType, string> = { feature: 'Features', bug: 'Bugs', chore: 'Chores', review: 'Code review' };
const TYPES: AllocationType[] = ['feature', 'bug', 'chore', 'review'];

/** A small trend line. The last point is marked; the dashed rule is the average of the points before it. */
export function Sparkline({ values, baseline, label, width = 96, height = 28 }: { values: (number | null)[]; baseline?: number | null; label: string; width?: number; height?: number }): ReactNode {
  const known = values.filter((v): v is number => v != null);
  if (known.length < 2) return <span className="muted small">Not enough history</span>;
  const max = Math.max(...known, baseline ?? 0);
  const min = Math.min(...known, baseline ?? Infinity, 0);
  const span = max - min || 1;
  const pad = 4;
  const x = (i: number): number => pad + (i / (values.length - 1)) * (width - pad * 2);
  const y = (v: number): number => height - pad - ((v - min) / span) * (height - pad * 2);
  const pts = values.flatMap((v, i) => (v == null ? [] : [`${x(i).toFixed(1)},${y(v).toFixed(1)}`]));
  const lastIdx = values.length - 1;
  const last = values[lastIdx];
  return (
    <svg className="spark" width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${label}: ${values.map((v) => (v == null ? 'none' : num(v))).join(', ')}`}>
      <title>{`${label}, oldest first: ${values.map((v) => (v == null ? 'none' : num(v))).join(', ')}`}</title>
      {baseline != null && <line className="spark-base" x1={pad} x2={width - pad} y1={y(baseline)} y2={y(baseline)} />}
      <polyline className="spark-line" points={pts.join(' ')} />
      {last != null && <circle className="spark-dot" cx={x(lastIdx)} cy={y(last)} r={3.5} />}
    </svg>
  );
}

export function Legend({ items }: { items: { key: string; label: string; value?: string }[] }): ReactNode {
  return (
    <ul className="legend">
      {items.map((i) => (
        <li key={i.key}>
          <span className="swatch" data-series={i.key} aria-hidden="true" />
          <span>{i.label}</span>
          {i.value && <span className="legend-value">{i.value}</span>}
        </li>
      ))}
    </ul>
  );
}

const trackedOf = (a: Allocation): number => TYPES.reduce((n, t) => n + a.byType[t], 0);

/** Where developer-days went, as one bar split by kind of work. */
export function AllocationBar({ allocation, compact }: { allocation: Allocation; compact?: boolean }): ReactNode {
  const total = trackedOf(allocation);
  if (total <= 0) return <p className="muted small">No GitHub activity to attribute.</p>;
  const parts = TYPES.filter((t) => allocation.byType[t] > 0).map((t) => ({ t, days: allocation.byType[t], pct: Math.round((allocation.byType[t] / total) * 100) }));
  const text = parts.map((p) => `${TYPE_LABEL[p.t]} ${p.pct}%`).join(', ');
  return (
    <div className="alloc" data-testid="allocation-bar">
      <div className="stackbar" role="img" aria-label={`Developer time: ${text}`} data-compact={compact ? '' : undefined}>
        {parts.map((p) => (
          <span key={p.t} className="stackbar-seg" data-series={p.t} style={{ flexGrow: p.days }} title={`${TYPE_LABEL[p.t]}: ${num(Math.round(p.days * 10) / 10)} developer-days (${p.pct}%)`} />
        ))}
      </div>
      {compact ? <p className="small muted alloc-text">{text}</p> : <Legend items={parts.map((p) => ({ key: p.t, label: TYPE_LABEL[p.t], value: `${p.pct}% (${num(Math.round(p.days * 10) / 10)}d)` }))} />}
    </div>
  );
}

const KIND = { milestone: 'Milestone', epic: 'Epic', repo: 'No initiative' } as const;

/** Developer-days per initiative as ranked bars; one hue, length carries the value. */
export function InitiativeBars({ allocation, limit = 6 }: { allocation: Allocation; limit?: number }): ReactNode {
  const total = trackedOf(allocation);
  const rows = allocation.byInitiative.slice(0, limit);
  if (total <= 0 || rows.length === 0) return null;
  const max = Math.max(...rows.map((r) => r.days));
  return (
    <table className="bars" data-testid="initiative-bars">
      <caption className="sr-only">Developer-days by initiative</caption>
      <thead className="sr-only"><tr><th scope="col">Initiative</th><th scope="col">Share of time</th><th scope="col">Developer-days</th></tr></thead>
      <tbody>
        {rows.map((r) => (
          <tr key={`${r.kind}:${r.key}`}>
            <th scope="row"><span className="bars-name">{r.kind === 'repo' ? r.key : titleCase(r.key)}</span> <span className="tag" data-kind={r.kind}>{KIND[r.kind]}</span></th>
            <td className="bars-track"><span className="bars-fill" data-kind={r.kind} style={{ width: `${Math.max(2, (r.days / max) * 100)}%` }} /></td>
            <td className="bars-num">{Math.round((r.days / total) * 100)}% <span className="muted">({num(r.days)}d)</span></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export type ColumnDatum = { key: string; label: string; breakdown: Breakdown };
const SERIES: (keyof Breakdown)[] = ['feature', 'bug', 'chore'];

/** Items finished per period, stacked by kind of work. Each column is focusable and carries its own tooltip. */
export function StackedColumns({ data, height = 150 }: { data: ColumnDatum[]; height?: number }): ReactNode {
  const totals = data.map((d) => d.breakdown.feature + d.breakdown.bug + d.breakdown.chore);
  const max = Math.max(1, ...totals);
  const every = data.length > 9 ? 2 : 1;
  return (
    <figure className="chart" data-testid="weekly-columns">
      <div className="cols" style={{ height }} role="list" aria-label="Items finished per week">
        <span className="cols-max" aria-hidden="true">{max}</span>
        {data.map((d, i) => (
          <div key={d.key} className="col" role="listitem" tabIndex={0} aria-label={`Week of ${d.label}: ${totals[i]} finished. ${d.breakdown.feature} features, ${d.breakdown.bug} bugs, ${d.breakdown.chore} chores.`}>
            <div className="col-stack" style={{ height: `${((totals[i] ?? 0) / max) * 100}%` }}>
              {SERIES.filter((s) => d.breakdown[s] > 0).map((s) => <span key={s} className="col-seg" data-series={s} style={{ flexGrow: d.breakdown[s] }} />)}
            </div>
            <span className="col-label" aria-hidden="true">{i % every === 0 ? d.label : ''}</span>
            <span className="tip" aria-hidden="true">
              <strong>Week of {d.label}</strong>
              <span>{totals[i]} finished</span>
              {SERIES.map((s) => <span key={s}><span className="swatch" data-series={s} /> {TYPE_LABEL[s]} {d.breakdown[s]}</span>)}
            </span>
          </div>
        ))}
      </div>
      <Legend items={SERIES.map((s) => ({ key: s, label: TYPE_LABEL[s] }))} />
    </figure>
  );
}

/** One measure over time on a 0-based axis, with a hover and focus tooltip per point. */
export function LineChart({ data, unit, height = 150, max: fixedMax }: { data: { key: string; label: string; value: number }[]; unit: string; height?: number; max?: number }): ReactNode {
  const max = fixedMax ?? Math.max(1, ...data.map((d) => d.value));
  const n = data.length;
  const x = (i: number): number => (n === 1 ? 50 : ((i + 0.5) / n) * 100);
  const y = (v: number): number => 100 - (v / max) * 100;
  const every = n > 9 ? 2 : 1;
  return (
    <figure className="chart" data-testid="line-chart">
      <div className="line" style={{ height }}>
        <span className="cols-max" aria-hidden="true">{max}{unit}</span>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <polyline className="line-path" points={data.map((d, i) => `${x(i)},${y(d.value)}`).join(' ')} vectorEffect="non-scaling-stroke" />
        </svg>
        <div className="line-hits" role="list" aria-label={`Value per week in ${unit === '%' ? 'percent' : unit}`}>
          {data.map((d, i) => (
            <div key={d.key} className="col" role="listitem" tabIndex={0} aria-label={`Week of ${d.label}: ${d.value}${unit}`}>
              <span className="line-dot" style={{ top: `${y(d.value)}%` }} />
              <span className="col-label" aria-hidden="true">{i % every === 0 ? d.label : ''}</span>
              <span className="tip" aria-hidden="true"><strong>Week of {d.label}</strong><span>{d.value}{unit}</span></span>
            </div>
          ))}
        </div>
      </div>
    </figure>
  );
}
