CREATE TABLE IF NOT EXISTS watch_labels (
  id TEXT PRIMARY KEY,
  manager_id TEXT NOT NULL,
  name TEXT NOT NULL COLLATE NOCASE,
  UNIQUE(manager_id, name)
);
CREATE TABLE IF NOT EXISTS watch_label_entries (
  manager_id TEXT NOT NULL,
  label_id TEXT NOT NULL REFERENCES watch_labels(id) ON DELETE CASCADE,
  watch_id TEXT NOT NULL,
  PRIMARY KEY(manager_id, label_id, watch_id)
);
