import { decodeSeenBits, mergeSeenBits } from "../../../modules/watchSeen.mjs";
export async function getWatchSeen(env, managerId) {
  return (
    (await env.DB.prepare(
      "SELECT bits, revision FROM watch_seen_state WHERE manager_id = ?",
    )
      .bind(managerId)
      .first()) || { bits: "", revision: 0 }
  );
}
export async function markWatchSeen(request, env, managerId) {
  if (Number(request.headers.get("Content-Length") || 0) > 170000)
    throw Object.assign(new Error("Seen request is too large."), {
      status: 413,
    });
  const text = await request.text();
  if (text.length > 170000)
    throw Object.assign(new Error("Seen request is too large."), {
      status: 413,
    });
  let incoming;
  try {
    incoming = JSON.parse(text).bits;
    decodeSeenBits(incoming);
  } catch {
    throw Object.assign(new Error("Invalid watch seen state."), {
      status: 400,
    });
  }
  for (let attempt = 0; attempt < 3; attempt++) {
    const current = await getWatchSeen(env, managerId);
    const bits = mergeSeenBits(current.bits, incoming);
    if (bits === current.bits) return current;
    const result = await env.DB.prepare(
      `INSERT INTO watch_seen_state (manager_id, bits, revision, updated_at) VALUES (?, ?, 1, ?)
      ON CONFLICT(manager_id) DO UPDATE SET bits = excluded.bits, revision = watch_seen_state.revision + 1, updated_at = excluded.updated_at WHERE watch_seen_state.revision = ?`,
    )
      .bind(managerId, bits, new Date().toISOString(), current.revision)
      .run();
    if (result.meta?.changes) return { bits, revision: current.revision + 1 };
  }
  throw Object.assign(
    new Error("Seen state changed on another device. Try again."),
    { status: 409 },
  );
}
