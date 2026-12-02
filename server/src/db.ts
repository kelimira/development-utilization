import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import type { Team, TeamInput, WorkItem } from '@dev-util/shared';
import { workItemSchema } from '@dev-util/shared';
import { MIGRATIONS } from './migrations.js';

export type SqlValue = string | number | null;
export type RunRow = { id: string; teamId: string; startedAt: string; finishedAt: string | null; status: 'running' | 'done' | 'failed'; warnings: { login: string; reason: string }[]; truncated: boolean };

export function openDb(path: string): DatabaseSync {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;');
  const v = (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
  if (v < MIGRATIONS.length) {
    db.exec('BEGIN');
    try {
      MIGRATIONS.slice(v).forEach((sql) => db.exec(sql));
      db.exec(`PRAGMA user_version=${MIGRATIONS.length}`);
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }
  return db;
}

export class Store {
  constructor(readonly db: DatabaseSync) {}

  private tx<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const r = fn();
      this.db.exec('COMMIT');
      return r;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  listTeams(): Team[] {
    const rows = this.db.prepare('SELECT id, name FROM teams ORDER BY created_at, name').all() as { id: string; name: string }[];
    return rows.map((r) => ({ ...r, members: this.members(r.id) }));
  }

  getTeam(id: string): Team | undefined {
    const r = this.db.prepare('SELECT id, name FROM teams WHERE id = ?').get(id) as { id: string; name: string } | undefined;
    return r && { ...r, members: this.members(r.id) };
  }

  private members(id: string): Team['members'] {
    return (this.db.prepare('SELECT login, availability_pct AS availabilityPct FROM team_members WHERE team_id = ? ORDER BY login').all(id) as Team['members']);
  }

  createTeam(input: TeamInput, now: Date): Team {
    const id = randomUUID();
    this.tx(() => {
      this.db.prepare('INSERT INTO teams (id, name, created_at) VALUES (?, ?, ?)').run(id, input.name, now.toISOString());
      this.setMembers(id, input.members);
    });
    return { id, ...input };
  }

  updateTeam(id: string, input: TeamInput): boolean {
    return this.tx(() => {
      const r = this.db.prepare('UPDATE teams SET name = ? WHERE id = ?').run(input.name, id);
      if (r.changes === 0) return false;
      this.db.prepare('DELETE FROM team_members WHERE team_id = ?').run(id);
      this.setMembers(id, input.members);
      return true;
    });
  }

  private setMembers(id: string, members: TeamInput['members']): void {
    const ins = this.db.prepare('INSERT OR REPLACE INTO team_members (team_id, login, availability_pct) VALUES (?, ?, ?)');
    for (const m of members) ins.run(id, m.login, m.availabilityPct);
  }

  deleteTeam(id: string): boolean {
    return this.db.prepare('DELETE FROM teams WHERE id = ?').run(id).changes > 0;
  }

  /** One short synchronous transaction per fetched slice. */
  saveSlice(login: string, weeks: string[], items: WorkItem[], now: Date): void {
    this.tx(() => {
      const up = this.db.prepare('INSERT INTO work_items (id, payload_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET payload_json = excluded.payload_json, updated_at = excluded.updated_at');
      const link = this.db.prepare('INSERT OR IGNORE INTO item_links (login, item_id, role) VALUES (?, ?, ?)');
      for (const i of items) {
        up.run(i.id, JSON.stringify(i), i.updatedAt);
        if (i.author === login) link.run(login, i.id, 'authored');
        if (i.assignees.includes(login)) link.run(login, i.id, 'assigned');
        if (i.events.some((e) => e.type === 'reviewed' && e.actor === login)) link.run(login, i.id, 'reviewed');
      }
      const cov = this.db.prepare('INSERT INTO sync_coverage (login, week_start, fetched_at) VALUES (?, ?, ?) ON CONFLICT(login, week_start) DO UPDATE SET fetched_at = excluded.fetched_at');
      if (weeks.includes('open')) {
        // Open items no longer returned (reassigned/unassigned) must stop being this login's plan.
        const keep = new Set(items.map((i) => i.id));
        const stale = this.db.prepare("SELECT w.id AS id, w.payload_json AS p FROM item_links l JOIN work_items w ON w.id = l.item_id WHERE l.login = ? AND l.role IN ('assigned', 'authored') AND json_extract(w.payload_json, '$.state') = 'open'").all(login) as { id: string; p: string }[];
        const del = this.db.prepare("DELETE FROM item_links WHERE login = ? AND item_id = ? AND role = 'assigned'");
        const upd = this.db.prepare('UPDATE work_items SET payload_json = ? WHERE id = ?');
        for (const s of stale) {
          if (keep.has(s.id)) continue;
          const payload = JSON.parse(s.p) as WorkItem;
          if (payload.kind === 'pr' && payload.author === login) {
            // The open backlog lists every open PR by this author, so an absent one is no longer open.
            upd.run(JSON.stringify({ ...payload, state: 'closed', closedAt: payload.closedAt ?? now.toISOString() }), s.id);
            continue;
          }
          // Keep the link when this login has recorded activity on the item, so history still counts.
          if (!payload.events.some((e) => e.actor === login)) del.run(login, s.id);
          // Teammate links keep the row visible; drop the stale assignee so it leaves this login's plan.
          upd.run(JSON.stringify({ ...payload, assignees: payload.assignees.filter((a) => a !== login) }), s.id);
        }
      }
      for (const w of weeks) cov.run(login, w, now.toISOString());
    });
  }

  /** Replaces the open-backlog link set implicitly by refreshing items; closed items drop out via their own state. */
  itemsFor(logins: string[]): WorkItem[] {
    if (logins.length === 0) return [];
    const q = this.db.prepare(
      `SELECT DISTINCT w.payload_json AS p FROM work_items w JOIN item_links l ON l.item_id = w.id WHERE l.login IN (${logins.map(() => '?').join(',')})`,
    );
    const out: WorkItem[] = [];
    for (const r of q.all(...logins) as { p: string }[]) {
      const parsed = workItemSchema.safeParse(JSON.parse(r.p));
      if (parsed.success) out.push(parsed.data);
    }
    return out;
  }

  coverage(login: string): Map<string, string> {
    const rows = this.db.prepare('SELECT week_start AS w, fetched_at AS f FROM sync_coverage WHERE login = ?').all(login) as { w: string; f: string }[];
    return new Map(rows.map((r) => [r.w, r.f]));
  }

  startRun(teamId: string, now: Date): string {
    const id = randomUUID();
    this.db.prepare("INSERT INTO sync_runs (id, team_id, started_at, status) VALUES (?, ?, ?, 'running')").run(id, teamId, now.toISOString());
    return id;
  }

  finishRun(id: string, status: 'done' | 'failed', warnings: RunRow['warnings'], truncated: boolean, now: Date): void {
    this.db.prepare('UPDATE sync_runs SET status = ?, finished_at = ?, warnings_json = ?, truncated = ? WHERE id = ?').run(status, now.toISOString(), JSON.stringify(warnings), truncated ? 1 : 0, id);
  }

  getRun(id: string): RunRow | undefined {
    return this.mapRun(this.db.prepare('SELECT * FROM sync_runs WHERE id = ?').get(id) as Record<string, SqlValue> | undefined);
  }

  lastRun(teamId: string): RunRow | undefined {
    return this.mapRun(this.db.prepare("SELECT * FROM sync_runs WHERE team_id = ? AND status <> 'running' ORDER BY started_at DESC LIMIT 1").get(teamId) as Record<string, SqlValue> | undefined);
  }

  private mapRun(r: Record<string, SqlValue> | undefined): RunRow | undefined {
    return (
      r && {
        id: r.id as string,
        teamId: r.team_id as string,
        startedAt: r.started_at as string,
        finishedAt: r.finished_at as string | null,
        status: r.status as RunRow['status'],
        warnings: JSON.parse(r.warnings_json as string) as RunRow['warnings'],
        truncated: r.truncated === 1,
      }
    );
  }
}
