import { expect, test } from "@playwright/test";
import {
  buildQuestionResults,
  questionSource,
  scoreQuestionVerdict,
} from "../../modules/formulaOneQuestions.js";
import {
  buildPretestingResults,
  pretestingQuestions,
} from "../../modules/formulaOneQuestionContexts.js";

test("Pretesting stays isolated across Questions, verdict saves, and Results", async ({
  page,
}) => {
  const questions = [
    {
      number: 1,
      id: "question-1",
      question: "Who will be World Drivers Champion?",
      answer: "",
      bets: [{ manager: "Jonathan", bet: "George Russell", points: 0 }],
    },
    {
      number: 2,
      id: "question-2",
      question: "Which drivers will finish on the podium this season?",
      answer: "",
      bets: [{ manager: "Jonathan", bet: "George Russell", points: 0 }],
    },
  ];
  const mainRecords = [
    {
      question_number: 1,
      source_json: questionSource(questions[0]),
      revision: 1,
      verdict_json: JSON.stringify({
        mode: "exact",
        answer: "George Russell",
        correct: 50,
        incorrect: 0,
        overrides: {},
      }),
    },
  ];
  /** @type {import("../../modules/formulaOneQuestions.js").VerdictRecord[]} */
  let localRecords = [];
  await page.addInitScript(() =>
    localStorage.setItem(
      "boxThisLapManagerSession",
      JSON.stringify({
        managerId: "6",
        isAdmin: true,
        manager: { id: "6", displayName: "Wyatt", isAdmin: true },
        rankingAuth: {
          accessToken: "test-token",
          accessExpiresAt: "2099-01-01T00:00:00Z",
        },
      }),
    ),
  );
  await page.route("https://docs.google.com/**", (route) =>
    route.fulfill({
      contentType: "text/csv",
      body: "ID,Display Name\n6,Wyatt",
    }),
  );
  await page.route(
    "https://box-this-lap-rankings.boxthislap.workers.dev/**",
    (route) => route.fulfill({ json: { ok: true, items: [], sheets: [] } }),
  );
  await page.route("**/api/seasons/2026/questions**", (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/progress"))
      return route.fulfill({
        json: {
          ok: true,
          drivers: [
            {
              id: "russell",
              name: "George Russell",
              rank: 1,
              points: 100,
              starting: true,
              podiums: 1,
            },
          ],
          constructors: [],
          rounds: [],
          counts: { podiums: { "George Russell": 1 } },
          teammatePairs: [],
          completedRounds: 0,
        },
      });
    const context =
      url.searchParams.get("context") === "pretesting" ? "pretesting" : "main";
    return route.fulfill({
      json: {
        ok: true,
        context,
        ...(context === "pretesting"
          ? buildPretestingResults(questions, mainRecords, localRecords)
          : buildQuestionResults(questions, mainRecords)),
      },
    });
  });
  await page.route(
    "**/api/admin/seasons/2026/questions/*/verdict*",
    async (route) => {
      const url = new URL(route.request().url());
      expect(url.searchParams.get("context")).toBe("pretesting");
      const body = route.request().postDataJSON();
      const number = Number(url.pathname.match(/questions\/(\d+)/)?.[1]);
      const q = pretestingQuestions(questions).find(
        (entry) => entry.number === number,
      );
      if (!q) throw Error("Unknown question");
      expect(body.source).toBe(questionSource(q));
      const verdict = body.reopen
        ? null
        : scoreQuestionVerdict(q, body.verdict).verdict;
      localRecords = [
        ...localRecords.filter((r) => r.question_number !== number),
        {
          question_number: number,
          source_json: questionSource(q),
          revision: body.revision + 1,
          verdict_json: verdict ? JSON.stringify(verdict) : null,
        },
      ];
      await route.fulfill({ json: { ok: true } });
    },
  );
  await page.goto("/#formula-1-2026-questions", {
    waitUntil: "domcontentloaded",
  });
  await expect(page.getByRole("combobox", { name: "Predictions" })).toHaveValue(
    "main",
  );
  await page.getByRole("combobox", { name: "Question" }).selectOption("");
  await expect(
    page
      .locator("#formula-one-2026-question-list")
      .getByText("Jonathan", { exact: true })
      .first(),
  ).toBeVisible();
  await page
    .getByRole("combobox", { name: "Predictions" })
    .selectOption("pretesting");
  await page
    .getByRole("combobox", { name: "Question" })
    .selectOption("question-1");
  await expect(
    page
      .locator("#formula-one-2026-question-list")
      .getByText("Michael", { exact: true }),
  ).toBeVisible();
  await expect(
    page
      .locator("#formula-one-2026-question-list")
      .getByText("Luisa", { exact: true }),
  ).toBeVisible();
  await expect(
    page
      .locator("#formula-one-2026-question-list")
      .getByText("Jonathan", { exact: true }),
  ).toHaveCount(0);
  for (const width of [320, 375, 1280]) {
    await page.setViewportSize({ width, height: 850 });
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    ).toBe(true);
    await page.screenshot({ path: `/tmp/pretesting-questions-${width}.png` });
  }
  await page.getByRole("button", { name: "Edit verdict", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByText(/Scores use only Pretesting predictions/),
  ).toBeVisible();
  await dialog
    .getByRole("button", { name: "Edit answer", exact: true })
    .click();
  await dialog
    .getByRole("combobox", { name: "Final answer / verdict" })
    .selectOption("Oscar Piastri");
  await dialog
    .getByRole("button", { name: "Save verdict", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(mainRecords[0].revision).toBe(1);
  expect(localRecords[0].revision).toBe(1);
  await page.evaluate(() => {
    location.hash = "formula-1-2026-results";
  });
  const table = page.getByRole("table", { name: "Pretesting results" });
  await expect(table.getByRole("row", { name: "1 Luisa 50" })).toBeVisible();
  await expect(table.getByRole("row")).toHaveCount(4);
  for (const width of [320, 375, 1280]) {
    await page.setViewportSize({ width, height: 850 });
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    expect(
      await table
        .getByRole("row", { name: "1 Luisa 50" })
        .evaluate((row) => row.getBoundingClientRect().height),
    ).toBeLessThan(90);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    ).toBe(true);
    await page.screenshot({ path: `/tmp/pretesting-results-${width}.png` });
  }
  await page
    .getByRole("combobox", { name: "Predictions" })
    .selectOption("main");
  await expect(table).toHaveCount(0);
  await expect(page.locator("#formula-one-2026-results-rows")).toContainText(
    "Jonathan",
  );
  await expect(page.locator("#formula-one-2026-results-rows")).toContainText(
    "50",
  );
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.getByRole("combobox", { name: "Predictions" })).toHaveValue(
    "main",
  );
});
