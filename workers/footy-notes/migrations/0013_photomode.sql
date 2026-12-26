-- New, empty tables only. No existing-media scans or backfills.
CREATE TABLE photomode_games (id TEXT PRIMARY KEY, name TEXT NOT NULL, public_count INTEGER NOT NULL DEFAULT 0);
CREATE INDEX photomode_games_public ON photomode_games(public_count, name);
CREATE TABLE photomode_photos (
 id TEXT PRIMARY KEY, owner TEXT NOT NULL, source_hash TEXT NOT NULL,
 game_id TEXT NOT NULL REFERENCES photomode_games(id), title TEXT NOT NULL DEFAULT '',
 alt TEXT NOT NULL DEFAULT '', platform TEXT NOT NULL DEFAULT '', captured TEXT NOT NULL,
 imported TEXT NOT NULL, tags TEXT NOT NULL DEFAULT '[]', spoiler INTEGER NOT NULL DEFAULT 0,
 featured INTEGER NOT NULL DEFAULT 0, orientation TEXT NOT NULL,
 state TEXT NOT NULL DEFAULT 'preparing' CHECK(state IN ('preparing','uploading','private','published','deleting')),
 upload_started TEXT,
 thumb_bytes INTEGER NOT NULL, display_bytes INTEGER NOT NULL,
 width INTEGER NOT NULL, height INTEGER NOT NULL,
 UNIQUE(owner, source_hash)
);
CREATE INDEX photomode_public_date ON photomode_photos(state, captured, id);
CREATE INDEX photomode_game_date ON photomode_photos(state, game_id, captured, id);
CREATE INDEX photomode_orientation_date ON photomode_photos(state, orientation, captured, id);
CREATE INDEX photomode_featured_date ON photomode_photos(state, featured, captured, id);
CREATE INDEX photomode_owner_date ON photomode_photos(owner, state, captured, id);
CREATE TABLE photomode_tags (photo_id TEXT NOT NULL REFERENCES photomode_photos(id) ON DELETE CASCADE, tag TEXT NOT NULL, PRIMARY KEY(photo_id, tag));
CREATE INDEX photomode_tags_lookup ON photomode_tags(tag, photo_id);
CREATE TRIGGER photomode_publish AFTER UPDATE OF state,game_id ON photomode_photos WHEN OLD.state<>NEW.state OR OLD.game_id<>NEW.game_id BEGIN
 UPDATE photomode_games SET public_count=public_count-1 WHERE id=OLD.game_id AND OLD.state='published';
 UPDATE photomode_games SET public_count=public_count+1 WHERE id=NEW.game_id AND NEW.state='published';
END;
CREATE TRIGGER photomode_remove AFTER DELETE ON photomode_photos WHEN OLD.state='published' BEGIN
 UPDATE photomode_games SET public_count=public_count-1 WHERE id=OLD.game_id;
END;
