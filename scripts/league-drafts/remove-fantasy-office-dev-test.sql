-- User-requested full prelaunch reset: return to Create draft with no setup.
-- Exact identity and revision guard protect other drafts and concurrent edits.
-- A local backup was saved before execution; this is not a migration.
DELETE FROM league_drafts_state
WHERE environment = 'dev'
  AND id = '613474b4-5701-402c-83e6-92ca258d847d'
  AND league = 'fantasy-office'
  AND year = 2027
  AND revision = 76
  AND status = 'setup'
  AND json_array_length(state, '$.picks') = 0;
