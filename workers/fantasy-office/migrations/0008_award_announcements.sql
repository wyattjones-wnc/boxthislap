-- Only four existing nomination rows were present when this migration was reviewed.
ALTER TABLE fantasy_office_award_entries ADD COLUMN category_key TEXT NOT NULL DEFAULT '';
ALTER TABLE fantasy_office_award_entries ADD COLUMN nominee_key TEXT NOT NULL DEFAULT '';
UPDATE fantasy_office_award_entries SET category_key = COALESCE(category_id, 'name:' || lower(trim(category))), nominee_key = lower(trim(nominee));
CREATE UNIQUE INDEX fantasy_office_award_entries_identity ON fantasy_office_award_entries(year, movie_id, award_id, category_key, nominee_key) WHERE category_key <> '';
CREATE TABLE fantasy_office_award_events (
  id TEXT PRIMARY KEY,
  year INTEGER NOT NULL REFERENCES fantasy_office_seasons(year),
  award_id TEXT NOT NULL REFERENCES fantasy_office_award_types(id),
  category_id TEXT REFERENCES fantasy_office_award_categories(id),
  event_type TEXT NOT NULL CHECK (event_type IN ('nominee', 'winner')),
  event_date TEXT NOT NULL DEFAULT '',
  completed INTEGER NOT NULL DEFAULT 0 CHECK (completed IN (0, 1)),
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX fantasy_office_award_events_identity ON fantasy_office_award_events(year, award_id, COALESCE(category_id, ''), event_type);
CREATE INDEX fantasy_office_award_events_dates ON fantasy_office_award_events(year, event_date);
