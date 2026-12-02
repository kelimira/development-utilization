/** Tracks in-flight syncs so shutdown can abort them and wait before the DB closes. */
export class SyncRegistry {
  private readonly controllers = new Map<string, AbortController>();
  private readonly byTeam = new Map<string, string>();
  private readonly settled = new Set<Promise<unknown>>();

  private readonly widened = new Map<string, { from: Date; to: Date }>();

  /** Records the widest range requested while a run is in flight. */
  widen(teamId: string, from: Date, to: Date): void {
    const w = this.widened.get(teamId);
    this.widened.set(teamId, w ? { from: from < w.from ? from : w.from, to: to > w.to ? to : w.to } : { from, to });
  }

  takeWidened(teamId: string): { from: Date; to: Date } | undefined {
    const w = this.widened.get(teamId);
    this.widened.delete(teamId);
    return w;
  }

  runningFor(teamId: string): string | undefined {
    return this.byTeam.get(teamId);
  }

  start(runId: string, teamId: string, job: (signal: AbortSignal) => Promise<void>): void {
    const ac = new AbortController();
    this.controllers.set(runId, ac);
    this.byTeam.set(teamId, runId);
    const p = job(ac.signal)
      .catch(() => undefined)
      .finally(() => {
        this.controllers.delete(runId);
        if (this.byTeam.get(teamId) === runId) this.byTeam.delete(teamId);
        this.settled.delete(p);
      });
    this.settled.add(p);
  }

  async shutdown(): Promise<void> {
    for (const ac of this.controllers.values()) ac.abort();
    await Promise.allSettled([...this.settled]);
  }
}
