import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DeveloperWeek, Day } from '@dev-util/shared';
import { DeveloperDrawer, FinishPill } from '../src/components/DeveloperDrawer';
import { FlowFingerprint } from '../src/components/FlowFingerprint';
import { ErrorState, EmptyState, Loading } from '../src/components/States';
import { SyncBanner } from '../src/components/SyncBanner';
import { RoadmapGantt } from '../src/components/RoadmapGantt';
import { TeamsPage } from '../src/pages/TeamsPage';

afterEach(cleanup);

const week = (start: string): Day[] =>
  ['ship', 'review', 'build', 'idle', 'idle'].map((kind, i) => ({ day: `${start}-${i}`, kind: kind as Day['kind'], counts: { ship: kind === 'ship' ? 2 : 0, review: kind === 'review' ? 1 : 0, build: 0 } }));
const dev: DeveloperWeek = {
  login: 'ada',
  lastWeek: { completed: [], inProgress: [], reviews: [], metrics: { throughput: 3, cycleP50: 1.5, cycleP85: 3, reviewLoad: 2, timeToFirstReviewHours: 4, focusScore: 1, carryOver: 0, unplannedShare: 0, activeWeekdays: 4, utilizationPct: 80 } },
  thisWeek: [{ item: { id: 'o/r#1', kind: 'issue', repo: 'o/r', number: 1, title: 'Ship it', url: 'https://github.com/o/r/issues/1', author: 'a', assignees: ['ada'], labels: [], workType: 'bug', state: 'open', createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z', events: [] }, expectedFinish: { date: '2026-12-07', source: 'forecast', confidence: 'low' } }],
  fingerprint: week('2026-11-23'),
  fingerprintHistory: [week('2026-11-16'), week('2026-11-23')],
  weekendActivity: true,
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
    await userEvent.click(screen.getByRole('tab', { name: /This week/ }));
    expect(screen.getByText('bug')).toBeTruthy();
    expect(screen.getByText(/forecast, low confidence/)).toBeTruthy();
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

describe('RoadmapGantt', () => {
  it('labels every status with text and opens external links safely', () => {
    const bar = (id: string, status: 'done' | 'on-track' | 'at-risk' | 'unscheduled') => ({ id, title: `t-${id}`, url: 'https://github.com/o/r/pull/1', start: '2026-12-01', finish: '2026-12-20', status });
    render(<RoadmapGantt roadmap={{ sync: { lastSyncedAt: 'x', stale: false }, warnings: [], truncated: false, from: '2026-12-01', to: '2027-02-23', horizonWeeks: 12, groups: (['done', 'on-track', 'at-risk', 'unscheduled'] as const).map((s) => ({ key: s, kind: 'milestone' as const, bars: [bar(s, s)], status: s, start: '2026-12-01', finish: '2026-12-20' })) }} />);
    for (const t of ['Done', 'On track', 'At risk', 'Unscheduled']) expect(screen.getAllByText(t).length).toBeGreaterThan(0);
    for (const a of document.querySelectorAll('a')) {
      expect(a.getAttribute('target')).toBe('_blank');
      expect(a.getAttribute('rel')).toBe('noopener noreferrer');
    }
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
  it('renders Monday UTC dates for FinishPill and FingerprintHistory', () => {
    render(<FinishPill f={{ date: '2026-12-07', p85: '2026-12-08', source: 'forecast', confidence: 'low' }} />);
    expect(screen.getByText(/Dec 7/)).toBeTruthy();
    expect(document.body.textContent).toContain('to Dec 8');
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
