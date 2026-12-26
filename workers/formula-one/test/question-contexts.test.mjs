import worker from "../src/index.js";
import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import {
  buildPretestingResults,
  pretestingQuestions,
  parseQuestionContext,
} from "../../../modules/formulaOneQuestionContexts.js";
import {
  buildQuestionResults,
  questionSource,
} from "../../../modules/formulaOneQuestions.js";
import { readQuestionResults, saveQuestionVerdict } from "../src/questions.js";
import { FORMULA_ONE_2026_DRIVERS } from "../../../modules/formulaOneQuestionRules.js";
const fixture = JSON.parse(
  readFileSync(new URL("./fixtures/2026-questions.json", import.meta.url)),
);
const managers = ["Jonathan", "Jordan", "Luisa", "Michael", "Sean", "Wyatt"];
const main = Array.from({ length: 68 }, (_, i) => ({
  number: i + 1,
  id: `question-${i + 1}`,
  question: fixture[i]?.question || "A bold prediction for Formula 1",
  answer: "",
  bets: managers.map((manager) => ({
    manager,
    bet: "George Russell",
    points: 0,
  })),
}));
const record = (q, verdict) => ({
  question_number: q.number,
  source_json: questionSource(q),
  revision: 1,
  verdict_json: JSON.stringify(verdict),
});
const exact = {
  mode: "exact",
  answer: "George Russell",
  correct: 50,
  incorrect: 0,
  overrides: { Wyatt: 999 },
  betOverrides: { Wyatt: "Lando Norris" },
};
test("Pretesting contains only the uploaded participants and no contact details", () => {
  const questions = pretestingQuestions(main);
  assert.equal(questions.length, 68);
  assert.deepEqual(
    questions[0].bets.map((b) => b.manager),
    ["Wyatt", "Luisa", "Michael"],
  );
  assert.equal(questions[0].bets[0].bet, "George Russell");
  assert.equal(questions[9].bets[0].bet.split("\n").length, 22);
  assert.equal(JSON.stringify(questions).includes("@"), false);
  assert.equal(
    questions[67].bets.find((b) => b.manager === "Michael").bet,
    "One of the new teams (Audi or Cadillac) is unable to finish the season",
  );
});
test("shared facts are rescored against Pretesting bets without main overrides or extra managers", () => {
  const result = buildPretestingResults(main, [record(main[0], exact)], []);
  const q = result.questions[0];
  assert.equal(q.inheritedVerdict, true);
  assert.equal(q.revision, 0);
  assert.deepEqual(
    q.bets.map((b) => b.points),
    [50, 0, 50],
  );
  assert.deepEqual(q.verdict.overrides, {});
  assert.equal(q.verdict.betOverrides, undefined);
  assert.equal(result.standings.length, 3);
  const current = buildQuestionResults(main, [record(main[0], exact)])
    .questions[0];
  assert.equal(current.bets.find((b) => b.manager === "Wyatt").points, 999);
});
test("subjective scores stay separate while the confirmed championship order inherits scoring", () => {
  const records = [
    record(main[9], {
      mode: "championship",
      answer: FORMULA_ONE_2026_DRIVERS.join("\n"),
      overrides: {},
    }),
    record(main[67], {
      mode: "manual",
      answer: "Approved current predictions",
      overrides: Object.fromEntries(managers.map((name) => [name, 50])),
    }),
  ];
  // Complete the current fixture's championship bets before deriving its approved answer.
  const source = structuredClone(main);
  source[9].bets.forEach((b) => {
    b.bet = FORMULA_ONE_2026_DRIVERS.join("\n");
  });
  records[0].source_json = questionSource(source[9]);
  const result = buildPretestingResults(source, records, []);
  assert.equal(result.questions[9].scoringIssue, undefined);
  assert.equal(result.questions[9].inheritedVerdict, true);
  const michael = result.questions[9].bets
    .find((b) => b.manager === "Michael")
    .bet.split("\n");
  assert.equal(michael[18], "Sergio Perez");
  assert.equal(michael[19], "Valtteri Bottas");
  assert.equal(michael[21], "Franco Colapinto");
  assert.equal(new Set(michael).size, 22);
  assert.equal(result.questions[67].answer, "");
  assert.equal(
    result.questions[67].bets.every((b) => b.points === 0),
    true,
  );
});
test("local verdicts override inherited facts only within Pretesting", () => {
  const own = pretestingQuestions(main);
  const local = record(own[0], {
    ...exact,
    answer: "Oscar Piastri",
    overrides: {},
    betOverrides: {},
  });
  const result = buildPretestingResults(
    main,
    [record(main[0], exact)],
    [local],
  );
  assert.equal(result.questions[0].inheritedVerdict, undefined);
  assert.equal(result.questions[0].answer, "Oscar Piastri");
  assert.deepEqual(
    result.questions[0].bets.map((b) => b.points),
    [0, 50, 0],
  );
  assert.equal(
    buildQuestionResults(main, [record(main[0], exact)]).questions[0].answer,
    "George Russell",
  );
});
function environment() {
  const db = new DatabaseSync(":memory:");
  for (const name of [
    "0001_initial.sql",
    "0008_question_verdicts.sql",
    "0009_question_context_verdicts.sql",
  ])
    db.exec(
      readFileSync(new URL(`../migrations/${name}`, import.meta.url), "utf8"),
    );
  const statement = (sql, args = []) => ({
    bind(...values) {
      return statement(sql, values);
    },
    async all() {
      return { results: db.prepare(sql).all(...args) };
    },
    async first() {
      return db.prepare(sql).get(...args) || null;
    },
    sql,
    args,
  });
  return {
    db,
    env: {
      DB: {
        prepare: statement,
        async batch(statements) {
          db.exec("BEGIN");
          try {
            const result = statements.map(({ sql, args }) => ({
              meta: { changes: Number(db.prepare(sql).run(...args).changes) },
            }));
            db.exec("COMMIT");
            return result;
          } catch (error) {
            db.exec("ROLLBACK");
            throw error;
          }
        },
      },
    },
  };
}
const csv = () =>
  [
    ["", "", ...managers.flatMap((name) => [name, ""])],
    ["Question", "Answer", ...managers.flatMap(() => ["Bet", "Points"])],
    ...main.map((q) => [
      q.question,
      "",
      ...q.bets.flatMap((b) => [b.bet, "0"]),
    ]),
  ]
    .map((row) =>
      row.map((value) => `"${value.replaceAll('"', '""')}"`).join(","),
    )
    .join("\n");
test("Pretesting writes are revision guarded, audited, and isolated from main", async () => {
  const { db, env } = environment();
  const original = globalThis.fetch;
  globalThis.fetch = async () => new Response(csv());
  try {
    const first = await readQuestionResults(env, 2026, "pretesting");
    assert.equal(first.context, "pretesting");
    const q = first.questions[0];
    await saveQuestionVerdict(
      env,
      2026,
      1,
      "admin",
      {
        revision: 0,
        source: questionSource(q),
        verdict: { ...exact, overrides: {}, betOverrides: {} },
      },
      "pretesting",
    );
    assert.equal(
      db.prepare("SELECT count(*) AS n FROM f1_question_verdicts").get().n,
      0,
    );
    assert.equal(
      db
        .prepare(
          "SELECT revision FROM f1_question_context_verdicts WHERE year=2026 AND context='pretesting' AND question_number=1",
        )
        .get().revision,
      1,
    );
    assert.equal(
      JSON.parse(
        db.prepare("SELECT details_json FROM f1_audit_log").get().details_json,
      ).context,
      "pretesting",
    );
    await assert.rejects(
      () =>
        saveQuestionVerdict(
          env,
          2026,
          1,
          "admin",
          { revision: 0, source: questionSource(q), verdict: exact },
          "pretesting",
        ),
      (error) => error.status === 409,
    );
    await assert.rejects(
      () =>
        saveQuestionVerdict(
          env,
          2026,
          1,
          "admin",
          { revision: 0, source: questionSource(q), verdict: exact },
          "main",
        ),
      (error) => error.status === 409,
    );
    await saveQuestionVerdict(
      env,
      2026,
      1,
      "admin",
      { revision: 1, source: questionSource(q), reopen: true },
      "pretesting",
    );
    assert.equal(
      (await readQuestionResults(env, 2026, "pretesting")).questions[0].verdict,
      null,
    );
    const mainQ = (await readQuestionResults(env, 2026)).questions[0];
    assert.equal(mainQ.verdict, null);
    assert.equal(mainQ.revision, 0);
    await assert.rejects(
      () => readQuestionResults(env, 2026, "invalid"),
      (error) => error.status === 400,
    );
  } finally {
    globalThis.fetch = original;
    db.close();
  }
});
test("unknown contexts cannot select arbitrary database scopes", () => {
  assert.equal(parseQuestionContext(null), "main");
  assert.equal(parseQuestionContext("pretesting"), "pretesting");
  assert.throws(() => parseQuestionContext("main' OR 1=1"), /Unknown/);
});

test("a local championship correction scores only the three Pretesting contenders", () => {
  const own = pretestingQuestions(main);
  const corrected = own[9].bets
    .find((b) => b.manager === "Michael")
    .bet.split("\n");
  corrected[18] = "Franco Colapinto";
  corrected[21] = "Sergio Perez";
  const local = record(own[9], {
    mode: "championship",
    answer: FORMULA_ONE_2026_DRIVERS.join("\n"),
    betOverrides: { Michael: corrected.join("\n") },
    overrides: {},
  });
  const result = buildPretestingResults(main, [], [local]);
  const q = result.questions[9];
  assert.equal(q.scoringIssue, undefined);
  assert.equal(q.bets.length, 3);
  assert.ok(
    Math.abs(q.bets.reduce((sum, b) => sum + b.points, 0) - 550) < 0.00001,
  );
  assert.equal(
    q.bets.find((b) => b.manager === "Michael").originalBet,
    own[9].bets.find((b) => b.manager === "Michael").bet,
  );
});

test("context routes keep the existing admin authentication requirement", async () => {
  const response = await worker.fetch(
    new Request(
      "https://worker.test/api/admin/seasons/2026/questions/1/verdict?context=pretesting",
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ revision: 0 }),
      },
    ),
    {},
    {},
  );
  assert.equal(response.status, 401);
});
