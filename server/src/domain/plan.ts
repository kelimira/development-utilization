import type { DeveloperWeek, WorkItem } from '@dev-util/shared';
import { completedBy, completionAt, reviewsBy } from './metrics.js';
import type { Range } from './metrics.js';

const priorityRank = (item: WorkItem): number => {
  for (const l of item.labels) {
    const m = /^(?:p([0-3])|priority:\s*p?([0-3]))$/i.exec(l);
    if (m) return Number(m[1] ?? m[2]);
  }
  return 9;
};

const inProgress = (i: WorkItem): boolean => i.projectStatus === 'in_progress' || i.hasOpenLinkedPr === true;

/** Open assigned issues and authored open PRs, ordered: in progress, priority label, oldest first. */
export function buildPlan(backlog: WorkItem[], login: string, _today: Date): WorkItem[] {
  return backlog
    .filter((i) => i.state === 'open' && ((i.kind === 'issue' && i.assignees.includes(login)) || (i.kind === 'pr' && i.author === login)))
    .sort(
      (a, b) =>
        Number(inProgress(b)) - Number(inProgress(a)) ||
        priorityRank(a) - priorityRank(b) ||
        Date.parse(a.createdAt) - Date.parse(b.createdAt),
    );
}

export function lastWeekItems(items: WorkItem[], login: string, r: Range): Pick<DeveloperWeek['lastWeek'], 'completed' | 'inProgress' | 'reviews'> {
  const completed = completedBy(items, login, r);
  const ids = new Set(completed.map((i) => i.id));
  const reviews = reviewsBy(items, login, r).filter((i) => !ids.has(i.id));
  const inProg = items.filter(
    (i) =>
      !ids.has(i.id) &&
      (i.author === login || i.assignees.includes(login)) &&
      completionAt(i) == null &&
      i.events.some((e) => e.actor === login && Date.parse(e.at) >= r.from.getTime() && Date.parse(e.at) < r.to.getTime()),
  );
  return { completed, inProgress: inProg, reviews };
}
