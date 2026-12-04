import type { Roadmap, RoadmapGroup } from '@dev-util/shared';
import type { ReactNode } from 'react';
import { dayMs, plural, shortDate, titleCase } from '../format';
import { ItemLink, STATUS_LABEL, StatusPill, WorkTypePill } from './Work';

const KIND = { milestone: 'Milestone', epic: 'Epic', repo: 'Repository' } as const;
const DAY = 86_400_000;

type Scale = { pos: (iso: string) => number; today: number };

function scaleOf(r: Roadmap): Scale {
  const t0 = dayMs(r.from);
  const span = Math.max(DAY, dayMs(r.to) - t0);
  const pos = (iso: string): number => Math.min(100, Math.max(0, ((dayMs(iso) - t0) / span) * 100));
  return { pos, today: pos(r.today) };
}

function slipText(g: RoadmapGroup): string {
  if (g.status === 'done') return g.forecast ? `Finished ${shortDate(g.forecast)}` : 'Finished';
  if (!g.forecast) return 'No forecast: open work has no owner on this team';
  const range = g.forecastP85 && g.forecastP85 !== g.forecast ? `${shortDate(g.forecast)}, or ${shortDate(g.forecastP85)} if things go slowly` : shortDate(g.forecast);
  if (g.slipDays == null) return `Forecast ${range}`;
  if (g.slipDays > 0) return `Forecast ${range}. ${plural(g.slipDays, 'day')} after the due date`;
  return `Forecast ${range}. ${g.slipDays === 0 ? 'On the due date' : `${plural(-g.slipDays, 'day')} of margin`}`;
}

function Track({ g, s }: { g: RoadmapGroup; s: Scale }): ReactNode {
  const a = s.pos(g.start);
  const end = g.forecast ?? g.start;
  const b = Math.max(s.pos(end), a + 0.8);
  const c = g.forecastP85 && g.status !== 'done' ? Math.max(s.pos(g.forecastP85), b) : b;
  return (
    <div className="tl-track" role="img" aria-label={`${g.key}: ${STATUS_LABEL[g.status]}. ${slipText(g)}.${g.dueOn ? ` Due ${shortDate(g.dueOn)}.` : ''}`}>
      <span className="tl-today" style={{ left: `${s.today}%` }} />
      {g.forecast && <span className="tl-bar" data-status={g.status} style={{ left: `${a}%`, width: `${b - a}%` }} />}
      {c > b && <span className="tl-range" data-status={g.status} style={{ left: `${b}%`, width: `${c - b}%` }} />}
      {g.dueOn && <span className="tl-due" style={{ left: `${s.pos(g.dueOn)}%` }} title={`Due ${shortDate(g.dueOn)}`} />}
    </div>
  );
}

function Group({ g, s }: { g: RoadmapGroup; s: Scale }): ReactNode {
  const open = g.items.filter((i) => i.status !== 'done');
  return (
    <article className="tl-group" data-testid="roadmap-group">
      <header className="tl-head">
        <div>
          <h3>{g.kind === 'repo' ? g.key : titleCase(g.key)}</h3>
          <p className="small muted">{KIND[g.kind]}{g.dueOn ? `, due ${shortDate(g.dueOn)}` : g.kind === 'repo' ? ', work with no milestone or epic' : ', no due date'}{g.owners.length > 0 ? `. ${g.owners.join(', ')}` : ''}</p>
        </div>
        <StatusPill status={g.status} size="md" />
      </header>
      <div className="tl-progress">
        <span className="meter" role="img" aria-label={`${g.key}: ${g.progressPct}% done`}><span style={{ width: `${g.progressPct}%` }} /></span>
        <span className="small">{g.done} of {g.total} done</span>
        <span className="small tl-slip" data-status={g.status}>{slipText(g)}</span>
      </div>
      <Track g={g} s={s} />
      {open.length > 0 && (
        <details>
          <summary>{plural(open.length, 'open item')}</summary>
          <ul className="plain-list tl-items">
            {open.map((i) => (
              <li key={i.id} className="plan-row">
                <span className="plan-what"><WorkTypePill type={i.workType} /> <ItemLink item={i} /></span>
                <span className="finish">
                  <span className="small muted">{i.owner ?? 'No owner'}</span>
                  {i.finish && <span className="finish-date">{shortDate(i.finish)}</span>}
                  <StatusPill status={i.status} />
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </article>
  );
}

function Axis({ r, s }: { r: Roadmap; s: Scale }): ReactNode {
  const ticks: string[] = [];
  const step = r.horizonWeeks > 16 ? 28 : r.horizonWeeks > 8 ? 14 : 7;
  for (let t = dayMs(r.from); t <= dayMs(r.to); t += step * DAY) ticks.push(new Date(t).toISOString().slice(0, 10));
  return (
    <div className="tl-axis" aria-hidden="true" data-testid="gantt-axis">
      {ticks.filter((t) => Math.abs(s.pos(t) - s.today) > 4).map((t) => <span key={t} className="tl-tick" style={{ left: `${s.pos(t)}%` }}>{shortDate(t)}</span>)}
      <span className="tl-now" style={{ left: `${s.today}%` }}>Today</span>
    </div>
  );
}

export function RoadmapTimeline({ roadmap }: { roadmap: Roadmap }): ReactNode {
  const s = scaleOf(roadmap);
  const section = (title: string, note: string, groups: RoadmapGroup[]): ReactNode =>
    groups.length > 0 && (
      <section className="tl-section" aria-label={title}>
        <h2 className="panel-title">{title} <span className="count">{groups.length}</span></h2>
        <p className="small muted">{note}</p>
        <Axis r={roadmap} s={s} />
        {groups.map((g) => <Group key={`${g.kind}:${g.key}`} g={g} s={s} />)}
      </section>
    );
  const tracked = roadmap.groups.filter((g) => g.kind !== 'repo');
  return (
    <div className="stack-lg" data-testid="gantt">
      {section('Initiatives', 'Milestones and epics with open work. The solid bar runs to the likely finish, the pale extension to the slow-case finish, and the diamond marks the due date.', tracked.filter((g) => g.status !== 'done'))}
      {section('Outside any initiative', 'Open work with no milestone or epic label, by repository. Executives cannot see what this is for until it is labelled.', roadmap.groups.filter((g) => g.kind === 'repo'))}
      {section('Finished in this window', 'Initiatives whose last item closed recently.', tracked.filter((g) => g.status === 'done'))}
    </div>
  );
}
