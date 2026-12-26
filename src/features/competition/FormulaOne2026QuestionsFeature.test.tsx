import { setQuestionDataset } from "./formulaOneQuestionDataset";
import { scoreQuestionVerdict } from "../../../modules/formulaOneQuestions.js";
// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import questions from "../../../workers/formula-one/test/fixtures/2026-questions.json";
import {
  FormulaOne2026QuestionsPage,
  parseFormulaOne2026Questions,
  type SeasonProgress,
} from "./FormulaOne2026QuestionsFeature";

const state = vi.hoisted(() => ({
  route: "formula-1-2026-questions",
  session: null as { isAdmin: boolean } | null,
}));
vi.mock("../../app/providers", () => ({ useAppState: () => state }));
afterEach(() => {
  cleanup();
  setQuestionDataset("main");
  vi.restoreAllMocks();
  state.route = "formula-1-2026-questions";
  state.session = null;
  delete window.boxThisLapGetManagerAccessToken;
});
const season: SeasonProgress = {
  counts: {
    driverPoints: { "Andrea Kimi Antonelli": 70, "Lando Norris": 50 },
    podiums: { "Lando Norris": 2 },
    driverOfTheDay: { "Lando Norris": 1 },
  },
  drivers: [
    {
      id: "antonelli",
      name: "Andrea Kimi Antonelli",
      points: 70,
      rank: 1,
      starting: true,
      laps: 150,
    },
    {
      id: "norris",
      name: "Lando Norris",
      points: 50,
      rank: 5,
      starting: true,
      laps: 120,
    },
  ],
  constructors: [],
  rounds: [],
  teammatePairs: [
    {
      names: ["Lewis Hamilton", "Charles Leclerc"],
      adjusted: [0.2],
      unadjusted: [0.4],
    },
  ],
  completedRounds: 2,
};
function csv(emptyPodiumBets = false) {
  const escape = (value: string) => `"${value.replaceAll('"', '""')}"`;
  const rows = [
    ["", "", "Test Manager", ""],
    ["Question", "Answer", "Bet", "Points"],
    ...questions.map((question) => [
      question.question,
      question.answer,
      emptyPodiumBets && question.number === 2
        ? ""
        : question.bets[0]?.bet || "",
      "0",
    ]),
    ["TOTAL", "", "", "0"],
  ];
  return rows.map((row) => row.map(escape).join(",")).join("\n");
}
function setup({
  emptyPodiumBets = false,
  failProgress = false,
  reviewFixture = false,
  evidenceFixture = false,
} = {}) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  let current: import("./FormulaOne2026QuestionsFeature").FormulaOneQuestion[] =
    parseFormulaOne2026Questions(csv(emptyPodiumBets)).map((question) => ({
      ...question,
      revision: 0,
      betEditingAvailable: true,
      skipReviewAvailable: true,
      skipped: false,
    }));
  if (evidenceFixture)
    current = current
      .filter((q) => q.number === 13)
      .map((q) => ({
        ...q,
        answer: "Monaco Grand Prix, Barcelona Grand Prix, Dutch Grand Prix",
      }));
  if (reviewFixture)
    current = current
      .filter((q) => [1, 24, 25].includes(q.number))
      .map((q) =>
        q.number === 1
          ? { ...q, answer: "Saved" }
          : q.number === 25
            ? { ...q, skipped: true }
            : q,
      );
  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async (input, options) => {
      if (options?.method === "PUT") {
        const body = JSON.parse(String(options.body));
        const number = Number(String(input).match(/questions\/(\d+)/)?.[1]);
        current = current.map((question) =>
          question.number === number
            ? {
                ...question,
                ...(body.skip
                  ? { skipped: true }
                  : body.reopen
                    ? {
                        answer: "",
                        verdict: null,
                        bets: question.bets.map((bet) => ({
                          ...bet,
                          points: 0,
                        })),
                      }
                    : {
                        ...scoreQuestionVerdict(question, body.verdict),
                        answer: body.verdict.answer,
                      }),
                skipped: Boolean(body.skip),
                revision: (question.revision || 0) + 1,
              }
            : question,
        );
        return Response.json({ ok: true });
      }
      if (String(input).includes("/questions/progress"))
        return failProgress
          ? new Response("{}", { status: 503 })
          : Response.json({
              ok: true,
              ...season,
              ...(evidenceFixture
                ? {
                    completedRounds: 5,
                    rounds: [6, 5, 5, 0, null].map((dnfCount, index) => ({
                      id: index + 1,
                      name: [
                        "Monaco Grand Prix",
                        "Barcelona Grand Prix",
                        "Dutch Grand Prix",
                        "Italian Grand Prix",
                        "Spanish Grand Prix",
                      ][index],
                      complete: true,
                      dnfCount,
                      race: [],
                      sprint: [],
                    })),
                  }
                : {}),
            });
      if (String(input).includes("context=pretesting"))
        return Response.json({
          ok: true,
          context: "pretesting",
          questions: current,
        });
      if (String(input).endsWith("/api/seasons/2026/questions"))
        return Response.json({ ok: true, questions: current });
      return new Response(csv(emptyPodiumBets));
    });
  render(
    <QueryClientProvider client={client}>
      <FormulaOne2026QuestionsPage />
    </QueryClientProvider>,
  );
  return { fetch, user: userEvent.setup() };
}

describe("2026 Formula 1 Questions React page", () => {
  it("owns the default, filters, individual questions, and provisional results without a footer", async () => {
    const { user } = setup();
    await screen.findByText(/Current championship leader/);
    const select = screen.getByRole("combobox", { name: "Question" });
    expect((select as HTMLSelectElement).value).toBe("in-progress");
    expect(
      screen.queryByRole("heading", { name: questions[9].question }),
    ).toBeNull();
    expect(screen.queryByText(/Season to date/)).toBeNull();
    expect(screen.getByText("Adjusted")).toBeTruthy();
    expect(screen.getByText("Unadjusted")).toBeTruthy();
    await user.type(
      screen.getByRole("searchbox", { name: "Filter" }),
      "podium",
    );
    expect(
      screen.getByRole("heading", { name: questions[1].question }),
    ).toBeTruthy();
    await user.selectOptions(select, "question-34");
    expect((screen.getByRole("searchbox") as HTMLInputElement).value).toBe("");
    const card = screen
      .getByRole("heading", { name: questions[33].question })
      .closest("article")!;
    expect(within(card).getByText("P5 · 50 points")).toBeTruthy();
    expect(within(card).queryByText("Andrea Kimi Antonelli")).toBeNull();
    await user.selectOptions(select, "");
    expect(
      screen.getByRole("heading", { name: questions[9].question }),
    ).toBeTruthy();
    expect(screen.getByText("No bet listed")).toBeTruthy();
    await user.selectOptions(select, "question-16");
    expect(
      screen.getByRole("heading", { name: /Max Verstappen and Isack Hadjar/ }),
    ).toBeTruthy();
  });

  it("excludes questions with no actual bets even when provisional data exists", async () => {
    const { user } = setup({ emptyPodiumBets: true });
    await screen.findByText(/Current championship leader/);
    expect(
      screen.queryByRole("heading", { name: questions[1].question }),
    ).toBeNull();
    await user.selectOptions(
      screen.getByRole("combobox", { name: "Question" }),
      "question-2",
    );
    expect(
      screen.getByRole("heading", { name: questions[1].question }),
    ).toBeTruthy();
    expect(screen.getByText("2 podiums")).toBeTruthy();
  });

  it("keeps workbook questions and bets accessible when provisional data fails", async () => {
    const { user } = setup({ failProgress: true });
    await screen.findByText(
      "Provisional results are unavailable. Select All questions to view bets.",
    );
    await user.selectOptions(
      screen.getByRole("combobox", { name: "Question" }),
      "",
    );
    expect(
      screen.getByRole("heading", { name: questions[0].question }),
    ).toBeTruthy();
  });

  it("does not request data on an inactive route and protects the Manage link", async () => {
    state.route = "footy";
    const { fetch } = setup();
    await waitFor(() => expect(fetch).not.toHaveBeenCalled());
    expect(screen.queryByRole("link", { name: "Manage" })).toBeNull();
  });

  it("shows the existing Manage action for admins", () => {
    state.route = "footy";
    state.session = { isAdmin: true };
    setup();
    expect(
      screen.getByRole("link", { name: "Manage" }).getAttribute("href"),
    ).toBe("#formula-1-2026-manage");
  });

  it("previews form-rule scores, saves authenticated verdicts, advances and reopens", async () => {
    state.session = { isAdmin: true };
    window.boxThisLapGetManagerAccessToken = async () => "admin-token";
    vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    const { user, fetch } = setup();
    await screen.findByText(/Current championship leader/);
    await user.click(screen.getByRole("button", { name: "Review answers" }));
    let dialog = screen.getByRole("dialog");
    expect(
      within(dialog).getByText("50 points for the correct champion."),
    ).toBeTruthy();
    expect(
      within(dialog).queryByRole("textbox", { name: "Final answer / verdict" }),
    ).toBeNull();
    expect(within(dialog).getByText("From approved results")).toBeTruthy();
    expect(
      within(dialog).queryByRole("spinbutton", { name: /Override|Points for/ }),
    ).toBeNull();
    await user.click(
      within(dialog).getByRole("button", { name: "Edit answer" }),
    );
    await user.selectOptions(
      within(dialog).getByRole("combobox", { name: "Final answer / verdict" }),
      "Max Verstappen",
    );
    expect(within(dialog).getByText("50 pts")).toBeTruthy();
    await user.click(
      within(dialog).getByRole("button", { name: "Save and next" }),
    );
    await screen.findByRole("dialog", { name: "Question 2: Final verdict" });
    const write = fetch.mock.calls.find(
      ([, options]) => options?.method === "PUT",
    );
    expect(write?.[1]?.headers).toEqual({
      "Content-Type": "application/json",
      Authorization: "Bearer admin-token",
    });
    expect(JSON.parse(String(write?.[1]?.body))).toMatchObject({
      revision: 0,
      verdict: { answer: "Max Verstappen", mode: "exact", correct: 50 },
    });
    await user.click(
      screen.getByRole("button", { name: "Close Question 2: Final verdict" }),
    );
    await user.selectOptions(
      screen.getByRole("combobox", { name: "Question" }),
      "question-1",
    );
    expect(screen.getByText("Final", { exact: true })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Edit verdict" }));
    dialog = screen.getByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Reopen question" }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.queryByText("Final", { exact: true })).toBeNull();
    expect(screen.getByRole("button", { name: "Final verdict" })).toBeTruthy();
  });

  it("edits a manager's recorded bet through known options and recalculates its points", async () => {
    state.session = { isAdmin: true };
    window.boxThisLapGetManagerAccessToken = async () => "admin-token";
    vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    const { user, fetch } = setup();
    await screen.findByText(/Current championship leader/);
    await user.selectOptions(
      screen.getByRole("combobox", { name: "Question" }),
      "question-22",
    );
    await user.click(screen.getByRole("button", { name: "Final verdict" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).queryByRole("textbox")).toBeNull();
    await user.selectOptions(
      within(dialog).getByRole("combobox", { name: "Final answer / verdict" }),
      "Ferrari",
    );
    expect(
      within(dialog).getByText("McLaren", { exact: true, selector: "p" }),
    ).toBeTruthy();
    await user.click(
      within(dialog).getByRole("button", {
        name: "Edit prediction for Test Manager",
      }),
    );
    const bet = within(dialog).getByRole("combobox", {
      name: "Prediction for Test Manager",
    }) as HTMLSelectElement;
    expect(bet.value).toBe("McLaren");
    await user.selectOptions(bet, "Ferrari");
    expect(within(dialog).getByText("25 pts")).toBeTruthy();
    await user.click(
      within(dialog).getByRole("button", { name: "Save verdict" }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const write = fetch.mock.calls.find(
      ([, options]) => options?.method === "PUT",
    );
    expect(JSON.parse(String(write?.[1]?.body)).verdict.betOverrides).toEqual({
      "Test Manager": "Ferrari",
    });
    await user.click(screen.getByRole("button", { name: "Edit verdict" }));
    expect(
      within(screen.getByRole("dialog")).getByText(
        "Original prediction: McLaren",
      ),
    ).toBeTruthy();
  });

  it("persists skipped questions without finalizing them, including the last question", async () => {
    window.boxThisLapGetManagerAccessToken = async () => "admin-token";
    state.session = { isAdmin: true };
    vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    const { user, fetch } = setup();
    await screen.findByText(/Current championship leader/);
    await user.selectOptions(
      screen.getByRole("combobox", { name: "Question" }),
      "question-24",
    );
    await user.click(screen.getByRole("button", { name: "Final verdict" }));
    let dialog = screen.getByRole("dialog");
    expect(
      (
        within(dialog).getByRole("button", {
          name: "Save verdict",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    await user.selectOptions(
      within(dialog).getByRole("combobox", { name: "Final answer / verdict" }),
      "Ferrari",
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Skip for now" }),
    );
    dialog = await screen.findByRole("dialog", {
      name: "Question 25: Final verdict",
    });
    await user.click(
      within(dialog).getByRole("button", {
        name: "Close Question 25: Final verdict",
      }),
    );
    await user.click(screen.getByRole("button", { name: "Final verdict" }));
    expect(
      (
        within(screen.getByRole("dialog")).getByRole("combobox", {
          name: "Final answer / verdict",
        }) as HTMLSelectElement
      ).value,
    ).toBe("");
    await user.click(
      screen.getByRole("button", { name: "Close Question 24: Final verdict" }),
    );
    await user.selectOptions(
      screen.getByRole("combobox", { name: "Question" }),
      `question-${questions.at(-1)!.number}`,
    );
    await user.click(screen.getByRole("button", { name: "Final verdict" }));
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Skip for now",
      }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const writes = fetch.mock.calls.filter(
      ([, options]) => options?.method === "PUT",
    );
    expect(writes).toHaveLength(2);
    expect(
      writes.every(
        ([, options]) => JSON.parse(String(options?.body)).skip === true,
      ),
    ).toBe(true);
    await user.click(screen.getByRole("button", { name: "Review Skipped" }));
    expect(
      await screen.findByRole("dialog", { name: "Question 24: Final verdict" }),
    ).toBeTruthy();
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Skip for now",
      }),
    );
    expect(
      await screen.findByRole("dialog", { name: "Question 67: Final verdict" }),
    ).toBeTruthy();
    expect(
      fetch.mock.calls.filter(([, options]) => options?.method === "PUT"),
    ).toHaveLength(2);
  });

  it("finishes pending review and saves only deferred questions in Review Skipped", async () => {
    state.session = { isAdmin: true };
    window.boxThisLapGetManagerAccessToken = async () => "admin-token";
    vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    const { user } = setup({ reviewFixture: true });
    await screen.findByRole("button", { name: "Review Skipped" });
    await user.click(screen.getByRole("button", { name: "Review answers" }));
    let dialog = await screen.findByRole("dialog", {
      name: "Question 24: Final verdict",
    });
    await user.click(
      within(dialog).getByRole("button", { name: "Skip for now" }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(
      (
        screen.getByRole("button", {
          name: "Review answers",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    await user.click(screen.getByRole("button", { name: "Review Skipped" }));
    dialog = await screen.findByRole("dialog", {
      name: "Question 24: Final verdict",
    });
    expect(
      (screen.getByRole("combobox", { name: "Question" }) as HTMLSelectElement)
        .value,
    ).toBe("skipped");
    await user.selectOptions(
      within(dialog).getByRole("combobox", { name: "Final answer / verdict" }),
      "Ferrari",
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Save and next" }),
    );
    dialog = await screen.findByRole("dialog", {
      name: "Question 25: Final verdict",
    });
    await user.type(
      within(dialog).getByRole("spinbutton", {
        name: "Final answer / verdict",
      }),
      "2",
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Save verdict" }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(
      (
        screen.getByRole("button", {
          name: "Review Skipped",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    expect(screen.getByText("No skipped questions.")).toBeTruthy();
  });

  it("parses quoted fields, preserves scores, and fixes only the intended question text", () => {
    const parsed = parseFormulaOne2026Questions(csv());
    expect(parsed).toHaveLength(67);
    expect(parsed[10].bets[0].bet).toBe(questions[10].bets[0].bet);
    expect(parsed[15].question).toContain("Isack Hadjar");
    expect(parsed[15].question).not.toContain("Liam Lawson");
    expect(parsed[9].bets[0].bet).toBe("");
    expect(parsed[0].bets[0].points).toBe(0);
  });
});

it.each(["main", "pretesting"] as const)(
  "lets a non-admin inspect saved Question 13 race counts in %s",
  async (dataset) => {
    const { user } = setup({ evidenceFixture: true });
    if (dataset === "pretesting") {
      await user.selectOptions(
        screen.getByRole("combobox", { name: "Predictions" }),
        "pretesting",
      );
    }
    await waitFor(() =>
      expect(
        document.querySelector('option[value="question-13"]'),
      ).toBeTruthy(),
    );
    await user.selectOptions(
      await screen.findByRole("combobox", { name: "Question" }),
      "question-13",
    );
    expect(screen.queryByRole("button", { name: /verdict/i })).toBeNull();
    expect(
      screen.queryByRole("table", { name: "Classified DNFs by Grand Prix" }),
    ).toBeNull();
    await user.click(
      screen.getByText("Supporting data", { selector: "summary" }),
    );
    const table = await screen.findByRole("table", {
      name: "Classified DNFs by Grand Prix",
    });
    expect(
      within(table).getByRole("row", { name: "Monaco Grand Prix 6" }),
    ).toBeTruthy();
    expect(
      within(table).getByRole("row", { name: "Italian Grand Prix 0" }),
    ).toBeTruthy();
    await user.click(
      screen.getByText("Supporting data", { selector: "summary" }),
    );
    await waitFor(() => expect(screen.queryByRole("table")).toBeNull());
  },
);

it("can retry supporting data after a failed season read without losing the saved answer", async () => {
  const { user, fetch } = setup({ evidenceFixture: true, failProgress: true });
  await waitFor(() =>
    expect(document.querySelector('option[value="question-13"]')).toBeTruthy(),
  );
  await user.selectOptions(
    await screen.findByRole("combobox", { name: "Question" }),
    "question-13",
  );
  await user.click(
    screen.getByText("Supporting data", { selector: "summary" }),
  );
  await screen.findByText("Supporting data could not be loaded.");
  const before = fetch.mock.calls.length;
  await user.click(
    screen.getByRole("button", { name: "Retry supporting data" }),
  );
  await waitFor(() => expect(fetch.mock.calls.length).toBeGreaterThan(before));
  expect(
    screen.getByText(
      "Monaco Grand Prix, Barcelona Grand Prix, Dutch Grand Prix",
    ),
  ).toBeTruthy();
});
