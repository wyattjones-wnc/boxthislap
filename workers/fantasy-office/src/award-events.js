function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}
export function validateAnnouncementDate(value) {
  if (value === "") return "";
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    fail(400, "Use a valid announcement date.");
  const parsed = new Date(`${value}T00:00:00Z`);
  if (
    !Number.isFinite(parsed.valueOf()) ||
    parsed.toISOString().slice(0, 10) !== value
  )
    fail(400, "Use a valid announcement date.");
  return value;
}
async function findEvent(env, year, awardId, categoryId, type) {
  return env.DB.prepare(
    "SELECT id, event_date, completed FROM fantasy_office_award_events WHERE year = ? AND award_id = ? AND COALESCE(category_id, '') = ? AND event_type = ?",
  )
    .bind(year, awardId, categoryId || "", type)
    .first();
}
export async function announcementStatements(
  env,
  year,
  awardId,
  categoryId,
  body,
) {
  const statements = [];
  for (const [type, field] of [
    ["nominee", "nomineeDate"],
    ["winner", "winnerDate"],
  ]) {
    if (body[field] === undefined) continue;
    const date = validateAnnouncementDate(body[field]);
    const existing = await findEvent(env, year, awardId, categoryId, type);
    if ((!date && !existing) || existing?.event_date === date) continue;
    statements.push(
      env.DB.prepare(
        "INSERT INTO fantasy_office_award_events (id, year, award_id, category_id, event_type, event_date, completed) VALUES (?, ?, ?, ?, ?, ?, 0) ON CONFLICT(id) DO UPDATE SET event_date = excluded.event_date, completed = 0, updated_at = CURRENT_TIMESTAMP",
      ).bind(
        existing?.id || crypto.randomUUID(),
        year,
        awardId,
        categoryId || null,
        type,
        date,
      ),
    );
  }
  return statements;
}
export async function saveAnnouncement(env, year, id, body, actor) {
  const existing = id
    ? await env.DB.prepare(
        "SELECT id, award_id, category_id, event_type, event_date, completed FROM fantasy_office_award_events WHERE id = ? AND year = ?",
      )
        .bind(id, year)
        .first()
    : null;
  if (id && !existing) fail(404, "Announcement was not found.");
  const awardId = body.awardId ?? existing?.award_id;
  const categoryId =
    body.categoryId === undefined
      ? existing?.category_id || null
      : body.categoryId || null;
  if (categoryId !== null && typeof categoryId !== "string")
    fail(400, "Select a valid award.");
  const type = body.eventType ?? existing?.event_type;
  if (typeof awardId !== "string" || !["nominee", "winner"].includes(type))
    fail(400, "Select an organization and an announcement type.");
  if (
    existing &&
    (awardId !== existing.award_id ||
      categoryId !== existing.category_id ||
      type !== existing.event_type)
  )
    fail(400, "Announcement identity cannot be changed.");
  if (
    !(await env.DB.prepare(
      "SELECT award_id FROM fantasy_office_award_rules WHERE year = ? AND award_id = ?",
    )
      .bind(year, awardId)
      .first())
  )
    fail(400, "Organization is not configured for this season.");
  if (
    categoryId &&
    !(await env.DB.prepare(
      "SELECT c.id FROM fantasy_office_award_categories c JOIN fantasy_office_award_category_rules r ON r.category_id = c.id WHERE c.id = ? AND c.award_id = ? AND r.year = ?",
    )
      .bind(categoryId, awardId, year)
      .first())
  )
    fail(400, "Award is not configured for this organization and season.");
  const date = validateAnnouncementDate(
    body.eventDate === undefined ? existing?.event_date : body.eventDate,
  );
  if (body.completed !== undefined && typeof body.completed !== "boolean")
    fail(400, "Completed must be true or false.");
  const completed =
    body.completed ??
    (existing?.event_date === date ? Boolean(existing.completed) : false);
  if (completed && !date)
    fail(400, "Set a date before marking the announcement entered.");
  const duplicate = await findEvent(env, year, awardId, categoryId, type);
  if (duplicate && duplicate.id !== id)
    fail(409, "This announcement already exists. Edit its existing date.");
  id ||= crypto.randomUUID();
  try {
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO fantasy_office_award_events (id, year, award_id, category_id, event_type, event_date, completed) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET event_date = excluded.event_date, completed = excluded.completed, updated_at = CURRENT_TIMESTAMP",
      ).bind(id, year, awardId, categoryId, type, date, completed ? 1 : 0),
      env.DB.prepare(
        "INSERT INTO fantasy_office_audit_log (year, actor_manager_id, action, details_json) VALUES (?, ?, 'save_award_announcement', ?)",
      ).bind(
        year,
        actor,
        JSON.stringify({
          id,
          awardId,
          categoryId,
          eventType: type,
          eventDate: date,
          completed,
        }),
      ),
    ]);
  } catch (error) {
    if (/UNIQUE constraint failed/i.test(String(error?.message)))
      fail(409, "This announcement already exists. Edit its existing date.");
    throw error;
  }
  return { id };
}
