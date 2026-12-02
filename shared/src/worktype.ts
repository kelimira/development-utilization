export type WorkType = 'feature' | 'bug' | 'chore';

const BUG_LABELS = new Set(['bug', 'type:bug', 'kind:bug']);
const CHORE_LABELS = new Set(['chore', 'type:chore', 'dependencies', 'docs']);

export function deriveWorkType(labels: readonly string[], title: string): WorkType {
  const l = labels.map((x) => x.toLowerCase());
  const t = title.trim().toLowerCase();
  if (l.some((x) => BUG_LABELS.has(x)) || /^(fix|bug)(\(.*?\))?!?:/.test(t)) return 'bug';
  if (l.some((x) => CHORE_LABELS.has(x)) || /^(chore|docs|ci)(\(.*?\))?!?:/.test(t)) return 'chore';
  return 'feature';
}
