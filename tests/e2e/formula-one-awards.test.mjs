import { expect, test } from "@playwright/test";

test("2026 year-long and weekly trophies load with their saved winners", async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem(
      "boxThisLapManagerSession",
      JSON.stringify({
        managerId: "6",
        isAdmin: true,
        manager: { id: "6", displayName: "Wyatt", isAdmin: true },
        rankingAuth: {
          accessToken: "test",
          accessExpiresAt: "2099-01-01T00:00:00Z",
        },
      }),
    ),
  );
  const record = {
    ID: "9",
    Name: "2026 Formula 1 Bets",
    League: "Formula 1",
    Year: "2026",
    DraftCompleted: "TRUE",
    IsCompleted: "TRUE",
    "Winner Manager ID": "4",
    "Award Image": "",
  };
  await page.route(
    "https://box-this-lap-rankings.boxthislap.workers.dev/**",
    (route) => {
      const path = new URL(route.request().url()).pathname;
      return route.fulfill({
        json: path.includes("league-records")
          ? {
              ok: true,
              initialized: true,
              records: [
                record,
                { ...record, ID: "10", Name: "2026 Formula 1 Weekly" },
              ],
              revision: 1,
            }
          : path.includes("league-results")
            ? {
                visibility: {
                  "formula-1-2026": "admin",
                  "formula-1-2026-awards": "admin",
                },
                revision: 1,
              }
            : {
                ok: true,
                managers: [
                  { id: "6", name: "Wyatt" },
                  { id: "4", name: "Michael" },
                ],
                items: [],
                sheets: [],
              },
      });
    },
  );
  await page.route("https://docs.google.com/**", (route) => {
    const gid = new URL(route.request().url()).searchParams.get("gid");
    return route.fulfill({
      contentType: "text/csv",
      body:
        gid === "0"
          ? "ID,Manager ID,Name,Display Name,IsActive,Is Admin\n6,6,Wyatt,Wyatt,TRUE,TRUE\n4,4,Michael,Michael,TRUE,FALSE"
          : gid === "1819817720"
            ? "ID,Name,League,Year,DraftCompleted,IsCompleted,Winner Manager ID,Award Image\n9,2026 Formula 1 Bets,Formula 1,2026,TRUE,TRUE,4,\n10,2026 Formula 1 Weekly,Formula 1,2026,TRUE,TRUE,4,"
            : "",
    });
  });
  await page.route("https://script.google.com/**", (route) =>
    route.fulfill({ contentType: "text/javascript", body: "" }),
  );
  await page.route(
    "https://box-this-lap-formula-one.boxthislap.workers.dev/**",
    (route) =>
      route.fulfill({
        json: {
          ok: true,
          context: "main",
          rounds: [],
          standings: [
            { manager: "Michael", name: "Michael", points: 100, rank: 1 },
          ],
          questions: [
            {
              id: "q1",
              number: 1,
              question: "Drivers champion",
              answer: "Final result",
              bets: [{ manager: "Michael", bet: "Driver", points: 100 }],
            },
          ],
        },
      }),
  );
  await page.goto("./#formula-1-2026-results", {
    waitUntil: "domcontentloaded",
  });
  const awards = page.locator("#formula-one-2026-awards");
  await expect(awards).toBeVisible();
  await expect(awards).toContainText("2026 Formula 1 Drivers' Championship");
  await expect(awards).toContainText("Michael");
  const weekly = awards
    .locator(".award-card")
    .filter({ hasText: "2026 Formula 1 Weekly Championship" });
  await expect(weekly).toContainText("Michael");
  const weeklyImage = weekly.locator(
    'img[src="assets/awards/formula-one-2026-weekly-championship.png"]',
  );
  await expect(weeklyImage).toBeVisible();
  await expect
    .poll(() =>
      weeklyImage.evaluate(
        (element) =>
          element instanceof HTMLImageElement &&
          element.complete &&
          element.naturalWidth > 0,
      ),
    )
    .toBe(true);

  const image = awards.locator(
    'img[src="assets/awards/formula-one-2026-bets.png"]',
  );
  await expect(image).toBeVisible();
  await expect
    .poll(() =>
      image.evaluate(
        (element) =>
          element instanceof HTMLImageElement &&
          element.complete &&
          element.naturalWidth > 0,
      ),
    )
    .toBe(true);
});
