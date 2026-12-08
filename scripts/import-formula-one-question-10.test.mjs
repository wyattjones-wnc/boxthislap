import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import {
  prepareQuestion10Import,
  question10ImportSql,
  isApplied,
} from "./import-formula-one-question-10.mjs";
import { buildQuestionResults } from "../modules/formulaOneQuestions.js";
const csv = readFileSync(
  new URL("../data/formula-one/2026-question-10.csv", import.meta.url),
  "utf8",
);
const manifest = JSON.parse(
  readFileSync(
    new URL(
      "../data/formula-one/2026-question-10-import.json",
      import.meta.url,
    ),
    "utf8",
  ),
);
const question = {
  ...manifest.expectedSource,
  id: "question-10",
  number: 10,
  answer: "",
  bets: manifest.expectedSource.bets.map((b) => ({ ...b, points: "" })),
  revision: 1,
  skipped: true,
};
function rehash(text) {
  return {
    ...manifest,
    csvSha256: createHash("sha256").update(text).digest("hex"),
  };
}
function database() {
  const db = new DatabaseSync(":memory:");
  db.exec(
    readFileSync(
      new URL(
        "../workers/formula-one/migrations/0001_initial.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  db.exec(
    readFileSync(
      new URL(
        "../workers/formula-one/migrations/0008_question_verdicts.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  db.prepare(
    "INSERT INTO f1_question_verdicts(year,question_number,source_json,verdict_json,revision,updated_by) VALUES(2026,10,?,?,1,'original')",
  ).run(
    JSON.stringify(manifest.expectedSource),
    JSON.stringify({ skipped: true }),
  );
  db.prepare(
    "INSERT INTO f1_question_verdicts(year,question_number,source_json,verdict_json,revision,updated_by) VALUES(2026,11,'{}',NULL,7,'original')",
  ).run();
  return db;
}
test("approved CSV maps all managers, canonicalizes drivers, and matches server scores", () => {
  const { verdict, scored } = prepareQuestion10Import(csv, manifest, question);
  assert.equal(verdict.answer.split("\n")[0], "Andrea Kimi Antonelli");
  assert.equal(verdict.answer.split("\n").length, 22);
  assert.deepEqual(
    Object.fromEntries(scored.map((b) => [b.manager, b.points])),
    {
      Jonathan: 143.75,
      Jordan: 104.166667,
      Luisa: 75,
      Michael: 100,
      Sean: 39.583333,
      Wyatt: 87.5,
    },
  );
  assert.equal(Object.keys(verdict.betOverrides).length, 6);
  assert.equal(Object.keys(verdict.overrides).length, 0);
});
test("rejects changed source files, duplicate predictions, unknown mappings, and incorrect CSV points", () => {
  assert.throws(
    () => prepareQuestion10Import(csv + "\n", manifest, question),
    /approved CSV changed/,
  );
  const duplicate = csv.replace("1,Antonelli,7,", "1,Antonelli,1,");
  assert.throws(
    () => prepareQuestion10Import(duplicate, rehash(duplicate), question),
    /positions 1–22/,
  );
  assert.throws(
    () =>
      prepareQuestion10Import(
        csv,
        {
          ...manifest,
          managerMap: { ...manifest.managerMap, Mwray: "Unknown" },
        },
        question,
      ),
    /manager mapping/,
  );
  const badPoints = csv.replace("1,Antonelli,7,0.0", "1,Antonelli,7,25.0");
  assert.throws(
    () => prepareQuestion10Import(badPoints, rehash(badPoints), question),
    /CSV points disagree/,
  );
});
test("scoped import publishes predictions and final scores, audits once, and cannot overwrite a newer verdict", () => {
  const db = database();
  const prepared = prepareQuestion10Import(csv, manifest, question);
  const sql = question10ImportSql(manifest, prepared, "github:test-actor");
  db.exec(sql);
  const record = db
    .prepare(
      "SELECT * FROM f1_question_verdicts WHERE year=2026 AND question_number=10",
    )
    .get();
  assert.equal(record.revision, 2);
  assert.equal(record.updated_by, "github:test-actor");
  const result = buildQuestionResults([question], [record]).questions[0];
  assert.equal(isApplied(result, prepared), true);
  assert.equal(result.skipped, false);
  assert.equal(result.verdictConflict, false);
  assert.equal(
    result.bets.every((bet) => bet.originalBet === ""),
    true,
  );
  assert.equal(
    db
      .prepare(
        "SELECT revision FROM f1_question_verdicts WHERE question_number=11",
      )
      .get().revision,
    7,
  );
  const audit = db.prepare("SELECT * FROM f1_audit_log").get();
  assert.equal(audit.action, "question_csv_imported");
  assert.equal(JSON.parse(audit.details_json).csvSha256, manifest.csvSha256);
  assert.throws(() => db.exec(sql), /malformed JSON/);
  assert.equal(
    db.prepare("SELECT count(*) AS count FROM f1_audit_log").get().count,
    1,
  );
  assert.equal(
    db
      .prepare(
        "SELECT revision FROM f1_question_verdicts WHERE question_number=10",
      )
      .get().revision,
    2,
  );
  db.close();
});
test("source or skip-state conflicts leave the verdict and audit unchanged", () => {
  for (const mutation of [
    "UPDATE f1_question_verdicts SET source_json='{}' WHERE question_number=10",
    "UPDATE f1_question_verdicts SET verdict_json=NULL WHERE question_number=10",
  ]) {
    const db = database();
    db.exec(mutation);
    const before = db
      .prepare("SELECT * FROM f1_question_verdicts WHERE question_number=10")
      .get();
    assert.throws(
      () =>
        db.exec(
          question10ImportSql(
            manifest,
            prepareQuestion10Import(csv, manifest, question),
            "github:test",
          ),
        ),
      /malformed JSON/,
    );
    assert.deepEqual(
      db
        .prepare("SELECT * FROM f1_question_verdicts WHERE question_number=10")
        .get(),
      before,
    );
    assert.equal(
      db.prepare("SELECT count(*) AS count FROM f1_audit_log").get().count,
      0,
    );
    db.close();
  }
});
