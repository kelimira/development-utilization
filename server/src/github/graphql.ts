import { z } from 'zod';
import { deriveWorkType, workItemSchema } from '@dev-util/shared';
import type { ItemEvent, WorkItem } from '@dev-util/shared';
import { WEEK_MS, isoDate } from '../domain/weeks.js';
import { GitHubAuthError, GitHubRateLimitError } from './source.js';
import type { GitHubSource } from './source.js';

const ENDPOINT = 'https://api.github.com/graphql';
const MAX_PAGES = 10;
const MAX_RETRIES = 3;
const MAX_RETRY_AFTER_S = 60;
const MIN_REMAINING = 100;
const SEARCH_PER_MINUTE = 25;

type Fetch = typeof fetch;
export type GraphQLOpts = {
  token: string;
  orgs: string[];
  targetField?: string;
  fetch?: Fetch;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  now?: () => number;
  searchPerMinute?: number;
};

const login = z.object({ login: z.string() }).nullish();
const rawNode = z.object({
  __typename: z.enum(['PullRequest', 'Issue']),
  number: z.number(),
  title: z.string(),
  url: z.string(),
  repository: z.object({ nameWithOwner: z.string() }),
  author: login,
  mergedBy: login,
  assignees: z.object({ nodes: z.array(z.object({ login: z.string() })) }).optional(),
  labels: z.object({ nodes: z.array(z.object({ name: z.string() })) }).optional(),
  milestone: z.object({ title: z.string(), dueOn: z.string().nullish() }).nullish(),
  state: z.string(),
  isDraft: z.boolean().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
  mergedAt: z.string().nullish(),
  closedAt: z.string().nullish(),
  reviews: z.object({ nodes: z.array(z.object({ author: login, submittedAt: z.string().nullish() })) }).optional(),
  closedByPullRequestsReferences: z.object({ totalCount: z.number() }).optional(),
  projectItems: z
    .object({ nodes: z.array(z.object({ target: z.object({ date: z.string().optional() }).nullish(), status: z.object({ name: z.string().optional() }).nullish() })) })
    .optional(),
});
type RawNode = z.infer<typeof rawNode>;
type SearchResult = { issueCount: number; pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: unknown[] };
type Response = { data?: Record<string, unknown>; errors?: { message: string }[] };

const FRAGMENT = `fragment F on SearchResultItemConnection {
  issueCount pageInfo { hasNextPage endCursor }
  nodes {
    __typename
    ... on PullRequest {
      number title url repository { nameWithOwner } author { login } mergedBy { login }
      assignees(first: 10) { nodes { login } } labels(first: 20) { nodes { name } }
      milestone { title dueOn } state isDraft createdAt updatedAt mergedAt closedAt
      reviews(first: 30) { nodes { author { login } submittedAt } }
      projectItems(first: 3) { nodes { target: fieldValueByName(name: $field) { ... on ProjectV2ItemFieldDateValue { date } } status: fieldValueByName(name: "Status") { ... on ProjectV2ItemFieldSingleSelectValue { name } } } }
    }
    ... on Issue {
      number title url repository { nameWithOwner } author { login }
      assignees(first: 10) { nodes { login } } labels(first: 20) { nodes { name } }
      milestone { title dueOn } state createdAt updatedAt closedAt
      closedByPullRequestsReferences(first: 5, includeClosedPrs: false) { totalCount }
      projectItems(first: 3) { nodes { target: fieldValueByName(name: $field) { ... on ProjectV2ItemFieldDateValue { date } } status: fieldValueByName(name: "Status") { ... on ProjectV2ItemFieldSingleSelectValue { name } } } }
    }
  }
}`;

const RATE = 'rateLimit { cost remaining resetAt }';

export class GraphQLSource implements GitHubSource {
  requests = 0;
  private readonly f: Fetch;
  private readonly sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
  private readonly now: () => number;
  private readonly searchTimes: number[] = [];
  private readonly orgQ: string;

  constructor(private readonly o: GraphQLOpts) {
    this.f = o.fetch ?? fetch;
    this.sleep =
      o.sleep ??
      ((ms, signal) =>
        new Promise((resolve, reject) => {
          const t = setTimeout(() => (signal?.removeEventListener('abort', onAbort), resolve()), ms);
          const onAbort = (): void => (clearTimeout(t), reject(signal?.reason));
          if (signal?.aborted) return onAbort();
          signal?.addEventListener('abort', onAbort, { once: true });
        }));
    this.now = o.now ?? Date.now;
    this.orgQ = o.orgs.map((x) => `org:${x}`).join(' ');
  }

  async fetchActivity(login: string, from: Date, to: Date, signal?: AbortSignal): Promise<{ items: WorkItem[]; truncated: boolean }> {
    const items = new Map<string, WorkItem>();
    const truncated = await this.window(login, from, to, items, signal);
    return { items: [...items.values()], truncated };
  }

  async fetchOpenBacklog(login: string, signal?: AbortSignal): Promise<WorkItem[]> {
    const q = {
      openAssigned: `${this.orgQ} assignee:${login} is:issue is:open`,
      openAuthored: `${this.orgQ} author:${login} is:pr is:open`,
    };
    const items = new Map<string, WorkItem>();
    await this.runAliases(q, items, signal);
    return [...items.values()];
  }

  private async window(login: string, from: Date, to: Date, out: Map<string, WorkItem>, signal?: AbortSignal): Promise<boolean> {
    const range = `updated:${isoDate(from)}..${isoDate(new Date(to.getTime() - 1))}`;
    const q = {
      authored: `${this.orgQ} author:${login} ${range}`,
      assigned: `${this.orgQ} assignee:${login} ${range}`,
      reviewed: `${this.orgQ} reviewed-by:${login} is:pr ${range}`,
    };
    const weeks = Math.ceil((to.getTime() - from.getTime()) / WEEK_MS);
    const page1 = await this.search(q, signal);
    const over = Object.values(page1).some((r) => r.issueCount > 1000);
    if (over && weeks > 1) {
      const mid = new Date(from.getTime() + Math.floor(weeks / 2) * WEEK_MS);
      const a = await this.window(login, from, mid, out, signal);
      const b = await this.window(login, mid, to, out, signal);
      return a || b;
    }
    await this.collect(q, page1, out, signal);
    return over;
  }

  private async runAliases(q: Record<string, string>, out: Map<string, WorkItem>, signal?: AbortSignal): Promise<void> {
    await this.collect(q, await this.search(q, signal), out, signal);
  }

  private async search(q: Record<string, string>, signal?: AbortSignal): Promise<Record<string, SearchResult>> {
    const names = Object.keys(q);
    const vars = names.map((n) => `$q_${n}: String!`).join(', ');
    const body = names.map((n) => `${n}: search(query: $q_${n}, type: ISSUE, first: 100) { ...F }`).join('\n');
    const variables: Record<string, string> = { field: this.o.targetField ?? 'Target date' };
    for (const n of names) variables[`q_${n}`] = q[n] as string;
    const data = await this.post(`query($field: String!, ${vars}) { ${body} ${RATE} } ${FRAGMENT}`, variables, signal, names.length);
    return Object.fromEntries(names.map((n) => [n, data[n] as SearchResult]));
  }

  private async collect(q: Record<string, string>, first: Record<string, SearchResult>, out: Map<string, WorkItem>, signal?: AbortSignal): Promise<void> {
    for (const [name, res] of Object.entries(first)) {
      let page = res;
      for (let n = 1; ; n++) {
        for (const node of page.nodes) {
          const w = normalize(node);
          if (w && !out.has(w.id)) out.set(w.id, w);
        }
        if (!page.pageInfo.hasNextPage || n >= MAX_PAGES) break;
        const data = await this.post(
          `query($field: String!, $q: String!, $after: String) { r: search(query: $q, type: ISSUE, first: 100, after: $after) { ...F } ${RATE} } ${FRAGMENT}`,
          { field: this.o.targetField ?? 'Target date', q: q[name] as string, after: page.pageInfo.endCursor ?? '' },
          signal,
          1,
        );
        page = data.r as SearchResult;
      }
    }
  }

  private async throttle(calls: number, signal?: AbortSignal): Promise<void> {
    const cap = this.o.searchPerMinute ?? SEARCH_PER_MINUTE;
    for (;;) {
      const t = this.now();
      while (this.searchTimes.length > 0 && t - (this.searchTimes[0] as number) >= 60_000) this.searchTimes.shift();
      if (this.searchTimes.length + calls <= cap) break;
      await this.sleep(60_000 - (t - (this.searchTimes[0] as number)), signal);
    }
    for (let i = 0; i < calls; i++) this.searchTimes.push(this.now());
  }

  private async post(query: string, variables: Record<string, string>, signal: AbortSignal | undefined, searchCalls: number): Promise<Record<string, unknown>> {
    await this.throttle(searchCalls, signal);
    for (let attempt = 0; ; attempt++) {
      signal?.throwIfAborted();
      this.requests++;
      const res = await this.f(ENDPOINT, {
        method: 'POST',
        headers: { authorization: `bearer ${this.o.token}`, 'content-type': 'application/json', 'user-agent': 'dev-utilization' },
        body: JSON.stringify({ query, variables }),
        ...(signal ? { signal } : {}),
      });
      if (res.status === 401) throw new GitHubAuthError();
      const retryAfter = Number(res.headers.get('retry-after'));
      const retryable = res.status >= 500 || res.status === 429 || (res.status === 403 && res.headers.has('retry-after'));
      if (retryable) {
        if (attempt >= MAX_RETRIES) throw new Error(`GitHub request failed with status ${res.status}`);
        await this.sleep(retryAfter > 0 ? Math.min(retryAfter, MAX_RETRY_AFTER_S) * 1000 : 500 * 2 ** attempt, signal);
        continue;
      }
      if (!res.ok) throw new Error(`GitHub request failed with status ${res.status}`);
      const json = (await res.json()) as Response;
      if (!json.data) throw new Error(json.errors?.[0]?.message ? 'GitHub query failed' : 'GitHub returned no data');
      const rl = json.data.rateLimit as { remaining: number; resetAt: string } | undefined;
      if (rl && rl.remaining < MIN_REMAINING) throw new GitHubRateLimitError(`GitHub rate limit nearly exhausted (${rl.remaining} left, resets ${rl.resetAt})`);
      return json.data;
    }
  }
}

export function normalize(input: unknown): WorkItem | undefined {
  const r = rawNode.safeParse(input);
  if (!r.success) return undefined;
  const n: RawNode = r.data;
  const isPr = n.__typename === 'PullRequest';
  const author = (n.author?.login ?? 'ghost').toLowerCase();
  const assignees = (n.assignees?.nodes ?? []).map((a) => a.login.toLowerCase());
  const labels = (n.labels?.nodes ?? []).map((l) => l.name);
  const events: ItemEvent[] = [{ at: n.createdAt, actor: author, type: 'authored' }];
  let firstReviewAt: string | undefined;
  for (const rv of n.reviews?.nodes ?? []) {
    if (!rv.author?.login || !rv.submittedAt || rv.author.login.toLowerCase() === author) continue;
    events.push({ at: rv.submittedAt, actor: rv.author.login.toLowerCase(), type: 'reviewed' });
    if (!firstReviewAt || rv.submittedAt < firstReviewAt) firstReviewAt = rv.submittedAt;
  }
  if (isPr && n.mergedAt) events.push({ at: n.mergedAt, actor: n.mergedBy?.login.toLowerCase() ?? author, type: 'merged' });
  if (!isPr && n.closedAt) for (const a of assignees.length > 0 ? assignees : [author]) events.push({ at: n.closedAt, actor: a, type: 'closed' });
  const proj = n.projectItems?.nodes ?? [];
  const target = proj.map((p) => p.target?.date).find(Boolean);
  const status = proj.map((p) => p.status?.name).find(Boolean);
  const candidate = {
    id: `${n.repository.nameWithOwner}#${n.number}`,
    kind: isPr ? 'pr' : 'issue',
    repo: n.repository.nameWithOwner,
    number: n.number,
    title: n.title,
    url: n.url,
    author,
    assignees,
    labels,
    workType: deriveWorkType(labels, n.title),
    ...(n.milestone ? { milestone: { title: n.milestone.title, ...(n.milestone.dueOn ? { dueOn: n.milestone.dueOn } : {}) } } : {}),
    state: n.mergedAt ? 'merged' : n.state === 'OPEN' ? 'open' : 'closed',
    ...(isPr ? { draft: Boolean(n.isDraft) } : {}),
    createdAt: n.createdAt,
    updatedAt: n.updatedAt,
    ...(n.mergedAt ? { mergedAt: n.mergedAt } : {}),
    ...(n.closedAt ? { closedAt: n.closedAt } : {}),
    ...(firstReviewAt ? { firstReviewAt } : {}),
    ...(target ? { targetDate: target } : {}),
    ...(status ? { projectStatus: normalizeStatus(status) } : {}),
    ...(!isPr && (n.closedByPullRequestsReferences?.totalCount ?? 0) > 0 ? { hasOpenLinkedPr: true } : {}),
    events,
  };
  const parsed = workItemSchema.safeParse(candidate);
  return parsed.success ? parsed.data : undefined;
}

const normalizeStatus = (s: string): string => {
  const k = s.toLowerCase().replace(/\s+/g, '_');
  return k === 'in_progress' || k === 'todo' || k === 'done' ? k : s;
};
