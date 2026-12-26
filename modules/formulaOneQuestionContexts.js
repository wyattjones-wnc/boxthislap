import pretesting from "../data/formula-one/2026-pretesting.json" with { type: "json" };
import {
  buildQuestionResults,
  scoreQuestionVerdict,
} from "./formulaOneQuestions.js";
import { defaultQuestionVerdict } from "./formulaOneQuestionRules.js";

/** @param {unknown} value @returns {"main" | "pretesting"} */
export function parseQuestionContext(value) {
  if (value == null || value === "" || value === "main") return "main";
  if (value === "pretesting") return value;
  throw Object.assign(new Error("Unknown Formula 1 prediction set."), {
    status: 400,
  });
}
/** @param {import("./formulaOneQuestions.js").Question[]} mainQuestions */
export function pretestingQuestions(mainQuestions) {
  return pretesting.questions.map((question) => ({
    ...question,
    question:
      mainQuestions.find((main) => main.number === question.number)?.question ||
      question.question,
    bets: question.bets.map((bet) => ({ ...bet })),
  }));
}
/**
 * @param {import("./formulaOneQuestions.js").Question[]} mainQuestions
 * @param {import("./formulaOneQuestions.js").VerdictRecord[]} mainRecords
 * @param {import("./formulaOneQuestions.js").VerdictRecord[]} records
 */
export function buildPretestingResults(mainQuestions, mainRecords, records) {
  const main = buildQuestionResults(mainQuestions, mainRecords).questions;
  const inherited = new Map();
  const questions = pretestingQuestions(mainQuestions).map((question) => {
    const shared = main.find((entry) => entry.number === question.number);
    if (!shared || shared.verdictConflict || !shared.answer) return question;
    const template = shared.verdict || defaultQuestionVerdict(shared);
    if (template.mode === "manual") return question;
    try {
      const result = scoreQuestionVerdict(question, {
        ...template,
        answer: shared.answer,
        overrides: {},
        betOverrides: {},
      });
      inherited.set(question.number, result.verdict);
      return { ...question, answer: result.verdict.answer, bets: result.bets };
    } catch (error) {
      return {
        ...question,
        scoringIssue: `Pretesting scores need review: ${error instanceof Error ? error.message : "Unknown scoring error"}`,
      };
    }
  });
  // Keep source signatures tied to this dataset's own predictions, not inherited answers.
  const result = buildQuestionResults(questions, records);
  return {
    ...result,
    questions: result.questions.map((entry) => {
      const question = {
        ...entry,
        sharedVerdictAvailable: inherited.has(entry.number),
      };
      if (question.verdict && question.scoringIssue) {
        const resolved = { ...question };
        delete resolved.scoringIssue;
        return resolved;
      }
      if (
        question.verdict ||
        question.verdictConflict ||
        !inherited.has(question.number)
      )
        return question;
      return {
        ...question,
        verdict: inherited.get(question.number),
        inheritedVerdict: true,
      };
    }),
  };
}
