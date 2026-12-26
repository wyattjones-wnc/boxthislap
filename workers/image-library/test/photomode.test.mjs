import assert from "node:assert/strict";
import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { readFile } from "node:fs/promises";
import worker from "../src/index.js";
import { MediaBudget } from "../src/budget.js";
async function fixture(t) {
  const sql = new DatabaseSync(":memory:");
  t.after(() => sql.close());
  sql.exec("PRAGMA foreign_keys=ON");
  sql.exec(
    await readFile(
      new URL(
        "../../footy-notes/migrations/0013_photomode.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  sql.exec(
    await readFile(
      new URL(
        "../../footy-notes/migrations/0014_photomode_original_link.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  const DB = {
    prepare(query) {
      let values = [];
      const s = {
        bind(...v) {
          values = v;
          return s;
        },
        async first() {
          return sql.prepare(query).get(...values) || null;
        },
        async all() {
          return { results: sql.prepare(query).all(...values) };
        },
        async run() {
          return {
            meta: {
              changes: Number(sql.prepare(query).run(...values).changes),
            },
          };
        },
      };
      return s;
    },
    async batch(statements) {
      sql.exec("BEGIN");
      try {
        const r = [];
        for (const s of statements) r.push(await s.run());
        sql.exec("COMMIT");
        return r;
      } catch (e) {
        sql.exec("ROLLBACK");
        throw e;
      }
    },
  };
  let stored = new Map(),
    tail = Promise.resolve();
  const budget = new MediaBudget({
    storage: {
      transaction(work) {
        const run = tail.then(async () => {
          const copy = new Map(stored);
          const r = await work({
            get: async (k) => structuredClone(copy.get(k)),
            put: async (k, v) => copy.set(k, structuredClone(v)),
          });
          stored = copy;
          return r;
        });
        tail = run.catch(() => {});
        return run;
      },
    },
  });
  const bcall = (path, data, method = "POST") =>
    budget.fetch(
      new Request(`https://budget${path}`, {
        method,
        body: data === undefined ? undefined : JSON.stringify(data),
      }),
    );
  await bcall(
    "/configure",
    {
      storageLimit: 10000,
      readLimit: 1000,
      writeLimit: 1000,
      dailyLimit: 1000,
      billingDay: 1,
      enabled: true,
      baselineBytes: 0,
    },
    "PUT",
  );
  const objects = new Map();
  let gets = 0,
    puts = 0;
  const env = {
    DB,
    PHOTOMODE_OWNER_ID: "6",
    PHOTOMODE_PUBLIC_ENABLED: "true",
    PHOTOMODE_UPLOADS_ENABLED: "true",
    ALLOWED_ORIGINS: "https://site.test",
    MEDIA_BUDGET: {
      idFromName: (n) => n,
      get: () => ({ fetch: (...args) => budget.fetch(new Request(...args)) }),
    },
    MANAGER_AUTH: {
      fetch: async (_u, o) =>
        Response.json({
          ok: true,
          managerId: JSON.parse(o.body).accessToken === "owner" ? "6" : "8",
        }),
    },
    IMAGES: {
      async put(k, b, o) {
        puts++;
        objects.set(k, {
          body: b,
          size: b.byteLength,
          httpMetadata: o.httpMetadata,
        });
      },
      async get(k) {
        gets++;
        return objects.get(k);
      },
      async delete(k) {
        objects.delete(k);
      },
    },
  };
  const call = (path, { method = "GET", data, token, form } = {}) =>
    worker.fetch(
      new Request(`https://library.test${path}`, {
        method,
        headers: {
          Origin: "https://site.test",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(data ? { "Content-Type": "application/json" } : {}),
        },
        body: form || (data ? JSON.stringify(data) : undefined),
      }),
      env,
      { waitUntil() {} },
    );
  const input = {
    game: "Game",
    alt: "Sunset above the city",
    hash: "a".repeat(64),
    width: 2,
    height: 1,
    thumbBytes: 20,
    displayBytes: 20,
    captured: "2026-01-01",
    tags: ["city"],
  };
  const reserve = async (patch = {}) => {
    const response = await call("/api/photomode/photos", {
      method: "POST",
      token: "owner",
      data: { ...input, ...patch },
    });
    assert.equal(response.status, 201, await response.clone().text());
    return (await response.json()).id;
  };
  const upload = async (id) => {
    const data = new Uint8Array([
      255, 216, 255, 192, 0, 11, 8, 0, 1, 0, 2, 1, 1, 0, 0, 255, 217, 0, 0, 0,
    ]);
    const form = new FormData();
    for (const v of ["thumb", "display"])
      form.set(v, new Blob([data], { type: "image/jpeg" }), `${v}.jpg`);
    return call(`/api/photomode/photos/${id}/assets`, {
      method: "PUT",
      token: "owner",
      form,
    });
  };
  return {
    sql,
    call,
    env,
    reserve,
    upload,
    bcall,
    objects,
    counts: () => ({ gets, puts }),
  };
}
test("signed-out and other managers cannot write or read owner assets", async (t) => {
  const f = await fixture(t);
  const id = await f.reserve();
  assert.equal((await f.upload(id)).status, 200);
  assert.equal(
    (await f.call("/api/photomode/photos", { method: "POST", data: {} }))
      .status,
    401,
  );
  assert.equal(
    (await f.call("/api/photomode/photos?owner=1", { token: "other" })).status,
    403,
  );
  assert.equal((await f.call(`/media/photomode/${id}/display`)).status, 404);
  assert.equal((await f.call("/api/photomode/games")).status, 200);
  assert.deepEqual(
    (await (await f.call("/api/photomode/games")).json()).games,
    [],
  );
  assert.equal(f.counts().gets, 0);
});
test("upload remains private; publishing, spoiler metadata and immediate revocation", async (t) => {
  const f = await fixture(t);
  const id = await f.reserve();
  assert.equal((await f.upload(id)).status, 200);
  assert.equal((await f.call("/api/photomode/photos")).status, 200);
  assert.equal(
    (await (await f.call("/api/photomode/photos")).json()).photos.length,
    0,
  );
  const set = (state) =>
    f.call(`/api/photomode/photos/${id}`, {
      method: "PUT",
      token: "owner",
      data: { state },
    });
  assert.equal((await set("published")).status, 200);
  const response = await f.call(`/media/photomode/${id}/display`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get("Cache-Control"), /no-store/);
  assert.equal(
    (await (await f.call("/api/photomode/games")).json()).games.length,
    1,
  );
  assert.equal((await set("private")).status, 200);
  assert.equal((await f.call(`/media/photomode/${id}/display`)).status, 404);
  assert.equal((await f.call(`/api/photomode/photos/${id}`)).status, 404);
});
test("duplicate and repeated finalize do not write assets twice or double reserve bytes", async (t) => {
  const f = await fixture(t);
  const id = await f.reserve();
  assert.equal((await f.upload(id)).status, 200);
  assert.equal((await f.upload(id)).status, 200);
  const duplicate = await f.call("/api/photomode/photos", {
    method: "POST",
    token: "owner",
    data: {
      game: "Game",
      hash: "a".repeat(64),
      width: 2,
      height: 1,
      thumbBytes: 20,
      displayBytes: 20,
    },
  });
  assert.equal((await duplicate.json()).id, id);
  assert.equal(f.counts().puts, 2);
  const budget = await (await f.bcall("/status", undefined, "GET")).json();
  assert.equal(budget.storage, 40);
});
test("deletion releases only actual reservations, is idempotent and removes discovery", async (t) => {
  const f = await fixture(t);
  const id = await f.reserve();
  await f.upload(id);
  const del = () =>
    f.call(`/api/photomode/photos/${id}`, { method: "DELETE", token: "owner" });
  assert.equal((await del()).status, 200);
  assert.equal((await del()).status, 200);
  assert.equal(f.objects.size, 0);
  assert.equal(
    (await (await f.bcall("/status", undefined, "GET")).json()).storage,
    0,
  );
  const unuploaded = await f.reserve();
  await f.call(`/api/photomode/photos/${unuploaded}`, {
    method: "DELETE",
    token: "owner",
  });
  assert.equal(
    (await (await f.bcall("/status", undefined, "GET")).json()).storage,
    0,
  );
});
test("failed second put is retryable, remains private and retains conservative budget", async (t) => {
  const f = await fixture(t);
  const id = await f.reserve();
  const put = f.env.IMAGES.put;
  let n = 0;
  f.env.IMAGES.put = async (...args) => {
    if (++n === 2) throw new Error("interrupted");
    return put(...args);
  };
  assert.equal((await f.upload(id)).status, 500);
  assert.equal((await f.call(`/media/photomode/${id}/thumb`)).status, 404);
  f.env.IMAGES.put = put;
  assert.equal((await f.upload(id)).status, 200);
  assert.equal(
    (await (await f.bcall("/status", undefined, "GET")).json()).storage,
    40,
  );
});
test("shared byte reservations serialize concurrent photos below the cap", async (t) => {
  const f = await fixture(t);
  const a = await f.reserve(),
    b = await f.reserve({ hash: "b".repeat(64) });
  await f.bcall(
    "/configure",
    {
      storageLimit: 60,
      readLimit: 1000,
      writeLimit: 1000,
      dailyLimit: 1000,
      billingDay: 1,
      enabled: true,
    },
    "PUT",
  );
  const results = await Promise.all([f.upload(a), f.upload(b)]);
  assert.ok(results.some((r) => r.status === 429));
  const state = await (await f.bcall("/status", undefined, "GET")).json();
  assert.ok(state.storage <= 60);
});
test("cursor pages are stable, filter-bound, and capped without private leakage", async (t) => {
  const f = await fixture(t);
  for (let i = 0; i < 42; i++)
    f.sql
      .prepare(
        "INSERT INTO photomode_games(id,name) VALUES(?,?) ON CONFLICT DO NOTHING",
      )
      .run("g", "Game");
  const insert = f.sql.prepare(
    "INSERT INTO photomode_photos(id,owner,source_hash,game_id,captured,imported,orientation,thumb_bytes,display_bytes,width,height,state) VALUES(?,'6',?,'g','2026-01-01','now','landscape',1,1,2,1,?)",
  );
  for (let i = 0; i < 42; i++)
    insert.run(
      crypto.randomUUID(),
      String(i),
      i === 0 ? "private" : "published",
    );
  const first = await (await f.call("/api/photomode/photos?limit=999")).json();
  assert.equal(first.photos.length, 36);
  const second = await (
    await f.call(
      `/api/photomode/photos?cursor=${encodeURIComponent(first.next)}`,
    )
  ).json();
  assert.equal(second.photos.length, 5);
  assert.equal(
    new Set([...first.photos, ...second.photos].map((p) => p.id)).size,
    41,
  );
  assert.equal(
    (
      await f.call(
        `/api/photomode/photos?game=x&cursor=${encodeURIComponent(first.next)}`,
      )
    ).status,
    400,
  );
});
test("public and upload gates stop access independently and empty public paths use no DB", async (t) => {
  const f = await fixture(t);
  f.env.PHOTOMODE_UPLOADS_ENABLED = "false";
  assert.equal(
    (
      await f.call("/api/photomode/photos", {
        method: "POST",
        token: "owner",
        data: {},
      })
    ).status,
    503,
  );
  f.env.PHOTOMODE_PUBLIC_ENABLED = "false";
  f.env.DB = {
    prepare() {
      throw new Error("must not query");
    },
  };
  assert.deepEqual(await (await f.call("/api/photomode/photos")).json(), {
    photos: [],
    next: null,
  });
  assert.deepEqual(await (await f.call("/api/photomode/games")).json(), {
    games: [],
  });
});
test("publishing allows an empty image description but requires public enablement", async (t) => {
  const f = await fixture(t);
  const id = await f.reserve({ alt: "" });
  await f.upload(id);
  assert.equal(
    (
      await f.call(`/api/photomode/photos/${id}`, {
        method: "PUT",
        token: "owner",
        data: { state: "published" },
      })
    ).status,
    200,
  );
  f.env.PHOTOMODE_PUBLIC_ENABLED = "false";
  assert.equal(
    (
      await f.call(`/api/photomode/photos/${id}`, {
        method: "PUT",
        token: "owner",
        data: { state: "published", alt: "City" },
      })
    ).status,
    409,
  );
});

test("cold-link neighbors use the same game, sort and visibility filters", async (t) => {
  const f = await fixture(t);
  const ids = [];
  for (let i = 0; i < 4; i++) {
    const id = await f.reserve({
      hash: String(i + 1).repeat(64),
      captured: `2026-01-0${i + 1}`,
    });
    await f.upload(id);
    ids.push(id);
    if (i !== 2)
      await f.call(`/api/photomode/photos/${id}`, {
        method: "PUT",
        token: "owner",
        data: { state: "published" },
      });
  }
  const detail = await (await f.call(`/api/photomode/photos/${ids[1]}`)).json();
  assert.equal(detail.previous.id, ids[3]);
  assert.equal(detail.next.id, ids[0]);
  const reverse = await (
    await f.call(`/api/photomode/photos/${ids[1]}?sort=oldest`)
  ).json();
  assert.equal(reverse.previous.id, ids[0]);
  assert.equal(reverse.next.id, ids[3]);
});
test("metadata edits move public game counts and replace tag indexes atomically", async (t) => {
  const f = await fixture(t);
  const id = await f.reserve();
  await f.upload(id);
  await f.call(`/api/photomode/photos/${id}`, {
    method: "PUT",
    token: "owner",
    data: { state: "published" },
  });
  const edited = await f.call(`/api/photomode/photos/${id}`, {
    method: "PUT",
    token: "owner",
    data: { game: "Other game", tags: ["night"], captured: "2026-02-01" },
  });
  assert.equal(edited.status, 200);
  assert.deepEqual(
    (await (await f.call("/api/photomode/games")).json()).games.map(
      (g) => g.name,
    ),
    ["Other game"],
  );
  assert.equal(
    (await (await f.call("/api/photomode/photos?tag=city")).json()).photos
      .length,
    0,
  );
  assert.equal(
    (await (await f.call("/api/photomode/photos?tag=night")).json()).photos[0]
      .captured,
    "2026-02-01",
  );
});

test("stale interrupted uploads can be removed and a late completion cannot resurrect them", async (t) => {
  const f = await fixture(t),
    id = await f.reserve();
  const put = f.env.IMAGES.put;
  let release, entered;
  const started = new Promise((resolve) => (entered = resolve)),
    barrier = new Promise((resolve) => (release = resolve));
  let count = 0;
  f.env.IMAGES.put = async (...args) => {
    if (++count === 2) {
      entered();
      await barrier;
    }
    return put(...args);
  };
  const uploading = f.upload(id);
  await started;
  assert.equal(
    (
      await f.call(`/api/photomode/photos/${id}`, {
        method: "DELETE",
        token: "owner",
      })
    ).status,
    409,
  );
  f.sql
    .prepare("UPDATE photomode_photos SET upload_started=? WHERE id=?")
    .run("2000-01-01T00:00:00.000Z", id);
  assert.equal(
    (
      await f.call(`/api/photomode/photos/${id}`, {
        method: "DELETE",
        token: "owner",
      })
    ).status,
    200,
  );
  release();
  assert.equal((await uploading).status, 409);
  assert.equal(f.objects.size, 0);
  assert.equal(
    (await (await f.bcall("/status", undefined, "GET")).json()).storage,
    0,
  );
});

test("owner game options merge ranking names without writing metadata or exposing private games", async (t) => {
  const f = await fixture(t),
    id = await f.reserve({ game: "Red Dead Redemption II" });
  const existing = await (
    await f.call(`/api/photomode/pending?owner=1`, { token: "owner" })
  ).json();
  assert.equal(existing.photos.length, 1);
  const authenticate = f.env.MANAGER_AUTH.fetch;
  f.env.MANAGER_AUTH.fetch = async (url, options) =>
    String(url).endsWith("/games-catalog")
      ? Response.json({
          games: [
            { id: "1", name: " RED DEAD  REDEMPTION II " },
            { id: "2", name: "Ghost of Tsushima" },
            { id: "3", name: "Ghost of Tsushima" },
          ],
        })
      : authenticate(url, options);
  const before = f.sql
    .prepare("SELECT COUNT(*) AS n FROM photomode_games")
    .get().n;
  const response = await f.call("/api/photomode/game-options?owner=1", {
    token: "owner",
  });
  assert.equal(response.status, 200);
  const value = await response.json();
  assert.equal(value.rankingsAvailable, true);
  assert.equal(value.games.length, 2);
  const saved = f.sql
    .prepare("SELECT game_id FROM photomode_photos WHERE id=?")
    .get(id).game_id;
  assert.equal(
    value.games.find((g) => g.name === "Red Dead Redemption II").id,
    saved,
  );
  assert.equal(
    f.sql.prepare("SELECT COUNT(*) AS n FROM photomode_games").get().n,
    before,
  );
  assert.equal((await f.call("/api/photomode/game-options")).status, 401);
  assert.equal(
    (await f.call("/api/photomode/game-options?owner=1", { token: "other" }))
      .status,
    403,
  );
  assert.deepEqual(
    (await (await f.call("/api/photomode/games")).json()).games,
    [],
  );
  f.env.MANAGER_AUTH.fetch = async (url, options) =>
    String(url).endsWith("/games-catalog")
      ? new Response(null, { status: 503 })
      : authenticate(url, options);
  const partial = await (
    await f.call("/api/photomode/game-options?owner=1", { token: "owner" })
  ).json();
  assert.equal(partial.rankingsAvailable, false);
  assert.equal(partial.games.length, 1);
  assert.equal(f.counts().gets, 0);
});
test("uploads and edits retain selected game identity instead of trusting a typed label", async (t) => {
  const f = await fixture(t),
    id = await f.reserve({ game: "Red Dead Redemption II" });
  await f.upload(id);
  const saved = f.sql
    .prepare("SELECT game_id FROM photomode_photos WHERE id=?")
    .get(id).game_id;
  const another = await f.reserve({
    hash: "b".repeat(64),
    game: "Typo",
    gameId: saved,
  });
  assert.equal(
    f.sql
      .prepare("SELECT game_id FROM photomode_photos WHERE id=?")
      .get(another).game_id,
    saved,
  );
  assert.equal(
    f.sql.prepare("SELECT COUNT(*) AS n FROM photomode_games").get().n,
    1,
  );
  assert.equal(
    (
      await f.call(`/api/photomode/photos/${id}`, {
        method: "PUT",
        token: "owner",
        data: { title: "New title", gameId: saved },
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await f.call("/api/photomode/photos", {
        method: "POST",
        token: "owner",
        data: {
          game: "Unknown",
          gameId: "0".repeat(32),
          hash: "c".repeat(64),
          width: 2,
          height: 1,
          thumbBytes: 20,
          displayBytes: 20,
        },
      })
    ).status,
    409,
  );
});

test("collection covers respect public visibility and do not read image objects", async (t) => {
  const f = await fixture(t);
  const privateId = await f.reserve({ game: "Private game" });
  await f.upload(privateId);
  const publicId = await f.reserve({
    game: "Public game",
    hash: "d".repeat(64),
  });
  await f.upload(publicId);
  await f.call(`/api/photomode/photos/${publicId}`, {
    method: "PUT",
    token: "owner",
    data: { state: "published" },
  });
  const result = await (await f.call("/api/photomode/collections")).json();
  assert.deepEqual(
    result.games.map((g) => g.name),
    ["Public game"],
  );
  assert.equal(result.games[0].cover.id, publicId);
  const owned = await (
    await f.call("/api/photomode/collections?owner=1", { token: "owner" })
  ).json();
  assert.equal(owned.games.length, 2);
  assert.equal(
    (await f.call("/api/photomode/collections?owner=1")).status,
    401,
  );
  assert.equal(f.counts().gets, 0);
  const plan = f.sql
    .prepare(
      "EXPLAIN QUERY PLAN SELECT id FROM photomode_photos WHERE state='published' AND game_id=? ORDER BY captured DESC,id DESC LIMIT 1",
    )
    .all("game");
  assert.ok(plan.some((r) => r.detail.includes("photomode_game_date")));
});
test("favorites enforce a shared maximum of three and revoke immediately", async (t) => {
  const f = await fixture(t);
  const ids = [];
  for (let n = 0; n < 5; n++) {
    const id = await f.reserve({
      hash: String(n).repeat(64),
      spoiler: n === 4,
    });
    await f.upload(id);
    await f.call(`/api/photomode/photos/${id}`, {
      method: "PUT",
      token: "owner",
      data: { state: "published" },
    });
    ids.push(id);
  }
  const set = (id, data) =>
    f.call(`/api/photomode/photos/${id}`, {
      method: "PUT",
      token: "owner",
      data,
    });
  const responses = await Promise.all(
    ids.slice(0, 4).map((id) => set(id, { featured: true })),
  );
  assert.equal(responses.filter((r) => r.status === 200).length, 3);
  assert.equal(responses.filter((r) => r.status === 409).length, 1);
  assert.equal((await set(ids[4], { featured: true })).status, 409);
  assert.equal(
    (await (await f.call("/api/photomode/favorites")).json()).photos.length,
    3,
  );
  await set(ids[0], { state: "private" });
  assert.equal(
    (await (await f.call("/api/photomode/favorites")).json()).photos.length,
    2,
  );
  assert.equal((await set(ids[3], { featured: true })).status, 200);
  await set(ids[1], { spoiler: true });
  assert.equal(
    (await (await f.call("/api/photomode/favorites")).json()).photos.length,
    2,
  );
  assert.equal(f.counts().gets, 0);
});

test("game tiles choose a non-spoiler cover and retain spoiler-only collections", async (t) => {
  const f = await fixture(t);
  const add = async (game, hash, spoiler, captured) => {
    const id = await f.reserve({
      game,
      hash: hash.repeat(64),
      spoiler,
      captured,
    });
    await f.upload(id);
    await f.call(`/api/photomode/photos/${id}`, {
      method: "PUT",
      token: "owner",
      data: { state: "published" },
    });
    return id;
  };
  const safe = await add("Mixed", "1", false, "2025-01-01");
  await add("Mixed", "2", true, "2026-01-01");
  await add("Spoilers only", "3", true, "2026-01-01");
  const result = await (await f.call("/api/photomode/collections")).json();
  assert.equal(result.games.find((g) => g.name === "Mixed").cover.id, safe);
  assert.equal(
    result.games.find((g) => g.name === "Spoilers only").cover,
    null,
  );
  assert.ok(result.games.every((g) => !g.cover || !g.cover.spoiler));
  assert.equal(f.counts().gets, 0);
});

test("owner publication filters isolate unpublished and published photos and bind cursors", async (t) => {
  const f = await fixture(t);
  const ids = [];
  for (const hash of ["a", "b", "c"]) {
    const id = await f.reserve({ hash: hash.repeat(64) });
    await f.upload(id);
    ids.push(id);
  }
  await f.call(`/api/photomode/photos/${ids[0]}`, {
    method: "PUT",
    token: "owner",
    data: { state: "published" },
  });
  const list = async (visibility) =>
    (
      await (
        await f.call(`/api/photomode/photos?owner=1&visibility=${visibility}`, {
          token: "owner",
        })
      ).json()
    ).photos;
  assert.equal((await list("private")).length, 2);
  assert.ok((await list("private")).every((p) => p.state === "private"));
  assert.equal((await list("published")).length, 1);
  assert.equal((await list("all")).length, 3);
  const first = await (
    await f.call("/api/photomode/photos?owner=1&visibility=private&limit=1", {
      token: "owner",
    })
  ).json();
  assert.ok(first.next);
  assert.equal(
    (
      await f.call(
        `/api/photomode/photos?owner=1&visibility=published&cursor=${encodeURIComponent(first.next)}`,
        { token: "owner" },
      )
    ).status,
    400,
  );
  const publicList = await (
    await f.call("/api/photomode/photos?visibility=private")
  ).json();
  assert.deepEqual(
    publicList.photos.map((p) => p.id),
    [ids[0]],
  );
  assert.equal(
    (
      await f.call("/api/photomode/photos?owner=1&visibility=invalid", {
        token: "owner",
      })
    ).status,
    400,
  );
});

test("original links persist through upload, edits, and publication", async (t) => {
  const f = await fixture(t);
  const link = "https://www.icloud.com/iclouddrive/example";
  const id = await f.reserve({ originalUrl: link });
  assert.equal((await f.upload(id)).status, 200);
  const update = (data) =>
    f.call(`/api/photomode/photos/${id}`, {
      method: "PUT",
      token: "owner",
      data,
    });
  const published = await update({ state: "published", returnPhoto: true });
  assert.equal(published.status, 200);
  const saved = (await published.json()).photo;
  assert.equal(saved.originalUrl, link);
  assert.equal(saved.state, "published");
  assert.equal(saved.game, "Game");
  const listed = await (await f.call("/api/photomode/photos")).json();
  assert.equal(listed.photos[0].originalUrl, link);
  for (const originalUrl of [
    "javascript:alert(1)",
    "http://site.test/a",
    "https://user:pass@site.test/a",
    "bad",
    "https://site.test/" + "a".repeat(2048),
  ]) {
    assert.equal((await update({ originalUrl })).status, 400);
  }
  assert.equal(
    (
      await update({
        originalUrl: "https://www.icloud.com/iclouddrive/updated",
      })
    ).status,
    200,
  );
  assert.equal(
    f.sql
      .prepare("SELECT original_url FROM photomode_photos WHERE id=?")
      .get(id).original_url,
    "https://www.icloud.com/iclouddrive/updated",
  );
  assert.equal((await update({ originalUrl: "" })).status, 200);
  assert.equal(
    f.sql
      .prepare("SELECT original_url FROM photomode_photos WHERE id=?")
      .get(id).original_url,
    "",
  );
});

test("missing original filter includes null/empty links, binds pagination, and is owner-only", async (t) => {
  const f = await fixture(t);
  const ids = [];
  for (const [i, hash] of ["a", "b", "c", "d"].entries()) {
    const id = await f.reserve({
      hash: hash.repeat(64),
      originalUrl: i === 0 ? "https://www.icloud.com/iclouddrive/example" : "",
    });
    await f.upload(id);
    if (i !== 1)
      await f.call(`/api/photomode/photos/${id}`, {
        method: "PUT",
        token: "owner",
        data: { state: "published" },
      });
    ids.push(id);
  }
  f.sql
    .prepare("UPDATE photomode_photos SET original_url=NULL WHERE id=?")
    .run(ids[2]);
  const list = async (path) =>
    await (await f.call(path, { token: "owner" })).json();
  const base =
    "/api/photomode/photos?owner=1&original=missing&visibility=all&limit=1";
  const first = await list(base);
  assert.equal(first.photos.length, 1);
  const found = [first.photos[0].id];
  let cursor = first.next;
  while (cursor) {
    const page = await list(base + "&cursor=" + encodeURIComponent(cursor));
    found.push(...page.photos.map((p) => p.id));
    cursor = page.next;
  }
  assert.deepEqual(found.sort(), ids.slice(1).sort());
  assert.equal(
    (
      await f.call(
        "/api/photomode/photos?owner=1&visibility=all&limit=1&cursor=" +
          encodeURIComponent(first.next),
        { token: "owner" },
      )
    ).status,
    400,
  );
  const published = await list(
    "/api/photomode/photos?owner=1&original=missing&visibility=published",
  );
  assert.deepEqual(
    published.photos.map((p) => p.id).sort(),
    ids.slice(2).sort(),
  );
  const publicList = await (
    await f.call("/api/photomode/photos?original=missing")
  ).json();
  assert.ok(publicList.photos.some((p) => p.id === ids[0]));
  assert.deepEqual(f.counts(), { gets: 0, puts: 8 });
});
