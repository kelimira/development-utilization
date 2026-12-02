import { Chip, FilterBar } from '@elastio/pursuit-ui';
import type { Roadmap } from '@dev-util/shared';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { useApi, useSync } from '../api';
import { RoadmapGantt } from '../components/RoadmapGantt';
import { EmptyState, ErrorState, Loading } from '../components/States';
import { SyncBanner } from '../components/SyncBanner';

const HORIZONS = [4, 8, 12, 26];

export default function RoadmapPage({ team, goTeams }: { team: string | null; goTeams: () => void }): ReactNode {
  const [weeks, setWeeks] = useState(12);
  const [collapsed, setCollapsed] = useState(false);
  const q = useApi<Roadmap>(team ? `/api/roadmap?team=${encodeURIComponent(team)}&horizonWeeks=${weeks}` : null);
  const sync = useSync(team, q.reload);
  if (!team) return <EmptyState title="No team selected" body="Choose a team to generate its roadmap." action="Create a team" onAction={goTeams} />;
  return (
    <div className="stack">
      <FilterBar collapsed={collapsed} onCollapsedChange={setCollapsed} activeChips={[{ key: 'h', prefix: 'Horizon', label: `${weeks} weeks`, onRemove: () => setWeeks(12) }]}>
        {HORIZONS.map((h) => (
          <Chip key={h} active={h === weeks} onClick={() => setWeeks(h)}>{h} weeks</Chip>
        ))}
      </FilterBar>
      {q.status === 'loading' && <Loading label="Building the roadmap" />}
      {q.status === 'error' && <ErrorState message="The roadmap could not be built." onRetry={q.reload} />}
      {q.status === 'ready' && (
        <>
          <SyncBanner envelope={q.data} running={sync.running} failed={sync.failed} onSync={sync.start} />
          {q.data.groups.length === 0 ? (
            <EmptyState title="Nothing on the roadmap" body="Open issues and pull requests grouped by milestone, epic label or repository appear here after a sync." action="Sync now" onAction={sync.start} />
          ) : (
            <RoadmapGantt roadmap={q.data} />
          )}
        </>
      )}
    </div>
  );
}
