import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
const id = "2026-undrafted-95625009-ac45-4fca-a4ae-a9a20e43f76d";
async function setup(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const migrations = new URL(
    "../workers/fantasy-office/migrations/",
    import.meta.url,
  );
  for (const file of (await readdir(migrations))
    .filter((f) => f.endsWith(".sql"))
    .sort())
    db.exec(await readFile(new URL(file, migrations), "utf8"));
  db.exec("INSERT INTO fantasy_office_seasons (year) VALUES (2026)");
  db.prepare(
    "INSERT INTO fantasy_office_movies (id,year,manager_name,draft_number,title,undrafted,tmdb_id,box_office_mojo_url,box_office_mojo_release_id,box_office_mojo_verified,award_points) VALUES (?,2026,'',?,'Atonement',1,1484085,'https://www.boxofficemojo.com/release/rl123/','rl123',1,30)",
  ).run(id, id);
  db.prepare(
    "INSERT INTO fantasy_office_metrics (movie_id,metric,automatic_value,last_error_type,last_attempt_at,source_url) VALUES (?,'domestic_gross',50927067,'SUSPICIOUS_DECREASE','original-attempt','https://www.boxofficemojo.com/release/rl123/')",
  ).run(id);
  db.prepare(
    "INSERT INTO fantasy_office_metrics (movie_id,metric,automatic_value) VALUES (?,'number_one_weekends',0)",
  ).run(id);
  const sql = await readFile(
    new URL("./repair-atonement-box-office.sql", import.meta.url),
    "utf8",
  );
  return { db, sql };
}
test("resets the known bad baseline, preserving the supplied source and all other data, with an audit snapshot", async (t) => {
  const { db, sql } = await setup(t);
  const before = db
    .prepare("SELECT * FROM fantasy_office_movies WHERE id = ?")
    .get(id);
  db.prepare(
    "UPDATE fantasy_office_metrics SET manual_override=123, frozen_value=456 WHERE movie_id=? AND metric='domestic_gross'",
  ).run(id);
  db.exec(sql);
  const metric = db
    .prepare(
      "SELECT * FROM fantasy_office_metrics WHERE movie_id=? AND metric='domestic_gross'",
    )
    .get(id);
  assert.equal(metric.automatic_value, null);
  assert.equal(metric.manual_override, 123);
  assert.equal(metric.frozen_value, 456);
  assert.deepEqual(
    db.prepare("SELECT * FROM fantasy_office_movies WHERE id = ?").get(id),
    before,
  );
  assert.equal(
    db
      .prepare(
        "SELECT automatic_value FROM fantasy_office_metrics WHERE movie_id=? AND metric='number_one_weekends'",
      )
      .get(id).automatic_value,
    0,
  );
  const audit = JSON.parse(
    db
      .prepare(
        "SELECT details_json FROM fantasy_office_audit_log WHERE action='repair_atonement_domestic_baseline'",
      )
      .get().details_json,
  );
  assert.equal(audit.oldAutomaticValue, 50927067);
  assert.equal(audit.providedSourceUrl, before.box_office_mojo_url);
  db.prepare(
    "UPDATE fantasy_office_metrics SET automatic_value=100000, last_error_type='',last_attempt_at='new-attempt' WHERE movie_id=? AND metric='domestic_gross'",
  ).run(id);
  db.exec(sql);
  assert.equal(
    db
      .prepare(
        "SELECT automatic_value FROM fantasy_office_metrics WHERE movie_id=? AND metric='domestic_gross'",
      )
      .get(id).automatic_value,
    100000,
  );
  assert.equal(
    db
      .prepare(
        "SELECT count(*) AS n FROM fantasy_office_audit_log WHERE action='repair_atonement_domestic_baseline'",
      )
      .get().n,
    1,
  );
});
test("does not reset an unrecognized baseline or a different film identity", async (t) => {
  const { db, sql } = await setup(t);
  db.prepare("UPDATE fantasy_office_movies SET tmdb_id=1 WHERE id=?").run(id);
  db.exec(sql);
  assert.equal(
    db
      .prepare(
        "SELECT automatic_value FROM fantasy_office_metrics WHERE movie_id = ? AND metric='domestic_gross'",
      )
      .get(id).automatic_value,
    50927067,
  );
  assert.equal(
    db.prepare("SELECT count(*) AS n FROM fantasy_office_audit_log").get().n,
    0,
  );
  db.prepare("UPDATE fantasy_office_movies SET tmdb_id=1484085 WHERE id=?").run(
    id,
  );
  db.prepare(
    "UPDATE fantasy_office_metrics SET automatic_value=123 WHERE metric='domestic_gross'",
  ).run();
  db.exec(sql);
  assert.equal(
    db
      .prepare(
        "SELECT automatic_value FROM fantasy_office_metrics WHERE movie_id = ? AND metric='domestic_gross'",
      )
      .get(id).automatic_value,
    123,
  );
});
