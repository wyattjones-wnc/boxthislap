CREATE TABLE fantasy_office_award_categories (
  id TEXT PRIMARY KEY,
  award_id TEXT NOT NULL REFERENCES fantasy_office_award_types(id),
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  UNIQUE (award_id, name)
);
CREATE TABLE fantasy_office_award_category_rules (
  year INTEGER NOT NULL REFERENCES fantasy_office_seasons(year),
  category_id TEXT NOT NULL REFERENCES fantasy_office_award_categories(id),
  point_class TEXT NOT NULL DEFAULT '',
  nomination_points REAL CHECK (nomination_points IS NULL OR nomination_points >= 0),
  winner_points REAL CHECK (winner_points IS NULL OR winner_points >= 0),
  PRIMARY KEY (year, category_id)
);
ALTER TABLE fantasy_office_award_entries ADD COLUMN category_id TEXT REFERENCES fantasy_office_award_categories(id);
