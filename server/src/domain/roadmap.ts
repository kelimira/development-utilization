import type { Roadmap, RoadmapBar, RoadmapGroup, RoadmapStatus, WorkItem } from '@dev-util/shared';
import { forecastFinish } from './forecast.js';
import type { Samples } from './forecast.js';
import { completionAt } from './metrics.js';
import { isoDate } from './weeks.js';

type Base = Omit<Roadmap, 'sync' | 'warnings' | 'truncated'>;

function groupOf(item: WorkItem): { key: string; kind: RoadmapGroup['kind']; dueOn?: string } {
  if (item.milestone) return { key: item.milestone.title, kind: 'milestone', ...(item.milestone.dueOn ? { dueOn: item.milestone.dueOn.slice(0, 10) } : {}) };
  const epic = item.labels.find((l) => /^(epic|roadmap):/i.test(l));
  if (epic) return { key: epic.replace(/^(epic|roadmap):\s*/i, ''), kind: 'epic' };
  return { key: item.repo, kind: 'repo' };
}

const worst: RoadmapStatus[] = ['at-risk', 'unscheduled', 'on-track', 'done'];

export function buildRoadmap(
  items: WorkItem[],
  samplesFor: (item: WorkItem) => Samples,
  from: Date,
  to: Date,
  horizonWeeks: number,
  today: Date,
): Base {
  const groups = new Map<string, RoadmapGroup>();
  for (const item of items) {
    const g = groupOf(item);
    const completed = completionAt(item);
    const own = forecastFinish({ ...item, milestone: undefined }, samplesFor(item), today);
    const finish = completed ? completed.slice(0, 10) : own.date;
    const hasSignal = completed != null || own.confidence !== 'low' || own.source === 'target-field' || item.milestone != null;
    const status = barStatus(completed != null, finish, g.dueOn, hasSignal);
    const bar: RoadmapBar = { id: item.id, title: item.title, url: item.url, start: item.createdAt.slice(0, 10), finish: hasSignal ? finish : null, status };
    const id = `${g.kind}:${g.key}`;
    const cur = groups.get(id);
    if (cur) cur.bars.push(bar);
    else groups.set(id, { key: g.key, kind: g.kind, ...(g.dueOn ? { dueOn: g.dueOn } : {}), bars: [bar], status, start: bar.start, finish: bar.finish });
  }
  const out = [...groups.values()].map((g) => {
    g.start = g.bars.map((b) => b.start).sort()[0] ?? g.start;
    const finishes = g.bars.map((b) => b.finish).filter((f): f is string => f != null).sort();
    g.finish = finishes[finishes.length - 1] ?? null;
    g.status = g.bars.every((b) => b.status === 'done') ? 'done' : (worst.find((s) => g.bars.some((b) => b.status === s && s !== 'done')) ?? 'on-track');
    return g;
  });
  return { from: isoDate(from), to: isoDate(to), horizonWeeks, groups: out.sort((a, b) => a.start.localeCompare(b.start) || a.key.localeCompare(b.key)) };
}

function barStatus(done: boolean, finish: string, dueOn: string | undefined, hasSignal: boolean): RoadmapStatus {
  if (done) return 'done';
  if (!hasSignal) return 'unscheduled';
  return dueOn && finish > dueOn ? 'at-risk' : 'on-track';
}
