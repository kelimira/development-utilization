import { Chip, Pill, SectionCard, Timestamp } from '@elastio/pursuit-ui';
import type { DeveloperWeek, WeekView } from '@dev-util/shared';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { useApi, useSync } from '../api';
import { DeveloperDrawer, FinishPill, WorkTypePill } from '../components/DeveloperDrawer';
import { FlowFingerprint } from '../components/FlowFingerprint';
import { EmptyState, ErrorState, Loading } from '../components/States';
import { SyncBanner } from '../components/SyncBanner';
import { dayMs, pct } from '../units';

const shift = (iso: string, weeks: number): string => new Date(dayMs(iso) + weeks * 7 * 86_400_000).toISOString().slice(0, 10);

const mondayOf = (d: Date): string => new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * 86_400_000).toISOString().slice(0, 10);

export function WeekPage({ team, today, goTeams }: { team: string | null; today: string; goTeams: () => void }): ReactNode {
  const [weekOf, setWeekOf] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const q = useApi<WeekView>(team ? `/api/weeks?team=${encodeURIComponent(team)}${weekOf ? `&weekOf=${weekOf}` : ''}` : null);
  const currentWeek = mondayOf(new Date(dayMs(today)))
  const sync = useSync(team, q.reload, weekOf ? shift(weekOf, -1) : undefined, weekOf ?? undefined);
  if (!team) return <EmptyState title="No team selected" body="Create a team of developers to see what they did last week and plan for this week." action="Create a team" onAction={goTeams} />;
  if (q.status === 'loading') return <Loading label="Loading the week" />;
  if (q.status === 'error') return <ErrorState message="The week view could not be loaded." onRetry={q.reload} />;
  const w = q.data;
  const dev: DeveloperWeek | undefined = w.developers.find((d) => d.login === open);
  return (
    <div className="stack">
      <SyncBanner envelope={w} running={sync.running} failed={sync.failed} onSync={sync.start} />
      <SectionCard as="h2"
        title={<>Week of <Timestamp value={dayMs(w.weekStart)} mode="day" tz="UTC" /></>}
        subtitle="Weeks run Mon-Sun UTC. The fingerprint shows the previous week."
        actions={
          <span className="chip-row">
            <Chip active={false} onClick={() => setWeekOf(shift(w.weekStart, -1))}>Previous week</Chip>
            <Chip active={weekOf === null || weekOf === currentWeek} onClick={() => setWeekOf(null)}>This week</Chip>
            <Chip active={false} onClick={() => setWeekOf(shift(w.weekStart, 1))}>Next week</Chip>
          </span>
        }
      >
        {w.developers.length === 0 ? (
          <EmptyState title="This team has no developers" body="Add GitHub logins to the team to see their weeks." action="Edit team" onAction={goTeams} />
        ) : (
          <table className="data" data-testid="week-table">
            <caption className="sr-only">Developers, last week and this week</caption>
            <thead>
              <tr><th scope="col">Developer</th><th scope="col">Last week</th><th scope="col">Flow fingerprint</th><th scope="col">Utilization</th><th scope="col">This week</th></tr>
            </thead>
            <tbody>
              {w.developers.map((d) => (
                <tr key={d.login}>
                  <th scope="row">
                    <button type="button" className="link-button" onClick={() => setOpen(d.login)} aria-label={`Open details for ${d.login}`}>{d.login}</button>
                  </th>
                  <td>
                    {d.lastWeek.metrics.throughput} done, {d.lastWeek.metrics.reviewLoad} reviews, {d.lastWeek.inProgress.length} in progress
                  </td>
                  <td><FlowFingerprint days={d.fingerprint} weekend={d.weekendActivity} label={`${d.login} last week`} /></td>
                  <td>{pct(d.lastWeek.metrics.utilizationPct)}</td>
                  <td>
                    {d.thisWeek.length === 0 && <span className="muted">Nothing assigned</span>}
                    {d.thisWeek.slice(0, 3).map(({ item, expectedFinish }) => (
                      <div key={item.id} className="plan-row">
                        <span><WorkTypePill type={item.workType} /> {item.title}</span>
                        <FinishPill f={expectedFinish} />
                      </div>
                    ))}
                    {d.thisWeek.length > 3 && <Pill size="sm" tone="neutral">+{d.thisWeek.length - 3} more</Pill>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </SectionCard>
      {dev && <DeveloperDrawer dev={dev} onClose={() => setOpen(null)} />}
    </div>
  );
}
