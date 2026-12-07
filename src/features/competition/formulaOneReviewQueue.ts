import type { Question } from "../../../modules/formulaOneQuestions.js";
export type QuestionReviewMode = "pending" | "skipped";
export function questionNeedsVerdict(question: Question) {
  return Boolean(
    question.verdictConflict || (!question.verdict && !question.answer),
  );
}
export function questionReviewQueue(
  questions: Question[],
  mode: QuestionReviewMode,
) {
  return questions.filter(
    (question) =>
      questionNeedsVerdict(question) &&
      (mode === "skipped" ? Boolean(question.skipped) : !question.skipped),
  );
}
