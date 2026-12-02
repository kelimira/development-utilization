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
export type ExpectedFinish = { date: string; p85?: string; source: 'target-field' | 'milestone' | 'forecast'; confidence: Confidence };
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
export type DeveloperWeek = {
  login: string;
  lastWeek: { completed: WorkItem[]; inProgress: WorkItem[]; reviews: WorkItem[]; metrics: Metrics };
  thisWeek: { item: WorkItem; expectedFinish: ExpectedFinish }[];
  fingerprint: Day[];
  fingerprintHistory: Day[][];
  weekendActivity: boolean;
};
export type WeekView = Envelope & { weekStart: string; developers: DeveloperWeek[] };

export type ReportWeekRow = { weekStart: string; utilizationPct: number; throughput: number; cycleP50: number | null; unplannedShare: number };
export type Report = Envelope & {
  team: string;
  from: string;
  to: string;
  summary: {
    utilizationPct: number;
    throughput: number;
    cycleP50: number | null;
    cycleP85: number | null;
    unplannedShare: number;
    breakdown: { feature: number; bug: number; chore: number };
    headline: string;
  };
  weeks: ReportWeekRow[];
  individuals?: { login: string; metrics: Metrics }[];
};

export type RoadmapStatus = 'done' | 'on-track' | 'at-risk' | 'unscheduled';
export type RoadmapBar = { id: string; title: string; url: string; start: string; finish: string | null; status: RoadmapStatus };
export type RoadmapGroup = { key: string; kind: 'milestone' | 'epic' | 'repo'; dueOn?: string; bars: RoadmapBar[]; status: RoadmapStatus; start: string; finish: string | null };
export type Roadmap = Envelope & { from: string; to: string; horizonWeeks: number; groups: RoadmapGroup[] };

export type SyncStatus = Envelope & { status: 'running' | 'done' | 'failed' };
