import { describe, expect, it } from 'vitest';
import { GraphQLSource, normalize } from '../src/github/graphql.js';
import { GitHubAuthError, GitHubRateLimitError } from '../src/github/source.js';

type Handler = (body: { query: string; variables: Record<string, string> }, call: number) => { status?: number; headers?: Record<string, string>; json?: unknown };

function mk(handler: Handler, extra: { searchPerMinute?: number } = {}) {
  const calls: { query: string; variables: Record<string, string> }[] = [];
  const sleeps: number[] = [];
  const f: typeof fetch = async (_u, init) => {
    const body = JSON.parse(String(init?.body));
    calls.push(body);
    const r = handler(body, calls.length);
    return new Response(JSON.stringify(r.json ?? {}), { status: r.status ?? 200, headers: r.headers ?? {} });
  };
  const src = new GraphQLSource({ token: 'ghp_SENTINEL', orgs: ['acme'], fetch: f, sleep: async (ms) => void sleeps.push(ms), searchPerMinute: 10_000, ...extra });
  return { src, calls, sleeps };
}

const node = (n: number, over: Record<string, unknown> = {}) => ({
  __typename: 'PullRequest', number: n, title: `fix: thing ${n}`, url: `https://github.com/acme/r/pull/${n}`, repository: { nameWithOwner: 'acme/r' },
  author: { login: 'ada' }, mergedBy: { login: 'ada' }, assignees: { nodes: [{ login: 'ada' }] }, labels: { nodes: [] }, milestone: null,
  state: 'MERGED', isDraft: false, createdAt: '2026-11-23T10:00:00Z', updatedAt: '2026-11-24T10:00:00Z', mergedAt: '2026-11-24T10:00:00Z', closedAt: '2026-11-24T10:00:00Z',
  reviews: { nodes: [{ author: { login: 'bob' }, submittedAt: '2026-11-23T12:00:00Z' }] }, projectItems: { nodes: [] }, ...over,
});
const search = (nodes: unknown[], issueCount = nodes.length, hasNextPage = false) => ({ issueCount, pageInfo: { hasNextPage, endCursor: 'c' }, nodes });
const ok = (data: Record<string, unknown>) => ({ json: { data: { rateLimit: { cost: 1, remaining: 4000, resetAt: 'x' }, ...data } } });

const FROM = new Date('2026-09-07T00:00:00Z');
const TO = new Date('2026-12-07T00:00:00Z');

describe('GraphQLSource', () => {
  it('issues one aliased request per window and normalizes items', async () => {
    const { src, calls } = mk(() => ok({ authored: search([node(1)]), assigned: search([node(1)]), reviewed: search([node(2, { author: { login: 'zed' } })]) }));
    const r = await src.fetchActivity('ada', FROM, TO);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.query).toMatch(/authored: search[\s\S]*assigned: search[\s\S]*reviewed: search/);
    expect(calls[0]?.variables.q_authored).toBe('org:acme author:ada updated:2026-09-07..2026-12-06');
    expect(r.items.map((i) => i.id).sort()).toEqual(['acme/r#1', 'acme/r#2']);
    expect(r.items[0]).toMatchObject({ workType: 'bug', state: 'merged', firstReviewAt: '2026-11-23T12:00:00Z' });
    expect(r.truncated).toBe(false);
  });

  it('bisects only when issueCount exceeds 1000 and flags truncation at one week', async () => {
    const over = ok({ authored: search([], 1500), assigned: search([], 0), reviewed: search([], 0) });
    const small = ok({ authored: search([node(1)]), assigned: search([]), reviewed: search([]) });
    const a = mk((_b, n) => (n === 1 ? over : small));
    await a.src.fetchActivity('ada', FROM, TO);
    expect(a.calls.length).toBe(3);
    const b = mk(() => over);
    const r = await b.src.fetchActivity('ada', new Date('2026-11-30T00:00:00Z'), new Date('2026-12-07T00:00:00Z'));
    expect(b.calls).toHaveLength(1);
    expect(r.truncated).toBe(true);
  });

  it('keeps a 20 developer, 90 day sync within the request budget', async () => {
    const { src, calls } = mk(() => ok({ authored: search([node(1)]), assigned: search([]), reviewed: search([]), openAssigned: search([]), openAuthored: search([]) }));
    for (let i = 0; i < 20; i++) {
      await src.fetchActivity(`dev${i}`, FROM, TO);
      await src.fetchOpenBacklog(`dev${i}`);
    }
    expect(calls.length).toBeLessThanOrEqual(40);
  });

  it('follows cursors up to 10 pages', async () => {
    const { src, calls } = mk((b) => (b.query.includes('r: search') ? ok({ r: search([node(calls.length)], 5000, true) }) : ok({ authored: search([node(1)], 5000, true), assigned: search([]), reviewed: search([]) })));
    await src.fetchActivity('ada', new Date('2026-11-30T00:00:00Z'), new Date('2026-12-07T00:00:00Z'));
    expect(calls.length).toBe(10);
  });

  it('retries 502 with backoff and honors Retry-After, max 3 retries', async () => {
    const a = mk((_b, n) => (n < 3 ? { status: 502 } : ok({ authored: search([]), assigned: search([]), reviewed: search([]) })));
    await a.src.fetchActivity('ada', FROM, new Date('2026-09-14T00:00:00Z'));
    expect(a.calls).toHaveLength(3);
    expect(a.sleeps).toEqual([500, 1000]);
    const b = mk(() => ({ status: 403, headers: { 'retry-after': '7' } }));
    await expect(b.src.fetchActivity('ada', FROM, TO)).rejects.toThrow(/status 403/);
    expect(b.calls).toHaveLength(4);
    expect(b.sleeps).toEqual([7000, 7000, 7000]);
  });

  it('aborts on low rate limit, maps 401, and never echoes the token', async () => {
    const low = mk(() => ({ json: { data: { rateLimit: { cost: 1, remaining: 99, resetAt: 'later' }, authored: search([]), assigned: search([]), reviewed: search([]) } } }));
    await expect(low.src.fetchActivity('ada', FROM, TO)).rejects.toBeInstanceOf(GitHubRateLimitError);
    const unauth = mk(() => ({ status: 401 }));
    await expect(unauth.src.fetchActivity('ada', FROM, TO)).rejects.toBeInstanceOf(GitHubAuthError);
    const err = await unauth.src.fetchActivity('ada', FROM, TO).catch((e: Error) => e);
    expect((err as Error).message).not.toContain('SENTINEL');
  });

  it('throttles search calls with the token bucket', async () => {
    const { src, sleeps } = mk(() => ok({ openAssigned: search([]), openAuthored: search([]) }), { searchPerMinute: 4 });
    await src.fetchOpenBacklog('a');
    await src.fetchOpenBacklog('b');
    expect(sleeps.length).toBe(0);
    let t = 0;
    const slow = new GraphQLSource({ token: 'tok', orgs: ['acme'], fetch: async () => new Response(JSON.stringify(ok({ openAssigned: search([]), openAuthored: search([]) }).json)), sleep: async (ms) => void (t += ms), now: () => t, searchPerMinute: 2 });
    await slow.fetchOpenBacklog('a');
    await slow.fetchOpenBacklog('b');
    expect(t).toBeGreaterThanOrEqual(60_000);
  });

  it('honors an aborted signal', async () => {
    const { src } = mk(() => ok({ authored: search([]), assigned: search([]), reviewed: search([]) }));
    const ac = new AbortController();
    ac.abort();
    await expect(src.fetchActivity('ada', FROM, TO, ac.signal)).rejects.toThrow();
  });
});

describe('normalize', () => {
  it('drops non-github urls and malformed nodes', () => {
    expect(normalize(node(1, { url: 'https://evil.com/x' }))).toBeUndefined();
    expect(normalize({ __typename: 'Repository' })).toBeUndefined();
    expect(normalize(null)).toBeUndefined();
  });
  it('maps issues, project fields and reviewer events', () => {
    const issue = normalize({
      __typename: 'Issue', number: 9, title: 'Do it', url: 'https://github.com/acme/r/issues/9', repository: { nameWithOwner: 'acme/r' }, author: { login: 'zed' },
      assignees: { nodes: [{ login: 'ada' }] }, labels: { nodes: [{ name: 'epic:x' }] }, milestone: { title: 'M', dueOn: '2026-12-31T00:00:00Z' }, state: 'CLOSED',
      createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-02T00:00:00Z', closedAt: '2026-11-02T00:00:00Z',
      closedByPullRequestsReferences: { totalCount: 1 }, projectItems: { nodes: [{ target: { date: '2026-12-05' }, status: { name: 'In Progress' } }] },
    });
    expect(issue).toMatchObject({ kind: 'issue', state: 'closed', targetDate: '2026-12-05', projectStatus: 'in_progress', hasOpenLinkedPr: true, milestone: { title: 'M' } });
    expect(issue?.events.some((e) => e.type === 'closed' && e.actor === 'ada')).toBe(true);
    const p = normalize(node(3));
    expect(p?.events.filter((e) => e.type === 'reviewed')).toHaveLength(1);
  });
});

describe('retry resilience', () => {
  it('retries bare 500 and 429, caps Retry-After', async () => {
    const a = mk((_b, n) => (n === 1 ? { status: 500 } : n === 2 ? { status: 429 } : ok({ authored: search([]), assigned: search([]), reviewed: search([]) })));
    await a.src.fetchActivity('ada', FROM, new Date('2026-09-14T00:00:00Z'));
    expect(a.calls).toHaveLength(3);
    const b = mk(() => ({ status: 429, headers: { 'retry-after': '99999' } }));
    await expect(b.src.fetchActivity('ada', FROM, TO)).rejects.toThrow(/status 429/);
    expect(Math.max(...b.sleeps)).toBe(60_000);
  });
  it('default sleep rejects when aborted', async () => {
    const ac = new AbortController();
    const src = new GraphQLSource({ token: 't', orgs: ['acme'], fetch: async () => new Response('', { status: 429, headers: { 'retry-after': '30' } }) });
    const p = src.fetchActivity('ada', FROM, new Date('2026-09-14T00:00:00Z'), ac.signal);
    setTimeout(() => ac.abort(), 20);
    await expect(p).rejects.toThrow();
  });
});
