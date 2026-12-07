import { expect, test } from "@playwright/test";
import {
  parseFormulaOneQuestions,
  questionSource,
  scoreQuestionVerdict,
  buildQuestionResults,
} from "../../modules/formulaOneQuestions.js";

test("Formula 1 final verdicts preview, publish yearly standings, and reopen on mobile", async ({
  page,
}) => {
  const questions = parseFormulaOneQuestions(
    [
      ",,Alex Tester,,Blake Tester,",
      "Question,Answer,Bet,Points,Bet,Points",
      "Who will be World Drivers Champion?,,Max Verstappen,0,Lando Norris,0",
      "Which drivers will finish on the podium this season?,,Max Verstappen,0,Lando Norris,0",
    ].join("\n"),
  );
  /** @type {Array<{ question_number: number, revision: number, source_json: string, verdict_json: string | null }>} */
  let records = [];
  await page.addInitScript(() => {
    localStorage.setItem(
      "boxThisLapManagerSession",
      JSON.stringify({
        managerId: "6",
        isAdmin: true,
        manager: { id: "6", displayName: "Wyatt", isAdmin: true },
        rankingAuth: {
          accessToken: "test-access-token",
          accessExpiresAt: "2099-01-01T00:00:00Z",
        },
      }),
    );
  });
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
  await page.route("**/api/seasons/2026/questions/progress", (route) =>
    route.fulfill({
      json: {
        ok: true,
        drivers: [
          {
            id: "max",
            name: "Max Verstappen",
            rank: 1,
            points: 100,
            starting: true,
          },
          {
            id: "lando",
            name: "Lando Norris",
            rank: 2,
            points: 80,
            starting: true,
          },
        ],
        constructors: [],
        rounds: [],
        counts: {},
        teammatePairs: [],
        completedRounds: 1,
      },
    }),
  );
  await page.route("**/api/seasons/2026/questions", (route) =>
    route.fulfill({
      json: { ok: true, ...buildQuestionResults(questions, records) },
    }),
  );
  await page.route(
    "**/api/admin/seasons/2026/questions/*/verdict",
    async (route) => {
      expect(route.request().headers().authorization).toBe(
        "Bearer test-access-token",
      );
      const body = route.request().postDataJSON();
      const number = Number(
        route
          .request()
          .url()
          .match(/questions\/(\d+)/)?.[1],
      );
      const question = questions.find((entry) => entry.number === number);
      if (!question) throw new Error("Question not found");
      expect(body.source).toBe(questionSource(question));
      const record = {
        question_number: number,
        revision: body.revision + 1,
        source_json: body.source,
        verdict_json: body.reopen
          ? null
          : JSON.stringify(
              scoreQuestionVerdict(question, body.verdict).verdict,
            ),
      };
      records = [
        ...records.filter((entry) => entry.question_number !== number),
        record,
      ];
      await route.fulfill({ json: { ok: true, revision: record.revision } });
    },
  );
  await page.goto("/#formula-1-2026-questions", {
    waitUntil: "domcontentloaded",
  });
  await page.getByRole("button", { name: "Review answers" }).click();
  let dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("textbox")).toHaveCount(0);
  await expect(dialog.getByText("From approved results")).toBeVisible();
  await dialog
    .getByRole("button", { name: "Edit bet for Alex Tester" })
    .click();
  const managerBet = dialog.getByRole("combobox", {
    name: "Bet for Alex Tester",
  });
  await expect(managerBet).toHaveValue("Max Verstappen");
  await managerBet.selectOption("Lando Norris");
  await dialog.getByRole("button", { name: "Edit answer" }).click();
  await dialog
    .getByRole("combobox", { name: "Final answer / verdict" })
    .selectOption("Lando Norris");
  await expect(dialog.getByText("50 pts", { exact: true })).toHaveCount(2);
  await expect(dialog.getByRole("textbox")).toHaveCount(0);
  await expect(page.locator("html")).toHaveClass(/has-contained-dialog/);
  await dialog.getByRole("button", { name: "Save and next" }).click();
  dialog = page.getByRole("dialog", { name: "Question 2: Final verdict" });
  await expect(dialog).toBeVisible();
  await dialog
    .getByRole("button", { name: "Close Question 2: Final verdict" })
    .click();
  await page.goto("/#formula-1-2026-results");
  const standings = page.locator("#formula-one-2026-results-rows");
  await expect(standings).toContainText("Alex");
  await expect(standings.locator("tr").first()).toContainText("50");
  await page.goto("/#formula-1-2026-questions");
  await page
    .getByRole("combobox", { name: "Question" })
    .selectOption("question-1");
  await page.getByRole("button", { name: "Edit verdict" }).click();
  await page.getByRole("button", { name: "Reopen question" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Final verdict", exact: true }),
  ).toBeVisible();
  await expect(page.locator("html")).not.toHaveClass(/has-contained-dialog/);
  const viewport = await page.evaluate(() => ({
    width: document.documentElement.clientWidth,
    scroll: document.documentElement.scrollWidth,
  }));
  expect(viewport.scroll).toBeLessThanOrEqual(viewport.width + 1);
});
