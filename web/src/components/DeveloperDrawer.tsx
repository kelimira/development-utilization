import { DrawerShell, FactHero, Pane, Pill, Timestamp } from '@elastio/pursuit-ui';
import type { DeveloperWeek, ExpectedFinish, WorkItem } from '@dev-util/shared';
import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { dayMs, days, hours, pct, share } from '../units';
import { FingerprintHistory } from './FlowFingerprint';

const TYPE_TONE = { feature: 'accent', bug: 'danger', chore: 'neutral' } as const;

export function WorkTypePill({ type }: { type: WorkItem['workType'] }): ReactNode {
  return <Pill tone={TYPE_TONE[type]} size="sm">{type}</Pill>;
}

export function ItemLink({ item }: { item: WorkItem }): ReactNode {
  return (
    <a href={item.url} target="_blank" rel="noopener noreferrer">
      {item.repo}#{item.number} {item.title}
    </a>
  );
}

export function FinishPill({ f }: { f: ExpectedFinish }): ReactNode {
  const tone = f.confidence === 'low' ? 'warning' : f.source === 'forecast' ? 'status-info' : 'success';
  return (
    <Pill tone={tone} size="sm" title={`Source: ${f.source}. Confidence: ${f.confidence}.`}>
      <Timestamp value={dayMs(f.date)} mode="day" tz="UTC" />
      {f.p85 && f.p85 !== f.date && (
        <>
          {' to '}
          <Timestamp value={dayMs(f.p85)} mode="day" tz="UTC" />
        </>
      )}
      <small className="finish-meta"> {f.source} · {f.confidence}</small>
    </Pill>
  );
}

function ItemList({ items, empty }: { items: WorkItem[]; empty: string }): ReactNode {
  if (items.length === 0) return <p className="muted">{empty}</p>;
  return (
    <ul className="plain-list">
      {items.map((i) => (
        <li key={i.id}>
          <WorkTypePill type={i.workType} /> <ItemLink item={i} />
        </li>
      ))}
    </ul>
  );
}

function useFocusTrap(onClose: () => void): React.RefObject<HTMLDivElement> {
  const ref = useRef<HTMLDivElement>(null) as React.RefObject<HTMLDivElement>;
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const focusables = (): HTMLElement[] => [...(ref.current?.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])') ?? [])];
    focusables()[0]?.focus();
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') return close.current();
      if (e.key !== 'Tab') return;
      const f = focusables();
      const first = f[0];
      const last = f[f.length - 1];
      if (!first || !last) return;
      if (!ref.current?.contains(document.activeElement)) return (e.preventDefault(), first.focus());
      if (e.shiftKey && document.activeElement === first) (e.preventDefault(), last.focus());
      else if (!e.shiftKey && document.activeElement === last) (e.preventDefault(), first.focus());
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      prev?.focus();
    };
  }, []);
  return ref;
}

export function DeveloperDrawer({ dev, onClose }: { dev: DeveloperWeek; onClose: () => void }): ReactNode {
  const ref = useFocusTrap(onClose);
  const m = dev.lastWeek.metrics;
  const overview = (
    <div className="stack">
      <div className="hero-grid">
        <FactHero label="Throughput" value={m.throughput} sub="items finished last week" />
        <FactHero label="Cycle time P50 / P85" value={`${days(m.cycleP50)} / ${days(m.cycleP85)}`} sub="open to merged" />
        <FactHero label="Reviews done" value={m.reviewLoad} sub={`first review after ${hours(m.timeToFirstReviewHours)}`} />
        <FactHero label="Utilization" value={pct(m.utilizationPct)} sub={`${m.activeWeekdays} active weekdays`} />
        <FactHero label="Focus" value={share(m.focusScore)} sub="100% means one repo" />
        <FactHero label="Carry-over" value={m.carryOver} sub={`unplanned share ${share(m.unplannedShare)}`} />
      </div>
      <Pane title="Flow fingerprint" subtitle="Up to 8 weeks, oldest first">
        <FingerprintHistory weeks={dev.fingerprintHistory} />
      </Pane>
      <p className="muted">These measures describe how work flows. They are not a performance rating.</p>
    </div>
  );
  return (
    <>
    <div className="scrim" onClick={onClose} aria-hidden="true" />
    <div className="drawer-host" role="dialog" aria-modal="true" aria-label={`${dev.login} details`} ref={ref} data-testid="developer-drawer">
      <DrawerShell
        title={dev.login}
        subtitle="Last week and this week"
        onClose={onClose}
        closeLabel="Close developer details"
        tabs={[
          { id: 'overview', label: 'Overview', content: overview },
          {
            id: 'last',
            label: 'Last week',
            count: dev.lastWeek.completed.length + dev.lastWeek.inProgress.length + dev.lastWeek.reviews.length,
            content: (
              <div className="stack">
                <Pane title="Completed"><ItemList items={dev.lastWeek.completed} empty="Nothing finished last week." /></Pane>
                <Pane title="In progress"><ItemList items={dev.lastWeek.inProgress} empty="No open work touched last week." /></Pane>
                <Pane title="Reviews"><ItemList items={dev.lastWeek.reviews} empty="No reviews last week." /></Pane>
              </div>
            ),
          },
          {
            id: 'plan',
            label: 'This week',
            count: dev.thisWeek.length,
            content: (
              <ul className="plain-list" data-testid="plan-list">
                {dev.thisWeek.length === 0 && <li className="muted">No open assigned work.</li>}
                {dev.thisWeek.map(({ item, expectedFinish }) => (
                  <li key={item.id} className="plan-row">
                    <span><WorkTypePill type={item.workType} /> <ItemLink item={item} /></span>
                    <FinishPill f={expectedFinish} />
                  </li>
                ))}
              </ul>
            ),
          },
        ]}
      />
    </div>
    </>
  );
}
