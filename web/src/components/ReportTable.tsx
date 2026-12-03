import { FactHero, Pill, SectionCard, Timestamp } from '@elastio/pursuit-ui';
import type { Report } from '@dev-util/shared';
import type { ReactNode } from 'react';
import { dayMs, days, hours, pct, share } from '../units';

export function ReportTable({ report }: { report: Report }): ReactNode {
  const s = report.summary;
  return (
    <div className="stack" data-testid="report">
      <SectionCard as="h2" title={report.team} subtitle={<>
        <Timestamp value={dayMs(report.from)} mode="day" tz="UTC" /> to <Timestamp value={dayMs(report.to)} mode="day" tz="UTC" />. Weeks run Mon-Sun UTC.
      </>}>
        <p className="headline">{s.headline}</p>
        <div className="hero-grid">
          <FactHero label="Utilization" value={pct(s.utilizationPct)} sub="active weekdays over available days" />
          <FactHero label="Throughput" value={s.throughput} sub="items finished" />
          <FactHero label="Cycle time P50 / P85" value={`${days(s.cycleP50)} / ${days(s.cycleP85)}`} />
          <FactHero label="Unplanned share" value={share(s.unplannedShare)} sub="bugs opened and closed in the same week" />
        </div>
        <p className="pill-row">
          <Pill tone="accent">{s.breakdown.feature} features</Pill>
          <Pill tone="danger">{s.breakdown.bug} bugs</Pill>
          <Pill tone="neutral">{s.breakdown.chore} chores</Pill>
        </p>
      </SectionCard>
      <SectionCard as="h2" title="By week">
        <table className="data">
          <caption className="sr-only">Utilization and throughput per week</caption>
          <thead>
            <tr><th scope="col">Week of</th><th scope="col">Utilization</th><th scope="col">Throughput</th><th scope="col">Cycle P50</th><th scope="col">Unplanned</th></tr>
          </thead>
          <tbody>
            {report.weeks.map((w) => (
              <tr key={w.weekStart}>
                <th scope="row"><Timestamp value={dayMs(w.weekStart)} mode="day" tz="UTC" /></th>
                <td>{pct(w.utilizationPct)}</td>
                <td>{w.throughput}</td>
                <td>{days(w.cycleP50)}</td>
                <td>{share(w.unplannedShare)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </SectionCard>
      {report.individuals && (
        <SectionCard as="h2" title="Manager detail" subtitle="Flow measures per developer, not a performance ranking">
          <table className="data" data-testid="individuals">
            <caption className="sr-only">Per-developer flow measures</caption>
            <thead>
              <tr><th scope="col">Developer</th><th scope="col">Utilization</th><th scope="col">Throughput</th><th scope="col">Reviews</th><th scope="col">First review</th></tr>
            </thead>
            <tbody>
              {report.individuals.map((d) => (
                <tr key={d.login}>
                  <th scope="row">{d.login}</th>
                  <td>{pct(d.metrics.utilizationPct)}</td>
                  <td>{d.metrics.throughput}</td>
                  <td>{d.metrics.reviewLoad}</td>
                  <td>{hours(d.metrics.timeToFirstReviewHours)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </SectionCard>
      )}
      <p className="muted">Assignees reflect the last synced snapshot, not assignment history. Developers with design or on-call work can look under-used here.</p>
    </div>
  );
}
