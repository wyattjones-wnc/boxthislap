import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { handleSiteFeaturesRequest } from "../src/site-features.js";
function setup(t) {
  const db = new DatabaseSync(":memory:");
  db.exec(
    readFileSync(
      new URL("../migrations/0020_site_features.sql", import.meta.url),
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
      `https://test/api/${admin ? "admin/" : ""}site-features?channel=${channel}`,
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
const body = (expectedRevision = 0, leaguePresentationsPublic = false) => ({
  expectedRevision,
  leaguePresentationsPublic,
  presentations: {
    "fantasy-critic-2026": "https://example.test/fantasy%20critic.pptx",
    "fantasy-office-2026": "https://example.test/office.key",
  },
});
test("default flag is off; only admins see links until publication; public access is shared and reversible", async (t) => {
  const { call } = setup(t);
  assert.deepEqual(await call(), {
    leaguePresentationsPublic: false,
    presentations: {},
  });
  const saved = await call("PUT", body(), "6", true);
  assert.equal(saved.revision, 1);
  assert.deepEqual((await call()).presentations, {});
  assert.equal(
    Object.keys((await call("GET", {}, "6", true)).presentations).length,
    2,
  );
  await call("PUT", body(1, true), "6", true);
  assert.equal(Object.keys((await call()).presentations).length, 2);
  assert.equal((await call()).leaguePresentationsPublic, true);
  await call("PUT", body(2, false), "6", true);
  assert.deepEqual((await call()).presentations, {});
  assert.deepEqual(await call("GET", {}, null, false, "main"), {
    leaguePresentationsPublic: false,
    presentations: {},
  });
});
test("server rejects anonymous and non-admin changes regardless of client admin flags", async (t) => {
  const { call } = setup(t);
  await assert.rejects(call("PUT", { ...body(), isAdmin: true }, null, true), {
    status: 401,
  });
  await assert.rejects(call("PUT", { ...body(), isAdmin: true }, "2", true), {
    status: 403,
  });
  await assert.rejects(call("GET", {}, "2", true), { status: 403 });
  await assert.rejects(call("PUT", body(), "6", false), { status: 405 });
});
test("stale writes fail atomically and main/dev settings stay separate", async (t) => {
  const { call } = setup(t);
  await call("PUT", body(), "6", true);
  await assert.rejects(call("PUT", body(), "6", true), { status: 409 });
  await call("PUT", body(1, true), "6", true);
  await assert.rejects(call("PUT", body(1, false), "6", true), { status: 409 });
  assert.equal((await call()).leaguePresentationsPublic, true);
  await call("PUT", body(), "6", true, "main");
  assert.equal(
    (await call("GET", {}, null, false, "main")).leaguePresentationsPublic,
    false,
  );
});
test("validates flags, revisions, direct HTTPS file links and configured league IDs", async (t) => {
  const { call } = setup(t);
  for (const invalid of [
    { ...body(), leaguePresentationsPublic: "true" },
    { ...body(), expectedRevision: -1 },
    { ...body(), presentations: { other: "https://example.test/a.pptx" } },
    {
      ...body(),
      presentations: { "fantasy-critic-2026": "javascript:alert(1)" },
    },
    {
      ...body(),
      presentations: {
        "fantasy-critic-2026": "https://chatgpt.com/library/share/example",
      },
    },
    {
      ...body(),
      presentations: {
        "fantasy-critic-2026": "https://user:pass@example.test/a.pptx",
      },
    },
    { ...body(0, true), presentations: {} },
  ])
    await assert.rejects(call("PUT", invalid, "6", true), { status: 400 });
  await assert.rejects(call("GET", {}, null, false, "other"), { status: 400 });
});
