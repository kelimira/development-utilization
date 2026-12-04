import { Chip } from '@elastio/pursuit-ui';
import type { Roadmap } from '@dev-util/shared';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { useApi, useSync } from '../api';
import { RoadmapTimeline } from '../components/RoadmapTimeline';
import { EmptyState, ErrorState, Loading } from '../components/States';
import { SyncBanner } from '../components/SyncBanner';

const HORIZONS = [4, 8, 12, 26];

export default function RoadmapPage({ team, goTeams }: { team: string | null; goTeams: () => void }): ReactNode {
  const [weeks, setWeeks] = useState(12);
  const q = useApi<Roadmap>(team ? `/api/roadmap?team=${encodeURIComponent(team)}&horizonWeeks=${weeks}` : null);
  const sync = useSync(team, q.reload);
  if (!team) return <EmptyState title="No team selected" body="Choose a team to generate its roadmap." action="Create a team" onAction={goTeams} />;
  if (q.status === 'loading') return <Loading label="Building the roadmap" />;
  if (q.status === 'error') return <ErrorState message="The roadmap could not be built." onRetry={q.reload} />;
  const r = q.data;
  return (
    <div className="stack-lg">
      <SyncBanner envelope={r} running={sync.running} failed={sync.failed} onSync={sync.start} />
      <header className="page-head">
        <div>
          <p className="page-kicker">Roadmap, generated from milestones, epic labels and each owner's queue</p>
          <h2 className="headline" data-testid="roadmap-headline">{r.headline}</h2>
        </div>
        <span className="chip-row" role="group" aria-label="Horizon">
          {HORIZONS.map((h) => <Chip key={h} active={h === weeks} onClick={() => setWeeks(h)}>{h} weeks</Chip>)}
        </span>
      </header>
      {r.groups.length === 0 ? (
        <EmptyState title="Nothing on the roadmap" body="Open issues and pull requests grouped by milestone, epic label or repository appear here after a sync." action="Sync now" onAction={sync.start} />
      ) : (
        <RoadmapTimeline roadmap={r} />
      )}
    </div>
  );
}
