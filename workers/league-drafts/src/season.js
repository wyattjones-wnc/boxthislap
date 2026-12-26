import { fail } from "./model.js";

export async function saveCompletedSeason(env, previous, next) {
  const source = `league-draft:${env.DRAFT_ENVIRONMENT}:${next.id}`;
  const existing = await env.DB.prepare(
    "SELECT imported_from FROM fantasy_office_seasons WHERE year = ?",
  )
    .bind(next.year)
    .first();
  if (existing)
    fail(
      409,
      "This season already has a roster. Manage the existing league instead of replacing it.",
    );
  if (next.picks.length !== next.schedule.length || !next.picks.length)
    fail(409, "Complete every draft pick before preparing the league.");
  const movies = next.picks.map((pick) => {
    const manager = next.participants.find(
      (entry) => entry.id === pick.managerId,
    );
    const option = next.options.find((entry) => entry.id === pick.optionId);
    const substitute = Boolean(pick.substitute);
    return {
      id: `${next.year}-draft-${next.id}-${pick.number}`,
      manager: manager.name,
      slot: substitute ? "Sub" : `D${pick.round}`,
      title: option?.name || pick.optionName,
      active: substitute ? 0 : 1,
      substitute: substitute ? 1 : 0,
      letterboxd: pick.sourceLinks?.letterboxd || "",
      rottenTomatoes: pick.sourceLinks?.rottenTomatoes || "",
      boxOfficeMojo: pick.sourceLinks?.boxOfficeMojo || "",
    };
  });
  const token = crypto.randomUUID();
  next.seasonReady = {
    year: next.year,
    source,
    token,
    preparedAt: new Date().toISOString(),
  };
  const guard =
    "EXISTS (SELECT 1 FROM league_drafts_state WHERE environment = ? AND id = ? AND revision = ? AND json_extract(state, '$.seasonReady.token') = ?)";
  const values = [env.DRAFT_ENVIRONMENT, next.id, next.revision, token];
  const statements = [
    env.DB.prepare(
      "UPDATE league_drafts_state SET state = ?, revision = ?, status = ?, updated_at = ? WHERE environment = ? AND id = ? AND revision = ? AND state = ? AND NOT EXISTS (SELECT 1 FROM fantasy_office_seasons WHERE year = ?)",
    ).bind(
      JSON.stringify(next),
      next.revision,
      next.status,
      next.seasonReady.preparedAt,
      env.DRAFT_ENVIRONMENT,
      previous.id,
      previous.revision,
      JSON.stringify(previous),
      next.year,
    ),
    env.DB.prepare(
      `INSERT INTO fantasy_office_seasons (year, status, imported_from) SELECT ?, 'active', ? WHERE ${guard}`,
    ).bind(next.year, source, ...values),
    env.DB.prepare(
      `INSERT INTO fantasy_office_movies (id, year, manager_name, draft_number, title, active, substitute, letterboxd_url, letterboxd_verified, rotten_tomatoes_url, rotten_tomatoes_verified, box_office_mojo_url, box_office_mojo_verified)
      SELECT json_extract(value, '$.id'), ?, json_extract(value, '$.manager'), json_extract(value, '$.slot'), json_extract(value, '$.title'), json_extract(value, '$.active'), json_extract(value, '$.substitute'), json_extract(value, '$.letterboxd'), json_extract(value, '$.letterboxd') <> '', json_extract(value, '$.rottenTomatoes'), json_extract(value, '$.rottenTomatoes') <> '', json_extract(value, '$.boxOfficeMojo'), json_extract(value, '$.boxOfficeMojo') <> '' FROM json_each(?) WHERE ${guard}`,
    ).bind(next.year, JSON.stringify(movies), ...values),
    env.DB.prepare(
      `INSERT INTO fantasy_office_award_rules (year, award_id, nomination_points, winner_points) SELECT ?, award_id, nomination_points, winner_points FROM fantasy_office_award_rules WHERE year = 2026 AND ${guard}`,
    ).bind(next.year, ...values),
    env.DB.prepare(
      `INSERT INTO fantasy_office_award_category_rules (year, category_id, point_class, nomination_points, winner_points) SELECT ?, category_id, point_class, nomination_points, winner_points FROM fantasy_office_award_category_rules WHERE year = 2026 AND ${guard}`,
    ).bind(next.year, ...values),
    env.DB.prepare(
      `INSERT INTO fantasy_office_audit_log (year, actor_manager_id, action, details_json) SELECT ?, ?, 'prepare_draft_season', ? WHERE ${guard}`,
    ).bind(
      next.year,
      next.audit.at(-1)?.actor || "",
      JSON.stringify({ source, movies: movies.length }),
      ...values,
    ),
  ];
  const results = await env.DB.batch(statements);
  return Number(results[0].meta.changes) === 1;
}
