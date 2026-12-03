import { Chip, DateRangeField, FilterBar, SectionCard } from '@elastio/pursuit-ui';
import type { DateRange } from '@elastio/pursuit-ui';
import type { Report } from '@dev-util/shared';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { useApi, useSync } from '../api';
import { ReportTable } from '../components/ReportTable';
import { EmptyState, ErrorState, Loading } from '../components/States';
import { SyncBanner } from '../components/SyncBanner';

export function ReportsPage({ team, today, goTeams }: { team: string | null; today: string; goTeams: () => void }): ReactNode {
  const end = new Date(Date.parse(`${today}T00:00:00Z`) - ((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7 + 1) * 86_400_000).toISOString().slice(0, 10);
  const start = new Date(Date.parse(`${end}T00:00:00Z`) - (12 * 7 - 1) * 86_400_000).toISOString().slice(0, 10);
  const [range, setRange] = useState<DateRange>({ start, end });
  const [detail, setDetail] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const base = team ? `team=${encodeURIComponent(team)}&from=${range.start}&to=${range.end}` : null;
  const q = useApi<Report>(base ? `/api/reports?${base}&summary=${detail ? 0 : 1}` : null);
  const sync = useSync(team, q.reload, range.start, range.end);
  if (!team) return <EmptyState title="No team selected" body="Choose a team to build a utilization report." action="Create a team" onAction={goTeams} />;
  return (
    <div className="stack">
      <FilterBar
        collapsed={collapsed}
        onCollapsedChange={setCollapsed}
        activeChips={[{ key: 'range', prefix: 'Range', label: `${range.start} to ${range.end}`, onRemove: () => setRange({ start, end }) }]}
      >
        <DateRangeField value={range} onChange={setRange} max={today} />
        <Chip active={detail} onClick={() => setDetail((d) => !d)}>Manager detail</Chip>
      </FilterBar>
      {q.status === 'loading' && <Loading label="Building the report" />}
      {q.status === 'error' && <ErrorState message="The report could not be built. Check the date range and try again." onRetry={q.reload} />}
      {q.status === 'ready' && (
        <>
          <SyncBanner envelope={q.data} running={sync.running} failed={sync.failed} onSync={sync.start} />
          {q.data.weeks.every((w) => w.throughput === 0) && !q.data.sync.stale ? (
            <EmptyState title="No activity in this range" body="Pick a wider date range or sync the team again." action="Sync now" onAction={sync.start} />
          ) : (
            <ReportTable report={q.data} />
          )}
          <SectionCard as="h2" density="compact" aria-label="Export" title="Export">
            <span className="chip-row">
              <a className="export-link btn" href={`/api/reports?${base}&summary=${detail ? 0 : 1}&format=csv`} download>Download CSV</a>
              <a className="export-link btn" href={`/api/reports?${base}&summary=${detail ? 0 : 1}&format=md`} download>Download Markdown</a>
              <button type="button" className="btn" onClick={() => window.print()}>Print report</button>
            </span>
          </SectionCard>
        </>
      )}
    </div>
  );
}
