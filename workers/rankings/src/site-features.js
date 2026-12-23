const presentationIds = new Set(["fantasy-critic-2026", "fantasy-office-2026"]);
function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}
function normalize(body) {
  if (
    !body ||
    typeof body.leaguePresentationsPublic !== "boolean" ||
    !Number.isSafeInteger(body.expectedRevision) ||
    body.expectedRevision < 0 ||
    !body.presentations ||
    typeof body.presentations !== "object" ||
    Array.isArray(body.presentations)
  )
    fail(400, "Invalid presentation settings.");
  const presentations = {};
  for (const [id, value] of Object.entries(body.presentations)) {
    if (
      !presentationIds.has(id) ||
      typeof value !== "string" ||
      value.length > 1500
    )
      fail(400, "Invalid presentation link.");
    if (!value.trim()) continue;
    let url;
    try {
      url = new URL(value.trim());
    } catch {
      fail(400, "Use a direct HTTPS PowerPoint or Keynote file link.");
    }
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      !/\.(pptx|ppsx|key)$/i.test(url.pathname)
    )
      fail(400, "Use a direct HTTPS .pptx, .ppsx, or .key file link.");
    presentations[id] = url.href;
  }
  if (body.leaguePresentationsPublic && !Object.keys(presentations).length)
    fail(400, "Add a presentation file link before enabling public access.");
  return {
    leaguePresentationsPublic: body.leaguePresentationsPublic,
    presentations,
    expectedRevision: body.expectedRevision,
  };
}
async function readSettings(env, channel, admin) {
  const row = await env.DB.prepare(
    "SELECT league_presentations_public, presentation_urls, revision FROM site_features WHERE channel = ?",
  )
    .bind(channel)
    .first();
  const enabled = Boolean(row?.league_presentations_public);
  return {
    leaguePresentationsPublic: enabled,
    presentations:
      admin || enabled ? JSON.parse(row?.presentation_urls || "{}") : {},
    ...(admin ? { revision: row?.revision || 0 } : {}),
  };
}
export async function handleSiteFeaturesRequest({
  request,
  url,
  env,
  requireManager,
  readManagerCatalog,
  readBody,
}) {
  if (
    ["/api/league-results", "/api/admin/league-results"].includes(url.pathname)
  ) {
    const admin = url.pathname.includes("/admin/");
    if (
      (!admin && request.method !== "GET") ||
      (admin && !["GET", "PUT"].includes(request.method))
    )
      fail(405, "Method not allowed.");
    if (admin) {
      const actor = await requireManager(request, env);
      const manager = (await readManagerCatalog(env)).find(
        (entry) => String(entry.id) === String(actor.sub),
      );
      if (
        ![manager?.name, manager?.displayName].some(
          (name) =>
            String(name || "")
              .trim()
              .toLowerCase()
              .split(/\s+/)[0] === "wyatt",
        )
      )
        fail(403, "Administrator access is required.");
    }
    const channel = url.searchParams.get("channel") || "main";
    if (!["dev", "main"].includes(channel)) fail(400, "Invalid site channel.");
    if (request.method === "GET") {
      const row = await env.DB.prepare(
        "SELECT visibility, revision FROM league_results_visibility WHERE channel = ?",
      )
        .bind(channel)
        .first();
      return {
        visibility: JSON.parse(row?.visibility || "{}"),
        revision: row?.revision || 0,
      };
    }
    const body = await readBody(request);
    const ids = new Set([
      "world-cup",
      "formula-1-2024",
      "formula-1-2025",
      "formula-1-2026",
      "fantasy-critic-2025",
      "fantasy-critic-2026",
      "fantasy-office-2025",
      "fantasy-office-2026",
    ]);
    for (const id of [...ids]) ids.add(`${id}-awards`);
    if (
      !body?.visibility ||
      typeof body.visibility !== "object" ||
      Array.isArray(body.visibility) ||
      !Number.isSafeInteger(body.expectedRevision) ||
      body.expectedRevision < 0 ||
      Object.entries(body.visibility).some(
        ([id, value]) =>
          !ids.has(id) ||
          !(
            typeof value === "boolean" ||
            ["public", "admin", "hidden"].includes(value)
          ),
      )
    )
      fail(400, "Invalid league results settings.");
    const result =
      body.expectedRevision === 0
        ? await env.DB.prepare(
            "INSERT OR IGNORE INTO league_results_visibility (channel, visibility, revision) VALUES (?, ?, 1)",
          )
            .bind(channel, JSON.stringify(body.visibility))
            .run()
        : await env.DB.prepare(
            "UPDATE league_results_visibility SET visibility = ?, revision = revision + 1 WHERE channel = ? AND revision = ?",
          )
            .bind(
              JSON.stringify(body.visibility),
              channel,
              body.expectedRevision,
            )
            .run();
    if (result.meta.changes !== 1)
      fail(
        409,
        "Results settings changed in another session. Reload before saving again.",
      );
    return { visibility: body.visibility, revision: body.expectedRevision + 1 };
  }
  const admin = url.pathname === "/api/admin/site-features";
  if (!admin && url.pathname !== "/api/site-features") return null;
  const channel = url.searchParams.get("channel") || "main";
  if (!["dev", "main"].includes(channel)) fail(400, "Invalid site channel.");
  if (
    (!admin && request.method !== "GET") ||
    (admin && !["GET", "PUT"].includes(request.method))
  )
    fail(405, "Method not allowed.");
  let actor;
  if (admin) {
    actor = await requireManager(request, env);
    const manager = (await readManagerCatalog(env)).find(
      (entry) => String(entry.id) === String(actor.sub),
    );
    const names = [manager?.name, manager?.displayName]
      .filter(Boolean)
      .map((name) => String(name).trim().toLowerCase().split(/\s+/)[0]);
    if (!names.includes("wyatt"))
      fail(403, "Administrator access is required.");
  }
  if (request.method === "GET") return readSettings(env, channel, admin);
  const body = normalize(await readBody(request));
  const now = new Date().toISOString();
  const result =
    body.expectedRevision === 0
      ? await env.DB.prepare(
          "INSERT OR IGNORE INTO site_features (channel, league_presentations_public, presentation_urls, revision, updated_at, updated_by) VALUES (?, ?, ?, 1, ?, ?)",
        )
          .bind(
            channel,
            Number(body.leaguePresentationsPublic),
            JSON.stringify(body.presentations),
            now,
            String(actor.sub),
          )
          .run()
      : await env.DB.prepare(
          "UPDATE site_features SET league_presentations_public = ?, presentation_urls = ?, revision = revision + 1, updated_at = ?, updated_by = ? WHERE channel = ? AND revision = ?",
        )
          .bind(
            Number(body.leaguePresentationsPublic),
            JSON.stringify(body.presentations),
            now,
            String(actor.sub),
            channel,
            body.expectedRevision,
          )
          .run();
  if (result.meta.changes !== 1)
    fail(
      409,
      "Presentation settings changed in another session. Reload before saving again.",
    );
  return {
    leaguePresentationsPublic: body.leaguePresentationsPublic,
    presentations: body.presentations,
    revision: body.expectedRevision + 1,
  };
}
