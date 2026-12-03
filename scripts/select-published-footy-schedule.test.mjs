import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { selectPublishedFootySchedule } from "./select-published-footy-schedule.mjs";

for (const newerChannel of ["main", "dev"]) {
  test(`publishes the freshest schedule from ${newerChannel} to both channels`, async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "footy-publication-"));
    try {
      const files = ["data/footy-schedule.json", "dev/data/footy-schedule.json"];
      const latest = JSON.stringify({ generatedAt: "2026-12-03T10:00:00Z", teamSchedules: [], competitionSchedules: [] });
      const stale = JSON.stringify({ generatedAt: "2026-12-02T10:00:00Z", teamSchedules: [{ fixtures: [{ id: "removed-fixture" }] }], competitionSchedules: [] });
      for (const [index, file] of files.entries()) {
        await mkdir(path.dirname(path.join(root, file)), { recursive: true });
        await writeFile(path.join(root, file), index === (newerChannel === "main" ? 0 : 1) ? latest : stale);
      }
      await selectPublishedFootySchedule(root);
      for (const file of files) assert.equal(await readFile(path.join(root, file), "utf8"), latest);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
}
