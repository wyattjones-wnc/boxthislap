import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { parseCsvRows } from "../dataLoader.js";
import { FORMULA_ONE_2026_DRIVERS } from "../modules/formulaOneQuestionRules.js";
import {
  questionSource,
  scoreQuestionVerdict,
} from "../modules/formulaOneQuestions.js";

const endpoint =
  "https://box-this-lap-formula-one.boxthislap.workers.dev/api/seasons/2026/questions";
const csvPath = "data/formula-one/2026-question-10.csv";
const manifestPath = "data/formula-one/2026-question-10-import.json";
const key = (value) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
function permutation(values, label) {
  if (
    values.length !== 22 ||
    [...values].sort((a, b) => a - b).some((v, i) => v !== i + 1)
  )
    throw new Error(`${label} must contain positions 1–22 exactly once.`);
}
function close(a, b) {
  return Math.abs(Number(a) - Number(b)) < 0.000001;
}
export function prepareQuestion10Import(csv, manifest, question) {
  if (
    manifest.year !== 2026 ||
    manifest.questionNumber !== 10 ||
    question?.number !== 10
  )
    throw new Error("This import is restricted to 2026 Question 10.");
  if (createHash("sha256").update(csv).digest("hex") !== manifest.csvSha256)
    throw new Error("The approved CSV changed.");
  const rows = parseCsvRows(csv.replace(/^\uFEFF/, "")).filter((row) =>
    row.some((cell) => cell.trim()),
  );
  const header = rows.shift();
  const totals = rows.pop();
  if (
    header?.[0] !== "Actual Position" ||
    header[1] !== "Driver" ||
    totals?.[1] !== "TOTAL"
  )
    throw new Error("Unexpected championship CSV format.");
  const actual = rows.map((row) => Number(row[0]));
  permutation(actual, "Actual order");
  const fullDriver = (row) => {
    const matches = FORMULA_ONE_2026_DRIVERS.filter((name) =>
      key(name).endsWith(` ${key(row[1])}`),
    );
    if (matches.length !== 1)
      throw new Error(`Unknown or ambiguous driver: ${row[1]}`);
    return matches[0];
  };
  const names = rows.map(fullDriver);
  if (new Set(names).size !== 22)
    throw new Error("Each starting driver must appear once.");
  const columns = header.flatMap((name, index) =>
    name.endsWith(" Prediction") ? [{ name: name.slice(0, -11), index }] : [],
  );
  const managers = columns.map((column) => manifest.managerMap[column.name]);
  if (
    columns.length !== 6 ||
    managers.some((name) => !name) ||
    new Set(managers).size !== 6 ||
    question.bets.length !== 6 ||
    question.bets.some((bet) => !managers.includes(bet.manager))
  )
    throw new Error(
      "The confirmed manager mapping does not match Question 10.",
    );
  const betOverrides = {};
  for (const { name, index } of columns) {
    if (header[index + 1] !== `${name} Points`)
      throw new Error("Missing manager points column.");
    permutation(
      rows.map((row) => Number(row[index])),
      `${name}'s predictions`,
    );
    betOverrides[manifest.managerMap[name]] = [...rows]
      .sort((a, b) => Number(a[index]) - Number(b[index]))
      .map(fullDriver)
      .join("\n");
  }
  const answer = [...rows]
    .sort((a, b) => Number(a[0]) - Number(b[0]))
    .map(fullDriver)
    .join("\n");
  const verdict = scoreQuestionVerdict(question, {
    mode: "championship",
    answer,
    betOverrides,
    overrides: {},
  }).verdict;
  const scored = scoreQuestionVerdict(question, verdict).bets;
  for (const row of rows) {
    const distances = columns.map(({ index }) =>
      Math.abs(Number(row[index]) - Number(row[0])),
    );
    const minimum = Math.min(...distances);
    const winners = distances.filter((d) => d === minimum).length;
    columns.forEach(({ name, index }, i) => {
      if (!close(row[index + 1], distances[i] === minimum ? 25 / winners : 0))
        throw new Error(`${name}: CSV points disagree for ${row[1]}.`);
    });
  }
  for (const { name, index } of columns) {
    const total = rows.reduce((sum, row) => sum + Number(row[index + 1]), 0);
    if (
      !close(total, totals[index + 1]) ||
      !close(
        total,
        scored.find((bet) => bet.manager === manifest.managerMap[name]).points,
      )
    )
      throw new Error(`${name}: CSV total disagrees with server scoring.`);
  }
  return { verdict, scored };
}
export function isApplied(question, prepared) {
  return (
    question.verdict?.mode === "championship" &&
    question.answer === prepared.verdict.answer &&
    question.bets.every((bet) => {
      const expected = prepared.scored.find(
        (row) => row.manager === bet.manager,
      );
      return (
        expected &&
        bet.bet === expected.bet &&
        close(bet.points, expected.points)
      );
    })
  );
}
const sqlString = (value) => `'${String(value).replaceAll("'", "''")}'`;
export function question10ImportSql(manifest, prepared, actor) {
  if (!actor) throw new Error("An authenticated import actor is required.");
  const source = JSON.stringify(manifest.expectedSource),
    verdict = JSON.stringify(prepared.verdict);
  const details = JSON.stringify({
    questionNumber: 10,
    source: manifest.expectedSource,
    verdict: prepared.verdict,
    revision: manifest.expectedRevision + 1,
    importFile: csvPath,
    csvSha256: manifest.csvSha256,
    managerMap: manifest.managerMap,
  });
  return `UPDATE f1_question_verdicts SET source_json=${sqlString(source)}, verdict_json=${sqlString(verdict)}, revision=revision+1, updated_by=${sqlString(actor)}, updated_at=CURRENT_TIMESTAMP
WHERE year=2026 AND question_number=10 AND revision=${Number(manifest.expectedRevision)} AND source_json=${sqlString(source)} AND json_extract(verdict_json,'$.skipped')=1;
SELECT CASE WHEN changes()=1 THEN 1 ELSE json('Question 10 changed; import aborted') END AS import_guard;
INSERT INTO f1_audit_log (year,round,actor_manager_id,action,details_json) VALUES (2026,NULL,${sqlString(actor)},'question_csv_imported',${sqlString(details)});
`;
}
async function main() {
  const csv = await readFile(csvPath, "utf8"),
    manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const response = await fetch(endpoint, {
    signal: AbortSignal.timeout(15000),
    cache: "no-store",
  });
  if (!response.ok)
    throw new Error(`Questions API returned ${response.status}.`);
  const data = await response.json();
  const question = data.questions?.find((q) => q.number === 10);
  const prepared = prepareQuestion10Import(csv, manifest, question);
  if (process.argv.includes("--verify")) {
    if (!isApplied(question, prepared))
      throw new Error(
        "Live predictions or scores do not match the approved import.",
      );
    console.log(
      "Verified live Question 10 predictions, final order, and all six scores.",
    );
    return;
  }
  const outputIndex = process.argv.indexOf("--output");
  if (outputIndex < 0 || !process.argv[outputIndex + 1])
    throw new Error("Specify --output for the guarded SQL file.");
  const output = process.argv[outputIndex + 1];
  if (isApplied(question, prepared)) {
    await writeFile(output, "SELECT 1 AS already_applied;\n");
    console.log("Import already applied; no writes needed.");
    return;
  }
  if (
    question.revision !== manifest.expectedRevision ||
    questionSource(question) !== JSON.stringify(manifest.expectedSource) ||
    question.verdict ||
    !question.skipped
  )
    throw new Error(
      "Question 10 changed since approval; reload and review before importing.",
    );
  await writeFile(
    output,
    question10ImportSql(
      manifest,
      prepared,
      `github:${process.env.GITHUB_ACTOR || "local-preview"}`,
    ),
  );
  console.log(
    JSON.stringify(
      {
        question: 10,
        expectedRevision: question.revision,
        scores: prepared.scored.map(({ manager, points }) => ({
          manager,
          points,
        })),
      },
      null,
      2,
    ),
  );
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await main();
