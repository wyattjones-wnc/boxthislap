CREATE TABLE IF NOT EXISTS site_features (
  channel TEXT PRIMARY KEY CHECK (channel IN ('dev', 'main')),
  league_presentations_public INTEGER NOT NULL DEFAULT 0 CHECK (league_presentations_public IN (0, 1)),
  presentation_urls TEXT NOT NULL DEFAULT '{}',
  revision INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL
);
