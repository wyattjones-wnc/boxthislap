import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { addDraftItem, updateDraftItem } from "../src/index.js";

function database() {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL("../migrations/0001_initial.sql", import.meta.url), "utf8"));
  for (const name of ["0003_draft_lists.sql", "0004_draft_item_statuses.sql", "0006_draft_item_notes.sql", "0021_draft_image_positions.sql"]) db.exec(readFileSync(new URL(`../migrations/${name}`, import.meta.url), "utf8"));
  db.exec("INSERT INTO draft_sheets (manager_id, sheet_id, name, position) VALUES ('6', 'test', 'Test', 1)");
  const env = { DB: {
    prepare(sql) {
      return { bind(...args) { return {
        first: async () => db.prepare(sql).get(...args),
        all: async () => ({ results: db.prepare(sql).all(...args) }),
        run: () => db.prepare(sql).run(...args),
      }; } };
    },
    async batch(statements) {
      db.exec("BEGIN");
      try { for (const statement of statements) statement.run(); db.exec("COMMIT"); }
      catch (error) { db.exec("ROLLBACK"); throw error; }
    },
  } };
  return { db, env };
}

test("draft image positions persist, default to center, and survive unrelated edits", async () => {
  const { db, env } = database();
  try {
    const added = await addDraftItem(env, "6", "test", { name: "Image", imageUrl: "https://example.com/image.jpg", imagePositionX: 0, imagePositionY: 92, revision: 0 });
    assert.equal(added.item.imagePositionX, 0);
    assert.equal(added.item.imagePositionY, 92);
    const edited = await updateDraftItem(env, "6", "test", added.item.id, { name: "Renamed", revision: 1 });
    assert.equal(edited.item.imagePositionX, 0);
    assert.equal(edited.item.imagePositionY, 92);
    const row = db.prepare("SELECT image_position_x, image_position_y FROM draft_items WHERE item_id = ?").get(added.item.id);
    assert.equal(row.image_position_x, 0);
    assert.equal(row.image_position_y, 92);
    const centered = await addDraftItem(env, "6", "test", { name: "Centered", revision: 2 });
    assert.equal(centered.item.imagePositionX, 50);
    assert.equal(centered.item.imagePositionY, 50);
    const clamped = await updateDraftItem(env, "6", "test", added.item.id, { imagePositionX: -10, imagePositionY: 200, revision: 3 });
    assert.equal(clamped.item.imagePositionX, 0);
    assert.equal(clamped.item.imagePositionY, 100);
    await assert.rejects(updateDraftItem(env, "6", "test", added.item.id, { imagePositionX: 50, revision: 0 }), /another session/);
  } finally { db.close(); }
});
