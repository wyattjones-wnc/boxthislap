import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { prepareTieCorrections } from "./correct-formula-one-tied-matchups.mjs";
import {
  questionSource,
  scoreQuestionVerdict,
} from "../modules/formulaOneQuestions.js";
import { questionRuleDescription } from "../modules/formulaOneQuestionRules.js";
const managers = ["Jonathan", "Jordan", "Luisa", "Michael", "Sean", "Wyatt"];
function fixture() {
  return [
    [
      18,
      "Who finishes in the points more, Isack Hadjar or Liam Lawson?",
      "Isack Hadjar",
    ],
    [
      67,
      "Who will have more points at the end of the season between the teammate pairing of Valtteri Bottas and Sergio Perez?",
      "Valtteri Bottas",
    ],
  ].map(([number, question, choice]) => ({
    number,
    question,
    answer: "Tie",
    revision: number === 18 ? 2 : 1,
    bets: managers.map((manager) => ({
      manager,
      bet: choice,
      points: number === 18 ? 0 : 25,
    })),
    verdict: {
      mode: "exact",
      answer: "Tie",
      overrides:
        number === 18 ? {} : Object.fromEntries(managers.map((m) => [m, 25])),
      correct: 25,
      incorrect: 0,
    },
  }));
}
function database(questions) {
  const db = new DatabaseSync(":memory:");
  for (const migration of [
    "0001_initial.sql",
    "0008_question_verdicts.sql",
    "0009_question_context_verdicts.sql",
  ])
    db.exec(
      readFileSync(
        new URL(
          `../workers/formula-one/migrations/${migration}`,
          import.meta.url,
        ),
        "utf8",
      ),
    );
  for (const q of questions)
    db.prepare(
      "INSERT INTO f1_question_verdicts VALUES(2026,?,?,?,?, 'original',CURRENT_TIMESTAMP)",
    ).run(q.number, questionSource(q), JSON.stringify(q.verdict), q.revision);
  db.exec(
    "INSERT INTO f1_question_verdicts VALUES(2026,10,'{}',NULL,7,'original',CURRENT_TIMESTAMP); INSERT INTO f1_question_context_verdicts VALUES(2026,'pretesting',67,'{}',NULL,3,'original',CURRENT_TIMESTAMP);",
  );
  return db;
}
test("restores the intentional Question 18 award and keeps the separate Question 67 ruling", () => {
  const questions = fixture(),
    db = database(questions);
  db.exec(
    prepareTieCorrections(questions, "github:operator")
      .map((q) => q.sql)
      .join("\n"),
  );
  for (const q of questions) {
    const row = db
      .prepare(
        "SELECT * FROM f1_question_verdicts WHERE year=2026 AND question_number=?",
      )
      .get(q.number);
    assert.equal(row.revision, q.number === 18 ? 3 : 2);
    assert.equal(row.source_json, questionSource(q));
    const verdict = JSON.parse(row.verdict_json);
    assert.equal(verdict.answer, "Tie");
    assert.deepEqual(
      verdict.overrides,
      q.number === 18 ? Object.fromEntries(managers.map((m) => [m, 25])) : {},
    );
    assert.ok(
      scoreQuestionVerdict(q, verdict).bets.every(
        (b) => b.points === (q.number === 18 ? 25 : 0),
      ),
    );
    if (q.number === 67)
      assert.match(questionRuleDescription(q), /no points for a tie/);
  }
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM f1_audit_log").get().n, 2);
  assert.equal(
    db
      .prepare(
        "SELECT revision FROM f1_question_verdicts WHERE question_number=10",
      )
      .get().revision,
    7,
  );
  assert.equal(
    db.prepare("SELECT revision FROM f1_question_context_verdicts").get()
      .revision,
    3,
  );
  db.close();
});
test("rejects unexpected revisions and override sets and does not overwrite a concurrent edit", () => {
  const changed = fixture();
  changed[0].revision++;
  assert.throws(() => prepareTieCorrections(changed, "actor"), /changed/);
  const different = fixture();
  different[1].verdict.overrides.Wyatt = 5;
  assert.throws(() => prepareTieCorrections(different, "actor"), /changed/);
  const questions = fixture(),
    db = database(questions);
  const prepared = prepareTieCorrections(questions, "actor");
  db.exec(
    "UPDATE f1_question_verdicts SET revision=4 WHERE question_number=18",
  );
  assert.throws(
    () => db.exec(prepared.map((q) => q.sql).join("\n")),
    /malformed JSON/,
  );
  assert.equal(
    db
      .prepare(
        "SELECT revision FROM f1_question_verdicts WHERE question_number=18",
      )
      .get().revision,
    4,
  );
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM f1_audit_log").get().n, 0);
  db.close();
});
test("repeated correction is a no-op and leaves unrelated scoring overrides supported", () => {
  const questions = fixture().map((q) => ({
    ...q,
    revision: 3,
    bets: q.bets.map((b) => ({ ...b, points: q.number === 18 ? 25 : 0 })),
    verdict: {
      ...q.verdict,
      overrides:
        q.number === 18 ? Object.fromEntries(managers.map((m) => [m, 25])) : {},
    },
  }));
  assert.ok(prepareTieCorrections(questions, "actor").every((q) => q.applied));
  assert.throws(() => prepareTieCorrections(questions, ""), /actor/);
});
