import { DrawerShell, Pane } from '@elastio/pursuit-ui';
import type { DeveloperWeek, WorkItem } from '@dev-util/shared';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { days, hours, pct, plural, share } from '../format';
import { AllocationBar, InitiativeBars, Sparkline } from './Charts';
import { loadText } from './DeveloperRow';
import { FingerprintHistory } from './FlowFingerprint';
import { Finish, ItemLink, SignalList, WorkTypePill } from './Work';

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

function Facts({ rows }: { rows: [string, string, string][] }): ReactNode {
  return (
    <dl className="facts">
      {rows.map(([k, v, note]) => (
        <div key={k}><dt>{k}</dt><dd>{v}<span className="small muted"> {note}</span></dd></div>
      ))}
    </dl>
  );
}

export function DeveloperDrawer({ dev, onClose, initialTab }: { dev: DeveloperWeek; onClose: () => void; initialTab?: string }): ReactNode {
  const ref = useFocusTrap(onClose);
  const [tab, setTab] = useState(initialTab ?? 'overview');
  const m = dev.lastWeek.metrics;
  const overview = (
    <div className="stack drawer-pad">
      <p className="dev-narrative">{dev.narrative}</p>
      <Facts
        rows={[
          ['Finished', String(m.throughput), 'items last week'],
          ['Reviews given', String(m.reviewLoad), m.timeToFirstReviewHours == null ? '' : `first response after ${hours(m.timeToFirstReviewHours)}`],
          ['Open to merged', days(m.cycleP50), `median, ${days(m.cycleP85)} for the slowest`],
          ['Active days', pct(m.utilizationPct), `${m.activeWeekdays} of ${dev.allocation.availableDays} available`],
          ['Carried over', String(m.carryOver), 'items open before and after the week'],
          ['Unplanned', share(m.unplannedShare), 'of finished work was same-week bugs'],
        ]}
      />
      <Pane title="Where the week went">
        <AllocationBar allocation={dev.allocation} />
        <InitiativeBars allocation={dev.allocation} limit={5} />
      </Pane>
      <Pane title="Nine-week trend" subtitle="Items finished per week">
        <Sparkline values={dev.shippedTrend} label={`${dev.login} items finished per week`} width={260} height={48} />
      </Pane>
      <Pane title="Daily rhythm" subtitle="Eight weeks, oldest first">
        <FingerprintHistory weeks={dev.fingerprintHistory} />
      </Pane>
      <p className="muted small">These measures describe how work flows through GitHub. They are not a performance rating.</p>
    </div>
  );
  return (
    <>
    <div className="scrim" onClick={onClose} aria-hidden="true" />
    <div className="drawer-host" role="dialog" aria-modal="true" aria-label={`${dev.login} details`} ref={ref} data-testid="developer-drawer">
      <DrawerShell
        title={dev.login}
        subtitle={loadText(dev)}
        onClose={onClose}
        closeLabel="Close developer details"
        activeTab={tab}
        onTabChange={setTab}
        tabs={[
          { id: 'overview', label: 'Overview', content: overview },
          {
            id: 'last',
            label: 'Last week',
            count: dev.lastWeek.completed.length + dev.lastWeek.inProgress.length + dev.lastWeek.reviews.length,
            content: (
              <div className="stack drawer-pad">
                <Pane title="Finished"><ItemList items={dev.lastWeek.completed} empty="Nothing finished last week." /></Pane>
                <Pane title="In progress"><ItemList items={dev.lastWeek.inProgress} empty="No open work touched last week." /></Pane>
                <Pane title="Reviewed for others"><ItemList items={dev.lastWeek.reviews} empty="No reviews last week." /></Pane>
              </div>
            ),
          },
          {
            id: 'plan',
            label: 'Queue',
            count: dev.thisWeek.length,
            content: (
              <div className="stack drawer-pad">
                <p className="small muted">
                  Dates assume {dev.login} works the queue in this order and keeps finishing about {plural(dev.load.pacePerWeek, 'item')} a week, the average of the last 8 weeks.
                  The second date is what a slow week would give.{dev.load.confidence === 'low' ? ' There is little history here, so treat these as rough.' : ''}
                </p>
                <ol className="queue" data-testid="plan-list">
                  {dev.thisWeek.length === 0 && <li className="muted">No open assigned work.</li>}
                  {dev.thisWeek.map(({ item, expectedFinish }) => (
                    <li key={item.id} className="plan-row">
                      <span className="plan-what"><WorkTypePill type={item.workType} /> <ItemLink item={item} /></span>
                      <Finish f={expectedFinish} />
                    </li>
                  ))}
                </ol>
              </div>
            ),
          },
          { id: 'flags', label: 'Flags', count: dev.signals.length, content: <div className="drawer-pad"><SignalList signals={dev.signals} limit={20} empty="Nothing flagged for this developer." /></div> },
        ]}
      />
    </div>
    </>
  );
}
