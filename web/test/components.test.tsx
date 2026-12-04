import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Allocation, DeveloperWeek, Day, ExpectedFinish, Report, RoadmapGroup, Signal } from '@dev-util/shared';
import { AllocationBar, Sparkline, StackedColumns } from '../src/components/Charts';
import { DeveloperDrawer } from '../src/components/DeveloperDrawer';
import { DeveloperRow } from '../src/components/DeveloperRow';
import { KpiTile } from '../src/components/Kpi';
import { ReportView } from '../src/components/ReportView';
import { Finish, SignalList } from '../src/components/Work';
import { FlowFingerprint } from '../src/components/FlowFingerprint';
import { ErrorState, EmptyState, Loading } from '../src/components/States';
import { SyncBanner } from '../src/components/SyncBanner';
import { RoadmapTimeline } from '../src/components/RoadmapTimeline';
import { TeamsPage } from '../src/pages/TeamsPage';

afterEach(cleanup);

const week = (start: string): Day[] =>
  ['ship', 'review', 'build', 'idle', 'idle'].map((kind, i) => ({ day: `${start}-${i}`, kind: kind as Day['kind'], counts: { ship: kind === 'ship' ? 2 : 0, review: kind === 'review' ? 1 : 0, build: 0 } }));
const finish: ExpectedFinish = { date: '2026-12-07', p85: '2026-12-08', confidence: 'low', queuePosition: 1, pacePerWeek: 2, due: { date: '2026-12-10', source: 'milestone' }, status: 'on-track' };
const allocation: Allocation = { availableDays: 5, trackedDays: 4, byType: { feature: 2, bug: 1, chore: 0, review: 1 }, byInitiative: [{ key: 'ga', kind: 'milestone', days: 3 }, { key: 'o/r', kind: 'repo', days: 1 }] };
const signal: Signal = { id: 'late:ada:o/r#1', kind: 'late', severity: 'high', login: 'ada', title: 'Forecast to miss its target date', detail: '3rd in the queue.', item: { ref: 'o/r#1', title: 'Ship it', url: 'https://github.com/o/r/issues/1' } };
const dev: DeveloperWeek = {
  login: 'ada',
  availabilityPct: 80,
  narrative: 'Finished 3 items (2 features, 1 bug).',
  lastWeek: { completed: [], inProgress: [], reviews: [], metrics: { throughput: 3, cycleP50: 1.5, cycleP85: 3, reviewLoad: 2, timeToFirstReviewHours: 4, focusScore: 1, carryOver: 0, unplannedShare: 0, activeWeekdays: 4, utilizationPct: 80 } },
  thisWeek: [{ item: { id: 'o/r#1', kind: 'issue', repo: 'o/r', number: 1, title: 'Ship it', url: 'https://github.com/o/r/issues/1', author: 'a', assignees: ['ada'], labels: [], workType: 'bug', state: 'open', createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z', events: [] }, expectedFinish: finish }],
  load: { queued: 1, pacePerWeek: 2, weeksOfWork: 0.5, confidence: 'low' },
  shippedTrend: [1, 2, 3, 2, 1, 2, 3, 2, 3],
  allocation,
  fingerprint: week('2026-11-23'),
  fingerprintHistory: [week('2026-11-16'), week('2026-11-23')],
  weekendActivity: true,
  signals: [signal],
};

describe('FlowFingerprint', () => {
  it('exposes exact counts as a text alternative and a weekend marker', () => {
    render(<FlowFingerprint days={dev.fingerprint} weekend label="ada last week" />);
    const img = screen.getByRole('img');
    expect(img.getAttribute('aria-label')).toContain('Mon: shipped. 2 shipped, 0 reviewed, 0 authored.');
    expect(img.getAttribute('aria-label')).toContain('Weekend activity');
    expect(screen.getByText('+wknd')).toBeTruthy();
  });
  it('encodes kind with a letter as well as color', () => {
    const { container } = render(<FlowFingerprint days={dev.fingerprint} label="x" />);
    expect([...container.querySelectorAll('.fp-glyph')].map((e) => e.textContent)).toEqual(['S', 'R', 'B', '', '']);
  });
});

describe('DeveloperDrawer', () => {
  it('renders SDK shell, closes on Escape, and shows the plan with a feature/bug pill and finish source', async () => {
    const onClose = vi.fn();
    render(<DeveloperDrawer dev={dev} onClose={onClose} />);
    expect(screen.getByRole('dialog').getAttribute('aria-modal')).toBe('true');
    expect(screen.getByTestId('fingerprint-history')).toBeTruthy();
    expect(screen.getByText('Finished 3 items (2 features, 1 bug).')).toBeTruthy();
    await userEvent.click(screen.getByRole('tab', { name: /Queue/ }));
    expect(screen.getByText('bug')).toBeTruthy();
    expect(screen.getByTestId('plan-list').textContent).toContain('Dec 7 to Dec 8');
    expect(screen.getByText(/little history/)).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });
  it('traps focus inside the dialog', () => {
    render(<DeveloperDrawer dev={dev} onClose={() => undefined} />);
    const dialog = screen.getByRole('dialog');
    const focusables = dialog.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])');
    const last = focusables[focusables.length - 1];
    last?.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(dialog.contains(document.activeElement)).toBe(true);
  });
});

describe('states', () => {
  it('renders loading, error with retry and empty with a call to action', async () => {
    const retry = vi.fn();
    const act = vi.fn();
    render(<><Loading label="Loading things" /><ErrorState message="Boom" onRetry={retry} /><EmptyState title="Nothing" body="b" action="Do it" onAction={act} /></>);
    expect(screen.getByRole('status').textContent).toBe('Loading things');
    expect(screen.getByRole('alert').textContent).toBe('Boom');
    await userEvent.click(screen.getByText('Try again'));
    await userEvent.click(screen.getByText('Do it'));
    expect(retry).toHaveBeenCalled();
    expect(act).toHaveBeenCalled();
  });
});

describe('SyncBanner', () => {
  const env = { sync: { lastSyncedAt: '2026-11-01T00:00:00Z', stale: true }, warnings: [{ login: 'bob', reason: 'GitHub request failed' }], truncated: true };
  it('shows stale data, warnings and truncation, and triggers a sync', async () => {
    const onSync = vi.fn();
    render(<SyncBanner envelope={env} running={false} failed={false} onSync={onSync} />);
    expect(screen.getByText('Data is out of date')).toBeTruthy();
    expect(screen.getByText(/bob: GitHub request failed/)).toBeTruthy();
    expect(screen.getByText(/capped at 1000/)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Sync now' }));
    expect(onSync).toHaveBeenCalled();
  });
  it('shows a running indicator and renders nothing when fresh', () => {
    const { rerender, container } = render(<SyncBanner envelope={env} running failed={false} onSync={() => undefined} />);
    expect((screen.getByRole('button', { name: 'Syncing from GitHub' }) as HTMLButtonElement).disabled).toBe(true);
    rerender(<SyncBanner envelope={{ sync: { lastSyncedAt: 'x', stale: false }, warnings: [], truncated: false }} running={false} failed={false} onSync={() => undefined} />);
    expect(container.textContent).toBe('');
  });
});

describe('RoadmapTimeline', () => {
  it('labels every status with text, states the slip and opens external links safely', () => {
    const group = (status: RoadmapGroup['status'], over: Partial<RoadmapGroup> = {}): RoadmapGroup => ({
      key: status, kind: 'milestone', total: 2, done: 1, progressPct: 50, start: '2026-12-01', forecast: '2026-12-20', forecastP85: '2026-12-24', slipDays: null, status, owners: ['ada'],
      items: [{ id: status, ref: 'o/r#1', title: `t-${status}`, url: 'https://github.com/o/r/pull/1', owner: 'ada', workType: 'feature', start: '2026-12-01', finish: '2026-12-20', status }],
      ...over,
    });
    render(<RoadmapTimeline roadmap={{ sync: { lastSyncedAt: 'x', stale: false }, warnings: [], truncated: false, from: '2026-11-02', to: '2027-02-23', today: '2026-12-02', horizonWeeks: 12, headline: 'h', groups: [group('done'), group('on-track'), group('at-risk'), group('late', { dueOn: '2026-12-10', slipDays: 10 }), group('unscheduled', { forecast: null }), group('on-track', { key: 'o/z', kind: 'repo' })] }} />);
    for (const t of ['Done', 'On track', 'At risk', 'Off track', 'Unscheduled']) expect(screen.getAllByText(t).length).toBeGreaterThan(0);
    expect(screen.getByText(/10 days after the due date/)).toBeTruthy();
    expect(screen.getByText('Outside any initiative')).toBeTruthy();
    for (const a of document.querySelectorAll('a')) {
      expect(a.getAttribute('target')).toBe('_blank');
      expect(a.getAttribute('rel')).toBe('noopener noreferrer');
    }
  });
});

describe('briefing pieces', () => {
  it('lists signals most urgent first with a way to see the rest', async () => {
    const many = Array.from({ length: 7 }, (_, i) => ({ ...signal, id: `s${i}`, title: `Signal ${i}` }));
    render(<SignalList signals={many} empty="none" />);
    expect(screen.getAllByText('Act now')).toHaveLength(5);
    await userEvent.click(screen.getByRole('button', { name: 'Show all 7 items' }));
    expect(screen.getAllByText('Act now')).toHaveLength(7);
    cleanup();
    render(<SignalList signals={[]} empty="All clear" />);
    expect(screen.getByText('All clear')).toBeTruthy();
  });
  it('shows a developer row with narrative, load, flags and the queue, and opens the drawer', async () => {
    const onOpen = vi.fn();
    render(<DeveloperRow dev={dev} onOpen={onOpen} />);
    expect(screen.getByText('Finished 3 items (2 features, 1 bug).')).toBeTruthy();
    expect(screen.getByText('1 item queued, under a week of work')).toBeTruthy();
    expect(screen.getByText('80% availability')).toBeTruthy();
    expect(screen.getByText('On track')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: '1 flag' }));
    expect(onOpen).toHaveBeenCalledWith('flags');
  });
  it('gives charts a text alternative and a legend', () => {
    render(<><AllocationBar allocation={allocation} /><Sparkline values={[1, 2, 3]} baseline={1.5} label="Trend" /><StackedColumns data={[{ key: 'w', label: 'Nov 2', breakdown: { feature: 2, bug: 1, chore: 0 } }]} /></>);
    expect(screen.getByRole('img', { name: 'Developer time: Features 50%, Bugs 25%, Code review 25%' })).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Trend: 1, 2, 3' })).toBeTruthy();
    expect(screen.getByRole('listitem', { name: 'Week of Nov 2: 3 finished. 2 features, 1 bugs, 0 chores.' })).toBeTruthy();
    expect(screen.getAllByText('Code review').length).toBeGreaterThan(0);
  });
  it('words a KPI change against the 8-week average and treats small moves as level', () => {
    render(<><KpiTile label="A" trend={{ current: 14, baseline: 10, series: [10, 10, 14] }} format={String} better="up" hint="h" /><KpiTile label="B" trend={{ current: 10.2, baseline: 10, series: [10, 10, 10.2] }} format={String} better="up" hint="h" /></>);
    expect(screen.getByText(/4 above the 8-week average/).getAttribute('data-mood')).toBe('good');
    expect(screen.getByText('In line with the 8-week average')).toBeTruthy();
  });
});

describe('ReportView', () => {
  const totals = { utilizationPct: 80, throughput: 10, cycleP50: 2, cycleP85: 4, unplannedShare: 0.2, reviewHours: 5 };
  const report: Report = {
    sync: { lastSyncedAt: 'x', stale: false }, warnings: [], truncated: false, team: 'Core', from: '2026-11-02', to: '2026-11-29',
    summary: { ...totals, breakdown: { feature: 6, bug: 3, chore: 1 }, headline: 'Core shipped 10 items.' },
    previous: { ...totals, throughput: 8, from: '2026-10-05', to: '2026-11-01' },
    highlights: ['Shipped 10 items, 25% more than the previous period (8).'],
    allocation,
    initiatives: [{ key: 'ga', kind: 'milestone', shipped: 4, breakdown: { feature: 3, bug: 1, chore: 0 }, days: 3 }],
    outlook: [{ key: 'ga', kind: 'milestone', dueOn: '2026-12-10', forecast: '2026-12-20', status: 'late', done: 4, total: 6, slipDays: 10 }],
    risks: [signal],
    weeks: [{ weekStart: '2026-11-02', utilizationPct: 80, throughput: 10, cycleP50: 2, unplannedShare: 0.2, breakdown: { feature: 6, bug: 3, chore: 1 } }],
  };
  it('renders the narrative, comparison, allocation, outlook and risks, and hides individuals by default', () => {
    render(<ReportView report={report} />);
    expect(screen.getByText('Core shipped 10 items.')).toBeTruthy();
    expect(screen.getByTestId('highlights').textContent).toContain('25% more');
    expect(screen.getByText(/up from 8/)).toBeTruthy();
    expect(screen.getByTestId('outlook').textContent).toContain('Off track');
    expect(screen.getByTestId('initiative-table').textContent).toContain('Ga');
    expect(screen.getByText('Forecast to miss its target date')).toBeTruthy();
    expect(screen.queryByTestId('individuals')).toBeNull();
  });
  it('says so when there is no previous period to compare with', () => {
    render(<ReportView report={{ ...report, previous: null }} />);
    expect(screen.getByText(/No comparison/)).toBeTruthy();
  });
});

describe('TeamsPage', () => {
  it('shows an empty state editor and validates logins before saving', async () => {
    const onChanged = vi.fn();
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    render(<TeamsPage teams={[]} onChanged={onChanged} />);
    await userEvent.type(screen.getByLabelText('Team name'), 'Core');
    await userEvent.type(screen.getByLabelText('GitHub login'), 'bad login!');
    await userEvent.click(screen.getByRole('button', { name: 'Save team' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/not a valid GitHub login/);
    expect(fetchMock).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
  it('saves a valid team with the CSRF header', async () => {
    const onChanged = vi.fn();
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ id: 't1' }), { status: 201 }));
    vi.stubGlobal('fetch', fetchMock);
    render(<TeamsPage teams={[]} onChanged={onChanged} />);
    await userEvent.type(screen.getByLabelText('Team name'), 'Core');
    await userEvent.type(screen.getByLabelText('GitHub login'), 'ada');
    await userEvent.click(screen.getByRole('button', { name: 'Save team' }));
    await waitFor(() => expect(onChanged).toHaveBeenCalledWith('t1'));
    const call = fetchMock.mock.calls[0] as unknown as [string, { headers: Record<string, string> }];
    expect(call[1].headers['X-Requested-With']).toBe('fetch');
    vi.unstubAllGlobals();
  });
});

describe('UTC dates and sync payload', () => {
  it('renders UTC calendar dates for a forecast and names the due date', () => {
    render(<Finish f={finish} />);
    expect(screen.getByTestId('finish').textContent).toContain('Dec 7 to Dec 8');
    expect(document.body.textContent).toContain('due Dec 10');
    expect(document.body.textContent).not.toContain('12-08');
  });
  it('sends team, from and to when syncing a range', async () => {
    const { useSync } = await import('../src/api');
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ runId: 'r1' }), { status: 202, headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
    function Probe(): JSX.Element {
      const s = useSync('t1', () => undefined, '2026-09-07', '2026-11-29');
      return <button onClick={s.start}>go</button>;
    }
    render(<Probe />);
    await userEvent.click(screen.getByText('go'));
    const init = (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(JSON.parse(init.body as string)).toEqual({ team: 't1', from: '2026-09-07', to: '2026-11-29' });
    vi.unstubAllGlobals();
  });
});
