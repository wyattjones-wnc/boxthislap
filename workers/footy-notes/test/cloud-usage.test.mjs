import assert from "node:assert/strict";
import { test } from "node:test";
import worker from "../src/index.js";
import { readCloudUsage, refreshCloudUsage } from "../src/cloud-usage.js";
import { SNAPSHOT_KEY, REFRESH_KEY } from "../../../modules/cloudUsage.js";
function fixture(managerId = "6") {
  const values = new Map();
  let reads = 0,
    writes = 0;
  const env = {
    ADMIN_MANAGER_IDS: "6",
    ALLOWED_ORIGINS: "https://site.test",
    GITHUB_ACTIONS_TOKEN: "secret",
    GITHUB_REPOSITORY: "owner/repo",
    CLOUD_USAGE: {
      async get(key) {
        reads++;
        return values.get(key) || null;
      },
      async put(key, value) {
        writes++;
        values.set(key, JSON.parse(value));
      },
      async delete(key) {
        values.delete(key);
      },
    },
    MANAGER_AUTH: { fetch: async () => Response.json({ ok: true, managerId }) },
    MEDIA_BUDGET: {
      idFromName: (n) => n,
      get: () => ({
        fetch: async () =>
          Response.json({ storage: 10, config: { enabled: true } }),
      }),
    },
  };
  const call = (token) =>
    worker.fetch(
      new Request("https://footy.test/api/cloud-usage", {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      }),
      env,
      {},
    );
  return { env, values, call, counts: () => ({ reads, writes }) };
}
test("usage is admin-only and unauthorized requests touch no snapshot storage", async () => {
  const owner = fixture();
  assert.equal((await owner.call()).status, 401);
  assert.deepEqual(owner.counts(), { reads: 0, writes: 0 });
  const other = fixture("8");
  assert.equal((await other.call("token")).status, 403);
  assert.deepEqual(other.counts(), { reads: 0, writes: 0 });
});
test("GET combines the private provider snapshot and live shared image guard without scans", async () => {
  const f = fixture();
  f.values.set(SNAPSHOT_KEY, {
    version: 1,
    sampledAt: "2026-12-19T00:00:00Z",
    datasets: {},
  });
  const response = await f.call("token");
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.snapshot.version, 1);
  assert.equal(body.imageBudget.status, "ok");
  assert.equal(body.imageBudget.value.storage, 10);
  assert.deepEqual(f.counts(), { reads: 1, writes: 0 });
  assert.equal(response.headers.get("Cache-Control"), "no-store");
});
test("missing and invalid snapshots are distinguished", async () => {
  const f = fixture();
  assert.equal(await readCloudUsage(f.env), null);
  f.values.set(SNAPSHOT_KEY, { version: 4 });
  await assert.rejects(readCloudUsage(f.env), /invalid/);
});
test("refresh dispatches only the fixed dev workflow and applies a bounded best-effort cooldown", async () => {
  const f = fixture();
  const calls = [];
  const now = Date.parse("2026-12-19T12:00:00Z");
  const dispatch = async (url, options) => {
    calls.push({ url, options });
    return new Response(null, { status: 204 });
  };
  const first = await refreshCloudUsage(f.env, dispatch, now);
  assert.equal(first.queued, true);
  const second = await refreshCloudUsage(f.env, dispatch, now + 1000);
  assert.equal(second.queued, false);
  assert.equal(calls.length, 1);
  assert.equal(JSON.parse(calls[0].options.body).ref, "dev");
  assert.equal(
    JSON.parse(calls[0].options.body).inputs.task,
    "cloud-usage-refresh",
  );
  assert.ok(
    calls[0].url.endsWith("/deploy-image-library-worker.yml/dispatches"),
  );
});
test("a failed dispatch releases its cooldown without exposing upstream secrets", async () => {
  const f = fixture();
  await assert.rejects(
    refreshCloudUsage(
      f.env,
      async () => new Response("secret", { status: 403 }),
    ),
    /GitHub could not/,
  );
  assert.ok(!f.values.has(REFRESH_KEY));
});
