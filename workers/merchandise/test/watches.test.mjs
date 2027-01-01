import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";
import { watchRequest } from "../src/watches.js";
const url = (path) => new URL(`https://test/api/watches/${path}`);
function database(owned = true) {
  const calls = [];
  return {
    calls,
    prepare(sql) {
      const stmt = {
        sql,
        args: [],
        bind(...args) {
          this.args = args;
          calls.push(this);
          return this;
        },
        async first() {
          return owned ? { id: "label" } : null;
        },
        async all() {
          return { results: [] };
        },
        async run() {
          return {};
        },
      };
      return stmt;
    },
    async batch(statements) {
      return Promise.all(statements.map((s) => s.run()));
    },
  };
}
test("watch API rejects unauthenticated requests before database access", async () => {
  const response = await worker.fetch(
    new Request("https://test/api/watches/labels"),
    {},
  );
  assert.equal(response.status, 401);
});
test("watch API rejects authenticated non-admin managers", async () => {
  const response = await worker.fetch(
    new Request("https://test/api/watches/labels", {
      headers: { Authorization: "Bearer token" },
    }),
    {
      ADMIN_MANAGER_IDS: "6",
      MANAGER_AUTH: {
        fetch: async () => Response.json({ ok: true, managerId: "7" }),
      },
    },
  );
  assert.equal(response.status, 403);
});
test("label list and assignments are scoped to signed-in manager", async () => {
  const DB = database();
  assert.deepEqual(
    await watchRequest(new Request(url("labels")), { DB }, "6", url("labels")),
    { labels: [], entries: [] },
  );
  assert.ok(DB.calls.every((call) => call.args[0] === "6"));
});
test("cannot change labels owned by another manager", async () => {
  const DB = database(false);
  await assert.rejects(
    watchRequest(
      new Request(url("labels/other/entries/watch"), { method: "PUT" }),
      { DB },
      "6",
      url("labels/other/entries/watch"),
    ),
    { status: 404 },
  );
  assert.equal(DB.calls.length, 1);
});
test("assigning labels is idempotent and permits multiple labels per watch", async () => {
  const DB = database();
  for (const label of ["first", "second"])
    await watchRequest(
      new Request(url(`labels/${label}/entries/watch`), { method: "PUT" }),
      { DB },
      "6",
      url(`labels/${label}/entries/watch`),
    );
  assert.deepEqual(
    DB.calls
      .filter((call) => call.sql.startsWith("INSERT"))
      .map((call) => call.args),
    [
      ["6", "first", "watch"],
      ["6", "second", "watch"],
    ],
  );
});
test("rejects empty and oversized label names", async () => {
  for (const name of ["", "   ", "x".repeat(81)]) {
    await assert.rejects(
      watchRequest(
        new Request(url("labels"), {
          method: "POST",
          body: JSON.stringify({ name }),
        }),
        { DB: database() },
        "6",
        url("labels"),
      ),
      { status: 400 },
    );
  }
});
