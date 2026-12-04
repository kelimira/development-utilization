import type { Trend } from '@dev-util/shared';
import type { ReactNode } from 'react';
import { num } from '../format';
import { Sparkline } from './Charts';

type Props = { label: string; trend: Trend; format: (n: number) => string; better: 'up' | 'down' | 'none'; hint: string; scale?: number };

/** A measure for the week with its change against the 8-week average and the 9-week trend. */
export function KpiTile({ label, trend, format, better, hint, scale = 1 }: Props): ReactNode {
  const cur = trend.current;
  const base = trend.baseline;
  const diff = cur != null && base != null ? Math.round((cur - base) * scale * 10) / 10 : null;
  // Within 5% of the average is noise, not a change.
  const near = diff != null && base != null && Math.abs(cur! - base) <= Math.abs(base) * 0.05;
  const dir = diff == null || diff === 0 || near ? 'flat' : diff > 0 ? 'up' : 'down';
  const mood = dir === 'flat' || better === 'none' ? 'neutral' : dir === better ? 'good' : 'bad';
  return (
    <div className="kpi" data-testid="kpi">
      <p className="kpi-label">{label}</p>
      <p className="kpi-value">{cur == null ? 'n/a' : format(cur)}</p>
      <p className="kpi-delta" data-mood={mood}>
        {diff == null ? 'No baseline yet' : dir === 'flat' ? 'In line with the 8-week average' : `${dir === 'up' ? '▲' : '▼'} ${num(Math.abs(diff))} ${dir === 'up' ? 'above' : 'below'} the 8-week average`}
      </p>
      <Sparkline values={trend.series} baseline={base} label={`${label}, last 9 weeks`} width={132} />
      <p className="kpi-hint">{hint}</p>
    </div>
  );
}
