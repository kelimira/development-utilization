import { Chip } from '@elastio/pursuit-ui';
import type { WeekView } from '@dev-util/shared';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { useApi, useSync } from '../api';
import { AllocationBar, InitiativeBars } from '../components/Charts';
import { DeveloperDrawer } from '../components/DeveloperDrawer';
import { DeveloperRow } from '../components/DeveloperRow';
import { KpiTile } from '../components/Kpi';
import { EmptyState, ErrorState, Loading } from '../components/States';
import { SyncBanner } from '../components/SyncBanner';
import { SignalList } from '../components/Work';
import { addDaysIso, days, hours, mondayOf, num, pct, plural, share, shortDate } from '../format';

export function WeekPage({ team, today, goTeams }: { team: string | null; today: string; goTeams: () => void }): ReactNode {
  const [weekOf, setWeekOf] = useState<string | null>(null);
  const [open, setOpen] = useState<{ login: string; tab?: string } | null>(null);
  const q = useApi<WeekView>(team ? `/api/weeks?team=${encodeURIComponent(team)}${weekOf ? `&weekOf=${weekOf}` : ''}` : null);
  const currentWeek = mondayOf(today);
  const sync = useSync(team, q.reload, weekOf ? addDaysIso(weekOf, -7) : undefined, weekOf ?? undefined);
  if (!team) return <EmptyState title="No team selected" body="Create a team of developers to see what they did last week and what is planned for this week." action="Create a team" onAction={goTeams} />;
  if (q.status === 'loading') return <Loading label="Loading the week" />;
  if (q.status === 'error') return <ErrorState message="The week view could not be loaded." onRetry={q.reload} />;
  const w = q.data;
  const dev = w.developers.find((d) => d.login === open?.login);
  const a = w.allocation;
  const isCurrent = w.weekStart === currentWeek;
  return (
    <div className="stack-lg">
      <SyncBanner envelope={w} running={sync.running} failed={sync.failed} onSync={sync.start} />
      <header className="page-head">
        <div>
          <p className="page-kicker" data-testid="week-label">{w.team}, week of {shortDate(w.weekStart)}. Last week ran {shortDate(addDaysIso(w.weekStart, -7))} to {shortDate(addDaysIso(w.weekStart, -1))}.</p>
          <h2 className="headline" data-testid="week-headline">{w.headline}</h2>
        </div>
        <span className="chip-row" role="group" aria-label="Week">
          <Chip active={false} onClick={() => setWeekOf(addDaysIso(w.weekStart, -7))}>Previous week</Chip>
          <Chip active={isCurrent} onClick={() => setWeekOf(null)}>This week</Chip>
          <Chip active={false} disabled={isCurrent} onClick={() => setWeekOf(addDaysIso(w.weekStart, 7))}>Next week</Chip>
        </span>
      </header>
      {w.developers.length === 0 ? (
        <EmptyState title="This team has no developers" body="Add GitHub logins to the team to see their weeks." action="Edit team" onAction={goTeams} />
      ) : (
        <>
          <section className="kpis" aria-label="Team measures for last week" data-testid="week-kpis">
            <KpiTile label="Items finished" trend={w.kpis.shipped} format={num} better="up" hint={`${plural(w.breakdown.feature, 'feature')}, ${plural(w.breakdown.bug, 'bug')}, ${plural(w.breakdown.chore, 'chore')}`} />
            <KpiTile label="Active days" trend={w.kpis.utilization} format={pct} better="none" hint={`${num(a.trackedDays)} of ${num(a.availableDays)} developer-days show GitHub activity`} />
            <KpiTile label="Open to merged" trend={w.kpis.cycleP50} format={days} better="down" hint="Median days for a pull request" />
            <KpiTile label="Wait for first review" trend={w.kpis.reviewHours} format={hours} better="down" hint="Median hours before someone responds" />
            <KpiTile label="Unplanned work" trend={w.kpis.unplannedShare} format={share} better="down" scale={100} hint="Bugs opened and fixed inside the week" />
          </section>
          <div className="split">
            <section className="panel" aria-labelledby="attention-h">
              <h2 id="attention-h" className="panel-title">{isCurrent ? 'Needs your attention' : 'Flagged for that week'} <span className="count">{w.signals.length}</span></h2>
              <SignalList signals={w.signals} empty="Nothing is waiting, stale or slipping. Reviews are spread across the team." />
            </section>
            <section className="panel" aria-labelledby="time-h">
              <h2 id="time-h" className="panel-title">Where last week went</h2>
              <AllocationBar allocation={a} />
              <InitiativeBars allocation={a} limit={5} />
              <p className="small muted">Estimated from GitHub: each working day is split across the pull requests a developer had open and the reviews they gave.</p>
            </section>
          </div>
          <section aria-labelledby="devs-h" data-testid="week-table">
            <h2 id="devs-h" className="panel-title">Developers</h2>
            <div className="devs">
              {w.developers.map((d) => <DeveloperRow key={d.login} dev={d} onOpen={(tab) => setOpen({ login: d.login, ...(tab ? { tab } : {}) })} />)}
            </div>
          </section>
        </>
      )}
      {dev && <DeveloperDrawer key={`${dev.login}:${open?.tab ?? ''}`} dev={dev} initialTab={open?.tab} onClose={() => setOpen(null)} />}
    </div>
  );
}
