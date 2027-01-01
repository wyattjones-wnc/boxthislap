CREATE TABLE IF NOT EXISTS watch_seen_state (
  manager_id TEXT PRIMARY KEY,
  bits TEXT NOT NULL DEFAULT '',
  revision INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);
