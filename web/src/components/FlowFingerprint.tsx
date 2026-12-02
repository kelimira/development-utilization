import { Timestamp } from '@elastio/pursuit-ui';
import type { Day } from '@dev-util/shared';
import type { ReactNode } from 'react';
import { dayMs } from '../units';

const NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
const LABEL = { ship: 'shipped', review: 'reviewed', build: 'building', idle: 'idle' } as const;

export function describeDay(d: Day, i: number): string {
  const c = d.counts;
  return `${NAMES[i] ?? d.day}: ${LABEL[d.kind]}. ${c.ship} shipped, ${c.review} reviewed, ${c.build} authored.`;
}

export function FlowFingerprint({ days, weekend, label }: { days: Day[]; weekend?: boolean; label: string }): ReactNode {
  return (
    <span className="fp" role="img" aria-label={`${label}. ${days.map(describeDay).join(' ')}${weekend ? ' Weekend activity.' : ''}`} data-testid="flow-fingerprint">
      {days.map((d, i) => (
        <span key={d.day} className="fp-cell" data-kind={d.kind} title={describeDay(d, i)} aria-hidden="true">
          <span className="fp-glyph">{d.kind === 'ship' ? 'S' : d.kind === 'review' ? 'R' : d.kind === 'build' ? 'B' : ''}</span>
        </span>
      ))}
      {weekend && (
        <span className="fp-weekend" title="Activity on the weekend" aria-hidden="true">
          +wknd
        </span>
      )}
    </span>
  );
}

export function FingerprintHistory({ weeks }: { weeks: Day[][] }): ReactNode {
  return (
    <div className="fp-history" data-testid="fingerprint-history">
      {weeks.map((w) => (
        <div key={w[0]?.day} className="fp-history-row">
          <span className="muted fp-history-label">{w[0] && <Timestamp value={dayMs(w[0].day)} mode="day" tz="UTC" />}</span>
          <FlowFingerprint days={w} label={`Week of ${w[0]?.day}`} />
        </div>
      ))}
      <p className="muted fp-legend">S shipped, R reviewed, B authored, blank idle. One cell per weekday, strongest activity wins.</p>
    </div>
  );
}
