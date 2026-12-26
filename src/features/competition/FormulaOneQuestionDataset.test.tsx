import { loadQuestionDataset } from "./formulaOneQuestionData";
// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  render,
  screen,
  within,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import {
  FormulaOne2026QuestionsPage,
  type FormulaOneQuestion,
} from "./FormulaOne2026QuestionsFeature";
import { FormulaOneDatasetResults } from "./FormulaOneDatasetResults";
import { setQuestionDataset } from "./formulaOneQuestionDataset";
const state = vi.hoisted(() => ({
  route: "formula-1-2026-questions",
  session: { isAdmin: true },
}));
vi.mock("../../app/providers", () => ({ useAppState: () => state }));
afterEach(() => {
  cleanup();
  setQuestionDataset("main");
  vi.restoreAllMocks();
  delete window.boxThisLapGetManagerAccessToken;
  state.route = "formula-1-2026-questions";
});
const main: FormulaOneQuestion = {
  number: 1,
  id: "question-1",
  question: "Who will be World Drivers Champion?",
  answer: "George Russell",
  revision: 3,
  verdict: {
    mode: "exact",
    answer: "George Russell",
    correct: 50,
    incorrect: 0,
    overrides: {},
  },
  bets: [{ manager: "Jonathan", bet: "Lando Norris", points: 0 }],
  betEditingAvailable: true,
  skipReviewAvailable: true,
};
const pre: FormulaOneQuestion = {
  ...main,
  revision: 0,
  inheritedVerdict: true,
  bets: [
    { manager: "Wyatt", bet: "George Russell", points: 50 },
    { manager: "Luisa", bet: "Oscar Piastri", points: 0 },
    { manager: "Michael", bet: "George Russell", points: 50 },
  ],
};
function setup(results = false) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  let local = structuredClone(pre);
  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async (input, options) => {
      const url = String(input);
      if (options?.method === "PUT") {
        local = { ...local, revision: 1, inheritedVerdict: false };
        return Response.json({ ok: true });
      }
      if (url.includes("questions/progress"))
        return Response.json({
          ok: true,
          drivers: [],
          constructors: [],
          rounds: [],
          counts: {},
          teammatePairs: [],
          completedRounds: 0,
        });
      const pretesting = url.includes("context=pretesting");
      return Response.json({
        ok: true,
        context: pretesting ? "pretesting" : "main",
        questions: [pretesting ? local : main],
      });
    });
  render(
    <QueryClientProvider client={client}>
      {results ? (
        <FormulaOneDatasetResults heading={<h2>2026 Results</h2>}>
          <p>Current results only</p>
        </FormulaOneDatasetResults>
      ) : (
        <FormulaOne2026QuestionsPage />
      )}
    </QueryClientProvider>,
  );
  return { fetch, user: userEvent.setup() };
}
it("defaults to Current and keeps Pretesting views, saves, and cached current predictions isolated", async () => {
  window.boxThisLapGetManagerAccessToken = async () => "admin-token";
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  const { user, fetch } = setup();
  expect(
    (screen.getByRole("combobox", { name: "Predictions" }) as HTMLSelectElement)
      .value,
  ).toBe("main");
  await user.selectOptions(
    screen.getByRole("combobox", { name: "Question" }),
    "",
  );
  await screen.findByText("Jonathan");
  await user.selectOptions(
    screen.getByRole("combobox", { name: "Predictions" }),
    "pretesting",
  );
  await screen.findByText("Michael");
  expect(screen.queryByText("Jonathan")).toBeNull();
  expect(screen.getByText("Wyatt")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Edit verdict" }));
  const dialog = screen.getByRole("dialog");
  expect(
    within(dialog).getByText(/Scores use only Pretesting predictions/),
  ).toBeTruthy();
  expect(
    within(dialog).queryByRole("button", { name: "Reopen question" }),
  ).toBeNull();
  await user.click(
    within(dialog).getByRole("button", { name: "Save verdict" }),
  );
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  const write = fetch.mock.calls.find(
    ([, options]) => options?.method === "PUT",
  );
  expect(String(write?.[0])).toContain("/1/verdict?context=pretesting");
  expect(JSON.parse(String(write?.[1]?.body)).source).not.toContain("Jonathan");
  await user.selectOptions(
    screen.getByRole("combobox", { name: "Predictions" }),
    "main",
  );
  await user.selectOptions(
    screen.getByRole("combobox", { name: "Question" }),
    "",
  );
  await screen.findByText("Jonathan");
  expect(screen.queryByText("Michael")).toBeNull();
});
it("Results displays only Pretesting participants and restores the mounted Current results", async () => {
  state.route = "formula-1-2026-results";
  const { user } = setup(true);
  expect(screen.getByText("Current results only")).toBeTruthy();
  await user.selectOptions(
    screen.getByRole("combobox", { name: "Predictions" }),
    "pretesting",
  );
  await screen.findByRole("row", { name: "1 Michael 50" });
  expect(
    screen.getByText("Current results only").closest("[hidden]"),
  ).not.toBeNull();
  expect(screen.getAllByRole("row")).toHaveLength(4);
  await user.selectOptions(
    screen.getByRole("combobox", { name: "Predictions" }),
    "main",
  );
  expect(screen.queryByRole("table")).toBeNull();
  expect(
    screen.getByText("Current results only").closest("[hidden]"),
  ).toBeNull();
});
it("a missing or incorrectly scoped Pretesting response never falls back to Current data", async () => {
  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(new Response("", { status: 404 }));
  await expect(
    loadQuestionDataset(new AbortController().signal, "pretesting"),
  ).rejects.toThrow();
  expect(fetch).toHaveBeenCalledTimes(1);
  fetch.mockResolvedValueOnce(
    Response.json({ ok: true, context: "main", questions: [main] }),
  );
  await expect(
    loadQuestionDataset(new AbortController().signal, "pretesting"),
  ).rejects.toThrow();
});
