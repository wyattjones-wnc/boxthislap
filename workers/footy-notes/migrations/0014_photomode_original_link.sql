-- Metadata-only nullable column; no image scans, backfills, or indexes.
ALTER TABLE photomode_photos ADD COLUMN original_url TEXT;
