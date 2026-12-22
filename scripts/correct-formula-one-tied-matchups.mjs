import { writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import {
  questionSource,
  scoreQuestionVerdict,
} from "../modules/formulaOneQuestions.js";
const endpoint =
  "https://box-this-lap-formula-one.boxthislap.workers.dev/api/seasons/2026/questions";
const managers = ["Jonathan", "Jordan", "Luisa", "Michael", "Sean", "Wyatt"];
const targets = new Map([
  [18, "Who finishes in the points more, Isack Hadjar or Liam Lawson?"],
  [
    67,
    "Who will have more points at the end of the season between the teammate pairing of Valtteri Bottas and Sergio Perez?",
  ],
]);
const sql = (value) => `'${String(value).replaceAll("'", "''")}'`;
export function prepareTieCorrections(questions, actor) {
  if (!actor) throw new Error("An authenticated correction actor is required.");
  return [...targets].map(([number, text]) => {
    const q = questions.find((q) => q.number === number);
    if (
      !q ||
      q.question !== text ||
      q.answer !== "Tie" ||
      q.verdictConflict ||
      q.bets.length !== 6 ||
      !managers.every((m) => q.bets.some((b) => b.manager === m))
    )
      throw new Error(`Question ${number} changed; review before correcting.`);
    const before = q.verdict;
    if (
      !before ||
      before.mode !== "exact" ||
      before.answer !== "Tie" ||
      before.correct !== 25 ||
      before.incorrect !== 0 ||
      before.betOverrides
    )
      throw new Error(`Question ${number} has unexpected scoring.`);
    const overrides = Object.entries(before.overrides || {});
    const verdict = scoreQuestionVerdict(q, {
      ...before,
      overrides: {},
    }).verdict;
    if (!overrides.length && q.bets.every((b) => b.points === 0))
      return { number, applied: true, sql: "SELECT 1 AS already_corrected;" };
    if (
      q.revision !== 1 ||
      overrides.length !== 6 ||
      !managers.every((m) => before.overrides[m] === 25) ||
      !q.bets.every((b) => b.points === 25)
    )
      throw new Error(`Question ${number} changed; review before correcting.`);
    const source = questionSource(q);
    const details = {
      context: "main",
      questionNumber: number,
      previousVerdict: before,
      verdict,
      revision: 2,
      reason:
        "Neither driver wins a tied 'more' comparison; remove all-manager point overrides.",
    };
    return {
      number,
      applied: false,
      sql: `UPDATE f1_question_verdicts SET verdict_json=${sql(JSON.stringify(verdict))},revision=revision+1,updated_by=${sql(actor)},updated_at=CURRENT_TIMESTAMP WHERE year=2026 AND question_number=${number} AND revision=1 AND source_json=${sql(source)} AND verdict_json=${sql(JSON.stringify(before))};
SELECT CASE WHEN changes()=1 THEN 1 ELSE json('Question ${number} changed; correction aborted') END AS correction_guard;
INSERT INTO f1_audit_log(year,round,actor_manager_id,action,details_json) VALUES(2026,NULL,${sql(actor)},'question_tie_corrected',${sql(JSON.stringify(details))});`,
    };
  });
}
async function main() {
  const response = await fetch(endpoint, {
    headers: { Origin: "https://wyattjones-wnc.github.io" },
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok)
    throw new Error(`Questions API returned ${response.status}.`);
  const data = await response.json();
  if (!data.ok || data.context !== "main")
    throw new Error("Expected the Current dataset.");
  const prepared = prepareTieCorrections(
    data.questions,
    `github:${process.env.GITHUB_ACTOR || "local-preview"}`,
  );
  if (process.argv.includes("--verify")) {
    if (!prepared.every((q) => q.applied))
      throw new Error("Tied matchups still contain awarded points.");
    console.log(
      "Verified Questions 18 and 67 award all six managers zero points.",
    );
    return;
  }
  const output = process.argv[process.argv.indexOf("--output") + 1];
  if (!process.argv.includes("--output") || !output)
    throw new Error("Specify --output for guarded SQL.");
  await writeFile(output, prepared.map((q) => q.sql).join("\n") + "\n");
  console.log(
    JSON.stringify(
      prepared.map(({ number, applied }) => ({
        number,
        alreadyApplied: applied,
        pointsPerManager: 0,
      })),
    ),
  );
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await main();
