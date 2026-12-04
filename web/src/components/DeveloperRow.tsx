import type { DeveloperWeek } from '@dev-util/shared';
import type { ReactNode } from 'react';
import { plural } from '../format';
import { AllocationBar, Sparkline } from './Charts';
import { FlowFingerprint } from './FlowFingerprint';
import { Finish, ItemLink, WorkTypePill } from './Work';

const PLAN_PREVIEW = 3;

export function loadText(d: DeveloperWeek): string {
  if (d.load.queued === 0) return 'Nothing queued';
  const w = d.load.weeksOfWork;
  return `${plural(d.load.queued, 'item')} queued, about ${w < 1 ? 'under a week' : `${w} weeks`} of work`.replace('about under', 'under');
}

/** One developer: who, what last week amounted to, and the queue for this week with forecasts. */
export function DeveloperRow({ dev, onOpen }: { dev: DeveloperWeek; onOpen: (tab?: string) => void }): ReactNode {
  const flags = dev.signals.filter((s) => s.severity !== 'low').length;
  const m = dev.lastWeek.metrics;
  return (
    <article className="dev" data-testid="developer-row">
      <header className="dev-who">
        <h3><button type="button" className="link-button" onClick={() => onOpen()} aria-label={`Open details for ${dev.login}`}>{dev.login}</button></h3>
        {dev.availabilityPct < 100 && <p className="small muted">{dev.availabilityPct}% availability</p>}
        <p className="small" data-overloaded={dev.load.weeksOfWork >= 3 ? '' : undefined}>{loadText(dev)}</p>
        {flags > 0 && <button type="button" className="flag" onClick={() => onOpen('flags')}>{plural(flags, 'flag')}</button>}
        <div className="dev-spark">
          <Sparkline values={dev.shippedTrend} label={`${dev.login} items finished per week`} />
          <span className="small muted">finished per week, 9 weeks</span>
        </div>
      </header>
      <section className="dev-last" aria-label={`${dev.login} last week`}>
        <h4>Last week</h4>
        <p className="dev-narrative">{dev.narrative}</p>
        <div className="dev-days">
          <FlowFingerprint days={dev.fingerprint} weekend={dev.weekendActivity} label={`${dev.login} last week`} />
          <span className="small muted">{m.activeWeekdays} of {dev.allocation.availableDays} days active</span>
        </div>
        <AllocationBar allocation={dev.allocation} compact />
      </section>
      <section className="dev-next" aria-label={`${dev.login} this week`}>
        <h4>Up next</h4>
        {dev.thisWeek.length === 0 ? (
          <p className="muted">Nothing assigned. Free to pick up new work.</p>
        ) : (
          <ol className="queue">
            {dev.thisWeek.slice(0, PLAN_PREVIEW).map(({ item, expectedFinish }) => (
              <li key={item.id} className="plan-row">
                <span className="plan-what"><WorkTypePill type={item.workType} /> <ItemLink item={item} /></span>
                <Finish f={expectedFinish} />
              </li>
            ))}
          </ol>
        )}
        {dev.thisWeek.length > PLAN_PREVIEW && (
          <button type="button" className="btn btn-quiet" onClick={() => onOpen('plan')}>{dev.thisWeek.length - PLAN_PREVIEW} more in the queue</button>
        )}
      </section>
    </article>
  );
}
