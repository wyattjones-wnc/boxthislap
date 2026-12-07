import type { Question, QuestionVerdict } from "./formulaOneQuestions.js";
export const FORMULA_ONE_QUESTION_RULES_SOURCE: string;
export function questionChoiceKey(
  question: Pick<Question, "number">,
  value: string,
): string;
export function defaultQuestionVerdict(question: Question): QuestionVerdict;
export function questionRuleDescription(question: Question): string;

export const FORMULA_ONE_2026_DRIVERS: string[];
export const FORMULA_ONE_2026_TEAMS: string[];
