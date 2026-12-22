import type { FormulaOneQuestion } from "./FormulaOne2026QuestionsFeature";

export function buildFormulaOneRunningTotals(questions: FormulaOneQuestion[]) {
  const totals = new Map<string, number>();
  const byQuestion = new Map<number, Map<string, number>>();
  for (const question of [...questions].sort((a, b) => a.number - b.number)) {
    for (const bet of question.bets) {
      const points = Number(bet.points);
      totals.set(
        bet.manager,
        (totals.get(bet.manager) || 0) +
          (Number.isFinite(points) ? Math.round(points * 1e6) : 0),
      );
    }
    byQuestion.set(
      question.number,
      new Map([...totals].map(([manager, points]) => [manager, points / 1e6])),
    );
  }
  return byQuestion;
}
export function formatFormulaOneScore(points: number | string) {
  const value = Number(points);
  if (points === "" || !Number.isFinite(value)) return points;
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}
