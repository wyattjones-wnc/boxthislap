import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import worker from "../src/index.js";
import { billingPeriod, MediaBudget, reserve } from "../src/budget.js";
import { imageInfo } from "../src/image-info.js";
const png =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==";
const defaults = {
  enabled: true,
  billingDay: 15,
  storageLimit: 1000,
  readLimit: 2,
  writeLimit: 2,
  dailyLimit: 4,
  baselineBytes: 0,
};
function budgetFixture() {
  let values = new Map(),
    tail = Promise.resolve();
  const ctx = {
    storage: {
      transaction: (work) => {
        const run = tail.then(async () => {
          const staged = new Map(values);
          const result = await work({
            get: async (key) => structuredClone(staged.get(key)),
            put: async (key, value) => {
              staged.set(key, structuredClone(value));
            },
          });
          values = staged;
          return result;
        });
        tail = run.catch(() => undefined);
        return run;
      },
    },
  };
  const budget = new MediaBudget(ctx);
  const call = (path, data, method = "POST") =>
    budget.fetch(
      new Request(`https://budget${path}`, {
        method,
        body: data === undefined ? undefined : JSON.stringify(data),
      }),
    );
  return {
    budget,
    call,
    binding: {
      idFromName: (name) => name,
      get: () => ({ fetch: (...args) => budget.fetch(new Request(...args)) }),
    },
  };
}
async function fixture(context) {
  const sql = new DatabaseSync(":memory:");
  context.after(() => sql.close());
  sql.exec(
    await readFile(
      new URL(
        "../../footy-notes/migrations/0012_image_library.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  const DB = {
    prepare: (query) => {
      let values = [];
      const statement = {
        bind: (...args) => {
          values = args;
          return statement;
        },
        first: async () => sql.prepare(query).get(...values) || null,
        all: async () => ({ results: sql.prepare(query).all(...values) }),
        run: async () => ({
          meta: { changes: Number(sql.prepare(query).run(...values).changes) },
        }),
      };
      return statement;
    },
    batch: async (statements) => {
      sql.exec("BEGIN");
      try {
        const results = [];
        for (const s of statements) results.push(await s.run());
        sql.exec("COMMIT");
        return results;
      } catch (e) {
        sql.exec("ROLLBACK");
        throw e;
      }
    },
  };
  const budget = budgetFixture(),
    objects = new Map();
  let puts = 0,
    gets = 0;
  const env = {
    DB,
    MEDIA_BUDGET: budget.binding,
    ALLOWED_ORIGINS: "https://site.test",
    ADMIN_MANAGER_IDS: "6",
    MANAGER_AUTH: {
      fetch: async (_url, options) => {
        const token = JSON.parse(options.body).accessToken;
        return Response.json(
          token === "admin" || token === "manager"
            ? { ok: true, managerId: token === "admin" ? "6" : "8" }
            : { ok: false },
          { status: token === "bad" ? 401 : 200 },
        );
      },
    },
    IMAGES: {
      put: async (key, bytes, options) => {
        puts++;
        objects.set(key, {
          body: bytes,
          size: bytes.length,
          httpMetadata: options.httpMetadata,
          httpEtag: '"fixture"',
        });
      },
      get: async (key) => {
        gets++;
        return objects.get(key);
      },
      delete: async (key) => objects.delete(key),
    },
  };
  const call = (
    path,
    data,
    token = "admin",
    method = data === undefined ? "GET" : "POST",
  ) =>
    worker.fetch(
      new Request(`https://library.test${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          Origin: "https://site.test",
          "Content-Type": "application/json",
        },
        body: data === undefined ? undefined : JSON.stringify(data),
      }),
      env,
      { waitUntil: () => {} },
    );
  return { call, env, budget, counts: () => ({ puts, gets }) };
}
test("billing cycle boundaries use the configured day, including year changes", () => {
  assert.equal(billingPeriod(Date.UTC(2026, 0, 14), 15), "2025-12-15");
  assert.equal(billingPeriod(Date.UTC(2026, 0, 15), 15), "2026-01-15");
});
test("shared budget starts closed, reserves atomically, retains failed attempts, and releases once", async () => {
  const f = budgetFixture();
  assert.equal(
    (await f.call("/reserve", { operation: "write", bytes: 1 })).status,
    503,
  );
  assert.equal((await f.call("/configure", defaults, "PUT")).status, 200);
  const results = await Promise.all(
    Array.from({ length: 4 }, () =>
      f.call("/reserve", { operation: "write", bytes: 10 }),
    ),
  );
  assert.deepEqual(
    results.map((r) => r.status),
    [200, 200, 429, 429],
  );
  assert.equal(
    (await f.call("/configure", { ...defaults, billingDay: 1 }, "PUT")).status,
    409,
  );
  await f.call("/release", { key: "deleted-object", bytes: 10 });
  await f.call("/release", { key: "deleted-object", bytes: 10 });
  const state = await (await f.call("/status", undefined, "GET")).json();
  assert.equal(state.storage, 10);
  assert.equal(state.writes, 2);
});
test("storage limits stop new bytes but preserve reads and cleanup", () => {
  const state = {
    config: { ...defaults, initialized: true, storageLimit: 10 },
    storage: 20,
    reads: 0,
    writes: 0,
    daily: 0,
    period: "",
    day: "",
  };
  reserve(state, { operation: "read" });
  assert.throws(
    () => reserve(state, { operation: "write", bytes: 1 }),
    /R2 reserved storage safety limit/,
  );
  reserve(state, { operation: "delete" });
  state.config.enabled = false;
  reserve(state, { operation: "delete" });
  assert.throws(
    () => reserve(state, { operation: "write", bytes: 1 }),
    /stopped/,
  );
});
test("authentication and admin restrictions reject mutations before storage access", async (context) => {
  const f = await fixture(context);
  assert.equal(
    (
      await f.call(
        "/api/images/content",
        { kind: "movies", title: "Paddington" },
        "manager",
      )
    ).status,
    403,
  );
  assert.equal(
    (await f.call("/api/images/catalog", undefined, "bad")).status,
    401,
  );
  assert.deepEqual(f.counts(), { puts: 0, gets: 0 });
});
test("normalized titles and aliases share images; ambiguous titles require manager-scoped links", async (context) => {
  const f = await fixture(context);
  await f.budget.call("/configure", defaults, "PUT");
  const create = async (title, year) =>
    (
      await (
        await f.call("/api/images/content", {
          kind: "movies",
          title,
          year,
          aliases: ["PADDINGTON"],
        })
      ).json()
    ).content;
  const first = await create("Paddington", "2014");
  const upload = await f.call("/api/images/files", {
    contentId: first.id,
    dataUrl: `data:image/png;base64,${png}`,
  });
  assert.equal(upload.status, 201);
  await f.call("/api/images/files", {
    contentId: first.id,
    dataUrl: `data:image/png;base64,${png}`,
  });
  assert.equal(f.counts().puts, 1);
  const resolve = async (token) =>
    (
      await (
        await f.call(
          "/api/images/resolve",
          { items: [{ id: "7", kind: "movies", title: "  PADDINGTon  " }] },
          token,
        )
      ).json()
    ).matches[0];
  assert.equal((await resolve("manager")).files.length, 1);
  await create("Paddington", "2099");
  assert.equal((await resolve("manager")).candidates.length, 2);
  assert.equal((await resolve("manager")).files.length, 0);
  assert.equal(
    (
      await f.call(
        "/api/images/link",
        { itemId: "7", kind: "movies", contentId: first.id },
        "manager",
        "PUT",
      )
    ).status,
    200,
  );
  assert.equal((await resolve("manager")).files.length, 1);
  assert.equal((await resolve("admin")).files.length, 0);
});
test("presets enforce dimensions and versions; exactly one default survives competing updates", async (context) => {
  const f = await fixture(context);
  const add = async (name) =>
    (
      await (
        await f.call(
          "/api/images/presets",
          { name, context: "movies", width: 1, height: 1, is_default: true },
          "admin",
          "PUT",
        )
      ).json()
    ).preset;
  const first = await add("Wide"),
    second = await add("Square");
  let presets = (await (await f.call("/api/images/presets")).json()).presets;
  assert.equal(presets.filter((p) => p.is_default).length, 1);
  const changed = presets.find((p) => p.id === first.id);
  assert.equal(changed.version, 2);
  const results = await Promise.all(
    [1, 2].map((width) =>
      f.call(
        "/api/images/presets",
        { ...second, width, version: second.version },
        "admin",
        "PUT",
      ),
    ),
  );
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  const content = (
    await (
      await f.call("/api/images/content", { kind: "movies", title: "Movie" })
    ).json()
  ).content;
  const response = await f.call("/api/images/files", {
    contentId: content.id,
    dataUrl: `data:image/png;base64,${png}`,
    presetId: first.id,
    presetVersion: first.version,
  });
  assert.equal(response.status, 409);
  assert.equal(f.counts().puts, 0);
});
test("closed or exhausted gates prevent R2 access, including anonymous image reads", async (context) => {
  const f = await fixture(context);
  assert.equal((await f.call("/media/library/abc.png")).status, 503);
  assert.equal(f.counts().gets, 0);
  const c = (
    await (
      await f.call("/api/images/content", { kind: "movies", title: "Movie" })
    ).json()
  ).content;
  assert.equal(
    (
      await f.call("/api/images/files", {
        contentId: c.id,
        dataUrl: `data:image/png;base64,${png}`,
      })
    ).status,
    503,
  );
  assert.equal(f.counts().puts, 0);
});
test("server inspects image bytes and rejects spoofed formats and oversized dimensions", () => {
  const bytes = Uint8Array.from(Buffer.from(png, "base64"));
  assert.deepEqual(imageInfo(bytes), {
    width: 1,
    height: 1,
    mime: "image/png",
  });
  assert.throws(() => imageInfo(new Uint8Array([1, 2, 3])), /valid PNG/);
  new DataView(bytes.buffer).setUint32(16, 9000);
  assert.throws(() => imageInfo(bytes), /16 million/);
});
test("bundled files gain shared metadata without R2 uploads", async (context) => {
  const f = await fixture(context),
    c = (
      await (
        await f.call("/api/images/content", { kind: "games", title: "Game" })
      ).json()
    ).content;
  const input = {
    contentId: c.id,
    files: [
      {
        path: "assets/ranking/games/1/example.webp",
        width: 100,
        height: 60,
        byte_size: 2000,
      },
    ],
  };
  assert.equal((await f.call("/api/images/bundled", input)).status, 200);
  assert.equal((await f.call("/api/images/bundled", input)).status, 200);
  const resolved = (
    await (
      await f.call(
        "/api/images/resolve",
        { items: [{ id: "999", kind: "games", title: "Game" }] },
        "manager",
      )
    ).json()
  ).matches[0];
  assert.equal(resolved.files.length, 1);
  assert.equal(resolved.files[0].location, "bundled");
  assert.deepEqual(f.counts(), { puts: 0, gets: 0 });
});
test("Footy image routes return a structured cutoff without reaching R2", async () => {
  const { default: footy } = await import("../../footy-notes/src/index.js");
  let reads = 0;
  const env = {
    ROSTER_MEDIA: {
      get: async () => {
        reads++;
      },
    },
    MATCH_MEDIA: {
      get: async () => {
        reads++;
      },
    },
  };
  for (const path of ["/media/rosters/any.webp", "/media/match-images/any"]) {
    const response = await footy.fetch(
      new Request(`https://footy.test${path}`),
      env,
      {},
    );
    assert.equal(response.status, 503);
    assert.match((await response.json()).error, /stopped/);
  }
  assert.equal(reads, 0);
});
test("binary uploads avoid base64 expansion and retain server image validation", async (context) => {
  const f = await fixture(context);
  await f.budget.call("/configure", defaults, "PUT");
  const c = (
    await (
      await f.call("/api/images/content", { kind: "movies", title: "Movie" })
    ).json()
  ).content;
  const form = new FormData();
  form.set("contentId", c.id);
  form.set(
    "file",
    new Blob([Buffer.from(png, "base64")], { type: "image/png" }),
    "image.png",
  );
  const response = await worker.fetch(
    new Request("https://library.test/api/images/files", {
      method: "POST",
      headers: { Authorization: "Bearer admin", Origin: "https://site.test" },
      body: form,
    }),
    f.env,
    { waitUntil() {} },
  );
  assert.equal(response.status, 201);
  assert.equal(f.counts().puts, 1);
});

test("editing replaces only the selected title association and keeps immutable originals", async (context) => {
  const f = await fixture(context);
  await f.budget.call("/configure", defaults, "PUT");
  const create = async (title) =>
    (
      await (
        await f.call("/api/images/content", { kind: "movies", title })
      ).json()
    ).content;
  const content = await create("Paddington"),
    other = await create("Other title");
  const original = (
    await (
      await f.call("/api/images/files", {
        contentId: content.id,
        dataUrl: `data:image/png;base64,${png}`,
      })
    ).json()
  ).file;
  await f.call("/api/images/files", {
    contentId: other.id,
    dataUrl: `data:image/png;base64,${png}`,
  });
  const editedBytes = Buffer.concat([
    Buffer.from(png, "base64"),
    Buffer.from([0]),
  ]).toString("base64");
  const invalid = await f.call("/api/images/files", {
    contentId: content.id,
    replaceFileId: "missing",
    dataUrl: `data:image/png;base64,${editedBytes}`,
  });
  assert.equal(invalid.status, 404);
  assert.equal(f.counts().puts, 1);
  const saved = await f.call("/api/images/files", {
    contentId: content.id,
    replaceFileId: original.id,
    dataUrl: `data:image/png;base64,${editedBytes}`,
  });
  assert.equal(saved.status, 201);
  const edited = (await saved.json()).file;
  const list = async (id) =>
    (await (await f.call(`/api/images/content/${id}`)).json()).files;
  assert.deepEqual(
    (await list(content.id)).map((v) => v.id),
    [edited.id],
  );
  assert.deepEqual(
    (await list(other.id)).map((v) => v.id),
    [original.id],
  );
  assert.equal(
    (
      await f.env.DB.prepare("SELECT id FROM image_files WHERE id=?")
        .bind(original.id)
        .first()
    ).id,
    original.id,
  );
  const unchanged = await f.call("/api/images/files", {
    contentId: content.id,
    replaceFileId: edited.id,
    dataUrl: `data:image/png;base64,${editedBytes}`,
  });
  assert.equal(unchanged.status, 201);
  assert.equal((await list(content.id)).length, 1);
  assert.equal(f.counts().puts, 2);
});

test("retiring a legacy daily cap preserves counters and independent R2 ceilings", async () => {
  const f = budgetFixture();
  await f.call(
    "/configure",
    { ...defaults, dailyLimit: 1, readLimit: 3 },
    "PUT",
  );
  assert.equal((await f.call("/reserve", { operation: "read" })).status, 200);
  assert.equal((await f.call("/reserve", { operation: "read" })).status, 200);
  assert.equal((await f.call("/reserve", { operation: "read" })).status, 200);
  const denied = await f.call("/reserve", { operation: "read" });
  assert.equal(denied.status, 429);
  assert.match((await denied.json()).error, /R2 Class B/);
  assert.equal(
    (await f.call("/reserve", { operation: "write", bytes: 1 })).status,
    200,
  );
  assert.equal((await f.call("/reserve", { operation: "list" })).status, 200);
  const writeDenied = await f.call("/reserve", {
    operation: "write",
    bytes: 1,
  });
  assert.equal(writeDenied.status, 429);
  assert.match((await writeDenied.json()).error, /R2 Class A/);
  assert.equal((await f.call("/reserve", { operation: "delete" })).status, 200);
  const state = await (await f.call("/status", undefined, "GET")).json();
  assert.equal(state.reads, 3);
  assert.equal(state.writes, 2);
  assert.equal(state.storage, 1);
  assert.equal(state.daily, 6);
  assert.equal(state.config.readLimit, 3);
  assert.equal(state.config.dailyLimit, undefined);
});
test("R2 configuration accepts separate headroom ceilings and rejects higher values", async () => {
  const f = budgetFixture();
  const caps = {
    ...defaults,
    storageLimit: 9_000_000_000,
    readLimit: 9_000_000,
    writeLimit: 900_000,
  };
  assert.equal((await f.call("/configure", caps, "PUT")).status, 200);
  for (const key of ["storageLimit", "readLimit", "writeLimit"]) {
    assert.equal(
      (await f.call("/configure", { ...caps, [key]: caps[key] + 1 }, "PUT"))
        .status,
      400,
    );
  }
});

test("stored legacy state loses only the daily cutoff, not prior usage", () => {
  const now = Date.UTC(2026, 11, 20, 12);
  const state = {
    config: { ...defaults, initialized: true, dailyLimit: 1 },
    storage: 10,
    reads: 1,
    writes: 1,
    daily: 2000,
    period: billingPeriod(now, defaults.billingDay),
    day: "2026-12-20",
  };
  reserve(state, { operation: "read" }, now);
  assert.equal(state.daily, 2001);
  assert.equal(state.reads, 2);
  assert.equal(state.writes, 1);
  assert.equal(state.storage, 10);
  assert.equal(state.config.dailyLimit, undefined);
});
