// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { FormulaOneQuestionEvidence } from "./FormulaOneQuestionEvidence";
import type { SeasonProgress } from "./FormulaOne2026QuestionsFeature";
import { suggestedVerdictAnswer } from "./formulaOneVerdictModel";
afterEach(cleanup);
const question = {
  id: "question-13",
  number: 13,
  question: "Pick the three races with the most classified DNFs",
  answer: "Saved verdict",
  bets: [],
};
const season: SeasonProgress = {
  completedRounds: 6,
  drivers: [],
  constructors: [],
  counts: {},
  teammatePairs: [],
  rounds: [6, 5, 4, 4, 0, null].map((count, index) => ({
    id: index + 1,
    name: `Race ${index + 1}`,
    complete: true,
    dnfCount: count,
    race: [],
    sprint: [],
  })),
};
it("shows the full DNF ranking, zero counts, cutoff ties and missing coverage even for saved answers", () => {
  render(<FormulaOneQuestionEvidence question={question} season={season} />);
  const table = screen.getByRole("table", {
    name: "Classified DNFs by Grand Prix",
  });
  expect(within(table).getAllByRole("row")).toHaveLength(6);
  expect(
    within(within(table).getByRole("row", { name: "Race 5 0" })).getByRole(
      "cell",
    ).textContent,
  ).toBe("0");
  expect(
    screen.getByText("5/6 approved Grand Prix have DNF counts."),
  ).toBeTruthy();
  expect(
    screen.getByText(
      "Top-three cutoff: 4 DNFs. All races tied at the cutoff are included.",
    ),
  ).toBeTruthy();
  expect(screen.getByText("Missing DNF counts: Race 6.")).toBeTruthy();
  const answer = suggestedVerdictAnswer({ ...question, answer: "" }, season);
  expect(screen.getByText(`Qualifying races: ${answer}.`)).toBeTruthy();
});
it("shows loading and unavailable evidence without claiming a finding", () => {
  const { rerender } = render(
    <FormulaOneQuestionEvidence question={question} loading />,
  );
  expect(screen.getByRole("status").textContent).toContain("Loading");
  rerender(<FormulaOneQuestionEvidence question={question} />);
  expect(screen.getByText(/No supporting results are available/)).toBeTruthy();
  expect(screen.queryByRole("table")).toBeNull();
});
