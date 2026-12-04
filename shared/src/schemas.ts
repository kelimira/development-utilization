import { z } from 'zod';

export const LOGIN_RE = /^[a-z\d](?:[a-z\d-]{0,38})$/i;
export const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const loginSchema = z.string().regex(LOGIN_RE, 'invalid login').transform((s) => s.toLowerCase());
export const dateSchema = z
  .string()
  .regex(ISO_DATE_RE, 'invalid date')
  .refine((s) => !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s), 'invalid date');

export const githubUrlSchema = z.string().url().regex(/^https:\/\/github\.com\//, 'url must be on github.com');

export const eventSchema = z.object({
  at: z.string(),
  actor: z.string(),
  type: z.enum(['authored', 'reviewed', 'merged', 'closed']),
});

export const workItemSchema = z.object({
  id: z.string(),
  kind: z.enum(['pr', 'issue']),
  repo: z.string(),
  number: z.number().int(),
  title: z.string(),
  url: githubUrlSchema,
  author: z.string(),
  assignees: z.array(z.string()),
  labels: z.array(z.string()),
  workType: z.enum(['feature', 'bug', 'chore']),
  milestone: z.object({ title: z.string(), dueOn: z.string().optional() }).optional(),
  state: z.enum(['open', 'merged', 'closed']),
  draft: z.boolean().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
  mergedAt: z.string().optional(),
  closedAt: z.string().optional(),
  firstReviewAt: z.string().optional(),
  targetDate: z.string().optional(),
  projectStatus: z.string().optional(),
  hasOpenLinkedPr: z.boolean().optional(),
  events: z.array(eventSchema),
});
export type WorkItem = z.infer<typeof workItemSchema>;
export type ItemEvent = z.infer<typeof eventSchema>;

export const memberSchema = z.object({ login: loginSchema, availabilityPct: z.number().int().min(1).max(100) });
export const teamInputSchema = z.object({
  name: z.string().trim().min(1).max(80),
  members: z.array(memberSchema).max(200).refine((m) => new Set(m.map((x) => x.login)).size === m.length, 'duplicate login'),
});
export type TeamInput = z.infer<typeof teamInputSchema>;
export type Team = TeamInput & { id: string };

export const rangeSchema = z
  .object({ from: dateSchema, to: dateSchema })
  .refine((r) => r.from <= r.to, 'from must not be after to')
  .refine((r) => Date.parse(r.to) - Date.parse(r.from) <= 2 * 366 * 86_400_000, 'range exceeds 2 years');

export type Envelope = {
  sync: { lastSyncedAt: string | null; stale: boolean; runningRunId?: string };
  warnings: { login: string; reason: string }[];
  truncated: boolean;
};

export type DayKind = 'ship' | 'review' | 'build' | 'idle';
export type Day = { day: string; kind: DayKind; counts: { ship: number; review: number; build: number } };
export type Confidence = 'low' | 'medium' | 'high';
export type FinishStatus = 'on-track' | 'at-risk' | 'late' | 'no-due-date';
/** Queue-aware forecast: where the item sits in its owner's queue and how fast that owner finishes work. */
export type ExpectedFinish = {
  date: string;
  p85: string;
  confidence: Confidence;
  queuePosition: number;
  pacePerWeek: number;
  due?: { date: string; source: 'target-field' | 'milestone' };
  status: FinishStatus;
};
export type Metrics = {
  throughput: number;
  cycleP50: number | null;
  cycleP85: number | null;
  reviewLoad: number;
  timeToFirstReviewHours: number | null;
  focusScore: number;
  carryOver: number;
  unplannedShare: number;
  activeWeekdays: number;
  utilizationPct: number;
};

export type InitiativeKind = 'milestone' | 'epic' | 'repo';
export type InitiativeRef = { key: string; kind: InitiativeKind };
export type AllocationType = 'feature' | 'bug' | 'chore' | 'review';
/** Developer-days attributed from GitHub activity. One working day is split across what was in flight that day. */
export type Allocation = {
  availableDays: number;
  trackedDays: number;
  byType: Record<AllocationType, number>;
  byInitiative: (InitiativeRef & { days: number })[];
};

export type SignalKind = 'review-wait' | 'stale' | 'late' | 'at-risk' | 'overloaded' | 'quiet' | 'review-concentration' | 'weekend' | 'unplanned';
export type Severity = 'high' | 'medium' | 'low';
export type Signal = {
  id: string;
  kind: SignalKind;
  severity: Severity;
  title: string;
  detail: string;
  login?: string;
  item?: { ref: string; title: string; url: string };
};

/** A value for the viewed week, the average of the 8 weeks before it, and the 9-point series (oldest first). */
export type Trend = { current: number | null; baseline: number | null; series: (number | null)[] };
export type Breakdown = { feature: number; bug: number; chore: number };
export type Load = { queued: number; pacePerWeek: number; weeksOfWork: number; confidence: Confidence };

export type DeveloperWeek = {
  login: string;
  availabilityPct: number;
  narrative: string;
  lastWeek: { completed: WorkItem[]; inProgress: WorkItem[]; reviews: WorkItem[]; metrics: Metrics };
  thisWeek: { item: WorkItem; expectedFinish: ExpectedFinish }[];
  load: Load;
  shippedTrend: number[];
  allocation: Allocation;
  fingerprint: Day[];
  fingerprintHistory: Day[][];
  weekendActivity: boolean;
  signals: Signal[];
};
export type WeekKpis = { shipped: Trend; utilization: Trend; cycleP50: Trend; reviewHours: Trend; unplannedShare: Trend };
export type WeekView = Envelope & {
  weekStart: string;
  team: string;
  /** True when the viewed week is the current one, so open-work signals describe today. */
  live: boolean;
  headline: string;
  breakdown: Breakdown;
  kpis: WeekKpis;
  allocation: Allocation;
  signals: Signal[];
  developers: DeveloperWeek[];
};

export type ReportWeekRow = { weekStart: string; utilizationPct: number; throughput: number; cycleP50: number | null; unplannedShare: number; breakdown: Breakdown };
export type ReportTotals = { utilizationPct: number; throughput: number; cycleP50: number | null; cycleP85: number | null; unplannedShare: number; reviewHours: number | null };
export type ReportInitiative = InitiativeRef & { shipped: number; breakdown: Breakdown; days: number };
export type Outlook = InitiativeRef & { dueOn?: string; forecast: string | null; status: RoadmapStatus; done: number; total: number; slipDays: number | null };
export type Report = Envelope & {
  team: string;
  from: string;
  to: string;
  summary: ReportTotals & { breakdown: Breakdown; headline: string };
  /** The equal-length period just before `from`; null when it is not fully synced. */
  previous: (ReportTotals & { from: string; to: string }) | null;
  highlights: string[];
  allocation: Allocation;
  initiatives: ReportInitiative[];
  outlook: Outlook[];
  risks: Signal[];
  weeks: ReportWeekRow[];
  individuals?: { login: string; metrics: Metrics; allocation: Allocation }[];
};

export type RoadmapStatus = 'done' | 'on-track' | 'at-risk' | 'late' | 'unscheduled';
export type RoadmapItem = {
  id: string;
  ref: string;
  title: string;
  url: string;
  owner: string | null;
  workType: WorkItem['workType'];
  start: string;
  finish: string | null;
  p85?: string;
  status: RoadmapStatus;
};
export type RoadmapGroup = InitiativeRef & {
  dueOn?: string;
  total: number;
  done: number;
  progressPct: number;
  start: string;
  forecast: string | null;
  forecastP85: string | null;
  slipDays: number | null;
  status: RoadmapStatus;
  owners: string[];
  items: RoadmapItem[];
};
export type Roadmap = Envelope & { from: string; to: string; today: string; horizonWeeks: number; headline: string; groups: RoadmapGroup[] };

export type SyncStatus = Envelope & { status: 'running' | 'done' | 'failed' };
