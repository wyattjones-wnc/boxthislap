-- Authorized correction of a known wrong automatic baseline. Preserve the
-- administrator's replacement source, overrides, history and all other films.
INSERT INTO fantasy_office_audit_log (year, actor_manager_id, action, details_json)
SELECT 2026, 'maintenance', 'repair_atonement_domestic_baseline',
       json_object('movieId', m.id, 'metric', v.metric,
                   'oldAutomaticValue', v.automatic_value,
                   'manualOverride', v.manual_override, 'frozenValue', v.frozen_value,
                   'providedSourceUrl', m.box_office_mojo_url,
                   'providedReleaseId', m.box_office_mojo_release_id,
                   'sourceVerified', m.box_office_mojo_verified,
                   'oldLastAttemptAt', v.last_attempt_at,
                   'oldError', v.last_error_message,
                   'reason', 'User supplied a replacement source; allow the next collection to replace the incorrect 2007-film baseline')
FROM fantasy_office_movies m
JOIN fantasy_office_metrics v ON v.movie_id = m.id AND v.metric = 'domestic_gross'
WHERE m.id = '2026-undrafted-95625009-ac45-4fca-a4ae-a9a20e43f76d'
  AND m.year = 2026 AND m.undrafted = 1 AND m.tmdb_id = 1484085
  AND m.box_office_mojo_url <> ''
  AND v.automatic_value = 50927067 AND v.last_error_type = 'SUSPICIOUS_DECREASE'
  AND NOT EXISTS (SELECT 1 FROM fantasy_office_audit_log WHERE year = 2026 AND action = 'repair_atonement_domestic_baseline');

UPDATE fantasy_office_metrics
SET automatic_value = NULL, status = 'not_available', last_success_at = '',
    consecutive_failures = 0, last_error_type = '', last_error_message = '',
    updated_at = CURRENT_TIMESTAMP
WHERE movie_id = '2026-undrafted-95625009-ac45-4fca-a4ae-a9a20e43f76d'
  AND metric = 'domestic_gross' AND automatic_value = 50927067
  AND last_error_type = 'SUSPICIOUS_DECREASE'
  AND EXISTS (
    SELECT 1 FROM fantasy_office_audit_log a JOIN fantasy_office_movies m
      ON m.id = json_extract(a.details_json, '$.movieId')
    WHERE a.year = 2026 AND a.action = 'repair_atonement_domestic_baseline'
      AND m.id = fantasy_office_metrics.movie_id AND m.year = 2026
      AND m.undrafted = 1 AND m.tmdb_id = 1484085
      AND m.box_office_mojo_url = json_extract(a.details_json, '$.providedSourceUrl')
      AND fantasy_office_metrics.last_attempt_at = json_extract(a.details_json, '$.oldLastAttemptAt')
  );
