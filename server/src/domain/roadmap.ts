import type { Outlook, Roadmap, RoadmapGroup, RoadmapItem, RoadmapStatus, WorkItem } from '@dev-util/shared';
import { initiativeId, initiativeOf } from './initiative.js';
import { completionAt } from './metrics.js';
import type { MemberPlan } from './team.js';
import { DAY_MS, isoDate } from './weeks.js';

type Base = Omit<Roadmap, 'sync' | 'warnings' | 'truncated'>;
const KIND_ORDER = { milestone: 0, epic: 1, repo: 2 } as const;
const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/**
 * Groups the team's work into initiatives and forecasts each from its owners' queues.
 * An initiative finishes when its last open item does; open items nobody on the team owns are unscheduled.
 */
export function buildRoadmap(items: WorkItem[], plans: MemberPlan[], from: Date, to: Date, horizonWeeks: number, today: Date): Base {
  const planned = new Map(plans.flatMap((m) => m.plan.map((p) => [p.item.id, { login: m.login, f: p.expectedFinish }] as const)));
  const fromIso = isoDate(from);
  const groups = new Map<string, RoadmapGroup>();
  for (const item of items) {
    const init = initiativeOf(item);
    const completed = completionAt(item);
    if (completed == null && item.state !== 'open') continue;
    // Repository buckets are a catch-all, so only work inside the window counts there.
    if (init.kind === 'repo' && completed != null && completed.slice(0, 10) < fromIso) continue;
    const p = planned.get(item.id);
    const status: RoadmapStatus = completed ? 'done' : !p ? 'unscheduled' : p.f.status === 'late' ? 'late' : p.f.status === 'at-risk' ? 'at-risk' : 'on-track';
    const row: RoadmapItem = {
      id: item.id, ref: `${item.repo}#${item.number}`, title: item.title, url: item.url, workType: item.workType,
      owner: p?.login ?? (completed ? item.author : null),
      start: item.createdAt.slice(0, 10),
      finish: completed ? completed.slice(0, 10) : (p?.f.date ?? null),
      ...(p && !completed ? { p85: p.f.p85 } : {}),
      status,
    };
    const id = initiativeId(init);
    const g = groups.get(id);
    if (g) g.items.push(row);
    else groups.set(id, { key: init.key, kind: init.kind, ...(init.dueOn ? { dueOn: init.dueOn } : {}), total: 0, done: 0, progressPct: 0, start: row.start, forecast: null, forecastP85: null, slipDays: null, status: 'on-track', owners: [], items: [row] });
  }
  const todayIso = isoDate(today);
  const out: RoadmapGroup[] = [];
  for (const g of groups.values()) {
    const open = g.items.filter((i) => i.status !== 'done');
    const last = g.items.map((i) => i.finish).filter((x): x is string => x != null).sort().pop() ?? null;
    if (open.length === 0 && (last == null || last < fromIso)) continue;
    g.total = g.items.length;
    g.done = g.total - open.length;
    g.progressPct = Math.round((g.done / g.total) * 100);
    g.start = g.items.map((i) => i.start).sort()[0] ?? g.start;
    const scheduled = open.filter((i) => i.finish != null);
    g.forecast = open.length === 0 ? last : (scheduled.map((i) => i.finish as string).sort().pop() ?? null);
    g.forecastP85 = scheduled.map((i) => i.p85 ?? (i.finish as string)).sort().pop() ?? null;
    g.owners = [...new Set(open.map((i) => i.owner).filter((x): x is string => x != null))].sort();
    if (g.dueOn && g.forecast && open.length > 0) g.slipDays = Math.round((Date.parse(g.forecast) - Date.parse(g.dueOn)) / DAY_MS);
    const overdue = g.dueOn != null && g.dueOn < todayIso && open.length > 0;
    g.status =
      open.length === 0 ? 'done'
      : overdue || (g.dueOn && g.forecast && g.forecast > g.dueOn) || (!g.dueOn && open.some((i) => i.status === 'late')) ? 'late'
      : (g.dueOn && g.forecastP85 && g.forecastP85 > g.dueOn) || open.some((i) => i.status === 'at-risk' || i.status === 'late') ? 'at-risk'
      : scheduled.length === 0 ? 'unscheduled'
      : 'on-track';
    g.items.sort((a, b) => Number(a.status === 'done') - Number(b.status === 'done') || (a.finish ?? '9999').localeCompare(b.finish ?? '9999'));
    out.push(g);
  }
  out.sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || (a.dueOn ?? '9999').localeCompare(b.dueOn ?? '9999') || a.key.localeCompare(b.key));
  const tracked = out.filter((g) => g.kind !== 'repo' && g.status !== 'done');
  const late = tracked.filter((g) => g.status === 'late').length;
  const risk = tracked.filter((g) => g.status === 'at-risk').length;
  const missing = late > 0 ? `${plural(late, 'initiative is', 'initiatives are')} forecast to miss ${late === 1 ? 'its date' : 'their dates'}` : '';
  const risky = risk > 0 ? (late > 0 ? `${risk} more ${risk === 1 ? 'is' : 'are'} at risk` : `${plural(risk, 'initiative is', 'initiatives are')} at risk`) : '';
  const headline =
    tracked.length === 0 ? 'No open milestones or epics. Add a milestone or an epic: label in GitHub to track an initiative here.'
    : late + risk === 0 ? `All ${plural(tracked.length, 'open initiative')} are forecast to land on time.`
    : `${[missing, risky].filter(Boolean).join(' and ')}, out of ${tracked.length} open.`;
  return { from: fromIso, to: isoDate(to), today: todayIso, horizonWeeks, headline, groups: out };
}

export function outlookOf(groups: RoadmapGroup[]): Outlook[] {
  return groups
    .filter((g) => g.kind !== 'repo' && g.status !== 'done')
    .map((g) => ({ key: g.key, kind: g.kind, ...(g.dueOn ? { dueOn: g.dueOn } : {}), forecast: g.forecast, status: g.status, done: g.done, total: g.total, slipDays: g.slipDays }));
}
