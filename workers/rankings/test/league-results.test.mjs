import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { handleSiteFeaturesRequest } from "../src/site-features.js";
function setup(t) {
  const db = new DatabaseSync(":memory:");
  db.exec(
    readFileSync(
      new URL(
        "../migrations/0022_league_results_visibility.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  t.after(() => db.close());
  const env = {
    DB: {
      prepare(sql) {
        return {
          bind(...args) {
            return {
              async first() {
                return db.prepare(sql).get(...args) || null;
              },
              async run() {
                return {
                  meta: { changes: db.prepare(sql).run(...args).changes },
                };
              },
            };
          },
        };
      },
    },
  };

  const call = (
    method = "GET",
    body = {},
    id = null,
    admin = false,
    channel = "dev",
  ) => {
    const url = new URL(
      `https://test/api/${admin ? "admin/" : ""}league-results?channel=${channel}`,
    );
    return handleSiteFeaturesRequest({
      env,
      url,
      request: new Request(url, { method }),
      readBody: async () => body,
      requireManager: async () => {
        if (!id) throw Object.assign(new Error("Sign in"), { status: 401 });
        return { sub: id };
      },
      readManagerCatalog: async () => [
        { id: "6", name: "Wyatt Jones", displayName: "Wyatt" },
        { id: "2", name: "Sean", displayName: "Sean" },
      ],
    });
  };
  return { call, db };
}
test("results visibility is independent, reversible, channel scoped and revision protected", async (t) => {
  const { call } = setup(t);
  assert.deepEqual(await call(), { visibility: {}, revision: 0 });
  const visibility = {
    "fantasy-critic-2026": false,
    "fantasy-office-2026": true,
    "fantasy-critic-2026-awards": false,
    "fantasy-office-2026-awards": true,
  };
  await call("PUT", { visibility, expectedRevision: 0 }, "6", true);
  assert.deepEqual((await call()).visibility, visibility);
  assert.deepEqual((await call("GET", {}, null, false, "main")).visibility, {});
  await assert.rejects(
    call("PUT", { visibility, expectedRevision: 0 }, "6", true),
    { status: 409 },
  );
  visibility["fantasy-critic-2026"] = true;
  visibility["fantasy-critic-2026-awards"] = true;
  await call("PUT", { visibility, expectedRevision: 1 }, "6", true);
  assert.equal((await call()).visibility["fantasy-critic-2026"], true);
  assert.equal((await call()).visibility["fantasy-critic-2026-awards"], true);
});
test("only admins may write and invalid settings are rejected", async (t) => {
  const { call } = setup(t);
  const body = { visibility: { "world-cup": false }, expectedRevision: 0 };
  await assert.rejects(call("PUT", body, null, true), { status: 401 });
  await assert.rejects(call("PUT", body, "2", true), { status: 403 });
  await assert.rejects(call("PUT", body), { status: 405 });
  for (const visibility of [
    [],
    { other: true },
    { "world-cup": "false" },
    { "other-awards": true },
    { "world-cup-awards": "true" },
  ]) {
    await assert.rejects(call("PUT", { ...body, visibility }, "6", true), {
      status: 400,
    });
  }
});

test("audience modes persist independently without changing other leagues", async (t) => {
  const { call } = setup(t);
  const visibility = {
    "fantasy-critic-2026": "public",
    "fantasy-critic-2026-awards": "admin",
    "fantasy-office-2026": "hidden",
    "world-cup": false,
  };
  await call("PUT", { visibility, expectedRevision: 0 }, "6", true);
  assert.deepEqual((await call()).visibility, visibility);
  await assert.rejects(
    call(
      "PUT",
      { visibility: { "world-cup": "members" }, expectedRevision: 1 },
      "6",
      true,
    ),
    { status: 400 },
  );
});
