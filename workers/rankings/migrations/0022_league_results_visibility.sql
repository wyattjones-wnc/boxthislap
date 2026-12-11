CREATE TABLE IF NOT EXISTS league_results_visibility (
  channel TEXT PRIMARY KEY CHECK (channel IN ('dev', 'main')),
  visibility TEXT NOT NULL DEFAULT '{}',
  revision INTEGER NOT NULL DEFAULT 0
);
