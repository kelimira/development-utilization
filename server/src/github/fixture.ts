import { deriveWorkType } from '@dev-util/shared';
import type { ItemEvent, WorkItem } from '@dev-util/shared';
import { addDays, addWeeks, isoDate, weekStart, weekStarts } from '../domain/weeks.js';
import type { GitHubSource } from './source.js';

export const DEMO_TEAMS: { name: string; members: { login: string; availabilityPct: number }[] }[] = [
  { name: 'Platform', members: ['ada-l', 'grace-h', 'linus-t', 'margaret-h'].map((login) => ({ login, availabilityPct: 100 })) },
  {
    name: 'Product',
    members: [
      { login: 'alan-t', availabilityPct: 100 },
      { login: 'barbara-l', availabilityPct: 80 },
      { login: 'ken-t', availabilityPct: 100 },
      { login: 'dennis-r', availabilityPct: 50 },
    ],
  },
];

const REPOS = ['acme/api', 'acme/web', 'acme/infra'];
const MILESTONES = [
  { title: 'GA 2.0', dueOn: '2027-01-15' },
  { title: 'Compliance audit', dueOn: '2026-12-10' },
];
const EPICS = ['epic:onboarding', 'epic:billing', 'roadmap:observability'];
const ALL_LOGINS = DEMO_TEAMS.flatMap((t) => t.members.map((m) => m.login));

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

function prng(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = <T>(r: () => number, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)] as T;
const at = (day: Date, hour: number): string => new Date(day.getTime() + hour * 3_600_000).toISOString();
const weekdayMs = (ms: number): number => {
  let t = ms;
  while ([0, 6].includes(new Date(t).getUTCDay())) t -= 86_400_000;
  return t;
};

function titleFor(r: () => number, type: 'feature' | 'bug' | 'chore'): { title: string; labels: string[] } {
  const feature = ['Add export scheduling', 'Support SSO group mapping', 'Redesign onboarding checklist', 'Add usage dashboard', 'Introduce audit log filters', 'Stream large report downloads'];
  const bug = ['Fix timezone drift in schedules', 'Fix null owner on import', 'Fix duplicate webhook delivery', 'Fix pagination off-by-one'];
  const chore = ['Bump fastify to latest', 'Update CI cache keys', 'Document release process'];
  const labels: string[] = [];
  if (type === 'bug') labels.push('bug');
  if (type === 'chore') labels.push('chore');
  if (r() < 0.35) labels.push(pick(r, EPICS));
  return { title: pick(r, type === 'feature' ? feature : type === 'bug' ? bug : chore), labels };
}

function item(p: {
  repo: string;
  number: number;
  kind: 'pr' | 'issue';
  author: string;
  assignees: string[];
  title: string;
  labels: string[];
  createdAt: string;
  updatedAt?: string;
  mergedAt?: string;
  closedAt?: string;
  state: WorkItem['state'];
  events: ItemEvent[];
  firstReviewAt?: string;
  milestone?: WorkItem['milestone'];
  targetDate?: string;
  projectStatus?: string;
  hasOpenLinkedPr?: boolean;
  draft?: boolean;
}): WorkItem {
  const { repo, number, kind, ...rest } = p;
  return {
    id: `${repo}#${number}`,
    kind,
    repo,
    number,
    url: `https://github.com/${repo}/${kind === 'pr' ? 'pull' : 'issues'}/${number}`,
    workType: deriveWorkType(p.labels, p.title),
    updatedAt: p.mergedAt ?? p.closedAt ?? p.createdAt,
    ...rest,
  };
}

export class FixtureSource implements GitHubSource {
  constructor(private readonly now: () => Date) {}

  private week(login: string, w: Date): WorkItem[] {
    const r = prng(hash(`${login}:${isoDate(w)}`));
    const out: WorkItem[] = [];
    const idx = ALL_LOGINS.indexOf(login);
    const volume = login === 'dennis-r' ? 0.5 : login === 'margaret-h' ? 0.4 : login === 'ada-l' ? 1.3 : 1;
    const thin = login === 'margaret-h' && w < addWeeks(weekStart(this.now()), -1);
    const prs = thin ? 0 : Math.round((2 + r() * 3) * volume);
    const peers = ALL_LOGINS.filter((l) => l !== login);
    const base = (idx + 1) * 10_000 + Math.floor((w.getTime() / 604_800_000) % 1000) * 20;
    for (let i = 0; i < prs; i++) {
      const roll = r();
      const type = roll < 0.25 ? 'bug' : roll < 0.35 ? 'chore' : 'feature';
      const { title, labels } = titleFor(r, type);
      const merged = addDays(w, Math.floor(r() * 5));
      const cycle = 0.4 + r() * (type === 'bug' ? 2 : 6);
      const createdMs = weekdayMs(merged.getTime() + 15 * 3_600_000 - cycle * 86_400_000);
      const createdAt = new Date(createdMs).toISOString();
      const mergedAt = at(merged, 15);
      const reviewer = pick(r, peers);
      const firstReviewAt = new Date(weekdayMs(Math.min(createdMs + (1 + r() * 20) * 3_600_000, merged.getTime() + 14 * 3_600_000))).toISOString();
      const ms = r() < 0.3 ? pick(r, MILESTONES) : undefined;
      out.push(
        item({
          repo: pick(r, REPOS),
          number: base + i,
          kind: 'pr',
          author: login,
          assignees: [login],
          title,
          labels,
          createdAt,
          mergedAt,
          state: 'merged',
          firstReviewAt,
          ...(ms ? { milestone: ms } : {}),
          events: [
            { at: createdAt, actor: login, type: 'authored' },
            { at: firstReviewAt, actor: reviewer, type: 'reviewed' },
            { at: mergedAt, actor: login, type: 'merged' },
          ],
        }),
      );
    }
    const reviews = 1 + Math.floor(r() * 3);
    for (let i = 0; i < reviews; i++) {
      const author = pick(r, peers.filter((p) => p !== 'margaret-h'));
      const day = addDays(w, Math.floor(r() * 5));
      const createdAt = at(day, 8);
      const reviewAt = at(day, 11 + Math.floor(r() * 5));
      const { title, labels } = titleFor(r, 'feature');
      out.push(
        item({
          repo: pick(r, REPOS),
          number: base + 100 + i,
          kind: 'pr',
          author,
          assignees: [author],
          title,
          labels,
          createdAt,
          mergedAt: at(day, 20),
          state: 'merged',
          firstReviewAt: reviewAt,
          events: [
            { at: createdAt, actor: author, type: 'authored' },
            { at: reviewAt, actor: login, type: 'reviewed' },
            { at: at(day, 20), actor: author, type: 'merged' },
          ],
        }),
      );
    }
    if (r() < 0.6) {
      const closed = addDays(w, Math.floor(r() * 5));
      const { title, labels } = titleFor(r, r() < 0.5 ? 'bug' : 'feature');
      const createdAt = at(addDays(closed, -Math.floor(r() * 3)), 9);
      out.push(
        item({
          repo: pick(r, REPOS),
          number: base + 200,
          kind: 'issue',
          author: pick(r, peers),
          assignees: [login],
          title,
          labels,
          createdAt,
          closedAt: at(closed, 16),
          state: 'closed',
          events: [{ at: at(closed, 16), actor: login, type: 'closed' }],
        }),
      );
    }
    if (login === 'grace-h' && Math.floor(w.getTime() / 604_800_000) % 2 === 0) {
      const sat = at(addDays(w, 5), 10);
      const stale = w < addWeeks(weekStart(this.now()), -1);
      out.push(
        item({
          repo: 'acme/api',
          number: base + 300,
          kind: 'pr',
          author: login,
          assignees: [login],
          title: 'Weekend spike on cache layer',
          labels: [],
          createdAt: sat,
          // Only a recent spike stays open; older ones were closed, as the open backlog would report.
          state: stale ? 'closed' : 'open',
          ...(stale ? { closedAt: at(addDays(w, 5), 14) } : {}),
          draft: true,
          events: [{ at: sat, actor: login, type: 'authored' }],
        }),
      );
    }
    return out;
  }

  async fetchActivity(login: string, from: Date, to: Date): Promise<{ items: WorkItem[]; truncated: boolean }> {
    const horizon = addWeeks(weekStart(this.now()), -13);
    const items = weekStarts(from, to)
      .filter((w) => w >= horizon && w <= this.now())
      .flatMap((w) => this.week(login, w))
      .filter((i) => [i.mergedAt, i.closedAt, i.createdAt].every((t) => t === undefined || Date.parse(t) <= this.now().getTime()));
    return { items: [...new Map(items.map((i) => [i.id, i])).values()], truncated: false };
  }

  async fetchOpenBacklog(login: string): Promise<WorkItem[]> {
    const r = prng(hash(`backlog:${login}`));
    const now = this.now();
    const n = login === 'dennis-r' ? 3 : 4 + Math.floor(r() * 2);
    const base = (ALL_LOGINS.indexOf(login) + 1) * 10_000 + 9_000;
    return Array.from({ length: n }, (_, i) => {
      const type = i === 1 ? 'bug' : 'feature';
      const { title, labels } = titleFor(r, type);
      const age = i === n - 1 ? 56 : 3 + Math.floor(r() * 20);
      const createdAt = new Date(now.getTime() - age * 86_400_000).toISOString();
      const isPr = i % 2 === 1;
      const extra = i === 0 ? ['P1'] : i === 2 ? ['priority:2'] : [];
      return item({
        repo: pick(r, REPOS),
        number: base + i,
        kind: isPr ? 'pr' : 'issue',
        author: isPr ? login : pick(r, ALL_LOGINS),
        assignees: [login],
        title,
        labels: [...labels, ...extra],
        createdAt,
        // Most open work was touched this week; the oldest item has been left alone since it was opened.
        updatedAt: i === n - 1 ? createdAt : new Date(Math.max(Date.parse(createdAt), now.getTime() - (1 + (i % 3)) * 86_400_000)).toISOString(),
        state: 'open',
        events: [{ at: createdAt, actor: login, type: 'authored' }, ...(isPr && i === 3 && i !== n - 1 ? [{ at: new Date(Date.parse(createdAt) + 6 * 3_600_000).toISOString(), actor: ALL_LOGINS[(ALL_LOGINS.indexOf(login) + 1) % ALL_LOGINS.length] as string, type: 'reviewed' as const }] : [])],
        ...(i === 0 ? { projectStatus: 'in_progress' } : {}),
        ...(i === 1 ? { hasOpenLinkedPr: true, draft: true } : {}),
        ...(i === 2 ? { targetDate: isoDate(addDays(now, 9)), milestone: MILESTONES[1] as { title: string; dueOn: string } } : {}),
        ...(i === 3 ? { milestone: MILESTONES[n % 2] as { title: string; dueOn: string } } : {}),
      });
    });
  }
}
