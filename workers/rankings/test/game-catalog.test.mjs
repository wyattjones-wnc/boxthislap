import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import worker, { readGameCatalog } from "../src/index.js";
import { createHmac } from "node:crypto";
test("names-only catalog is manager scoped, indexed, bounded and independent of snapshots", async (t) => {
  const sql = new DatabaseSync(":memory:");
  t.after(() => sql.close());
  sql.exec(
    "CREATE TABLE ranking_items(manager_id TEXT,ranking_type TEXT,item_id TEXT,name TEXT,archived INTEGER,PRIMARY KEY(manager_id,ranking_type,item_id))",
  );
  const insert = sql.prepare("INSERT INTO ranking_items VALUES(?,?,?,?,?)");
  for (let i = 0; i < 505; i++)
    insert.run("6", "games", String(i).padStart(4, "0"), `Game ${i}`, i % 2);
  insert.run("8", "games", "other", "Other manager", 0);
  insert.run("6", "movies", "movie", "Movie", 0);
  const queries = [];
  const env = {
    AUTH_SECRET: "test-secret",
    DB: {
      prepare(query) {
        queries.push(query);
        return {
          bind(...values) {
            return {
              all: async () => ({ results: sql.prepare(query).all(...values) }),
            };
          },
        };
      },
    },
  };
  const games = await readGameCatalog(env, "6");
  assert.equal(games.length, 500);
  assert.ok(games.some((g) => g.name === "Game 1"));
  assert.ok(
    games.every((g) => !g.name.includes("Other") && g.name !== "Movie"),
  );
  assert.equal(queries.length, 1);
  assert.match(
    sql.prepare("EXPLAIN QUERY PLAN " + queries[0]).get("6").detail,
    /INDEX/,
  );
  const token = (id) => {
    const data = Buffer.from(
      JSON.stringify({
        sub: id,
        typ: "access",
        exp: Math.floor(Date.now() / 1000) + 300,
      }),
    ).toString("base64url");
    return `${data}.${createHmac("sha256", env.AUTH_SECRET).update(data).digest("base64url")}`;
  };
  const call = (authorization) =>
    worker.fetch(
      new Request("https://rankings.test/api/managers/6/games-catalog", {
        headers: authorization
          ? { Authorization: `Bearer ${authorization}` }
          : {},
      }),
      env,
    );
  assert.equal((await call()).status, 401);
  assert.equal((await call(token("8"))).status, 403);
  assert.equal((await call(token("6"))).status, 200);
});
