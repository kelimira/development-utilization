import { Pill } from '@elastio/pursuit-ui';
import type { ExpectedFinish, FinishStatus, RoadmapStatus, Signal, WorkItem } from '@dev-util/shared';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { plural, shortDate } from '../format';

const TYPE_TONE = { feature: 'accent', bug: 'danger', chore: 'neutral' } as const;
export function WorkTypePill({ type }: { type: WorkItem['workType'] }): ReactNode {
  return <Pill tone={TYPE_TONE[type]} size="sm">{type}</Pill>;
}

export function ItemLink({ item }: { item: Pick<WorkItem, 'url' | 'title'> & { repo?: string; number?: number; ref?: string } }): ReactNode {
  const ref = item.ref ?? (item.repo ? `${item.repo}#${item.number}` : '');
  return (
    <a href={item.url} target="_blank" rel="noopener noreferrer" className="item-link">
      {item.title} {ref && <span className="item-ref">{ref}</span>}
    </a>
  );
}

const STATUS_TONE = { done: 'success', 'on-track': 'success', 'at-risk': 'warning', late: 'danger', unscheduled: 'neutral', 'no-due-date': 'neutral' } as const;
export const STATUS_LABEL: Record<RoadmapStatus | FinishStatus, string> = { done: 'Done', 'on-track': 'On track', 'at-risk': 'At risk', late: 'Off track', unscheduled: 'Unscheduled', 'no-due-date': 'No due date' };
export function StatusPill({ status, size }: { status: RoadmapStatus | FinishStatus; size?: 'sm' | 'md' }): ReactNode {
  return <Pill tone={STATUS_TONE[status]} size={size ?? 'sm'} dot>{STATUS_LABEL[status]}</Pill>;
}

/** The forecast for one queued item: likely date, the slow-week date, and how it compares with its due date. */
export function Finish({ f }: { f: ExpectedFinish }): ReactNode {
  const range = f.p85 !== f.date ? `${shortDate(f.date)} to ${shortDate(f.p85)}` : shortDate(f.date);
  const why = `Number ${f.queuePosition} in the queue at about ${f.pacePerWeek} finished a week. ${f.confidence === 'low' ? 'Little history, so this is a rough estimate.' : `Confidence: ${f.confidence}.`}`;
  return (
    <span className="finish" title={why} data-testid="finish">
      <span className="finish-date">{range}</span>
      {f.due ? <StatusPill status={f.status} /> : f.confidence === 'low' ? <span className="small muted">rough</span> : null}
      {f.due && <span className="small muted finish-due">due {shortDate(f.due.date)}</span>}
    </span>
  );
}

const SEV_LABEL = { high: 'Act now', medium: 'Watch', low: 'Note' } as const;

export function SignalList({ signals, limit = 5, empty }: { signals: Signal[]; limit?: number; empty: string }): ReactNode {
  const [all, setAll] = useState(false);
  if (signals.length === 0) return <p className="muted">{empty}</p>;
  const shown = all ? signals : signals.slice(0, limit);
  return (
    <div data-testid="signals">
      <ul className="signals">
        {shown.map((s) => (
          <li key={s.id} className="signal" data-severity={s.severity}>
            <span className="signal-sev"><span className="signal-dot" aria-hidden="true" />{SEV_LABEL[s.severity]}</span>
            <div className="signal-body">
              <p className="signal-title">{s.title}</p>
              {s.item && <p className="signal-item"><ItemLink item={s.item} /></p>}
              <p className="small muted">{s.detail}</p>
            </div>
          </li>
        ))}
      </ul>
      {signals.length > limit && (
        <button type="button" className="btn btn-quiet" onClick={() => setAll((v) => !v)}>
          {all ? 'Show fewer' : `Show all ${plural(signals.length, 'item')}`}
        </button>
      )}
    </div>
  );
}
