import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import {
  normalizeArchive,
  archiveSql,
} from "../../../scripts/import-fantasy-office-2025.mjs";
import { normalizeFantasyOfficeArchive } from "../../../modules/fantasyOfficeArchive.js";
import { buildFantasyOfficeStandings } from "../src/scoring.js";

const source = new URL("../../../data/fantasy-office/2025/", import.meta.url);
const read = (name) => readFileSync(new URL(name, source), "utf8");
const archive = normalizeArchive(
  read("draft.csv"),
  read("results.csv"),
  read("movies.csv"),
);

test("archive matches final published standings despite different live metrics", () => {
  assert.equal(archive.movies.length, 40);
  const publicRows = normalizeFantasyOfficeArchive(archive).results;
  const databaseRows = buildFantasyOfficeStandings(archive.movies);
  const expected = [
    ["Wyatt Jones", 12663],
    ["Sean Anderson", 10187],
    ["Michael Vargas", 8330],
    ["Jonathan Ramos", 5654],
  ];
  assert.deepEqual(
    publicRows.map((row) => [row.manager, row.points]),
    expected,
  );
  assert.deepEqual(
    databaseRows.map((row) => [row.manager, row.points]),
    expected,
  );
  assert.ok(databaseRows.every((row) => !row.provisional));
  assert.equal(
    normalizeFantasyOfficeArchive(archive).draft.flatMap((row) => row.picks)
      .length,
    40,
  );
});

test("committed archive and D1 migration are reproducible", () => {
  assert.deepEqual(JSON.parse(read("archive.json")), archive);
  assert.equal(
    readFileSync(
      new URL("../migrations/0005_archive_2025.sql", import.meta.url),
      "utf8",
    ),
    archiveSql(archive),
  );
});

test("import rejects missing picks and mismatched totals", () => {
  assert.throws(
    () =>
      normalizeArchive(
        read("draft.csv"),
        read("results.csv").replace("12663", "12664"),
        read("movies.csv"),
      ),
    /Total mismatch/,
  );
  assert.throws(
    () =>
      normalizeArchive(
        read("draft.csv"),
        read("results.csv").replace("D1,Frankenstein", "D1,Unknown"),
        read("movies.csv"),
      ),
    /Unmatched/,
  );
});
