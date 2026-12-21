-- One-time reset of the four-pick Fantasy Office 2027 dev test.
-- Revision guard makes reruns harmless and rejects concurrent draft changes.
-- Preserve configuration, resources, preferences, and retry receipts. Archive
-- removed picks in the audit trail and discard obsolete notification events.
UPDATE league_drafts_state
SET state = json_set(
      state,
      '$.revision', revision + 1,
      '$.status', 'setup',
      '$.reason', '',
      '$.picks', json('[]'),
      '$.events', json('[]'),
      '$.turnToken', lower(hex(randomblob(16))),
      '$.audit[#]', json_object(
        'revision', revision + 1,
        'action', 'dev-test-reset',
        'actor', 'maintenance',
        'reason', 'User-requested fresh test before launch; return to setup.',
        'at', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
        'previousStatus', status,
        'previousPicks', json_extract(state, '$.picks')
      )
    ),
    revision = revision + 1,
    status = 'setup',
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE environment = 'dev'
  AND id = '613474b4-5701-402c-83e6-92ca258d847d'
  AND league = 'fantasy-office'
  AND year = 2027
  AND revision = 74
  AND status = 'active'
  AND json_array_length(state, '$.picks') = 4;
