const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const dayMs = (iso: string): number => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
export const isoDay = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
export const addDaysIso = (iso: string, n: number): string => isoDay(dayMs(iso) + n * 86_400_000);
export const mondayOf = (iso: string): string => addDaysIso(iso, -((new Date(dayMs(iso)).getUTCDay() + 6) % 7));

/** "Dec 5", always from the UTC calendar date so it never shifts with the browser's timezone. */
export function shortDate(iso: string): string {
  const d = new Date(dayMs(iso));
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
}
export function longDate(iso: string): string {
  return `${shortDate(iso)}, ${new Date(dayMs(iso)).getUTCFullYear()}`;
}

export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
export const pct = (n: number): string => `${n}%`;
export const days = (n: number | null): string => (n == null ? 'n/a' : `${n}d`);
export const hours = (n: number | null): string => (n == null ? 'n/a' : `${n}h`);
export const share = (n: number): string => `${Math.round(n * 100)}%`;
export const num = (n: number): string => (Number.isInteger(n) ? String(n) : n.toFixed(1));
export const titleCase = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
