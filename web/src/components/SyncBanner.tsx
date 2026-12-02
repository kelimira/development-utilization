import { Pill, PrimaryCta, SectionCard, Timestamp } from '@elastio/pursuit-ui';
import type { Envelope } from '@dev-util/shared';
import type { ReactNode } from 'react';

type Props = { envelope: Envelope; running: boolean; failed: boolean; onSync: () => void };

export function SyncBanner({ envelope, running, failed, onSync }: Props): ReactNode {
  const { sync, warnings, truncated } = envelope;
  if (!sync.stale && !running && !failed && warnings.length === 0 && !truncated) return null;
  return (
    <div data-testid="sync-banner">
    <SectionCard as="h2" title="Sync status" tone={failed ? 'danger' : 'warning'} density="compact" aria-label="Sync status" actions={
      <PrimaryCta size="sm" disabled={running || Boolean(sync.runningRunId)} onClick={onSync}>
        {running || sync.runningRunId ? 'Syncing from GitHub' : 'Sync now'}
      </PrimaryCta>
    }>
      <div className="banner-body">
        {sync.stale && (
          <Pill tone="warning" dot>
            {sync.lastSyncedAt ? 'Data is out of date' : 'Never synced'}
          </Pill>
        )}
        {sync.lastSyncedAt && (
          <span className="muted">
            Last synced <Timestamp value={sync.lastSyncedAt} />
          </span>
        )}
        {failed && <Pill tone="danger">Last sync failed</Pill>}
        {truncated && <Pill tone="warning">Results were capped at 1000 per week; some activity is missing</Pill>}
        {warnings.map((w) => (
          <Pill key={`${w.login}:${w.reason}`} tone="warning" title={w.reason}>
            {w.login === '*' ? w.reason : `${w.login}: ${w.reason}`}
          </Pill>
        ))}
      </div>
    </SectionCard>
    </div>
  );
}
