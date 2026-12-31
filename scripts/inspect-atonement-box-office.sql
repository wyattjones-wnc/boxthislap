-- Read-only inspection of the exact undrafted film discussed in the task.
SELECT id, year, title, tmdb_id, movie_identity_json, box_office_mojo_url,
       box_office_mojo_release_id, box_office_mojo_verified,
       letterboxd_url, rotten_tomatoes_url
FROM fantasy_office_movies
WHERE id = '2026-undrafted-95625009-ac45-4fca-a4ae-a9a20e43f76d'
  AND year = 2026 AND undrafted = 1 AND tmdb_id = 1484085;
SELECT movie_id, metric, automatic_value, manual_override, frozen_value,
       source_url, status, last_error_type, last_error_message
FROM fantasy_office_metrics
WHERE movie_id = '2026-undrafted-95625009-ac45-4fca-a4ae-a9a20e43f76d'
  AND metric IN ('domestic_gross', 'number_one_weekends');
