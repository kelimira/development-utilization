import type { ExpectedFinish, Load, WorkItem } from '@dev-util/shared';
import { forecastQueue, loadOf, PACE_WEEKS, paceFor } from './forecast.js';
import type { Pace } from './forecast.js';
import { completedBy } from './metrics.js';
import { buildPlan } from './plan.js';
import { addWeeks, weekStart } from './weeks.js';

export type Planned = { item: WorkItem; expectedFinish: ExpectedFinish };
export type MemberPlan = { login: string; pace: Pace; load: Load; plan: Planned[] };

/** Items finished per week by `login` for the `weeks` weeks ending at `end` (oldest first). */
export function weeklyShipped(items: WorkItem[], login: string, end: Date, weeks: number): number[] {
  return Array.from({ length: weeks }, (_, k) => {
    const from = addWeeks(end, k - weeks);
    return completedBy(items, login, { from, to: addWeeks(from, 1) }).length;
  });
}

/** Every member's open plan with queue-aware finish forecasts, as of `now`. */
export function teamPlans(items: WorkItem[], logins: string[], now: Date): MemberPlan[] {
  const end = weekStart(now);
  const counts = logins.map((l) => weeklyShipped(items, l, end, PACE_WEEKS));
  const total = counts.flat().reduce((a, b) => a + b, 0);
  const teamPerWeek = logins.length === 0 ? 0 : total / PACE_WEEKS / logins.length;
  return logins.map((login, i) => {
    const pace = paceFor(counts[i] ?? [], teamPerWeek);
    const plan = buildPlan(items, login, now);
    const finishes = forecastQueue(plan, pace, now);
    return { login, pace, load: loadOf(plan.length, pace), plan: plan.map((item, k) => ({ item, expectedFinish: finishes[k] as ExpectedFinish })) };
  });
}
