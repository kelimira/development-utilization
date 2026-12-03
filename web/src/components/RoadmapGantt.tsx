import { Pill, SectionCard } from '@elastio/pursuit-ui';
import type { Roadmap, RoadmapStatus } from '@dev-util/shared';
import type { ReactNode } from 'react';
import { dayMs } from '../units';

const TONE = { done: 'success', 'on-track': 'status-info', 'at-risk': 'danger', unscheduled: 'neutral' } as const;
const LABEL: Record<RoadmapStatus, string> = { done: 'Done', 'on-track': 'On track', 'at-risk': 'At risk', unscheduled: 'Unscheduled' };

export function RoadmapGantt({ roadmap }: { roadmap: Roadmap }): ReactNode {
  const t0 = dayMs(roadmap.from);
  const span = Math.max(1, dayMs(roadmap.to) - t0);
  const place = (start: string, finish: string | null): { left: string; width: string } => {
    const a = Math.min(1, Math.max(0, (dayMs(start) - t0) / span));
    const b = Math.min(1, Math.max(a + 0.01, ((finish ? dayMs(finish) : dayMs(start)) - t0) / span));
    return { left: `${a * 100}%`, width: `${Math.max(1, (b - a) * 100)}%` };
  };
  const ticks: { label: string; left: string }[] = [];
  for (let t = t0; t <= t0 + span; t += 7 * 86_400_000) ticks.push({ label: new Date(t).toISOString().slice(5, 10), left: `${((t - t0) / span) * 100}%` });
  const now = (Date.now() - t0) / span;
  return (
    <div className="stack" data-testid="gantt">
      <div className="gantt-axis" aria-hidden="true" data-testid="gantt-axis">
        {ticks.map((k) => <span key={k.left} className="gantt-tick" style={{ left: k.left }}>{k.label}</span>)}
        {now >= 0 && now <= 1 && <span className="gantt-today" style={{ left: `${now * 100}%` }}>Today</span>}
      </div>
      {roadmap.groups.map((g) => (
        <SectionCard as="h2" key={`${g.kind}:${g.key}`} density="compact" title={g.key} subtitle={`${g.kind === 'epic' ? 'Epic' : g.kind === 'milestone' ? 'Milestone' : 'Repository'}${g.dueOn ? `, due ${g.dueOn}` : ''}`} actions={<Pill tone={TONE[g.status]} dot>{LABEL[g.status]}</Pill>}>
          <div className="gantt-track" role="img" aria-label={`${g.key}: ${LABEL[g.status]}, ${g.start} to ${g.finish ?? 'no finish date'}`}>
            {now >= 0 && now <= 1 && <span className="gantt-today-line" style={{ left: `${now * 100}%` }} />}
            <span className="gantt-bar" data-status={g.status} style={place(g.start, g.finish)} />
          </div>
          <details>
            <summary>{g.bars.length === 1 ? "1 item" : `${g.bars.length} items`}</summary>
            <ul className="plain-list">
              {g.bars.map((b) => (
                <li key={b.id} className="plan-row">
                  <a href={b.url} target="_blank" rel="noopener noreferrer">{b.title}</a>
                  <Pill tone={TONE[b.status]} size="sm">{LABEL[b.status]}</Pill>
                </li>
              ))}
            </ul>
          </details>
        </SectionCard>
      ))}
    </div>
  );
}
