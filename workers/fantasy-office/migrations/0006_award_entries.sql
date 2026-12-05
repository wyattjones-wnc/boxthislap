-- Award identity is independent of its display name and season-specific scoring.
CREATE TABLE fantasy_office_award_types (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK (length(trim(name)) > 0),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE fantasy_office_award_rules (
  year INTEGER NOT NULL REFERENCES fantasy_office_seasons(year),
  award_id TEXT NOT NULL REFERENCES fantasy_office_award_types(id),
  nomination_points REAL NOT NULL CHECK (nomination_points >= 0),
  winner_points REAL NOT NULL CHECK (winner_points >= 0),
  PRIMARY KEY (year, award_id)
);
CREATE TABLE fantasy_office_award_entries (
  id TEXT PRIMARY KEY,
  year INTEGER NOT NULL,
  movie_id TEXT NOT NULL REFERENCES fantasy_office_movies(id),
  award_id TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT '',
  nominee TEXT NOT NULL DEFAULT '',
  winner INTEGER NOT NULL DEFAULT 0 CHECK (winner IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (year, award_id) REFERENCES fantasy_office_award_rules(year, award_id),
  UNIQUE (year, movie_id, award_id, category, nominee)
);
CREATE INDEX fantasy_office_award_entries_year_movie ON fantasy_office_award_entries(year, movie_id);
