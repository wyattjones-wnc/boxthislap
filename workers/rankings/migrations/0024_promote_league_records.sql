-- Initialize production from the current saved dev metadata, once.
-- Primary-key lookup: at most one source row and one destination row.
-- Never replace subsequent production administrator edits on a rerun.
INSERT INTO league_records (channel, records, revision, updated_at, updated_by)
SELECT 'main', records, 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'dev-to-main-promotion'
FROM league_records
WHERE channel = 'dev'
ON CONFLICT(channel) DO NOTHING;
