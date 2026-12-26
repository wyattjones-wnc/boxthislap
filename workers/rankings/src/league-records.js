const fields = new Set([
  "ID",
  "Name",
  "League",
  "Year",
  "Type",
  "DraftCompleted",
  "IsCompleted",
  "Priority",
  "Due Date",
  "Target Page",
  "Target URL",
  "Winner Manager ID",
  "Award Image",
  "Winner",
]);
function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}
function normalize(records) {
  if (!Array.isArray(records) || records.length > 100)
    fail(400, "Invalid league details.");
  const ids = new Set();
  return records.map((record) => {
    if (!record || typeof record !== "object" || Array.isArray(record))
      fail(400, "Invalid league record.");
    const result = {};
    for (const [key, value] of Object.entries(record)) {
      if (!fields.has(key) || typeof value !== "string" || value.length > 1500)
        fail(400, "Invalid league field.");
      result[key] = value.trim();
    }
    if (
      !/^[a-zA-Z0-9_-]{1,80}$/.test(result.ID || "") ||
      ids.has(result.ID) ||
      !result.Name ||
      !result.League ||
      !/^\d{4}$/.test(result.Year || "")
    )
      fail(400, "League identity is required and must be unique.");
    ids.add(result.ID);
    for (const field of ["DraftCompleted", "IsCompleted"]) {
      if (!["TRUE", "FALSE"].includes(result[field]))
        fail(400, "Invalid league completion status.");
    }
    if (
      result["Winner Manager ID"] &&
      !/^[a-zA-Z0-9_-]{1,80}$/.test(result["Winner Manager ID"])
    )
      fail(400, "Invalid winning manager.");
    if (
      result["Award Image"] &&
      !/^[a-zA-Z0-9][a-zA-Z0-9._-]*\.(png|webp|jpe?g)$/i.test(
        result["Award Image"],
      )
    )
      fail(400, "Use a trophy image filename.");
    if (result["Target URL"]) {
      let url;
      try {
        url = new URL(result["Target URL"]);
      } catch {
        fail(400, "Invalid league URL.");
      }
      if (url.protocol !== "https:" || url.username || url.password)
        fail(400, "Use an HTTPS league URL.");
    }
    return result;
  });
}
export async function handleLeagueRecordsRequest({
  request,
  url,
  env,
  requireManager,
  readManagerCatalog,
  readBody,
}) {
  if (
    !["/api/league-records", "/api/admin/league-records"].includes(url.pathname)
  )
    return null;
  const admin = url.pathname.includes("/admin/");
  if (
    (!admin && request.method !== "GET") ||
    (admin && !["GET", "PUT"].includes(request.method))
  )
    fail(405, "Method not allowed.");
  const channel = url.searchParams.get("channel") || "main";
  if (!["main", "dev"].includes(channel)) fail(400, "Invalid site channel.");
  let actor;
  let managers;
  if (admin) {
    actor = await requireManager(request, env);
    if (String(actor.sub) !== String(env.LEAGUE_RECORDS_ADMIN_ID || "6"))
      fail(403, "Administrator access is required.");
  }
  const row = await env.DB.prepare(
    "SELECT records, revision FROM league_records WHERE channel = ?",
  )
    .bind(channel)
    .first();
  if (request.method === "GET")
    return {
      records: JSON.parse(row?.records || "[]"),
      revision: row?.revision || 0,
      initialized: Boolean(row),
    };
  if (channel !== "dev")
    fail(403, "League details are currently managed on dev.");
  if (!row) fail(409, "League details have not been migrated yet.");
  const body = await readBody(request);
  if (
    !Number.isSafeInteger(body?.expectedRevision) ||
    body.expectedRevision < 1
  )
    fail(400, "Invalid league revision.");
  const records = normalize(body.records);
  const previous = JSON.parse(row.records);
  // Editing details cannot silently delete a migrated league or change its identity.
  if (
    records.length !== previous.length ||
    previous.some(
      (old) =>
        !records.some(
          (record) =>
            record.ID === old.ID &&
            record.Name === old.Name &&
            record.League === old.League &&
            record.Year === old.Year,
        ),
    )
  )
    fail(400, "Preserve the existing league identities.");
  managers = await readManagerCatalog(env);
  for (const record of records) {
    const winner = record["Winner Manager ID"];
    const old = previous.find((entry) => entry.ID === record.ID);
    if (
      winner &&
      winner !== old?.["Winner Manager ID"] &&
      !managers.some((manager) => String(manager.id) === winner)
    )
      fail(400, "Choose an existing manager.");
  }
  const result = await env.DB.prepare(
    "UPDATE league_records SET records = ?, revision = revision + 1, updated_at = ?, updated_by = ? WHERE channel = ? AND revision = ?",
  )
    .bind(
      JSON.stringify(records),
      new Date().toISOString(),
      String(actor.sub),
      channel,
      body.expectedRevision,
    )
    .run();
  if (result.meta.changes !== 1)
    fail(
      409,
      "League details changed in another session. Reload before saving again.",
    );
  return { records, revision: body.expectedRevision + 1, initialized: true };
}
