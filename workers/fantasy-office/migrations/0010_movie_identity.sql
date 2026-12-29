ALTER TABLE fantasy_office_movies ADD COLUMN tmdb_id INTEGER;
ALTER TABLE fantasy_office_movies ADD COLUMN movie_identity_json TEXT NOT NULL DEFAULT '{}';
