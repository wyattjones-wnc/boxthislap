import { getWatchSeen, markWatchSeen } from "./watch-seen.js";
import { getWatchGallery } from "./watch-gallery.js";

export async function watchRequest(request, env, managerId, url) {
  if (url.pathname === "/api/watches/seen" && request.method === "GET")
    return getWatchSeen(env, managerId);
  if (url.pathname === "/api/watches/seen-through" && request.method === "PUT")
    return markWatchSeen(request, env, managerId);
  const gallery = url.pathname.match(/^\/api\/watches\/gallery\/([^/]+)$/);
  if (gallery && request.method === "GET") return getWatchGallery(gallery[1]);
  const fail = (status, message) => {
    throw Object.assign(new Error(message), { status });
  };
  if (url.pathname === "/api/watches/labels" && request.method === "GET") {
    const labels = await env.DB.prepare(
      "SELECT id, name FROM watch_labels WHERE manager_id = ? ORDER BY name COLLATE NOCASE",
    )
      .bind(managerId)
      .all();
    const entries = await env.DB.prepare(
      "SELECT label_id AS labelId, watch_id AS watchId FROM watch_label_entries WHERE manager_id = ?",
    )
      .bind(managerId)
      .all();
    return { labels: labels.results || [], entries: entries.results || [] };
  }
  if (url.pathname === "/api/watches/labels" && request.method === "POST") {
    const body = await request.json().catch(() => null);
    const name = typeof body?.name === "string" ? body.name.trim() : "";
    if (!name || name.length > 80)
      fail(400, "Label names must contain 1–80 characters.");
    const id = crypto.randomUUID();
    await env.DB.prepare(
      "INSERT OR IGNORE INTO watch_labels (id, manager_id, name) VALUES (?, ?, ?)",
    )
      .bind(id, managerId, name)
      .run();
    return {
      label: await env.DB.prepare(
        "SELECT id, name FROM watch_labels WHERE manager_id = ? AND name = ? COLLATE NOCASE",
      )
        .bind(managerId, name)
        .first(),
    };
  }
  const match = url.pathname.match(
    /^\/api\/watches\/labels\/([^/]+)(?:\/entries\/([^/]+))?$/,
  );
  if (!match) fail(404, "Not found.");
  const [, labelId, watchId] = match;
  if (
    !(await env.DB.prepare(
      "SELECT id FROM watch_labels WHERE id = ? AND manager_id = ?",
    )
      .bind(labelId, managerId)
      .first())
  )
    fail(404, "Label not found.");
  if (watchId && request.method === "PUT") {
    if (!/^[a-zA-Z0-9_-]{1,100}$/.test(watchId)) fail(400, "Invalid watch ID.");
    await env.DB.prepare(
      "INSERT OR IGNORE INTO watch_label_entries (manager_id, label_id, watch_id) VALUES (?, ?, ?)",
    )
      .bind(managerId, labelId, watchId)
      .run();
  } else if (watchId && request.method === "DELETE") {
    await env.DB.prepare(
      "DELETE FROM watch_label_entries WHERE manager_id = ? AND label_id = ? AND watch_id = ?",
    )
      .bind(managerId, labelId, watchId)
      .run();
  } else if (!watchId && request.method === "DELETE") {
    await env.DB.batch([
      env.DB.prepare(
        "DELETE FROM watch_label_entries WHERE manager_id = ? AND label_id = ?",
      ).bind(managerId, labelId),
      env.DB.prepare(
        "DELETE FROM watch_labels WHERE manager_id = ? AND id = ?",
      ).bind(managerId, labelId),
    ]);
  } else fail(405, "Method not allowed.");
  return {};
}
