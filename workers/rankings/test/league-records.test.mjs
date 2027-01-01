import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { handleLeagueRecordsRequest } from "../src/league-records.js";
function setup(t) {
  const db = new DatabaseSync(":memory:");
  db.exec(
    readFileSync(
      new URL("../migrations/0023_league_records.sql", import.meta.url),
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
      `https://test/api/${admin ? "admin/" : ""}league-records?channel=${channel}`,
    );
    return handleLeagueRecordsRequest({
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

test("imports all 12 records, preserves known winners and leaves unknown fields blank", async (t) => {
  const { call } = setup(t);
  const state = await call();
  assert.equal(state.initialized, true);
  assert.equal(state.records.length, 12);
  assert.equal(
    state.records.find((row) => row.ID === "2")["Winner Manager ID"],
    "6",
  );
  assert.equal(
    state.records.find((row) => row.ID === "1")["Winner Manager ID"],
    "4",
  );
  assert.equal(
    state.records.find((row) => row.ID === "11")["Winner Manager ID"],
    "1",
  );
  const critic = state.records.find((row) => row.ID === "6");
  assert.equal(critic.IsCompleted, "FALSE");
  assert.equal(critic["Winner Manager ID"], "");
  assert.equal(critic["Award Image"], "");
  assert.equal(critic.DraftCompleted, "TRUE");
  assert.equal(critic["Due Date"], "12/31/25");
  assert.deepEqual(await call("GET", {}, null, false, "main"), {
    records: [],
    revision: 0,
    initialized: false,
  });
});
test("admin edits are atomic, revision protected and survive migration reruns", async (t) => {
  const { call, db } = setup(t);
  const before = await call();
  const records = structuredClone(before.records);
  Object.assign(
    records.find((row) => row.ID === "6"),
    {
      IsCompleted: "TRUE",
      "Winner Manager ID": "2",
      "Award Image": "fantasy-critic-2026.png",
    },
  );
  const body = { records, expectedRevision: before.revision };
  await call("PUT", body, "6", true);
  const after = await call();
  assert.deepEqual(after.records, records);
  assert.equal(after.revision, 2);
  assert.deepEqual(
    after.records.filter((row) => row.ID !== "6"),
    before.records.filter((row) => row.ID !== "6"),
  );
  await assert.rejects(call("PUT", body, "6", true), { status: 409 });
  db.exec(
    readFileSync(
      new URL("../migrations/0023_league_records.sql", import.meta.url),
      "utf8",
    ),
  );
  assert.deepEqual(await call(), after);
});
test("rejects unauthorized writes, invalid managers and destructive replacement", async (t) => {
  const { call } = setup(t);
  const state = await call();
  const body = { records: state.records, expectedRevision: state.revision };
  await assert.rejects(call("PUT", body, null, true), { status: 401 });
  await assert.rejects(call("PUT", body, "2", true), { status: 403 });
  await assert.rejects(call("PUT", body), { status: 405 });
  await assert.rejects(call("PUT", body, "6", true, "main"), { status: 409 });
  await assert.rejects(call("PUT", { ...body, records: [] }, "6", true), {
    status: 400,
  });
  for (const patch of [
    { "Winner Manager ID": "999" },
    { IsCompleted: "yes" },
    { "Award Image": "../bad.png" },
    { Name: "Changed identity" },
    { unexpected: "bad" },
  ]) {
    const records = structuredClone(state.records);
    Object.assign(
      records.find((row) => row.ID === "6"),
      patch,
    );
    await assert.rejects(call("PUT", { ...body, records }, "6", true), {
      status: 400,
    });
  }
  assert.deepEqual(await call(), state);
});

test("promotion copies saved dev winners once and keeps main edits isolated", async (t) => {
  const { call, db } = setup(t);
  const dev = await call();
  dev.records.find((row) => row.ID === "6")["Winner Manager ID"] = "2";
  dev.records.find((row) => row.ID === "6").IsCompleted = "TRUE";
  await call(
    "PUT",
    { records: dev.records, expectedRevision: dev.revision },
    "6",
    true,
  );
  const migration = readFileSync(
    new URL("../migrations/0024_promote_league_records.sql", import.meta.url),
    "utf8",
  );
  db.exec(migration);
  const main = await call("GET", {}, null, false, "main");
  assert.equal(main.initialized, true);
  assert.deepEqual(main.records, dev.records);
  const records = structuredClone(main.records);
  records.find((row) => row.ID === "6")["Winner Manager ID"] = "6";
  const body = { records, expectedRevision: main.revision };
  await assert.rejects(call("PUT", body, "2", true, "main"), { status: 403 });
  await call("PUT", body, "6", true, "main");
  await assert.rejects(call("PUT", body, "6", true, "main"), { status: 409 });
  db.exec(migration);
  assert.deepEqual(
    (await call("GET", {}, null, false, "main")).records,
    records,
  );
  assert.deepEqual((await call()).records, dev.records);
});
