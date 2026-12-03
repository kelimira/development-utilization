export const pct = (n: number): string => `${n}%`;
export const days = (n: number | null): string => (n == null ? 'n/a' : `${n}d`);
export const hours = (n: number | null): string => (n == null ? 'n/a' : `${n}h`);
export const dayMs = (iso: string): number => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
export const share = (n: number): string => `${Math.round(n * 100)}%`;
