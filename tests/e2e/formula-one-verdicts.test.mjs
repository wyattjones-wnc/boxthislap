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
  questions.push({
    id: "question-68",
    number: 68,
    question: "A bold prediction for Formula 1",
    answer: "",
    bets: [
      {
        manager: "Alex Tester",
        bet: "Every team will have an engine-related retirement during a competitive session.",
        points: 0,
      },
      {
        manager: "Blake Tester",
        bet: "A driver will retire at the end of the season.",
        points: 0,
      },
    ],
  });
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
        verdict_json: body.skip
          ? JSON.stringify({ skipped: true })
          : body.reopen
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
  const initialViewport = page.viewportSize() || { width: 375, height: 850 };
  for (const width of [320, 375, 1280]) {
    await page.setViewportSize({ width, height: 850 });
    const header = page.locator(".league-detail-heading").filter({
      has: page.getByRole("heading", { name: "Formula 1", exact: true }),
    });
    await expect(
      header.getByRole("button", { name: "Review Skipped" }),
    ).toBeVisible();
    const layout = await header.evaluate((element) => {
      const titleNode = element.querySelector("h2");
      if (!titleNode) throw new Error("Missing heading");
      const title = titleNode.getBoundingClientRect();
      const controls = [...element.querySelectorAll("button, a")].map((node) =>
        node.getBoundingClientRect(),
      );
      return {
        title: { width: title.width, bottom: title.bottom },
        controls: controls.map((box) => ({
          left: box.left,
          right: box.right,
          top: box.top,
          height: box.height,
        })),
        overflow: document.documentElement.scrollWidth > innerWidth,
      };
    });
    expect(layout.overflow).toBe(false);
    expect(layout.title.width).toBeGreaterThan(150);
    for (const control of layout.controls) {
      expect(control.left).toBeGreaterThanOrEqual(0);
      expect(control.right).toBeLessThanOrEqual(width);
      expect(control.height).toBeGreaterThanOrEqual(44);
      if (width < 600) expect(control.top).toBeGreaterThan(layout.title.bottom);
    }
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await page.screenshot({ path: `/tmp/formula-one-header-${width}.png` });
  }
  await page.setViewportSize(initialViewport);
  await page.getByRole("button", { name: "Review answers" }).click();
  let dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("textbox")).toHaveCount(0);
  await expect(dialog.getByText("From approved results")).toBeVisible();
  await dialog
    .getByRole("button", { name: "Edit prediction for Alex Tester" })
    .click();
  const managerBet = dialog.getByRole("combobox", {
    name: "Prediction for Alex Tester",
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
  await page
    .getByRole("combobox", { name: "Question" })
    .selectOption("question-68");
  await page
    .getByRole("button", { name: "Final verdict", exact: true })
    .click();
  const bold = page.getByRole("dialog", { name: "Question 68: Final verdict" });
  await expect(
    bold.getByRole("textbox", { name: "Verdict notes (optional)" }),
  ).toHaveValue("");
  await expect(
    bold.getByRole("button", { name: "Save verdict", exact: true }),
  ).toBeDisabled();
  await bold
    .getByRole("spinbutton", { name: "Manager score for Alex Tester" })
    .fill("0");
  await expect(
    bold.getByRole("button", { name: "Save verdict", exact: true }),
  ).toBeDisabled();
  await bold
    .getByRole("spinbutton", { name: "Manager score for Blake Tester" })
    .fill("50");
  await expect(
    bold.getByRole("button", { name: "Save verdict", exact: true }),
  ).toBeEnabled();
  for (const width of [320, 375, 1280]) {
    await page.setViewportSize({ width, height: 850 });
    await bold
      .getByRole("spinbutton", { name: "Manager score for Alex Tester" })
      .scrollIntoViewIfNeeded();
    expect(
      await bold.evaluate(
        (element) => element.scrollWidth <= element.clientWidth + 1,
      ),
    ).toBe(true);
    await page.screenshot({ path: `/tmp/formula-one-bold-${width}.png` });
  }
  await bold.getByRole("button", { name: "Save verdict", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.reload();
  await page
    .getByRole("combobox", { name: "Question" })
    .selectOption("question-68");
  await page.getByRole("button", { name: "Edit verdict", exact: true }).click();
  await expect(
    page.getByRole("spinbutton", { name: "Manager score for Alex Tester" }),
  ).toHaveValue("0");
  await expect(
    page.getByRole("spinbutton", { name: "Manager score for Blake Tester" }),
  ).toHaveValue("50");
});

test("skips persist and bypass saved answers while Question 9 stays inside the mobile viewport", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 700 });
  const managers = ["Jonathan", "Jordan", "Luisa", "Michael", "Sean", "Wyatt"];
  const questions = Array.from({ length: 19 }, (_, index) => ({
    id: `question-${index + 1}`,
    number: index + 1,
    question:
      index === 7
        ? "Who will win the F1 Overtake Award at the end of the season?"
        : index === 8
          ? "Which driver will complete the fewest racing laps in 2026, of those starting the season?"
          : `Question ${index + 1}`,
    answer: "",
    bets: managers.map((manager) => ({
      manager,
      bet: index === 13 ? "7" : "Liam Lawson",
      points: 0,
    })),
  }));
  const records = [
    {
      question_number: 9,
      revision: 1,
      source_json: questionSource(questions[8]),
      verdict_json: JSON.stringify({
        mode: "exact",
        answer: "Lance Stroll",
        correct: 25,
        incorrect: 0,
        overrides: {},
      }),
    },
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
  await page.route("**/api/seasons/2026/questions", (route) =>
    route.fulfill({
      json: { ok: true, ...buildQuestionResults(questions, records) },
    }),
  );
  await page.route("**/api/seasons/2026/questions/progress", (route) =>
    route.fulfill({
      json: {
        ok: true,
        drivers: [
          { id: "leclerc", name: "Charles Leclerc", points: 40 },
          { id: "hamilton", name: "Lewis Hamilton", points: 30 },
          { id: "hulkenberg", name: "Nico Hulkenberg", q3: 3 },
          { id: "bortoleto", name: "Gabriel Bortoleto", q3: 5 },
        ],
        constructors: [],
        rounds: [6, 5, 4, 4, 0, null].map((dnfCount, index) => ({
          id: index + 1,
          name: `Race ${index + 1}`,
          complete: true,
          dnfCount,
          race: [],
          sprint: [],
          qualifying: [
            ...(index < 3
              ? [
                  {
                    driverId: "hulkenberg",
                    position: 9,
                    reachedQ3: true,
                    q3Basis: "Q3 session recorded",
                  },
                ]
              : []),
            ...(index < 5
              ? [
                  {
                    driverId: "bortoleto",
                    position: 10,
                    reachedQ3: true,
                    q3Basis: "Q2 progression",
                  },
                ]
              : []),
          ],
        })),
        counts: {},
        teammatePairs: [],
        completedRounds: 6,
      },
    }),
  );
  await page.goto("/#formula-1-2026-questions", {
    waitUntil: "domcontentloaded",
  });
  await page
    .getByRole("combobox", { name: "Question" })
    .selectOption("question-8");
  await page
    .getByRole("button", { name: "Final verdict", exact: true })
    .click();
  const first = page.getByRole("dialog", { name: "Question 8: Final verdict" });
  await first.locator(":scope > section > div").evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  await page.route(
    "**/api/admin/seasons/2026/questions/*/verdict",
    async (route) => {
      const body = route.request().postDataJSON();
      expect(body.skip).toBe(true);
      records.push({
        question_number: 8,
        revision: 1,
        source_json: questionSource(questions[7]),
        verdict_json: JSON.stringify({ skipped: true }),
      });
      await route.fulfill({ json: { ok: true } });
    },
  );
  await first.getByRole("button", { name: "Skip for now" }).click();
  const pending = page.getByRole("dialog", {
    name: "Question 10: Final verdict",
  });
  await expect(pending).toBeVisible();
  await pending
    .getByRole("button", { name: "Close Question 10: Final verdict" })
    .click();
  await page
    .getByRole("combobox", { name: "Question" })
    .selectOption("question-9");
  await page.getByRole("button", { name: "Edit verdict", exact: true }).click();
  const dialog = page.getByRole("dialog", {
    name: "Question 9: Final verdict",
  });
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: "Reopen question" }),
  ).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: "Close Question 9: Final verdict" }),
  ).toBeFocused();
  for (const width of [375, 320]) {
    await page.setViewportSize({ width, height: 700 });
    const layout = await dialog.evaluate((element) => {
      const bounds = element.getBoundingClientRect();
      const clipped = [
        ...element.querySelectorAll(
          "header, header h2, header button, footer, footer button, section, section > div",
        ),
      ]
        .filter((child) => {
          const box = child.getBoundingClientRect();
          return (
            box.left < bounds.left - 1 ||
            box.right > bounds.right + 1 ||
            box.top < bounds.top - 1 ||
            box.bottom > bounds.bottom + 1
          );
        })
        .map((child) => child.textContent?.trim().slice(0, 60));
      return {
        left: bounds.left,
        right: bounds.right,
        bottom: bounds.bottom,
        viewport: window.innerWidth,
        height: window.innerHeight,
        scrollWidth: element.scrollWidth,
        clientWidth: element.clientWidth,
        clipped,
      };
    });
    expect(layout.left).toBeGreaterThanOrEqual(0);
    expect(layout.right).toBeLessThanOrEqual(layout.viewport);
    expect(layout.bottom).toBeLessThanOrEqual(layout.height);
    expect(layout.scrollWidth).toBeLessThanOrEqual(layout.clientWidth + 1);
    expect(layout.clipped).toEqual([]);
  }
  await dialog
    .getByRole("button", { name: "Close Question 9: Final verdict" })
    .click();
  await expect(page.locator("html")).not.toHaveClass(/has-contained-dialog/);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Review Skipped" }).click();
  const skipped = page.getByRole("dialog", {
    name: "Question 8: Final verdict",
  });
  await expect(skipped).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Question" })).toHaveValue(
    "skipped",
  );
  await expect(
    skipped.getByRole("button", { name: "Save and next" }),
  ).toHaveCount(0);
  await skipped.getByRole("button", { name: "Skip for now" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page
    .getByRole("combobox", { name: "Question" })
    .selectOption("question-13");
  await page
    .getByRole("button", { name: "Final verdict", exact: true })
    .click();
  const evidenceDialog = page.getByRole("dialog", {
    name: "Question 13: Final verdict",
  });
  const evidence = evidenceDialog.getByRole("region", {
    name: "Supporting data",
  });
  await expect(
    evidence.getByRole("table", { name: "Classified DNFs by Grand Prix" }),
  ).toBeVisible();
  await expect(
    evidence.getByText(
      "Top-three cutoff: 4 DNFs. All races tied at the cutoff are included.",
    ),
  ).toBeVisible();
  await expect(evidence.getByText("Missing DNF counts: Race 6.")).toBeVisible();
  for (const width of [320, 375, 1280]) {
    await page.setViewportSize({ width, height: 850 });
    await evidenceDialog
      .locator(":scope > section > div")
      .evaluate((element) => {
        element.scrollTop = 0;
      });
    expect(
      await evidenceDialog.evaluate(
        (element) => element.scrollWidth <= element.clientWidth + 1,
      ),
    ).toBe(true);
    expect(
      await evidence.evaluate((element) => {
        const bounds = element.getBoundingClientRect();
        return [...element.querySelectorAll("th, td")].every(
          (cell) => cell.getBoundingClientRect().right <= bounds.right + 1,
        );
      }),
    ).toBe(true);
    await page.screenshot({ path: `/tmp/formula-one-evidence-${width}.png` });
  }
  await evidenceDialog
    .getByRole("button", { name: "Close Question 13: Final verdict" })
    .click();
  await page
    .getByRole("combobox", { name: "Question" })
    .selectOption("question-14");
  await page
    .getByRole("button", { name: "Final verdict", exact: true })
    .click();
  const pointsDialog = page.getByRole("dialog", {
    name: "Question 14: Final verdict",
  });
  await expect(
    pointsDialog.getByText("Actual points difference", { exact: true }),
  ).toBeVisible();
  const manager = pointsDialog.getByRole("group", {
    name: "Jonathan prediction and score",
  });
  await expect(
    manager.getByText("Predicted points difference", { exact: true }),
  ).toBeVisible();
  await expect(manager.getByText("7", { exact: true })).toBeVisible();
  await expect(
    manager.getByText("Manager score", { exact: true }),
  ).toBeVisible();
  await expect(manager.getByText("57 pts", { exact: true })).toBeVisible();
  for (const width of [320, 375, 1280]) {
    await page.setViewportSize({ width, height: 850 });
    await manager.scrollIntoViewIfNeeded();
    expect(
      await pointsDialog.evaluate(
        (element) => element.scrollWidth <= element.clientWidth + 1,
      ),
    ).toBe(true);
    await page.screenshot({ path: `/tmp/formula-one-points-${width}.png` });
  }
  await pointsDialog
    .getByRole("button", { name: "Close Question 14: Final verdict" })
    .click();
  await page
    .getByRole("combobox", { name: "Question" })
    .selectOption("question-19");
  await page
    .getByRole("button", { name: "Final verdict", exact: true })
    .click();
  const q3Dialog = page.getByRole("dialog", {
    name: "Question 19: Final verdict",
  });
  const summary = q3Dialog.getByRole("table", {
    name: "Q3 appearances",
    exact: true,
  });
  await expect(
    summary.getByRole("row", { name: "Nico Hulkenberg 3" }),
  ).toBeVisible();
  await expect(
    summary.getByRole("row", { name: "Gabriel Bortoleto 5" }),
  ).toBeVisible();
  await expect(
    q3Dialog
      .getByRole("table", { name: "Nico Hulkenberg: counted Q3 appearances" })
      .getByRole("row"),
  ).toHaveCount(4);
  for (const width of [320, 375, 1280]) {
    await page.setViewportSize({ width, height: 850 });
    await summary.scrollIntoViewIfNeeded();
    expect(
      await q3Dialog.evaluate(
        (element) => element.scrollWidth <= element.clientWidth + 1,
      ),
    ).toBe(true);
    await page.screenshot({ path: `/tmp/formula-one-q3-${width}.png` });
  }
});
