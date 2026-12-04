import type { InitiativeRef, WorkItem } from '@dev-util/shared';

export type Initiative = InitiativeRef & { dueOn?: string };

/** Milestone first, then an `epic:` / `roadmap:` label, then the repository. */
export function initiativeOf(item: WorkItem): Initiative {
  if (item.milestone) return { key: item.milestone.title, kind: 'milestone', ...(item.milestone.dueOn ? { dueOn: item.milestone.dueOn.slice(0, 10) } : {}) };
  const epic = item.labels.find((l) => /^(epic|roadmap):/i.test(l));
  if (epic) return { key: epic.replace(/^(epic|roadmap):\s*/i, ''), kind: 'epic' };
  return { key: item.repo, kind: 'repo' };
}

export const initiativeId = (i: InitiativeRef): string => `${i.kind}:${i.key}`;
