import { expect, test } from "@playwright/test";

test("admin sees cumulative totals through a filtered question in each dataset", async ({
  page,
}) => {
  const managers = ["Jonathan", "Jordan", "Luisa", "Michael", "Sean", "Wyatt"];
  /** @param {number} number @param {number[]} points */
  const makeQuestion = (number, points) => ({
    id: `question-${number}`,
    number,
    question:
      number === 1
        ? "Who will be World Drivers Champion?"
        : "What will the final championship order be?",
    answer: "Final answer",
    revision: 0,
    bets: managers.map((manager, index) => ({
      manager,
      bet: "George Russell, Max Verstappen, Lando Norris",
      points: points[index],
    })),
  });
  const current = [
    makeQuestion(1, [0, 0, 0, 0, 0, 50]),
    makeQuestion(10, [143.75, 104.166667, 75, 100, 39.583333, 87.5]),
  ];
  const pretesting = [
    makeQuestion(1, [0, 0, 0, 0, 0, 25]),
    makeQuestion(10, [0, 0, 0, 0, 0, 25]),
  ];
  await page.addInitScript(() =>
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
    const pre = url.searchParams.get("context") === "pretesting";
    return route.fulfill({
      json: url.pathname.endsWith("/progress")
        ? {
            ok: true,
            drivers: [],
            constructors: [],
            rounds: [],
            counts: {},
            teammatePairs: [],
            completedRounds: 0,
          }
        : {
            ok: true,
            context: pre ? "pretesting" : "main",
            questions: pre ? pretesting : current,
          },
    });
  });
  await page.goto("/#formula-1-2026-questions", {
    waitUntil: "domcontentloaded",
  });
  const select = page.getByRole("combobox", { name: "Question", exact: true });
  await expect(select.locator('option[value="question-10"]')).toHaveCount(1);
  await select.selectOption("question-10");
  const card = page.locator("#formula-one-2026-question-list article");
  await expect(card.getByText("Running total", { exact: true })).toHaveCount(6);
  await expect(
    card
      .getByTitle("Through Question 10", { exact: true })
      .filter({ hasText: "137.50" }),
  ).toBeVisible();
  await expect(card.getByText("104.17", { exact: true })).toHaveCount(2);
  for (const width of [320, 375, 1280]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await page.screenshot({
      path: `/tmp/admin-running-totals-${width}.png`,
      scale: "css",
      fullPage: true,
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    ).toBe(true);
    const layout = await card
      .getByText("Running total", { exact: true })
      .evaluateAll((labels) =>
        labels.map((label) => ({
          width: label.getBoundingClientRect().width,
          right: label.getBoundingClientRect().right,
        })),
      );
    expect(
      layout.every((label) => label.width > 0 && label.right <= width),
    ).toBe(true);
  }
  await page
    .getByRole("combobox", { name: "Predictions" })
    .selectOption("pretesting");
  await select.selectOption("question-10");
  await expect(
    card
      .getByTitle("Through Question 10", { exact: true })
      .filter({ hasText: "50" }),
  ).toBeVisible();
  await expect(card.getByText("137.50", { exact: true })).toHaveCount(0);
});
