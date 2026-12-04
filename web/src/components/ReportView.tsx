import type { Report, ReportTotals } from '@dev-util/shared';
import type { ReactNode } from 'react';
import { days, hours, longDate, num, pct, share, shortDate, titleCase } from '../format';
import { AllocationBar, LineChart, StackedColumns } from './Charts';
import { SignalList, StatusPill } from './Work';

const KIND = { milestone: 'Milestone', epic: 'Epic', repo: 'No initiative' } as const;

function Stat({ label, value, prev, better, note }: { label: string; value: string; prev: { now: number | null; before: number | null; fmt: (n: number) => string } | null; better: 'up' | 'down' | 'none'; note: string }): ReactNode {
  const d = prev && prev.now != null && prev.before != null ? prev.now - prev.before : null;
  const dir = d == null || Math.abs(d) < 0.05 ? 'flat' : d > 0 ? 'up' : 'down';
  const mood = dir === 'flat' || better === 'none' ? 'neutral' : dir === better ? 'good' : 'bad';
  return (
    <div className="kpi">
      <p className="kpi-label">{label}</p>
      <p className="kpi-value">{value}</p>
      {prev && prev.before != null && (
        <p className="kpi-delta" data-mood={mood}>{dir === 'flat' ? 'Unchanged from' : dir === 'up' ? '▲ up from' : '▼ down from'} {prev.fmt(prev.before)}</p>
      )}
      <p className="kpi-hint">{note}</p>
    </div>
  );
}

export function ReportView({ report }: { report: Report }): ReactNode {
  const s = report.summary;
  const p = report.previous;
  const cmp = (k: keyof ReportTotals, fmt: (n: number) => string): { now: number | null; before: number | null; fmt: (n: number) => string } | null => (p ? { now: s[k], before: p[k], fmt } : null);
  const total = report.allocation.byType.feature + report.allocation.byType.bug + report.allocation.byType.chore + report.allocation.byType.review;
  const cols = report.weeks.map((w) => ({ key: w.weekStart, label: shortDate(w.weekStart), breakdown: w.breakdown }));
  return (
    <article className="report" data-testid="report">
      <header className="report-head">
        <p className="page-kicker">{report.team} engineering report, {longDate(report.from)} to {longDate(report.to)}</p>
        <h2 className="headline">{s.headline}</h2>
        {p ? <p className="small muted">Compared with the {shortDate(p.from)} to {shortDate(p.to)} period before it.</p> : <p className="small muted">No comparison: the period before this one has not been synced. Choose Sync now to add it.</p>}
      </header>

      <section aria-labelledby="r-high">
        <h3 id="r-high" className="panel-title">Highlights</h3>
        <ul className="highlights" data-testid="highlights">{report.highlights.map((h) => <li key={h}>{h}</li>)}</ul>
      </section>

      <section className="kpis" aria-label="Period measures">
        <Stat label="Items finished" value={String(s.throughput)} prev={cmp('throughput', num)} better="up" note={`${s.breakdown.feature} features, ${s.breakdown.bug} bugs, ${s.breakdown.chore} chores`} />
        <Stat label="Utilization" value={pct(s.utilizationPct)} prev={cmp('utilizationPct', pct)} better="none" note="Available working days with GitHub activity" />
        <Stat label="Open to merged" value={days(s.cycleP50)} prev={cmp('cycleP50', days)} better="down" note={`Median. Slowest 15% took over ${days(s.cycleP85)}`} />
        <Stat label="Wait for first review" value={hours(s.reviewHours)} prev={cmp('reviewHours', hours)} better="down" note="Median hours" />
        <Stat label="Unplanned work" value={share(s.unplannedShare)} prev={cmp('unplannedShare', share)} better="down" note="Bugs opened and fixed in the same week" />
      </section>

      <div className="split">
        <section className="panel" aria-labelledby="r-out">
          <h3 id="r-out" className="panel-title">Items finished per week</h3>
          <StackedColumns data={cols} />
        </section>
        <section className="panel" aria-labelledby="r-util">
          <h3 id="r-util" className="panel-title">Utilization per week</h3>
          <LineChart data={report.weeks.map((w) => ({ key: w.weekStart, label: shortDate(w.weekStart), value: w.utilizationPct }))} unit="%" max={100} />
        </section>
      </div>

      <section className="panel" aria-labelledby="r-alloc">
        <h3 id="r-alloc" className="panel-title">Where the time went</h3>
        <p className="small muted">{num(report.allocation.trackedDays)} of {num(report.allocation.availableDays)} available developer-days show GitHub activity.</p>
        <AllocationBar allocation={report.allocation} />
        {report.initiatives.length > 0 && (
          <table className="data" data-testid="initiative-table">
            <caption className="sr-only">Investment and delivery by initiative</caption>
            <thead><tr><th scope="col">Initiative</th><th scope="col">Type</th><th scope="col" className="n">Developer-days</th><th scope="col" className="n">Share of time</th><th scope="col" className="n">Items finished</th></tr></thead>
            <tbody>
              {report.initiatives.map((i) => (
                <tr key={`${i.kind}:${i.key}`}>
                  <th scope="row">{i.kind === 'repo' ? i.key : titleCase(i.key)}</th>
                  <td><span className="tag" data-kind={i.kind}>{KIND[i.kind]}</span></td>
                  <td className="n">{num(i.days)}</td>
                  <td className="n">{total > 0 ? `${Math.round((i.days / total) * 100)}%` : 'n/a'}</td>
                  <td className="n">{i.shipped}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <div className="split">
        <section className="panel" aria-labelledby="r-road">
          <h3 id="r-road" className="panel-title">Roadmap outlook</h3>
          {report.outlook.length === 0 ? <p className="muted">No open milestones or epics.</p> : (
            <table className="data" data-testid="outlook">
              <caption className="sr-only">Open initiatives with forecast and due dates</caption>
              <thead><tr><th scope="col">Initiative</th><th scope="col">Progress</th><th scope="col">Due</th><th scope="col">Forecast</th><th scope="col">Status</th></tr></thead>
              <tbody>
                {report.outlook.map((o) => (
                  <tr key={`${o.kind}:${o.key}`}>
                    <th scope="row">{titleCase(o.key)}</th>
                    <td>{o.done} of {o.total}</td>
                    <td>{o.dueOn ? shortDate(o.dueOn) : 'None'}</td>
                    <td>{o.forecast ? shortDate(o.forecast) : 'Unscheduled'}</td>
                    <td><StatusPill status={o.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
        <section className="panel" aria-labelledby="r-risk">
          <h3 id="r-risk" className="panel-title">Risks today <span className="count">{report.risks.length}</span></h3>
          <SignalList signals={report.risks} limit={4} empty="No pull request is stuck and no dated work is forecast to slip." />
        </section>
      </div>

      <section className="panel" aria-labelledby="r-weeks">
        <h3 id="r-weeks" className="panel-title">By week</h3>
        <table className="data">
          <caption className="sr-only">Utilization and throughput per week</caption>
          <thead>
            <tr><th scope="col">Week of</th><th scope="col" className="n">Utilization</th><th scope="col" className="n">Finished</th><th scope="col" className="n">Features</th><th scope="col" className="n">Bugs</th><th scope="col" className="n">Chores</th><th scope="col" className="n">Open to merged</th><th scope="col" className="n">Unplanned</th></tr>
          </thead>
          <tbody>
            {report.weeks.map((w) => (
              <tr key={w.weekStart}>
                <th scope="row">{shortDate(w.weekStart)}</th>
                <td className="n">{pct(w.utilizationPct)}</td>
                <td className="n">{w.throughput}</td>
                <td className="n">{w.breakdown.feature}</td>
                <td className="n">{w.breakdown.bug}</td>
                <td className="n">{w.breakdown.chore}</td>
                <td className="n">{days(w.cycleP50)}</td>
                <td className="n">{share(w.unplannedShare)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {report.individuals && (
        <section className="panel" aria-labelledby="r-ind">
          <h3 id="r-ind" className="panel-title">By developer</h3>
          <p className="small muted">For the manager. Flow measures, not a performance ranking.</p>
          <table className="data" data-testid="individuals">
            <caption className="sr-only">Per-developer flow measures</caption>
            <thead>
              <tr><th scope="col">Developer</th><th scope="col" className="n">Utilization</th><th scope="col" className="n">Finished</th><th scope="col" className="n">Reviews</th><th scope="col" className="n">First review</th><th scope="col">Time split</th></tr>
            </thead>
            <tbody>
              {report.individuals.map((d) => (
                <tr key={d.login}>
                  <th scope="row">{d.login}</th>
                  <td className="n">{pct(d.metrics.utilizationPct)}</td>
                  <td className="n">{d.metrics.throughput}</td>
                  <td className="n">{d.metrics.reviewLoad}</td>
                  <td className="n">{hours(d.metrics.timeToFirstReviewHours)}</td>
                  <td className="split-cell"><AllocationBar allocation={d.allocation} compact /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      <p className="small muted">Utilization is the share of available working days with GitHub activity: a pull request in flight, an issue closed or a review given. Design, meetings and on-call do not appear, so set availability for people who do a lot of them. Weeks run Monday to Sunday, UTC. Assignees reflect the last synced snapshot.</p>
    </article>
  );
}
