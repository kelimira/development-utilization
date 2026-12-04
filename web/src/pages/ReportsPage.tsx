import { Chip, DateRangeField } from '@elastio/pursuit-ui';
import type { DateRange } from '@elastio/pursuit-ui';
import type { Report } from '@dev-util/shared';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { useApi, useSync } from '../api';
import { ReportView } from '../components/ReportView';
import { EmptyState, ErrorState, Loading } from '../components/States';
import { SyncBanner } from '../components/SyncBanner';
import { addDaysIso, dayMs, mondayOf } from '../format';

const PRESETS = [4, 8, 12];

/** The dark theme prints light text on white paper, so printing switches to the light tokens and back. */
function usePrintTheme(): void {
  useEffect(() => {
    const root = document.documentElement;
    const before = (): void => root.classList.remove('dark');
    const after = (): void => root.classList.add('dark');
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => {
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
    };
  }, []);
}

export function ReportsPage({ team, today, goTeams }: { team: string | null; today: string; goTeams: () => void }): ReactNode {
  const end = addDaysIso(mondayOf(today), -1);
  const preset = (weeks: number): DateRange => ({ start: addDaysIso(end, -(weeks * 7 - 1)), end });
  const [range, setRange] = useState<DateRange>(preset(4));
  const [detail, setDetail] = useState(false);
  usePrintTheme();
  const base = team ? `team=${encodeURIComponent(team)}&from=${range.start}&to=${range.end}` : null;
  const q = useApi<Report>(base ? `/api/reports?${base}&summary=${detail ? 0 : 1}` : null);
  // Sync the period before the range too, so the report can compare against it.
  const span = dayMs(range.end) - dayMs(range.start) + 86_400_000;
  const sync = useSync(team, q.reload, addDaysIso(range.start, -Math.round(span / 86_400_000)), range.end);
  if (!team) return <EmptyState title="No team selected" body="Choose a team to build a utilization report." action="Create a team" onAction={goTeams} />;
  const href = (format: string): string => `/api/reports?${base}&summary=${detail ? 0 : 1}&format=${format}`;
  return (
    <div className="stack-lg">
      <div className="toolbar" data-testid="report-toolbar">
        <span className="chip-row" role="group" aria-label="Period">
          {PRESETS.map((w) => {
            const r = preset(w);
            return <Chip key={w} active={r.start === range.start && r.end === range.end} onClick={() => setRange(r)}>Last {w} weeks</Chip>;
          })}
          <DateRangeField value={range} onChange={setRange} max={today} />
        </span>
        <span className="chip-row">
          <Chip active={detail} onClick={() => setDetail((d) => !d)}>Manager detail</Chip>
          <a className="export-link btn" href={href('csv')} download>Download CSV</a>
          <a className="export-link btn" href={href('md')} download>Download Markdown</a>
          <button type="button" className="btn" onClick={() => window.print()}>Print report</button>
        </span>
      </div>
      {q.status === 'loading' && <Loading label="Building the report" />}
      {q.status === 'error' && <ErrorState message="The report could not be built. Check the date range and try again." onRetry={q.reload} />}
      {q.status === 'ready' && (
        <>
          <SyncBanner envelope={q.data} running={sync.running} failed={sync.failed} onSync={sync.start} />
          {q.data.weeks.every((w) => w.throughput === 0) && !q.data.sync.stale ? (
            <EmptyState title="No activity in this range" body="Pick a wider date range or sync the team again." action="Sync now" onAction={sync.start} />
          ) : (
            <ReportView report={q.data} />
          )}
        </>
      )}
    </div>
  );
}
