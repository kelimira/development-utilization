import type { Confidence, ExpectedFinish, FinishStatus, Load, WorkItem } from '@dev-util/shared';
import { addWorkingDays, isoDate } from './weeks.js';

export type Pace = { perWeek: number; slowPerWeek: number; confidence: Confidence };

export const PACE_WEEKS = 8;
const MIN_PACE = 0.25;
const round1 = (n: number): number => Math.round(n * 10) / 10;
const mean = (xs: number[]): number => (xs.length === 0 ? 0 : xs.reduce((a, b) => a + b, 0) / xs.length);

/**
 * How many items a developer finishes per week, from their recent weekly counts.
 * With under 3 finished items the team average stands in and confidence is low.
 * The slow pace is the average of the slower half of those weeks.
 */
export function paceFor(weeklyCounts: number[], teamPerWeek: number): Pace {
  const total = weeklyCounts.reduce((a, b) => a + b, 0);
  if (total < 3) {
    const perWeek = Math.max(teamPerWeek, MIN_PACE);
    return { perWeek: round1(perWeek), slowPerWeek: Math.max(perWeek * 0.5, MIN_PACE), confidence: 'low' };
  }
  const perWeek = Math.max(mean(weeklyCounts), MIN_PACE);
  const slower = [...weeklyCounts].sort((a, b) => a - b).slice(0, Math.max(1, Math.floor(weeklyCounts.length / 2)));
  const slowPerWeek = Math.max(mean(slower), perWeek * 0.4, MIN_PACE);
  return { perWeek: round1(perWeek), slowPerWeek, confidence: total >= 12 ? 'high' : total >= 5 ? 'medium' : 'low' };
}

function dueOf(item: WorkItem): ExpectedFinish['due'] {
  if (item.targetDate) return { date: item.targetDate.slice(0, 10), source: 'target-field' };
  if (item.milestone?.dueOn) return { date: item.milestone.dueOn.slice(0, 10), source: 'milestone' };
  return undefined;
}

function statusOf(date: string, p85: string, due: ExpectedFinish['due'], today: string): FinishStatus {
  if (!due) return 'no-due-date';
  if (due.date < today || date > due.date) return 'late';
  return p85 > due.date ? 'at-risk' : 'on-track';
}

/**
 * Forecasts a developer's plan as a queue: the Nth item finishes after N items' worth of time at
 * the developer's pace, so a long queue pushes dates out instead of every item landing in a few days.
 * Due dates (Projects target date, then milestone) are commitments the forecast is compared against.
 */
export function forecastQueue(plan: WorkItem[], pace: Pace, today: Date): ExpectedFinish[] {
  const todayIso = isoDate(today);
  return plan.map((item, k) => {
    const n = k + 1;
    const date = isoDate(addWorkingDays(today, (n * 5) / pace.perWeek));
    const slow = isoDate(addWorkingDays(today, (n * 5) / pace.slowPerWeek));
    const p85 = slow < date ? date : slow;
    const due = dueOf(item);
    return { date, p85, confidence: pace.confidence, queuePosition: n, pacePerWeek: pace.perWeek, ...(due ? { due } : {}), status: statusOf(date, p85, due, todayIso) };
  });
}

export function loadOf(queued: number, pace: Pace): Load {
  return { queued, pacePerWeek: pace.perWeek, weeksOfWork: round1(queued / pace.perWeek), confidence: pace.confidence };
}
