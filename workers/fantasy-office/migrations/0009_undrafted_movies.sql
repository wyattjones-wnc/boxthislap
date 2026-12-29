ALTER TABLE fantasy_office_movies ADD COLUMN undrafted INTEGER NOT NULL DEFAULT 0 CHECK (undrafted IN (0, 1));
