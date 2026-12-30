import { announcementStatements, saveAnnouncement } from "./award-events.js";
import {
  normalizeAwardText,
  sameNomination,
} from "../../../modules/fantasyOfficeAwardIdentity.js";
function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}
function text(value, label, required = true) {
  const result = String(value ?? "").trim();
  if ((required && !result) || result.length > 200)
    fail(400, `${label} is invalid.`);
  return result;
}
function points(value) {
  if (
    value === "" ||
    value === null ||
    value === undefined ||
    typeof value === "boolean"
  )
    fail(400, "Points are required.");
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0 || number > 1000000)
    fail(400, "Points must be a nonnegative number.");
  return number;
}
export async function readAwards(env, year, { undrafted = false } = {}) {
  const [types, rules, entries, categoryQuery, eventQuery] = await Promise.all([
    env.DB.prepare(
      "SELECT id, name FROM fantasy_office_award_types ORDER BY name, id",
    ).all(),
    env.DB.prepare(
      "SELECT award_id AS awardId, nomination_points AS nominationPoints, winner_points AS winnerPoints FROM fantasy_office_award_rules WHERE year = ?",
    )
      .bind(year)
      .all(),
    env.DB.prepare(
      "SELECT e.id, e.movie_id AS movieId, e.award_id AS awardId, e.category_id AS categoryId, e.category, e.nominee, e.winner FROM fantasy_office_award_entries e JOIN fantasy_office_movies m ON m.id = e.movie_id AND m.year = e.year WHERE e.year = ? AND m.undrafted = ? ORDER BY e.created_at, e.id",
    )
      .bind(year, undrafted ? 1 : 0)
      .all(),
    env.DB.prepare(
      "SELECT c.id, c.award_id AS awardId, c.name, r.point_class AS pointClass, r.nomination_points AS nominationPoints, r.winner_points AS winnerPoints FROM fantasy_office_award_categories c JOIN fantasy_office_award_category_rules r ON r.category_id = c.id WHERE r.year = ? ORDER BY c.name, c.id",
    )
      .bind(year)
      .all(),
    env.DB.prepare(
      "SELECT id, award_id AS awardId, category_id AS categoryId, event_type AS eventType, event_date AS eventDate, completed FROM fantasy_office_award_events WHERE year = ? ORDER BY event_date, event_type, id",
    )
      .bind(year)
      .all(),
  ]);
  const catalog = (types.results || []).map((type) => ({
    ...type,
    categories: (categoryQuery.results || []).filter(
      (category) => category.awardId === type.id,
    ),
    ...(rules.results || []).find((rule) => rule.awardId === type.id),
  }));
  return {
    scope: undrafted ? "undrafted" : "drafted",
    catalog,
    events: (eventQuery.results || []).map((event) => ({
      ...event,
      completed: Boolean(event.completed),
    })),
    entries: (entries.results || []).map((entry) => {
      const award = catalog.find((type) => type.id === entry.awardId);
      const category = award.categories.find(
        (category) => category.id === entry.categoryId,
      );
      const rule = category || award;
      return {
        ...entry,
        category: category?.name || entry.category,
        winner: Boolean(entry.winner),
        points: entry.winner ? rule.winnerPoints : rule.nominationPoints,
      };
    }),
  };
}
export async function saveAward(
  env,
  year,
  resource,
  id,
  body,
  actor,
  remove = false,
) {
  const season = await env.DB.prepare(
    "SELECT status FROM fantasy_office_seasons WHERE year = ?",
  )
    .bind(year)
    .first();
  if (!season) fail(404, "Season was not found.");
  if (["complete", "frozen"].includes(season.status)) {
    if (resource !== "award-entries") fail(409, "This season is locked.");
    if (id) {
      const existing = await env.DB.prepare(
        "SELECT m.undrafted FROM fantasy_office_award_entries e JOIN fantasy_office_movies m ON m.id = e.movie_id WHERE e.id = ? AND e.year = ?",
      )
        .bind(id, year)
        .first();
      if (!existing?.undrafted) fail(409, "This season is locked.");
    }
    if (!remove) {
      const movie = await env.DB.prepare(
        "SELECT undrafted FROM fantasy_office_movies WHERE id = ? AND year = ?",
      )
        .bind(String(body?.movieId || ""), year)
        .first();
      if (!movie?.undrafted) fail(409, "This season is locked.");
    }
  }
  if (resource === "award-events")
    return saveAnnouncement(env, year, id, body, actor);
  if (resource === "award-categories") {
    if (remove) return deleteCategory(env, year, id, actor);
    const awardId = text(body.awardId, "Organization");
    let name = text(body.name, "Award name");
    const nominationPoints =
      body.nominationPoints === null ? null : points(body.nominationPoints);
    const winnerPoints =
      body.winnerPoints === null ? null : points(body.winnerPoints);
    if (nominationPoints === null && winnerPoints === null)
      fail(400, "Enable at least one award outcome.");
    if (
      !(await env.DB.prepare(
        "SELECT award_id FROM fantasy_office_award_rules WHERE year = ? AND award_id = ?",
      )
        .bind(year, awardId)
        .first())
    )
      fail(400, "Configure this organization for this season first.");
    if (id) {
      const existing = await env.DB.prepare(
        "SELECT award_id FROM fantasy_office_award_categories WHERE id = ?",
      )
        .bind(id)
        .first();
      if (!existing) fail(404, "Award was not found.");
      if (existing.award_id !== awardId)
        fail(400, "An award cannot move to another organization.");
    }
    if (id && (nominationPoints === null || winnerPoints === null)) {
      const used = await env.DB.prepare(
        "SELECT id FROM fantasy_office_award_entries WHERE year = ? AND category_id = ? AND winner = ? LIMIT 1",
      )
        .bind(year, id, nominationPoints === null ? 0 : 1)
        .first();
      if (used)
        fail(
          409,
          "Existing nominations use this outcome. Update those entries first.",
        );
    }
    const duplicate = await env.DB.prepare(
      "SELECT id, name FROM fantasy_office_award_categories WHERE award_id = ? AND name = ? COLLATE NOCASE",
    )
      .bind(awardId, name)
      .first();
    if (duplicate && duplicate.id !== id) {
      const configured = await env.DB.prepare(
        "SELECT category_id FROM fantasy_office_award_category_rules WHERE year = ? AND category_id = ?",
      )
        .bind(year, duplicate.id)
        .first();
      if (id || configured)
        fail(409, "This organization already has an award with that name.");
      // A removed season rule can be restored without creating or renaming
      // the shared category used by other years.
      id = duplicate.id;
      name = duplicate.name;
    }
    id ||= crypto.randomUUID();
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO fantasy_office_award_categories (id, award_id, name) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name",
      ).bind(id, awardId, name),
      env.DB.prepare(
        "INSERT INTO fantasy_office_award_category_rules (year, category_id, nomination_points, winner_points) VALUES (?, ?, ?, ?) ON CONFLICT(year, category_id) DO UPDATE SET nomination_points = excluded.nomination_points, winner_points = excluded.winner_points",
      ).bind(year, id, nominationPoints, winnerPoints),
      ...(await announcementStatements(env, year, awardId, id, body)),
      audit(env, year, actor, "save_award_category", {
        id,
        awardId,
        name,
        nominationPoints,
        winnerPoints,
        nomineeDate: body.nomineeDate,
        winnerDate: body.winnerDate,
      }),
    ]);
    return { id };
  }
  if (resource === "award-types") {
    const name = text(body.name, "Award name");
    const nominationPoints = points(body.nominationPoints);
    const winnerPoints = points(body.winnerPoints);
    const sameName = await env.DB.prepare(
      "SELECT id FROM fantasy_office_award_types WHERE name = ? COLLATE NOCASE",
    )
      .bind(name)
      .first();
    if (sameName && sameName.id !== id)
      fail(409, "An award with this name already exists.");
    if (id) {
      if (
        !(await env.DB.prepare(
          "SELECT id FROM fantasy_office_award_types WHERE id = ?",
        )
          .bind(id)
          .first())
      )
        fail(404, "Award was not found.");
    } else id = crypto.randomUUID();
    // Rules and identity are updated atomically; the ID never comes from a display name.
    const statements = [
      env.DB.prepare(
        "INSERT INTO fantasy_office_award_types (id, name) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name, updated_at = CURRENT_TIMESTAMP",
      ).bind(id, name),
      env.DB.prepare(
        "INSERT INTO fantasy_office_award_rules (year, award_id, nomination_points, winner_points) VALUES (?, ?, ?, ?) ON CONFLICT(year, award_id) DO UPDATE SET nomination_points = excluded.nomination_points, winner_points = excluded.winner_points",
      ).bind(year, id, nominationPoints, winnerPoints),
      ...(await announcementStatements(env, year, id, null, body)),
      audit(env, year, actor, "save_award_type", {
        id,
        name,
        nominationPoints,
        winnerPoints,
        nomineeDate: body.nomineeDate,
        winnerDate: body.winnerDate,
      }),
    ];
    await env.DB.batch(statements);
  } else {
    if (
      id &&
      !(await env.DB.prepare(
        "SELECT id FROM fantasy_office_award_entries WHERE id = ? AND year = ?",
      )
        .bind(id, year)
        .first())
    )
      fail(404, "Entry was not found.");
    if (remove) {
      await env.DB.batch([
        env.DB.prepare(
          "DELETE FROM fantasy_office_award_entries WHERE id = ? AND year = ?",
        ).bind(id, year),
        audit(env, year, actor, "delete_award_entry", { id }),
      ]);
      return { id };
    }
    const movieId = text(body.movieId, "Movie");
    const awardId = text(body.awardId, "Award");
    let category = text(body.category, "Category", false);
    let categoryId = null;
    const nominee = text(body.nominee, "Nominee", false)
      .normalize("NFKC")
      .replace(/\s+/gu, " ");
    if (typeof body.winner !== "boolean")
      fail(400, "Winner must be true or false.");
    if (
      !(await env.DB.prepare(
        "SELECT id FROM fantasy_office_movies WHERE id = ? AND year = ?",
      )
        .bind(movieId, year)
        .first())
    )
      fail(400, "Select a movie from this season.");
    if (
      !(await env.DB.prepare(
        "SELECT award_id FROM fantasy_office_award_rules WHERE year = ? AND award_id = ?",
      )
        .bind(year, awardId)
        .first())
    )
      fail(400, "Configure this award's points for this season first.");
    const categoryRules = await env.DB.prepare(
      "SELECT c.id, c.name, r.nomination_points, r.winner_points FROM fantasy_office_award_categories c JOIN fantasy_office_award_category_rules r ON r.category_id = c.id WHERE c.award_id = ? AND r.year = ?",
    )
      .bind(awardId, year)
      .all();
    if (categoryRules.results?.length) {
      const selected = categoryRules.results.find(
        (rule) => rule.id === body.categoryId,
      );
      if (!selected) fail(400, "Select a category for this award giver.");
      if (
        (body.winner ? selected.winner_points : selected.nomination_points) ===
        null
      )
        fail(400, "This category does not support that outcome.");
      categoryId = selected.id;
      category = selected.name;
    } else if (body.categoryId)
      fail(400, "Category is not configured for this award giver and season.");
    const existingEntries = await env.DB.prepare(
      "SELECT id, movie_id AS movieId, award_id AS awardId, category_id AS categoryId, category, nominee FROM fantasy_office_award_entries WHERE year = ? AND movie_id = ? AND award_id = ?",
    )
      .bind(year, movieId, awardId)
      .all();
    if (
      (existingEntries.results || []).some(
        (entry) =>
          entry.id !== id &&
          sameNomination(entry, {
            movieId,
            awardId,
            categoryId,
            category,
            nominee,
          }),
      )
    )
      fail(
        409,
        "This nomination already exists. Use a different nominee for another nomination in the same category.",
      );
    const categoryKey = categoryId || `name:${normalizeAwardText(category)}`;
    const nomineeKey = normalizeAwardText(nominee);
    id ||= crypto.randomUUID();
    try {
      await env.DB.batch([
        env.DB.prepare(
          "INSERT INTO fantasy_office_award_entries (id, year, movie_id, award_id, category, category_id, nominee, winner, category_key, nominee_key) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET movie_id = excluded.movie_id, award_id = excluded.award_id, category = excluded.category, category_id = excluded.category_id, nominee = excluded.nominee, winner = excluded.winner, category_key = excluded.category_key, nominee_key = excluded.nominee_key, updated_at = CURRENT_TIMESTAMP",
        ).bind(
          id,
          year,
          movieId,
          awardId,
          category,
          categoryId,
          nominee,
          body.winner ? 1 : 0,
          categoryKey,
          nomineeKey,
        ),
        audit(env, year, actor, "save_award_entry", {
          id,
          movieId,
          awardId,
          category,
          categoryId,
          nominee,
          winner: body.winner,
        }),
      ]);
    } catch (error) {
      if (/UNIQUE constraint failed/i.test(String(error?.message)))
        fail(409, "This nomination already exists.");
      throw error;
    }
  }
  return { id };
}
function audit(env, year, actor, action, details) {
  return env.DB.prepare(
    "INSERT INTO fantasy_office_audit_log (year, actor_manager_id, action, details_json) VALUES (?, ?, ?, ?)",
  ).bind(year, actor, action, JSON.stringify(details));
}

async function deleteCategory(env, year, id, actor) {
  const category = await env.DB.prepare(
    "SELECT c.award_id, c.name FROM fantasy_office_award_categories c JOIN fantasy_office_award_category_rules r ON r.category_id = c.id WHERE r.year = ? AND c.id = ?",
  )
    .bind(year, id)
    .first();
  if (!category) fail(404, "This category is not configured for this season.");
  // Apply the same guard to every statement in the atomic batch, including
  // legacy nominations saved before category IDs were available.
  const unused =
    "NOT EXISTS (SELECT 1 FROM fantasy_office_award_entries WHERE year = ? AND (category_id = ? OR (category_id IS NULL AND award_id = ? AND lower(trim(category)) = lower(trim(?)))))";
  const guard = [year, id, category.award_id, category.name];
  const results = await env.DB.batch([
    env.DB.prepare(
      `DELETE FROM fantasy_office_award_events WHERE year = ? AND category_id = ? AND ${unused}`,
    ).bind(year, id, ...guard),
    env.DB.prepare(
      `INSERT INTO fantasy_office_audit_log (year, actor_manager_id, action, details_json) SELECT ?, ?, 'delete_award_category', ? WHERE EXISTS (SELECT 1 FROM fantasy_office_award_category_rules WHERE year = ? AND category_id = ?) AND ${unused}`,
    ).bind(
      year,
      actor,
      JSON.stringify({ id, awardId: category.award_id, name: category.name }),
      year,
      id,
      ...guard,
    ),
    env.DB.prepare(
      `DELETE FROM fantasy_office_award_category_rules WHERE year = ? AND category_id = ? AND ${unused}`,
    ).bind(year, id, ...guard),
  ]);
  const deleted = results[2]?.meta?.changes ?? results[2]?.changes;
  if (deleted !== 1)
    fail(
      409,
      "This category has nominations or has changed. Remove its nominations first, then try again.",
    );
  return { id, deleted: true };
}
