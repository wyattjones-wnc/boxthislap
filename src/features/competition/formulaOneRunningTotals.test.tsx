// @vitest-environment jsdom
import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import {
  buildFormulaOneRunningTotals,
  formatFormulaOneScore,
} from "./formulaOneRunningTotals";
import {
  FormulaOne2026QuestionsPage,
  type FormulaOneQuestion,
} from "./FormulaOne2026QuestionsFeature";
import {
  questionDatasetKey,
  setQuestionDataset,
} from "./formulaOneQuestionDataset";
const state = vi.hoisted(() => ({
  route: "formula-1-2026-questions",
  session: { isAdmin: true },
}));
vi.mock("../../app/providers", () => ({ useAppState: () => state }));
afterEach(() => {
  cleanup();
  setQuestionDataset("main");
  state.session.isAdmin = true;
  vi.restoreAllMocks();
});
const question = (
  number: number,
  points: number | string,
): FormulaOneQuestion => ({
  id: `question-${number}`,
  number,
  question: `Question text ${number}`,
  answer: "Final answer",
  bets: [{ manager: "Wyatt", bet: "A prediction", points }],
});
it("adds in numeric question order with stable snapshots, negative scores and stored precision", () => {
  const questions = [
    question(3, 3.333333),
    question(1, "25.25"),
    question(2, -5),
    question(4, "Pending"),
  ];
  const result = buildFormulaOneRunningTotals(questions);
  expect(result.get(1)?.get("Wyatt")).toBe(25.25);
  expect(result.get(2)?.get("Wyatt")).toBe(20.25);
  expect(result.get(3)?.get("Wyatt")).toBe(23.583333);
  expect(result.get(4)?.get("Wyatt")).toBe(23.583333);
  expect(questions[0].number).toBe(3);
  expect(formatFormulaOneScore(143.75)).toBe("143.75");
  expect(formatFormulaOneScore(104.166667)).toBe("104.17");
  expect(formatFormulaOneScore(0)).toBe("0");
  expect(formatFormulaOneScore("")).toBe("");
});
function setup() {
  const current = [question(1, 50), question(2, 12.5), question(3, 0)];
  const pretesting = [question(1, 25), question(2, 0), question(3, 0)];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    if (url.endsWith("/progress"))
      return Response.json({
        ok: true,
        drivers: [],
        rounds: [],
        constructors: [],
        counts: {},
        teammatePairs: [],
        completedRounds: 0,
      });
    const pre = url.includes("context=pretesting");
    return Response.json({
      ok: true,
      context: pre ? "pretesting" : "main",
      questions: pre ? pretesting : current,
    });
  });
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  render(
    <QueryClientProvider client={client}>
      <FormulaOne2026QuestionsPage />
    </QueryClientProvider>,
  );
  return { user: userEvent.setup(), client };
}
it("shows admin totals through a filtered question and isolates Current from Pretesting", async () => {
  const { user, client } = setup();
  await waitFor(() =>
    expect(document.querySelector('option[value="question-2"]')).toBeTruthy(),
  );
  await user.selectOptions(
    screen.getByRole("combobox", { name: "Question" }),
    "question-2",
  );
  const card = screen
    .getByRole("heading", { name: "Question text 2" })
    .closest("article")!;
  expect(within(card).getByText("12.50")).toBeTruthy();
  expect(within(card).getByText("Running total")).toBeTruthy();
  expect(within(card).getByText("62.50")).toBeTruthy();
  act(() => {
    client.setQueryData<FormulaOneQuestion[]>(
      questionDatasetKey("main"),
      (data) =>
        data?.map((q) =>
          q.number === 2
            ? { ...q, bets: q.bets.map((b) => ({ ...b, points: 20 })) }
            : q,
        ),
    );
  });
  await waitFor(() => expect(within(card).getByText("70")).toBeTruthy());
  await user.selectOptions(
    screen.getByRole("combobox", { name: "Predictions" }),
    "pretesting",
  );
  await waitFor(() =>
    expect(screen.getAllByText("Running total")).toHaveLength(3),
  );
  await user.selectOptions(
    screen.getByRole("combobox", { name: "Question" }),
    "question-2",
  );
  expect(screen.getByText("25")).toBeTruthy();
  expect(screen.queryByText("62.50")).toBeNull();
});
it("keeps running totals out of non-admin question cards", async () => {
  state.session.isAdmin = false;
  const { user } = setup();
  await waitFor(() =>
    expect(document.querySelector('option[value="question-2"]')).toBeTruthy(),
  );
  await user.selectOptions(
    screen.getByRole("combobox", { name: "Question" }),
    "question-2",
  );
  expect(screen.getByText("12.50")).toBeTruthy();
  expect(screen.queryByText("Running total")).toBeNull();
});
