import {
  pretestingQuestions,
  buildPretestingResults,
  parseQuestionContext,
} from "../../../modules/formulaOneQuestionContexts.js";
import { DATA_SOURCES } from "../../../dataLoader.js";
import {
  parseFormulaOneQuestions,
  questionSource,
  scoreQuestionVerdict,
  buildQuestionResults,
} from "../../../modules/formulaOneQuestions.js";

function error(status, message) {
  return Object.assign(new Error(message), { status });
}
async function readQuestions(env, year) {
  if (year !== 2026) throw error(404, "Final verdicts are available for 2026.");
  const response = await fetch(DATA_SOURCES.sheets.formulaOne2026, {
    signal: AbortSignal.timeout(15000),
    cf: {
      cacheEverything: true,
      cacheTtlByStatus: { "200-299": 60, "400-599": 0 },
    },
  });
  if (!response.ok) throw error(502, "The questions workbook is unavailable.");
  return parseFormulaOneQuestions(await response.text(), year);
}
export async function readQuestionResults(env, year, context = "main") {
  context = parseQuestionContext(context);
  const [questions, records] = await Promise.all([
    readQuestions(env, year),
    env.DB.prepare(
      "SELECT * FROM f1_question_verdicts WHERE year = ? ORDER BY question_number",
    )
      .bind(year)
      .all(),
  ]);
  if (context === "pretesting") {
    const local = await env.DB.prepare(
      "SELECT * FROM f1_question_context_verdicts WHERE year = ? AND context = ? ORDER BY question_number",
    )
      .bind(year, context)
      .all();
    return {
      year,
      context,
      ...buildPretestingResults(
        questions,
        records.results || [],
        local.results || [],
      ),
    };
  }
  return {
    year,
    context,
    ...buildQuestionResults(questions, records.results || []),
  };
}
export async function saveQuestionVerdict(
  env,
  year,
  number,
  actor,
  body,
  context = "main",
) {
  context = parseQuestionContext(context);
  const table =
    context === "main"
      ? "f1_question_verdicts"
      : "f1_question_context_verdicts";
  const scope = context === "main" ? "" : " AND context = 'pretesting'";
  if (!Number.isInteger(number) || number < 1 || number > 500)
    throw error(400, "Invalid question number.");
  if (!Number.isInteger(body.revision) || body.revision < 0)
    throw error(400, "Reload the question before saving.");
  if (body.reopen !== undefined && typeof body.reopen !== "boolean")
    throw error(400, "Invalid reopen action.");
  if (body.skip !== undefined && typeof body.skip !== "boolean")
    throw error(400, "Invalid skip action.");
  if (body.skip && body.reopen)
    throw error(400, "Choose either skip or reopen.");
  const mainQuestions = await readQuestions(env, year);
  const questions =
    context === "main" ? mainQuestions : pretestingQuestions(mainQuestions);
  const question = questions.find((question) => question.number === number);
  if (!question) throw error(404, "Question not found.");
  const source = questionSource(question);
  if (body.source !== source) {
    // Older clients signed displayed choices rather than their preserved originals.
    const record = await env.DB.prepare(
      `SELECT source_json, verdict_json, revision FROM ${table} WHERE year = ? AND question_number = ?${scope}`,
    )
      .bind(year, number)
      .first();
    let displayedSource = null;
    if (
      record?.source_json === source &&
      record.revision === body.revision &&
      record.verdict_json
    ) {
      const stored = JSON.parse(record.verdict_json);
      const resolved = stored.skipped
        ? null
        : scoreQuestionVerdict(question, stored);
      if (resolved)
        displayedSource = JSON.stringify({
          question: question.question,
          bets: resolved.bets.map(({ manager, bet }) => ({ manager, bet })),
        });
    }
    if (!displayedSource || body.source !== displayedSource)
      throw error(
        409,
        "The question or manager choices changed. Reload before saving.",
      );
  }
  if (body.skip && question.answer)
    throw error(409, "This question already has a final answer.");
  let verdict = body.skip ? { skipped: true } : null;
  if (!body.reopen && !body.skip) {
    try {
      verdict = scoreQuestionVerdict(question, body.verdict).verdict;
    } catch (cause) {
      throw error(400, cause.message);
    }
  }
  const write = env.DB.prepare(
    `INSERT INTO ${table}
    (year, ${context === "main" ? "" : "context,"} question_number, source_json, verdict_json, revision, updated_by)
    SELECT ?, ${context === "main" ? "" : "'pretesting',"} ?, ?, ?, 1, ? WHERE ? = 0 OR EXISTS (
      SELECT 1 FROM ${table} WHERE year = ? AND question_number = ? AND revision = ?${scope}
    )
    ON CONFLICT(year, ${context === "main" ? "" : "context,"} question_number) DO UPDATE SET source_json = excluded.source_json,
      verdict_json = excluded.verdict_json, revision = ${table}.revision + 1,
      updated_by = excluded.updated_by, updated_at = CURRENT_TIMESTAMP
    WHERE ${table}.revision = ? AND (? = 0 OR ${table}.verdict_json IS NULL
      OR json_extract(${table}.verdict_json, '$.skipped') = 1 OR ${table}.source_json <> ?)`,
  ).bind(
    year,
    number,
    source,
    verdict ? JSON.stringify(verdict) : null,
    actor,
    body.revision,
    year,
    number,
    body.revision,
    body.revision,
    body.skip ? 1 : 0,
    source,
  );
  const audit = env.DB.prepare(
    `INSERT INTO f1_audit_log (year, round, actor_manager_id, action, details_json)
    SELECT ?, NULL, ?, ?, ? WHERE changes() > 0`,
  ).bind(
    year,
    actor,
    body.skip
      ? "question_skipped"
      : body.reopen
        ? "question_reopened"
        : "question_finalized",
    JSON.stringify({
      questionNumber: number,
      context,
      source: JSON.parse(source),
      verdict,
      revision: body.revision + 1,
    }),
  );
  const [result] = await env.DB.batch([write, audit]);
  if (!result.meta?.changes)
    throw error(
      409,
      "This verdict changed in another session. Reload before saving.",
    );
  return { questionNumber: number, revision: body.revision + 1 };
}
