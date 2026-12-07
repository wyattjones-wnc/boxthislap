import { expect, it } from "vitest";
import type { Question } from "../../../modules/formulaOneQuestions.js";
import { questionReviewQueue } from "./formulaOneReviewQueue";
const q = (number: number, extra: Partial<Question> = {}): Question => ({
  number,
  id: `question-${number}`,
  question: "Question",
  answer: "",
  bets: [],
  ...extra,
});
it("separates pending and skipped reviews and excludes already finalized answers", () => {
  const questions = [
    q(1, {
      answer: "Saved",
      verdict: { mode: "exact", answer: "Saved", overrides: {} },
    }),
    q(2, { answer: "Workbook answer" }),
    q(3, { skipped: true }),
    q(4),
    q(5, { verdictConflict: true, answer: "Stale answer" }),
  ];
  expect(
    questionReviewQueue(questions, "pending").map(
      (question) => question.number,
    ),
  ).toEqual([4, 5]);
  expect(
    questionReviewQueue(questions, "skipped").map(
      (question) => question.number,
    ),
  ).toEqual([3]);
  const reviewed = questions.map((question) =>
    [4, 5].includes(question.number)
      ? { ...question, skipped: true, verdictConflict: false, answer: "" }
      : question,
  );
  expect(questionReviewQueue(reviewed, "pending")).toEqual([]);
  expect(
    questionReviewQueue(reviewed, "skipped").map((question) => question.number),
  ).toEqual([3, 4, 5]);
  expect(
    questionReviewQueue(
      [
        q(3, {
          skipped: true,
          answer: "Final",
          verdict: { mode: "exact", answer: "Final", overrides: {} },
        }),
      ],
      "skipped",
    ),
  ).toEqual([]);
});
