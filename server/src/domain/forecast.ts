import type { Confidence, ExpectedFinish, WorkItem } from '@dev-util/shared';
import { percentile } from './metrics.js';
import { addWorkingDays, isoDate } from './weeks.js';

export type Samples = { own: number[]; team: number[] };

const addFractionalDays = (d: Date, days: number): Date => new Date(d.getTime() + Math.max(0, days) * 86_400_000);

export function forecastFinish(item: WorkItem, samples: Samples, today: Date): ExpectedFinish {
  if (item.targetDate) return { date: item.targetDate.slice(0, 10), source: 'target-field', confidence: 'high' };
  if (item.milestone?.dueOn) return { date: item.milestone.dueOn.slice(0, 10), source: 'milestone', confidence: 'medium' };
  const pool = samples.own.length > 0 ? samples.own : samples.team;
  const confidence: Confidence = samples.own.length < 5 ? 'low' : samples.own.length < 15 ? 'medium' : 'high';
  const p50 = percentile(pool, 50);
  if (p50 == null) return { date: isoDate(addWorkingDays(today, 3)), source: 'forecast', confidence: 'low' };
  const p85 = Math.max(percentile(pool, 85) ?? p50, p50);
  return {
    date: isoDate(addFractionalDays(today, p50)),
    p85: isoDate(addFractionalDays(today, p85)),
    source: 'forecast',
    confidence,
  };
}
