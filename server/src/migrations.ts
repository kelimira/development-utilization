export const MIGRATIONS: string[] = [
  `CREATE TABLE teams (id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at TEXT NOT NULL);
   CREATE TABLE team_members (
     team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
     login TEXT NOT NULL,
     availability_pct INTEGER NOT NULL CHECK (availability_pct BETWEEN 1 AND 100),
     PRIMARY KEY (team_id, login)
   );
   CREATE INDEX idx_team_members_team ON team_members(team_id);
   CREATE TABLE work_items (id TEXT PRIMARY KEY, payload_json TEXT NOT NULL, updated_at TEXT NOT NULL);
   CREATE TABLE item_links (
     login TEXT NOT NULL,
     item_id TEXT NOT NULL,
     role TEXT NOT NULL CHECK (role IN ('authored','assigned','reviewed')),
     PRIMARY KEY (login, item_id, role)
   );
   CREATE INDEX idx_item_links_login ON item_links(login);
   CREATE TABLE sync_coverage (login TEXT NOT NULL, week_start TEXT NOT NULL, fetched_at TEXT NOT NULL, UNIQUE (login, week_start));
   CREATE TABLE sync_runs (
     id TEXT PRIMARY KEY,
     team_id TEXT NOT NULL,
     started_at TEXT NOT NULL,
     finished_at TEXT,
     status TEXT NOT NULL CHECK (status IN ('running','done','failed')),
     warnings_json TEXT NOT NULL DEFAULT '[]',
     truncated INTEGER NOT NULL DEFAULT 0
   );
   CREATE INDEX idx_sync_runs_team ON sync_runs(team_id, started_at DESC);
   CREATE TABLE sessions (
     token_hash TEXT PRIMARY KEY,
     created_at INTEGER NOT NULL,
     last_seen_at INTEGER NOT NULL,
     expires_at INTEGER NOT NULL
   );
   CREATE INDEX idx_sessions_expires ON sessions(expires_at);`,
];
