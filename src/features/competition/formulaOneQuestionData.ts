import type { FormulaOneQuestion } from "./FormulaOne2026QuestionsFeature";
import type { FormulaOneQuestionDataset } from "./formulaOneQuestionDataset";
import { DATA_SOURCES } from "../../../dataLoader.js";
import { FORMULA_ONE_ENDPOINT } from "../../../modules/siteConfig.js";
import { parseFormulaOneQuestions } from "../../../modules/formulaOneQuestions.js";
export async function loadQuestionDataset(
  signal: AbortSignal,
  dataset: FormulaOneQuestionDataset,
): Promise<FormulaOneQuestion[]> {
  const response = await fetch(
    `${FORMULA_ONE_ENDPOINT.replace(/\/$/, "")}/api/seasons/2026/questions${dataset === "main" ? "" : "?context=pretesting"}`,
    { signal, cache: "no-store" },
  );
  if (response.status !== 404 || dataset !== "main") {
    if (!response.ok) throw new Error("Formula 1 questions are unavailable.");
    const data = await response.json();
    if (
      !data.ok ||
      !Array.isArray(data.questions) ||
      (dataset === "pretesting" && data.context !== "pretesting")
    )
      throw new Error("Formula 1 questions are unavailable.");
    return data.questions;
  }
  const fallback = await fetch(DATA_SOURCES.sheets.formulaOne2026, {
    signal,
    cache: "no-store",
  });
  if (!fallback.ok) throw new Error("Formula 1 questions are unavailable.");
  return parseFormulaOneQuestions(await fallback.text(), 2026);
}
