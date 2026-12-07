import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import worker from "../src/index.js";

test("public weekly results exclude test accounts before ranking while keeping admin and own entries", async (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  for (const migration of [
    "0001_initial.sql",
    "0002_qualifying_comparisons.sql",
    "0005_result_constructors.sql",
    "0006_round_drivers.sql",
  ])
    db.exec(
      readFileSync(
        new URL(`../migrations/${migration}`, import.meta.url),
        "utf8",
      ),
    );
  db.exec(
    "INSERT INTO f1_rounds(year,round,name,deadline_at) VALUES(2026,1,'Round One','2020-01-01T00:00:00Z'),(2026,2,'Test-only round','2020-01-01T00:00:00Z')",
  );
  for (const [round, manager, points] of [
    [1, "8", 999],
    [1, "1", 50],
    [1, "7", 50],
    [1, "9", 25],
    [2, "8", 100],
  ]) {
    db.prepare(
      "INSERT INTO f1_weekly_entries(year,round,manager_id,p1_driver_id,p2_driver_id,p3_driver_id,wildcard_driver_id,entry_status) VALUES(2026,?,?,?,?,?,?,'submitted')",
    ).run(round, manager, "a", "b", "c", "d");
    db.prepare(
      "INSERT INTO f1_weekly_scores(year,round,manager_id,total_points) VALUES(2026,?,?,?)",
    ).run(round, manager, points);
  }
  let signedInManager = "6";
  const env = {
    ADMIN_MANAGER_IDS: "6",
    AUTH_SERVICE: {
      fetch: async () =>
        Response.json({ ok: true, managerId: signedInManager }),
    },
    DB: {
      prepare(sql) {
        let values = [];
        return {
          bind(...args) {
            values = args;
            return this;
          },
          async all() {
            return { results: db.prepare(sql).all(...values) };
          },
          async first() {
            return db.prepare(sql).get(...values) ?? null;
          },
          async run() {
            return db.prepare(sql).run(...values);
          },
        };
      },
      async batch(statements) {
        return Promise.all(statements.map((statement) => statement.run()));
      },
    },
  };
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ MRData: { RaceTable: { Races: [] } } }),
  );
  const read = async (path, settings = env) => {
    const response = await worker.fetch(
      new Request(`https://example.com${path}`, {
        headers: { Authorization: "Bearer test" },
      }),
      settings,
    );
    assert.equal(response.status, 200);
    return response.json();
  };
  const publicResults = await read("/api/seasons/2026/weekly");
  assert.deepEqual(
    publicResults.races.map((race) => race.id),
    [1],
  );
  assert.deepEqual(
    publicResults.races[0].entries.map((entry) => entry.managerId),
    ["1", "7", "9"],
  );
  assert.deepEqual(
    publicResults.standings.map((standing) => [
      standing.managerId,
      standing.points,
      standing.rank,
    ]),
    [
      ["1", 50, 1],
      ["7", 50, 1],
      ["9", 25, 3],
    ],
  );
  const configured = await read("/api/seasons/2026/weekly", {
    ...env,
    TEST_MANAGER_IDS: "8, 9",
  });
  assert.deepEqual(
    configured.standings.map((standing) => standing.managerId),
    ["1", "7"],
  );
  const admin = await read("/api/admin/seasons/2026/weekly");
  assert.equal(
    admin.entries.filter((entry) => entry.manager_id === "8").length,
    2,
  );
  signedInManager = "8";
  const own = await read("/api/seasons/2026/weekly/me");
  assert.equal(own.entries.length, 2);
  assert.ok(own.entries.every((entry) => entry.manager_id === "8"));
  assert.ok(
    own.pastResults.every((race) =>
      race.entries.every((entry) => entry.managerId !== "8"),
    ),
  );
  assert.equal(
    db
      .prepare(
        "SELECT count(*) AS count FROM f1_weekly_entries WHERE manager_id='8'",
      )
      .get().count,
    2,
  );
  assert.equal(
    db
      .prepare(
        "SELECT count(*) AS count FROM f1_weekly_scores WHERE manager_id='8'",
      )
      .get().count,
    2,
  );
});
