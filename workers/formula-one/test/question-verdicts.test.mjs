import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import worker from "../src/index.js";
import {
  questionSource,
  scoreQuestionVerdict,
  buildQuestionResults,
} from "../../../modules/formulaOneQuestions.js";
import {
  defaultQuestionVerdict,
  questionChoiceKey,
} from "../../../modules/formulaOneQuestionRules.js";

function question(number, choices) {
  return {
    number,
    id: `question-${number}`,
    question: `Question ${number}`,
    answer: "",
    bets: choices.map((bet, index) => ({
      manager: `Manager ${index + 1}`,
      bet,
      points: 0,
    })),
  };
}
function scores(q, answer, extra = {}) {
  return scoreQuestionVerdict(q, {
    ...defaultQuestionVerdict(q),
    answer,
    ...extra,
  }).bets.map((bet) => bet.points);
}
test("form rules cover champion, aliases, boolean verdicts, podium penalties and DNF picks", () => {
  assert.deepEqual(
    scores(
      question(1, ["Max", "Lando Norris (McLaren)", ""]),
      "Max Verstappen",
    ),
    [50, 0, 0],
  );
  assert.deepEqual(
    scores(question(37, ["True", "False", "Yes"]), "Yes"),
    [25, 0, 25],
  );
  assert.deepEqual(
    scores(
      question(2, ["Lando, Oscar, George", "Max, Lando", "Lando, Lando"]),
      "Lando Norris, Oscar Piastri",
    ),
    [15, 0, 5],
  );
  assert.deepEqual(
    scores(
      question(13, ["Catalunya, Brazil, Japan", "Saudi Arabia"]),
      "Barcelona Grand Prix, Brazilian Grand Prix, Australian Grand Prix",
    ),
    [20, 0],
  );
  assert.equal(
    questionChoiceKey(question(5, []), "Lando Norris and Oscar Piastri"),
    questionChoiceKey(question(5, []), "Oscar and Lando"),
  );
  assert.deepEqual(
    scores(question(26, ["RB", "McLaren", "Ferrari"]), "Racing Bulls\nMcLaren"),
    [25, 25, 0],
  );
});
test("numeric rules retain negative scores and use the specified rounded and safety-car bands", () => {
  assert.deepEqual(
    scores(question(14, ["20", "21", "90"]), "20"),
    [60, 59, -10],
  );
  assert.deepEqual(
    scores(question(15, ["3", "4", "2", "5", "1"]), "3.3"),
    [25, 18, 12, 12, 0],
  );
  assert.deepEqual(scores(question(16, ["3", "4"]), "3.7"), [18, 25]);
  assert.deepEqual(
    scores(question(20, ["3", "2", "4", "5"]), "3"),
    [25, 12, 12, 0],
  );
  assert.deepEqual(
    scores(question(29, ["10", "11", "12", "13", "14", "15"]), "10"),
    [25, 20, 15, 10, 5, 0],
  );
});
test("championship order shares points among equally close predictions", () => {
  assert.deepEqual(
    scores(
      question(10, ["Lando, Max, Oscar", "Oscar, Lando, Max"]),
      "Lando Norris, Oscar Piastri, Max Verstappen",
    ),
    [37.5, 37.5],
  );
  assert.throws(
    () => scores(question(10, ["Max"]), "Lando, Oscar, Max"),
    /complete championship order/,
  );
});

test("selected-race points and manual overrides validate missing data", () => {
  const q = question(11, ["Australia, Catalunya, Japan, Italy"]);
  assert.deepEqual(
    scores(
      q,
      "Australian Grand Prix: 4\nBarcelona Grand Prix: 6\nJapanese Grand Prix: 0\nItalian Grand Prix: 10",
    ),
    [20],
  );
  assert.throws(() => scores(q, "Australia: 4"), /Enter points for/);
  assert.deepEqual(
    scores(q, "Australia: 4", { overrides: { "Manager 1": 27 } }),
    [27],
  );
  assert.throws(() => scores(question(14, ["not numeric"]), "10"), /choice/);
  assert.throws(
    () => scores(question(1, ["Max"]), "Max", { overrides: { Outsider: 50 } }),
    /managers with a choice/,
  );
  assert.throws(
    () => scores(question(1, ["Max"]), "Max", { correct: "" }),
    /Correct points/,
  );
});

test("admin verdicts are authenticated, revision protected, audited, scored and reversible", async (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  for (const name of ["0001_initial.sql", "0008_question_verdicts.sql"])
    db.exec(
      readFileSync(new URL(`../migrations/${name}`, import.meta.url), "utf8"),
    );
  const sourceRows = [
    ",,Manager 1,,Manager 2,",
    "Question,Answer,Bet,Points,Bet,Points",
    "Who will be World Drivers Champion?,,Max Verstappen,0,Lando Norris,0",
  ];
  t.mock.method(
    globalThis,
    "fetch",
    async () => new Response(sourceRows.join("\n")),
  );
  let managerId = "6";
  const env = {
    ADMIN_MANAGER_IDS: "6",
    AUTH_SERVICE: { fetch: async () => Response.json({ ok: true, managerId }) },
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
            const result = db.prepare(sql).run(...values);
            return { meta: { changes: Number(result.changes) } };
          },
        };
      },
      async batch(statements) {
        db.exec("BEGIN");
        try {
          const results = [];
          for (const statement of statements)
            results.push(await statement.run());
          db.exec("COMMIT");
          return results;
        } catch (error) {
          db.exec("ROLLBACK");
          throw error;
        }
      },
    },
  };
  const read = async () =>
    (
      await worker.fetch(
        new Request("https://example.com/api/seasons/2026/questions"),
        env,
      )
    ).json();
  const initial = await read();
  const q = initial.questions[0];
  const request = async (body, token = true) =>
    worker.fetch(
      new Request(
        "https://example.com/api/admin/seasons/2026/questions/1/verdict",
        {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: "Bearer test" } : {}),
          },
          body: JSON.stringify(body),
        },
      ),
      env,
    );
  const body = {
    revision: 0,
    source: questionSource(q),
    verdict: { ...defaultQuestionVerdict(q), answer: "Max Verstappen" },
  };
  assert.equal((await request(body, false)).status, 401);
  managerId = "1";
  assert.equal((await request(body)).status, 403);
  managerId = "6";
  assert.equal((await request({ ...body, source: null })).status, 409);
  assert.equal(
    (
      await request({
        ...body,
        verdict: { mode: "manual", answer: "Max", overrides: {} },
      })
    ).status,
    400,
  );
  assert.equal((await request(body)).status, 200);
  let results = await read();
  assert.equal(results.questions[0].answer, "Max Verstappen");
  assert.equal(results.standings[0].points, 50);
  assert.equal(results.standings[0].manager, "Manager 1");
  assert.equal((await request(body)).status, 409);
  assert.equal(
    db.prepare("SELECT count(*) AS count FROM f1_audit_log").get().count,
    1,
  );
  assert.equal(
    (
      await request({
        ...body,
        revision: 1,
        verdict: { ...body.verdict, answer: "Lando Norris" },
      })
    ).status,
    200,
  );
  results = await read();
  assert.equal(results.standings[0].manager, "Manager 2");
  assert.equal(results.standings[0].points, 50);
  assert.equal(
    (await request({ ...body, revision: 2, reopen: true })).status,
    200,
  );
  results = await read();
  assert.equal(results.questions[0].verdict, null);
  assert.equal(results.standings[0].points, 0);
  assert.equal(results.questions[0].revision, 3);
  assert.equal((await request({ ...body, revision: 3 })).status, 200);
  sourceRows[2] =
    "Who will be World Drivers Champion?,,Oscar Piastri,0,Lando Norris,0";
  results = await read();
  assert.equal(results.questions[0].verdictConflict, true);
  assert.equal(results.questions[0].verdict, null);
  assert.equal((await request({ ...body, revision: 4 })).status, 409);
  assert.equal(
    db.prepare("SELECT count(*) AS count FROM f1_audit_log").get().count,
    4,
  );
  assert.equal((await request({ ...body, revision: 40 })).status, 409);
  const changed = results.questions[0];
  const edit = {
    revision: 4,
    source: questionSource(changed),
    verdict: {
      ...body.verdict,
      betOverrides: { "Manager 1": "Max Verstappen" },
    },
  };
  assert.equal((await request(edit)).status, 200);
  results = await read();
  assert.equal(results.questions[0].bets[0].bet, "Max Verstappen");
  assert.equal(results.questions[0].bets[0].originalBet, "Oscar Piastri");
  assert.equal(results.questions[0].bets[0].points, 50);
  assert.equal(questionSource(results.questions[0]), edit.source);
  assert.equal(
    (
      await request({
        ...edit,
        revision: 5,
        source: JSON.stringify({
          question: results.questions[0].question,
          bets: results.questions[0].bets.map(({ manager, bet }) => ({
            manager,
            bet,
          })),
        }),
        verdict: { ...edit.verdict, answer: "Lando Norris" },
      })
    ).status,
    200,
  );
  results = await read();
  assert.equal(results.standings[0].manager, "Manager 2");
  assert.equal(
    (await request({ ...edit, revision: 6, reopen: true })).status,
    200,
  );
  results = await read();
  assert.equal(results.questions[0].bets[0].bet, "Oscar Piastri");
  assert.equal(results.questions[0].verdict, null);
});

test("verdict overlays preserve workbook scores and count ties consistently", () => {
  const q = question(1, ["Max", "Max", "Lando"]);
  const records = [
    {
      question_number: 1,
      revision: 1,
      source_json: questionSource(q),
      verdict_json: JSON.stringify({
        ...defaultQuestionVerdict(q),
        answer: "Max",
      }),
    },
  ];
  const result = buildQuestionResults(
    [
      q,
      {
        ...question(3, ["Oscar", "Oscar", "Oscar"]),
        bets: question(3, ["Oscar", "Oscar", "Oscar"]).bets.map((bet) => ({
          ...bet,
          points: 25,
        })),
      },
    ],
    records,
  );
  assert.deepEqual(
    result.standings.map((row) => [row.points, row.rank]),
    [
      [75, 1],
      [75, 1],
      [25, 3],
    ],
  );
});

test("manager bet corrections are validated without changing the original choices", () => {
  const original = question(1, ["Max", "Lando"]);
  const result = scoreQuestionVerdict(original, {
    ...defaultQuestionVerdict(original),
    answer: "Max",
    betOverrides: { "Manager 1": "Lando" },
  });
  assert.deepEqual(
    result.bets.map((bet) => bet.points),
    [0, 0],
  );
  assert.equal(original.bets[0].bet, "Max");
  assert.equal(result.bets[0].originalBet, "Max");
  assert.throws(
    () =>
      scoreQuestionVerdict(original, {
        ...defaultQuestionVerdict(original),
        answer: "Max",
        betOverrides: { Unknown: "Max" },
      }),
    /existing manager/,
  );
});

test("skipped questions persist, do not change scores, and leave review after finalization", async (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  for (const name of ["0001_initial.sql", "0008_question_verdicts.sql"])
    db.exec(
      readFileSync(new URL(`../migrations/${name}`, import.meta.url), "utf8"),
    );
  let csv =
    ",,Manager,\nQuestion,Answer,Bet,Points\nChampion?,,Max,0\nSecond prediction,,Yes,0\nThird prediction,,False,0";
  t.mock.method(globalThis, "fetch", async () => new Response(csv));
  const env = {
    ADMIN_MANAGER_IDS: "6",
    AUTH_SERVICE: {
      fetch: async () => Response.json({ ok: true, managerId: "6" }),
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
            const result = db.prepare(sql).run(...values);
            return { meta: { changes: Number(result.changes) } };
          },
        };
      },
      async batch(statements) {
        db.exec("BEGIN");
        try {
          const results = [];
          for (const statement of statements)
            results.push(await statement.run());
          db.exec("COMMIT");
          return results;
        } catch (error) {
          db.exec("ROLLBACK");
          throw error;
        }
      },
    },
  };
  const read = async () =>
    (
      await worker.fetch(
        new Request("https://example.com/api/seasons/2026/questions"),
        env,
      )
    ).json();
  const write = (question, data) =>
    worker.fetch(
      new Request(
        `https://example.com/api/admin/seasons/2026/questions/${question.number}/verdict`,
        {
          method: "PUT",
          headers: {
            Authorization: "Bearer test",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            revision: question.revision,
            source: questionSource(question),
            ...data,
          }),
        },
      ),
      env,
    );
  let data = await read();
  const first = data.questions[0];
  assert.ok(
    data.questions.every(
      (question) => question.skipReviewAvailable && !question.skipped,
    ),
  );
  assert.equal((await write(first, { skip: "yes" })).status, 400);
  assert.equal((await write(first, { skip: true, reopen: true })).status, 400);
  assert.equal((await write(first, { skip: true })).status, 200);
  data = await read();
  assert.equal(data.questions[0].skipped, true);
  assert.equal(data.questions[0].verdict, null);
  assert.equal(data.questions[0].answer, "");
  assert.equal(data.standings[0].points, 0);
  assert.equal((await write(first, { skip: true })).status, 409);
  assert.equal(
    (await write(data.questions[0], { skip: true, source: "wrong" })).status,
    409,
  );
  const verdict = {
    mode: "exact",
    answer: "Yes",
    correct: 25,
    incorrect: 0,
    overrides: {},
  };
  assert.equal((await write(data.questions[1], { verdict })).status, 200);
  data = await read();
  assert.equal((await write(data.questions[1], { skip: true })).status, 409);
  assert.equal((await read()).standings[0].points, 25);
  assert.equal(
    (
      await write(data.questions[0], {
        verdict: { ...verdict, answer: "Max", correct: 50 },
      })
    ).status,
    200,
  );
  data = await read();
  assert.equal(data.questions[0].skipped, false);
  assert.ok(data.questions[0].verdict);
  assert.equal(data.standings[0].points, 75);
  assert.equal((await write(data.questions[0], { reopen: true })).status, 200);
  data = await read();
  assert.equal(data.questions[0].skipped, false);
  assert.equal(data.questions[0].verdict, null);
  assert.equal((await write(data.questions[2], { skip: true })).status, 200);
  csv = csv.replace("Third prediction", "Updated third prediction");
  data = await read();
  assert.equal(data.questions[2].skipped, false);
  assert.equal(data.questions[2].verdictConflict, true);
  assert.equal((await write(data.questions[2], { skip: true })).status, 200);
  data = await read();
  assert.equal(data.questions[2].skipped, true);
  assert.equal(data.standings[0].points, 25);
  assert.equal(
    db
      .prepare(
        "SELECT count(*) AS count FROM f1_audit_log WHERE action='question_skipped'",
      )
      .get().count,
    3,
  );
});

test("manual bold-prediction scores save without a shared answer and still require explicit scores", () => {
  const q = {
    ...question(68, ["Prediction A", "Prediction B", ""]),
    question: "A bold prediction for Formula 1",
  };
  const input = {
    ...defaultQuestionVerdict(q),
    overrides: { "Manager 1": 50, "Manager 2": 0 },
  };
  const result = scoreQuestionVerdict(q, input);
  assert.equal(result.verdict.answer, "");
  assert.deepEqual(
    result.bets.map((b) => b.points),
    [50, 0, 0],
  );
  const published = buildQuestionResults(
    [q],
    [
      {
        question_number: 68,
        revision: 1,
        source_json: questionSource(q),
        verdict_json: JSON.stringify(result.verdict),
      },
    ],
  );
  assert.equal(published.questions[0].verdict.mode, "manual");
  assert.deepEqual(
    published.questions[0].bets.map((b) => b.points),
    [50, 0, 0],
  );
  assert.throws(
    () => scoreQuestionVerdict(q, { ...input, overrides: { "Manager 1": 50 } }),
    /Enter points for Manager 2/,
  );
  assert.throws(
    () => scoreQuestionVerdict(q, { ...input, answer: "a".repeat(4001) }),
    /4000/,
  );
  assert.throws(
    () =>
      scoreQuestionVerdict(question(1, ["Driver"]), {
        mode: "exact",
        answer: "",
        correct: 25,
        overrides: {},
      }),
    /Enter a final answer/,
  );
});
