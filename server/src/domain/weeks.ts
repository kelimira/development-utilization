export const DAY_MS = 86_400_000;
export const WEEK_MS = 7 * DAY_MS;

export const isoDate = (d: Date | number): string => new Date(d).toISOString().slice(0, 10);
export const parseDate = (s: string): Date => new Date(`${s}T00:00:00Z`);

export function weekStart(date: Date | string): Date {
  const d = typeof date === 'string' ? new Date(date) : date;
  const day = (d.getUTCDay() + 6) % 7;
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day));
}

export const addWeeks = (d: Date, n: number): Date => new Date(d.getTime() + n * WEEK_MS);
export const addDays = (d: Date, n: number): Date => new Date(d.getTime() + n * DAY_MS);

export function isWeekday(d: Date): boolean {
  const w = d.getUTCDay();
  return w !== 0 && w !== 6;
}

/** Mon-Fri days in [from, to) minus holidays. */
export function weekdaysInRange(from: Date, to: Date, holidays: ReadonlySet<string> = new Set()): number {
  let n = 0;
  for (let t = from.getTime(); t < to.getTime(); t += DAY_MS) {
    const d = new Date(t);
    if (isWeekday(d) && !holidays.has(isoDate(d))) n++;
  }
  return n;
}

/** Monday starts of every week overlapping [from, to). */
export function weekStarts(from: Date, to: Date): Date[] {
  const out: Date[] = [];
  for (let w = weekStart(from); w < to; w = addWeeks(w, 1)) out.push(w);
  return out;
}

export function addWorkingDays(from: Date, days: number): Date {
  let d = from;
  let left = Math.max(0, Math.ceil(days));
  while (left > 0) {
    d = addDays(d, 1);
    if (isWeekday(d)) left--;
  }
  return d;
}
