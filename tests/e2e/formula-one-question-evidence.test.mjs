import { expect, test } from "@playwright/test";

test("saved Question 13 exposes race counts publicly in both prediction views", async ({
  page,
}) => {
  const question = {
    id: "question-13",
    number: 13,
    question: "Which three Grand Prix will have the most classified DNFs?",
    answer:
      "Monaco Grand Prix, Barcelona Grand Prix, Dutch Grand Prix, Azerbaijan Grand Prix",
    bets: [
      { manager: "Wyatt", bet: "Australia, Monaco, Azerbaijan", points: 20 },
    ],
  };
  const names = [
    "Monaco Grand Prix",
    "Barcelona Grand Prix",
    "Dutch Grand Prix",
    "Azerbaijan Grand Prix",
    "Italian Grand Prix",
    "Spanish Grand Prix",
  ];
  const progress = {
    ok: true,
    counts: {},
    drivers: [],
    constructors: [],
    teammatePairs: [],
    completedRounds: 6,
    rounds: names.map((name, index) => ({
      id: index + 1,
      name,
      complete: true,
      dnfCount: [6, 5, 4, 4, 0, null][index],
      race: [],
      sprint: [],
    })),
  };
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
    return route.fulfill({
      json: url.pathname.endsWith("/progress")
        ? progress
        : {
            ok: true,
            context: url.searchParams.get("context") || "main",
            questions: [question],
          },
    });
  });
  await page.goto("/#formula-1-2026-questions", {
    waitUntil: "domcontentloaded",
  });
  const selector = page.getByRole("combobox", {
    name: "Question",
    exact: true,
  });
  await expect(selector.locator('option[value="question-13"]')).toHaveCount(1);
  await selector.selectOption("question-13");
  const table = page.getByRole("table", {
    name: "Classified DNFs by Grand Prix",
  });
  await expect(table).toHaveCount(0);
  await page.locator("#formula-one-2026-question-list summary").click();
  await expect(
    table.getByRole("row", { name: "Monaco Grand Prix 6" }),
  ).toBeVisible();
  await expect(
    table.getByRole("row", { name: "Italian Grand Prix 0" }),
  ).toBeVisible();
  await expect(
    page.getByText("Missing DNF counts: Spanish Grand Prix."),
  ).toBeVisible();
  await expect(
    page.getByText(
      "Top-three cutoff: 4 DNFs. All races tied at the cutoff are included.",
    ),
  ).toBeVisible();
  for (const width of [320, 375, 1280]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await page.screenshot({
      path: `/tmp/question-data-${width}.png`,
      scale: "css",
      fullPage: true,
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    ).toBe(true);
    expect(
      await table.evaluate(
        (el) => el.getBoundingClientRect().right <= innerWidth,
      ),
    ).toBe(true);
  }
  await page
    .getByRole("combobox", { name: "Predictions" })
    .selectOption("pretesting");
  await page.locator("#formula-one-2026-question-list summary").click();
  await expect(
    table.getByRole("row", { name: "Monaco Grand Prix 6" }),
  ).toBeVisible();
});
