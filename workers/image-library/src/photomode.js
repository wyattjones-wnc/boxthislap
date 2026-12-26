import { normalizeGameTitle } from "../../../modules/gameIdentity.js";
import { mediaBudget, reserveMedia } from "../../shared/media-budget.js";
import { imageInfo } from "./image-info.js";
const fail = (status, message) => Object.assign(new Error(message), { status });
const clean = (v, max = 120) => {
  if (typeof v !== "string" || v.length > max)
    throw fail(400, "Invalid photo details.");
  return v.trim();
};
const idPattern = /^[a-f0-9-]{36}$/;
const publicEnabled = (env) => env.PHOTOMODE_PUBLIC_ENABLED === "true";
const objectKey = (id, variant) => `photomode/${id}/${variant}`;
const reservationKey = (id, variant) => `photomode:${id}:${variant}`;
function photo(row) {
  return {
    id: row.id,
    gameId: row.game_id,
    game: row.game,
    title: row.title,
    alt: row.alt,
    platform: row.platform,
    originalUrl: row.original_url || "",
    captured: row.captured,
    tags: JSON.parse(row.tags),
    spoiler: Boolean(row.spoiler),
    featured: Boolean(row.featured),
    state: row.state,
    width: row.width,
    height: row.height,
    bytes: row.thumb_bytes + row.display_bytes,
  };
}
async function getPhoto(env, id) {
  if (!idPattern.test(id)) return null;
  return env.DB.prepare(
    "SELECT p.*, g.name AS game FROM photomode_photos p JOIN photomode_games g ON g.id=p.game_id WHERE p.id=?",
  )
    .bind(id)
    .first();
}
async function requireOwner(request, env, authenticate) {
  const owner = await authenticate(request, env);
  if (owner !== String(env.PHOTOMODE_OWNER_ID || "6"))
    throw fail(403, "Only the owner can manage photos.");
  return owner;
}
function originalLink(value) {
  const link = clean(value ?? "", 2048);
  if (!link) return "";
  try {
    const url = new URL(link);
    if (url.protocol !== "https:" || url.username || url.password)
      throw new Error("Invalid link");
    return url.href;
  } catch {
    throw fail(400, "Use a valid HTTPS original link.");
  }
}
function details(input) {
  const game = clean(input.game, 180),
    alt = clean(input.alt || "", 500);
  if (!game) throw fail(400, "Choose a game.");
  const captured = input.captured || new Date().toISOString().slice(0, 10);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(captured) ||
    !Number.isFinite(Date.parse(captured)) ||
    new Date(captured).toISOString().slice(0, 10) !== captured
  )
    throw fail(400, "Choose a valid capture date.");
  const tags = [
    ...new Set(
      (Array.isArray(input.tags) ? input.tags : [])
        .map((t) => clean(t, 30).toLowerCase())
        .filter(Boolean),
    ),
  ];
  if (tags.length > 10) throw fail(400, "Use up to ten tags.");
  return {
    game,
    originalUrl: originalLink(input.originalUrl),
    alt,
    captured,
    tags,
    title: clean(input.title || ""),
    platform: clean(input.platform || "", 50),
    spoiler: input.spoiler ? 1 : 0,
  };
}
async function gameId(env, name, selectedId) {
  if (selectedId !== undefined && selectedId !== null && selectedId !== "") {
    if (typeof selectedId !== "string" || !/^[a-f0-9]{32}$/.test(selectedId))
      throw fail(400, "Choose a saved game.");
    const saved = await env.DB.prepare(
      "SELECT id FROM photomode_games WHERE id=?",
    )
      .bind(selectedId)
      .first();
    if (!saved) throw fail(409, "That game is no longer available.");
    return saved.id;
  }
  const id = Array.from(
    new Uint8Array(
      await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(normalizeGameTitle(name)),
      ),
    ),
  )
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, 32);
  await env.DB.prepare(
    "INSERT INTO photomode_games(id,name) VALUES(?,?) ON CONFLICT(id) DO NOTHING",
  )
    .bind(id, name)
    .run();
  return id;
}
async function boundedBytes(request, max) {
  if (Number(request.headers.get("Content-Length")) > max)
    throw fail(413, "Upload is too large.");
  const reader = request.body?.getReader();
  if (!reader) throw fail(400, "Upload required.");
  const chunks = [];
  let size = 0;
  while (true) {
    const next = await reader.read();
    if (next.done) break;
    size += next.value.length;
    if (size > max) {
      await reader.cancel();
      throw fail(413, "Upload is too large.");
    }
    chunks.push(next.value);
  }
  return new Blob(chunks);
}
function collectionFilter(url, ownerMode, owner) {
  const values = [],
    clauses = [];
  const visibility = ownerMode
    ? url.searchParams.get("visibility") || "all"
    : "published";
  if (ownerMode) {
    if (!["all", "private", "published"].includes(visibility))
      throw fail(400, "Invalid publication filter.");
    clauses.push("p.owner=?");
    values.push(owner);
    if (visibility === "all")
      clauses.push("p.state IN ('private','published')");
    else {
      clauses.push("p.state=?");
      values.push(visibility);
    }
  } else clauses.push("p.state='published'");
  const missingOriginal =
    ownerMode && url.searchParams.get("original") === "missing";
  if (missingOriginal)
    clauses.push("(p.original_url IS NULL OR p.original_url='')");
  const game = url.searchParams.get("game"),
    tag = url.searchParams.get("tag"),
    orientation = url.searchParams.get("orientation");
  if (game) {
    clauses.push("p.game_id=?");
    values.push(clean(game, 32));
  }
  if (tag) {
    clauses.push(
      "EXISTS(SELECT 1 FROM photomode_tags t WHERE t.photo_id=p.id AND t.tag=?)",
    );
    values.push(clean(tag, 30));
  }
  if (["landscape", "portrait"].includes(orientation)) {
    clauses.push("p.orientation=?");
    values.push(orientation);
  }
  if (url.searchParams.get("featured") === "1")
    clauses.push("p.featured=1 AND p.spoiler=0");
  const asc = url.searchParams.get("sort") === "oldest",
    operator = asc ? ">" : "<",
    direction = asc ? "ASC" : "DESC";
  const filterKey = [
    ownerMode,
    visibility,
    missingOriginal,
    game,
    tag,
    orientation,
    url.searchParams.get("featured"),
    asc,
  ].join("|");
  return { values, clauses, asc, operator, direction, filterKey };
}
export async function photomodeRequest(
  request,
  env,
  { authenticate, json, headers, body },
) {
  const url = new URL(request.url),
    path = url.pathname,
    read = request.method === "GET";
  const ownerMode = url.searchParams.get("owner") === "1";
  const asset = path.match(/^\/media\/photomode\/([^/]+)\/(thumb|display)$/);
  const single = path.match(/^\/api\/photomode\/photos\/([^/]+)$/);
  const upload = path.match(/^\/api\/photomode\/photos\/([^/]+)\/assets$/);
  let owner = null;
  if (ownerMode || !read)
    owner = await requireOwner(request, env, authenticate);
  if (path === "/api/photomode/status" && read) {
    await requireOwner(request, env, authenticate);
    const budget = await mediaBudget(env, "/status");
    return json({
      budget,
      uploadsEnabled: env.PHOTOMODE_UPLOADS_ENABLED === "true",
      originalLinksEnabled: true,
      publicEnabled: publicEnabled(env),
    });
  }
  if (path === "/api/photomode/game-options" && read) {
    owner = owner || (await requireOwner(request, env, authenticate));
    const saved =
      (
        await env.DB.prepare(
          "SELECT id,name FROM photomode_games ORDER BY name LIMIT 500",
        ).all()
      ).results || [];
    const options = new Map(saved.map((g) => [normalizeGameTitle(g.name), g]));
    let rankingsAvailable = false;
    try {
      const response = await env.MANAGER_AUTH.fetch(
        `https://rankings.internal/api/managers/${encodeURIComponent(owner)}/games-catalog`,
        {
          headers: {
            Authorization: request.headers.get("Authorization") || "",
          },
          signal: AbortSignal.timeout(5000),
        },
      );
      if (response.ok) {
        const value = await response.json();
        if (Array.isArray(value.games)) {
          rankingsAvailable = true;
          for (const g of value.games.slice(0, 500)) {
            if (
              typeof g.name !== "string" ||
              !g.name.trim() ||
              g.name.length > 180
            )
              continue;
            const key = normalizeGameTitle(g.name);
            if (!options.has(key))
              options.set(key, {
                id: `ranking:${owner}:${g.id}`,
                name: g.name.trim(),
              });
          }
        }
      }
    } catch {
      /* Saved games remain selectable when Rankings is unavailable. */
    }
    return json({
      games: [...options.values()].sort((a, b) => a.name.localeCompare(b.name)),
      rankingsAvailable,
    });
  }
  // No DB or R2 operations for disabled public browsing.
  if (read && !ownerMode && !publicEnabled(env)) {
    if (path === "/api/photomode/photos")
      return json({ photos: [], next: null });
    if (["/api/photomode/games", "/api/photomode/collections"].includes(path))
      return json({ games: [] });
    if (path === "/api/photomode/favorites") return json({ photos: [] });
    throw fail(404, "Photo unavailable.");
  }
  if (asset && read) {
    const row = await getPhoto(env, asset[1]);
    if (
      !row ||
      (ownerMode
        ? row.owner !== owner || !["private", "published"].includes(row.state)
        : row.state !== "published")
    )
      throw fail(404, "Photo unavailable.");
    // Always check visibility first. Do not cache media at the Worker/CDN;
    // unpublish/delete revoke the next request, including an old public URL.
    await reserveMedia(env, "read");
    const object = await env.IMAGES.get(objectKey(row.id, asset[2]));
    if (!object) throw fail(404, "Photo unavailable.");
    return new Response(object.body, {
      headers: {
        ...headers,
        "Content-Type": object.httpMetadata?.contentType || "image/webp",
        "Content-Length": String(object.size),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }
  if (path === "/api/photomode/games" && read) {
    const result = await env.DB.prepare(
      ownerMode
        ? "SELECT id,name FROM photomode_games ORDER BY name LIMIT 500"
        : "SELECT id,name FROM photomode_games WHERE public_count>0 ORDER BY name LIMIT 500",
    ).all();
    return json({ games: result.results });
  }
  if (path === "/api/photomode/collections" && read) {
    // Search only a bounded recent window using the existing game/date index.
    const published =
      "(SELECT id FROM (SELECT id,spoiler FROM photomode_photos WHERE state='published' AND game_id=g.id ORDER BY captured DESC,id DESC LIMIT 64) WHERE spoiler=0 LIMIT 1)";
    const cover = ownerMode
      ? `COALESCE((SELECT id FROM (SELECT id,spoiler FROM photomode_photos WHERE state='private' AND game_id=g.id AND owner=? ORDER BY captured DESC,id DESC LIMIT 64) WHERE spoiler=0 LIMIT 1),${published})`
      : published;
    const source = ownerMode
      ? "SELECT id,name FROM photomode_games ORDER BY name LIMIT 500"
      : "SELECT id,name FROM photomode_games WHERE public_count>0 ORDER BY name LIMIT 500";
    const query = env.DB.prepare(
      `SELECT g.id AS collection_id,g.name AS game,p.* FROM (${source}) g LEFT JOIN photomode_photos p ON p.id=${cover} ORDER BY g.name`,
    );
    const result = await (ownerMode ? query.bind(owner) : query).all();
    return json({
      games: (result.results || []).map((row) => ({
        id: row.collection_id,
        name: row.game,
        cover: row.id ? photo(row) : null,
      })),
    });
  }
  if (path === "/api/photomode/favorites" && read) {
    const result = await env.DB.prepare(
      "SELECT p.*,g.name AS game FROM photomode_photos p JOIN photomode_games g ON g.id=p.game_id WHERE p.state='published' AND p.featured=1 AND p.spoiler=0 ORDER BY p.captured DESC,p.id DESC LIMIT 3",
    ).all();
    return json({ photos: (result.results || []).map(photo) });
  }
  if (path === "/api/photomode/photos" && read) {
    const { values, clauses, operator, direction, filterKey } =
      collectionFilter(url, ownerMode, owner);
    const cursor = url.searchParams.get("cursor");
    if (cursor) {
      let c;
      try {
        c = JSON.parse(atob(cursor));
      } catch {
        throw fail(400, "Invalid page.");
      }
      if (
        c.filter !== filterKey ||
        !/^\d{4}-\d{2}-\d{2}$/.test(c.date) ||
        !idPattern.test(c.id)
      )
        throw fail(400, "Invalid page.");
      clauses.push(`(p.captured,p.id) ${operator} (?,?)`);
      values.push(c.date, c.id);
    }
    const limit = Math.min(
      36,
      Math.max(1, Math.floor(Number(url.searchParams.get("limit"))) || 36),
    );
    const rows = (
      await env.DB.prepare(
        `SELECT p.*,g.name AS game FROM photomode_photos p JOIN photomode_games g ON g.id=p.game_id WHERE ${clauses.join(" AND ")} ORDER BY p.captured ${direction},p.id ${direction} LIMIT ?`,
      )
        .bind(...values, limit + 1)
        .all()
    ).results;
    const items = rows.slice(0, limit),
      last = items.at(-1);
    return json({
      photos: items.map(photo),
      next:
        rows.length > limit
          ? btoa(
              JSON.stringify({
                filter: filterKey,
                date: last.captured,
                id: last.id,
              }),
            )
          : null,
    });
  }
  if (single && read) {
    const row = await getPhoto(env, single[1]);
    if (
      !row ||
      (ownerMode
        ? row.owner !== owner || !["private", "published"].includes(row.state)
        : row.state !== "published")
    )
      throw fail(404, "Photo unavailable.");
    const { values, clauses, asc } = collectionFilter(url, ownerMode, owner);
    const neighbor = async (forward) => {
      const greater = forward ? asc : !asc;
      const result = await env.DB.prepare(
        `SELECT p.*,g.name AS game FROM photomode_photos p JOIN photomode_games g ON g.id=p.game_id WHERE ${clauses.join(" AND ")} AND (p.captured,p.id) ${greater ? ">" : "<"} (?,?) ORDER BY p.captured ${greater ? "ASC" : "DESC"},p.id ${greater ? "ASC" : "DESC"} LIMIT 1`,
      )
        .bind(...values, row.captured, row.id)
        .first();
      return result ? photo(result) : null;
    };
    const [previous, next] = await Promise.all([
      neighbor(false),
      neighbor(true),
    ]);
    return json({ photo: photo(row), previous, next });
  }
  if (path === "/api/photomode/photos" && request.method === "POST") {
    if (env.PHOTOMODE_UPLOADS_ENABLED !== "true")
      throw fail(503, "Uploads are not enabled.");
    const input = await body(request),
      d = details(input);
    if (!/^[a-f0-9]{64}$/.test(input.hash))
      throw fail(400, "Invalid source hash.");
    const width = Number(input.width),
      height = Number(input.height),
      tb = Number(input.thumbBytes),
      db = Number(input.displayBytes);
    if (
      ![width, height, tb, db].every(Number.isSafeInteger) ||
      width < 1 ||
      height < 1 ||
      Math.max(width, height) > 2560 ||
      width * height > 6_600_000 ||
      tb < 1 ||
      tb > 300_000 ||
      db < 1 ||
      db > 2_000_000
    )
      throw fail(413, "Photo exceeds the display limits.");
    const existing = await env.DB.prepare(
      "SELECT id,state FROM photomode_photos WHERE owner=? AND source_hash=?",
    )
      .bind(owner, input.hash)
      .first();
    if (existing)
      return json({ id: existing.id, state: existing.state, duplicate: true });
    // The existing shared ledger is stricter than the proposed 5 GB ceiling.
    // Never raise it automatically or create a competing quota counter.
    const budget = await mediaBudget(env, "/status");
    if (
      !budget.config.enabled ||
      !budget.config.initialized ||
      budget.storage + tb + db > budget.config.storageLimit
    )
      throw fail(429, "Storage budget is unavailable or full.");
    const id = crypto.randomUUID(),
      gid = await gameId(env, d.game, input.gameId);
    try {
      await env.DB.prepare(
        `INSERT INTO photomode_photos(id,owner,source_hash,game_id,title,alt,platform,captured,imported,tags,spoiler,orientation,thumb_bytes,display_bytes,width,height,original_url) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      )
        .bind(
          id,
          owner,
          input.hash,
          gid,
          d.title,
          d.alt,
          d.platform,
          d.captured,
          new Date().toISOString(),
          JSON.stringify(d.tags),
          d.spoiler,
          width >= height ? "landscape" : "portrait",
          tb,
          db,
          width,
          height,
          d.originalUrl,
        )
        .run();
    } catch (error) {
      const duplicate = await env.DB.prepare(
        "SELECT id,state FROM photomode_photos WHERE owner=? AND source_hash=?",
      )
        .bind(owner, input.hash)
        .first();
      if (duplicate)
        return json({
          id: duplicate.id,
          state: duplicate.state,
          duplicate: true,
        });
      throw error;
    }
    return json({ id, state: "preparing", duplicate: false }, 201);
  }
  if (upload && request.method === "PUT") {
    if (env.PHOTOMODE_UPLOADS_ENABLED !== "true")
      throw fail(503, "Uploads are not enabled.");
    const row = await getPhoto(env, upload[1]);
    if (!row || row.owner !== owner) throw fail(404, "Photo unavailable.");
    if (["private", "published"].includes(row.state)) return json({ ok: true });
    if (row.state !== "preparing")
      throw fail(
        409,
        "Upload is already in progress. Delete an interrupted upload before retrying.",
      );
    const packed = await boundedBytes(request, 2_400_000);
    const form = await new Response(packed, {
      headers: { "Content-Type": request.headers.get("Content-Type") || "" },
    }).formData();
    const thumb = form.get("thumb"),
      display = form.get("display");
    if (
      !(thumb instanceof Blob) ||
      !(display instanceof Blob) ||
      thumb.size !== row.thumb_bytes ||
      display.size !== row.display_bytes
    )
      throw fail(400, "Photo sizes changed.");
    for (const [variant, file] of [
      ["thumb", thumb],
      ["display", display],
    ]) {
      const encoded = await file.arrayBuffer();
      const info = imageInfo(encoded);
      const signature = new TextDecoder("latin1").decode(encoded);
      if (
        signature.includes("ANIM") ||
        signature.includes("ICCP") ||
        signature.includes("ICC_PROFILE")
      )
        throw fail(415, "Use a still sRGB display image.");
      if (
        !["image/webp", "image/jpeg"].includes(info.mime) ||
        file.type !== info.mime ||
        Math.max(info.width, info.height) >
          (variant === "thumb" ? 960 : 2560) ||
        (variant === "display" &&
          (info.width !== row.width || info.height !== row.height))
      )
        throw fail(415, "Invalid display image.");
    }
    const started = new Date().toISOString();
    const lock = await env.DB.prepare(
      "UPDATE photomode_photos SET state='uploading',upload_started=? WHERE id=? AND owner=? AND state='preparing'",
    )
      .bind(started, row.id, owner)
      .run();
    if (!lock.meta.changes) throw fail(409, "Upload already started.");
    try {
      // Idempotent atomic reservations include both bytes and two write ops.
      for (const [variant, file] of [
        ["thumb", thumb],
        ["display", display],
      ]) {
        const reservation = await mediaBudget(env, "/reserve", "POST", {
          operation: "write",
          bytes: file.size,
          key: reservationKey(row.id, variant),
        });
        if (reservation.reused) await reserveMedia(env, "write");
      }
      for (const [variant, file] of [
        ["thumb", thumb],
        ["display", display],
      ])
        await env.IMAGES.put(
          objectKey(row.id, variant),
          await file.arrayBuffer(),
          {
            httpMetadata: {
              contentType: file.type,
              cacheControl: "private, no-store",
            },
          },
        );
      const finalized = await env.DB.batch([
        env.DB.prepare(
          "UPDATE photomode_photos SET state='private' WHERE id=? AND state='uploading' AND upload_started=?",
        ).bind(row.id, started),
        ...JSON.parse(row.tags).map((tag) =>
          env.DB.prepare(
            "INSERT OR IGNORE INTO photomode_tags(photo_id,tag) SELECT ?,? WHERE EXISTS(SELECT 1 FROM photomode_photos WHERE id=? AND state='private' AND upload_started=?)",
          ).bind(row.id, tag, row.id, started),
        ),
      ]);
      if (!finalized[0].meta.changes) {
        for (const variant of ["thumb", "display"]) {
          await reserveMedia(env, "delete");
          await env.IMAGES.delete(objectKey(row.id, variant));
          await mediaBudget(env, "/release-reservation", "POST", {
            key: reservationKey(row.id, variant),
          });
        }
        throw fail(409, "Upload was removed.");
      }
      return json({ ok: true });
    } catch (error) {
      // Retain conservative reservations and partial objects until explicit cleanup.
      await env.DB.prepare(
        "UPDATE photomode_photos SET state='preparing' WHERE id=? AND state='uploading'",
      )
        .bind(row.id)
        .run();
      throw error;
    }
  }
  if (single && request.method === "PUT") {
    const row = await getPhoto(env, single[1]);
    if (
      !row ||
      row.owner !== owner ||
      !["private", "published"].includes(row.state)
    )
      throw fail(404, "Photo unavailable.");
    const input = await body(request);
    if (input.state && !["private", "published"].includes(input.state))
      throw fail(400, "Invalid visibility.");
    if (input.featured !== undefined) {
      if (
        typeof input.featured !== "boolean" ||
        Object.keys(input).some((key) => key !== "featured")
      )
        throw fail(400, "Update favorites separately.");
      if (input.featured && (row.state !== "published" || row.spoiler))
        throw fail(
          409,
          "Publish this photo and remove its spoiler flag before favoriting.",
        );
      const result = await env.DB.prepare(
        "UPDATE photomode_photos SET featured=? WHERE id=? AND owner=? AND (?=0 OR (state='published' AND spoiler=0 AND (featured=1 OR (SELECT COUNT(*) FROM (SELECT id FROM photomode_photos WHERE state='published' AND featured=1 LIMIT 3))<3)))",
      )
        .bind(input.featured ? 1 : 0, row.id, owner, input.featured ? 1 : 0)
        .run();
      if (!result.meta?.changes)
        throw fail(409, "Choose up to 3 favorites. Remove one first.");
      return json({ ok: true });
    }
    const d = details({
      game: input.game ?? row.game,
      alt: input.alt ?? row.alt,
      title: input.title ?? row.title,
      platform: input.platform ?? row.platform,
      originalUrl: input.originalUrl ?? row.original_url,
      captured: input.captured ?? row.captured,
      tags: input.tags ?? JSON.parse(row.tags),
      spoiler: input.spoiler ?? Boolean(row.spoiler),
    });
    const state = input.state || row.state;
    if (state === "published" && !publicEnabled(env))
      throw fail(409, "Public publishing is not enabled.");
    const gid = await gameId(
      env,
      d.game,
      input.gameId ?? (input.game === undefined ? row.game_id : undefined),
    );
    await env.DB.batch([
      env.DB.prepare(
        "UPDATE photomode_photos SET state=?,game_id=?,alt=?,title=?,platform=?,original_url=?,captured=?,tags=?,spoiler=?,featured=CASE WHEN ?='published' AND ?=0 AND state='published' THEN featured ELSE 0 END WHERE id=? AND owner=? AND state IN ('private','published')",
      ).bind(
        state,
        gid,
        d.alt,
        d.title,
        d.platform,
        d.originalUrl,
        d.captured,
        JSON.stringify(d.tags),
        d.spoiler,
        state,
        d.spoiler,
        row.id,
        owner,
      ),
      env.DB.prepare("DELETE FROM photomode_tags WHERE photo_id=?").bind(
        row.id,
      ),
      ...d.tags.map((tag) =>
        env.DB.prepare(
          "INSERT INTO photomode_tags(photo_id,tag) VALUES(?,?)",
        ).bind(row.id, tag),
      ),
    ]);
    return json(
      input.returnPhoto === true
        ? { ok: true, photo: photo(await getPhoto(env, row.id)) }
        : { ok: true },
    );
  }
  if (single && request.method === "DELETE") {
    const row = await getPhoto(env, single[1]);
    if (!row) return json({ ok: true });
    if (row.owner !== owner) throw fail(404, "Photo unavailable.");
    const expired = new Date(Date.now() - 15 * 60_000).toISOString();
    if (
      row.state === "uploading" &&
      (!row.upload_started || row.upload_started > expired)
    )
      throw fail(
        409,
        "Upload is in progress. Retry cleanup after it finishes.",
      );
    const deletion = await env.DB.prepare(
      "UPDATE photomode_photos SET state='deleting' WHERE id=? AND owner=? AND (state<>'uploading' OR upload_started<=?)",
    )
      .bind(row.id, owner, expired)
      .run();
    if (!deletion.meta.changes)
      throw fail(
        409,
        "Upload is in progress. Retry cleanup after it finishes.",
      );
    for (const variant of ["thumb", "display"]) {
      await reserveMedia(env, "delete");
      await env.IMAGES.delete(objectKey(row.id, variant));
      await mediaBudget(env, "/release-reservation", "POST", {
        key: reservationKey(row.id, variant),
      });
    }
    await env.DB.prepare("DELETE FROM photomode_photos WHERE id=? AND owner=?")
      .bind(row.id, owner)
      .run();
    return json({ ok: true });
  }
  if (path === "/api/photomode/pending" && read && ownerMode) {
    return json({
      photos: (
        await env.DB.prepare(
          "SELECT id,state,imported FROM photomode_photos WHERE owner=? AND state IN ('preparing','uploading','deleting') ORDER BY imported DESC LIMIT 50",
        )
          .bind(owner)
          .all()
      ).results,
    });
  }
  throw fail(404, "Photo unavailable.");
}
