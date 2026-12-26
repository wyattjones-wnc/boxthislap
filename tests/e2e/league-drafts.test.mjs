import { expect, test } from "@playwright/test";

/** @param {import("@playwright/test").Locator} locator */
async function heightOf(locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error("Expected a visible drafting card.");
  return box.height;
}

const participants = ["1", "2", "3", "6"].map((id) => ({
  id,
  name: `Manager ${id}`,
}));
function fixture() {
  return {
    id: "dev-test",
    league: "fantasy-office",
    year: 2027,
    name: "Mobile test draft",
    resourceLabel: "Movies",
    movieResource: {
      source: "tmdb",
      policy: "unreleased-na-2027",
      updatedAt: "2026-10-21T09:00:00.000Z",
      count: 10,
    },
    revision: 3,
    status: "active",
    reason: "",
    participants,
    rounds: 2,
    options: Array.from(
      { length: 10 },
      (_, index) =>
        /** @type {{ id: string, name: string, popularity?: number, releaseDate?: string, worldwideReleaseDate?: string, tmdbId?: number, previousNames?: string[] }} */ ({
          id: `movie-${index}`,
          name: `Test Movie ${index}`,
          tmdbId: index + 1,
          popularity:
            index === 8
              ? undefined
              : index === 9
                ? 0
                : index === 4
                  ? 200
                  : 10 - index,
          worldwideReleaseDate: "2027-01-01",
          ...(index === 0
            ? { releaseDate: "2027-06-01" }
            : index === 1
              ? { releaseDate: "2027-01-15" }
              : {}),
        }),
    ),
    schedule: [participants, [...participants].reverse()].flatMap(
      (order, round) =>
        order.map((manager, position) => ({
          managerId: manager.id,
          number: round * 4 + position + 1,
          round: round + 1,
        })),
    ),
    /** @type {Array<{number: number, round: number, managerId: string, optionId: string, optionName: string, at: string, requestId: string, needsReview?: boolean, reviewedAt?: string, sourceLinks?: Record<string, string>}>} */
    picks: [],
    preference: { enabled: false, push: false },
    notifications: [],
  };
}

test("2027 navigation preserves the current-year default and a signed-out draft shows login", async ({
  page,
}) => {
  const state = fixture();
  await page.route(
    "https://box-this-lap-league-drafts-dev.boxthislap.workers.dev/**",
    (route) => route.fulfill({ json: { ok: true, drafts: [state] } }),
  );
  await page.goto("/#leagues", { waitUntil: "domcontentloaded" });
  await expect(page.locator("#league-year-select")).toHaveValue(
    String(Math.min(new Date().getUTCFullYear(), 2027)),
  );
  await page.locator("#league-year-select").selectOption("2027");
  await page.getByRole("link", { name: "Open 2027 Fantasy Office" }).click();
  const draft = page.locator('[data-page="fantasy-office-2027-draft"]');
  await expect(draft).toHaveClass(/is-active/);
  await expect(draft.locator(".manager-chip")).toHaveCount(4);
  await expect(
    draft.getByRole("link", { name: "Log in", exact: true }),
  ).toBeVisible();
  await expect(
    page
      .locator('[data-nav-scope="fantasy-office-2027"]')
      .getByRole("tab", { name: "Manage" }),
  ).toBeHidden();
  const viewport = await page.evaluate(() => ({
    width: document.documentElement.clientWidth,
    scroll: document.documentElement.scrollWidth,
  }));
  expect(viewport.scroll).toBeLessThanOrEqual(viewport.width + 1);
});

test("manager confirms a pick and resources show ownership on the next turn", async ({
  page,
}) => {
  const state = fixture();
  await page.addInitScript(() => {
    localStorage.setItem(
      "boxThisLapManagerSession",
      JSON.stringify({
        managerId: "1",
        manager: { id: "1", displayName: "Manager 1" },
        rankingAuth: {
          accessExpiresAt: "2099-01-01T00:00:00Z",
          accessToken: "test-token",
        },
      }),
    );
  });
  await page.route(
    "https://box-this-lap-rankings.boxthislap.workers.dev/**",
    (route) =>
      route.fulfill({
        json: {
          ok: true,
          managers: participants.map((manager) => ({
            ...manager,
            active: true,
          })),
          sheets: [],
          teams: [],
          matchIds: [],
        },
      }),
  );
  await page.route(
    "https://box-this-lap-league-drafts-dev.boxthislap.workers.dev/**",
    async (route) => {
      if (route.request().url().endsWith("/picks")) {
        const body = route.request().postDataJSON();
        const option = state.options.find(
          (entry) => entry.id === body.optionId,
        );
        if (!option)
          return route.fulfill({
            status: 400,
            json: { error: "Unknown option" },
          });
        state.picks.push({
          ...state.schedule[state.picks.length],
          optionId: option.id,
          optionName: option.name,
          at: new Date().toISOString(),
          requestId: body.requestId,
        });
        state.revision += 1;
        return route.fulfill({ json: { ok: true, draft: state } });
      }
      return route.fulfill({ json: { ok: true, drafts: [state] } });
    },
  );
  await page.goto("/#fantasy-office-2027-draft?draft=dev-test", {
    waitUntil: "domcontentloaded",
  });
  const draft = page.locator('[data-page="fantasy-office-2027-draft"]');
  await expect(draft).toHaveClass(/is-active/);
  await expect(draft.locator(".manager-chip")).toHaveCount(4);
  await expect(draft.getByRole("status")).toContainText("Your turn");
  await expect(
    draft.getByRole("region", { name: "Draft choices" }),
  ).toBeVisible();
  await draft.getByRole("link", { name: "Go to drafting" }).click();
  const active = page.locator('[data-page="fantasy-office-2027-active"]');
  await expect(active).toHaveClass(/is-active/);
  const pickCard = active.locator("#draft-options");
  const pickHeight = await heightOf(pickCard);
  const heading = active.getByRole("heading", {
    name: "Fantasy Office",
    exact: true,
  });
  expect(
    await heading.evaluate(
      (element) =>
        element.parentElement?.offsetHeight ?? Number.POSITIVE_INFINITY,
    ),
  ).toBeLessThan(50);
  await active
    .getByRole("searchbox", { name: "Movie or pick name" })
    .fill("Movie");
  await expect(active.getByRole("caption")).toHaveCount(0);
  await expect(
    active.getByRole("columnheader", { name: /Rank/ }),
  ).toHaveAttribute("aria-sort", "ascending");
  await expect(active.getByRole("rowheader").first()).toHaveText(
    "Test Movie 4",
  );
  await expect(
    active.locator("tbody tr").first().getByRole("cell").nth(1),
  ).toHaveText("#1");
  await active.getByRole("button", { name: "Rank", exact: true }).click();
  await expect(active.getByRole("rowheader").first()).toHaveText(
    "Test Movie 9",
  );
  await expect(active.getByRole("rowheader").last()).toHaveText("Test Movie 8");
  await active.getByRole("button", { name: "Rank", exact: true }).click();
  await expect(active.getByRole("rowheader").first()).toHaveText(
    "Test Movie 4",
  );
  await active.getByRole("button", { name: "Name", exact: true }).click();
  await active.getByRole("button", { name: "Name", exact: true }).click();
  await expect(active.getByRole("rowheader").first()).toHaveText(
    "Test Movie 9",
  );
  await active.getByRole("button", { name: "Release", exact: true }).click();
  await expect(active.getByRole("rowheader").first()).toHaveText(
    "Test Movie 1",
  );
  await active.getByRole("button", { name: "Release", exact: true }).click();
  await expect(active.getByRole("rowheader").first()).toHaveText(
    "Test Movie 0",
  );
  expect(await heightOf(pickCard)).toBe(pickHeight);
  const suggestions = active.getByRole("region", { name: "Pick suggestions" });
  expect(
    await suggestions.evaluate(
      (element) => element.scrollHeight > element.clientHeight,
    ),
  ).toBe(true);
  // Return to the default sort before checking the Resource view.
  await active.getByRole("button", { name: "Name", exact: true }).click();
  await active
    .getByRole("searchbox", { name: "Movie or pick name" })
    .fill("Movie 0");
  await expect(
    active.locator("tbody tr").first().getByRole("cell").nth(1),
  ).toHaveText("#2");
  expect(await heightOf(pickCard)).toBe(pickHeight);
  const option = active.getByRole("row").filter({
    has: page.getByText("Test Movie 0", { exact: true }),
  });
  await option.getByRole("button", { name: "Draft", exact: true }).click();
  await page.getByRole("button", { name: "Confirm pick", exact: true }).click();
  await expect(active.getByRole("status")).toContainText(
    "Manager 2 is picking",
  );
  await active.getByRole("tab", { name: "Resource", exact: true }).click();
  const resourceCard = active.locator("#draft-options");
  const initialHeight = await heightOf(resourceCard);
  expect(initialHeight).toBe(pickHeight);
  await expect(active.getByRole("caption")).toHaveCount(0);
  await active.getByRole("button", { name: "Name", exact: true }).click();
  await expect(active.getByRole("rowheader").first()).toHaveText(
    "Test Movie 9",
  );
  await active.getByRole("button", { name: "Release", exact: true }).click();
  await expect(active.getByRole("rowheader").first()).toHaveText(
    "Test Movie 1",
  );
  await expect(
    active.getByRole("columnheader", { name: /Release/ }),
  ).toHaveAttribute("aria-sort", "ascending");
  await active.getByRole("button", { name: "Release", exact: true }).click();
  await expect(active.getByRole("rowheader").first()).toContainText(
    "Test Movie 0",
  );
  await active.getByRole("button", { name: "Rank", exact: true }).click();
  await expect(active.getByRole("rowheader").first()).toHaveText(
    "Test Movie 4",
  );
  await expect(
    active.getByRole("columnheader", { name: /Rank/ }),
  ).toHaveAttribute("aria-sort", "ascending");
  expect(await heightOf(resourceCard)).toBe(initialHeight);
  const list = active.getByRole("region", { name: "Resource list" });
  expect(
    await list.evaluate(
      (element) => element.scrollHeight > element.clientHeight,
    ),
  ).toBe(true);

  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(await page.evaluate(() => window.innerWidth));
  await active
    .getByRole("searchbox", { name: "Search resource" })
    .fill("Test Movie 0");
  await expect(active.getByRole("row")).toHaveCount(2);
  expect(await heightOf(resourceCard)).toBe(initialHeight);
  await expect(active.getByText("Test Movie 1", { exact: true })).toHaveCount(
    0,
  );
  await expect(
    active.getByRole("button", { name: "Taken", exact: true }),
  ).toBeDisabled();
  await expect(active.getByText("Taken by Manager 1")).toBeVisible();
  await active.getByText(/Movie data and credits/).click();
  await expect(
    active.getByRole("img", { name: "TMDB", exact: true }),
  ).toBeVisible();
  await expect(
    active.getByText(
      "This product uses the TMDB API but is not endorsed or certified by TMDB.",
    ),
  ).toBeVisible();
  expect(await heightOf(resourceCard)).toBe(initialHeight);
  await page
    .locator('[data-nav-scope="fantasy-office-2027"]')
    .getByRole("tab", { name: "Draft", exact: true })
    .click();
  await expect(
    draft.getByRole("region", { name: "Draft choices" }),
  ).toBeVisible();
  await expect(
    draft
      .getByRole("region", { name: "Draft choices" })
      .getByText("Test Movie 0", { exact: true }),
  ).toBeVisible();
  expect(state.picks).toHaveLength(1);
  state.status = "completed";
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(draft.getByRole("status")).toContainText("Draft completed");
  await expect(
    page
      .locator('[data-nav-scope="fantasy-office-2027"]')
      .getByRole("tab", { name: "Active", exact: true, includeHidden: true }),
  ).toBeHidden();
});

test("World Cup has an independent 2027 Draft page", async ({ page }) => {
  await page.route(
    "https://box-this-lap-league-drafts-dev.boxthislap.workers.dev/**",
    (route) => route.fulfill({ json: { ok: true, drafts: [] } }),
  );
  await page.goto("/#world-cup-2027-draft", { waitUntil: "domcontentloaded" });
  const draft = page.locator('[data-page="world-cup-2027-draft"]');
  await expect(draft).toHaveClass(/is-active/);
  await expect(
    draft.getByRole("heading", { name: "World Cup", exact: true }),
  ).toBeVisible();
  await expect(
    draft.getByText("A draft has not been scheduled."),
  ).toBeVisible();
});

test("admin reviews an unlisted movie and the associated resource becomes taken", async ({
  page,
}) => {
  const state = fixture();
  state.options[0].tmdbId = 42;
  state.picks.push({
    number: 1,
    round: 1,
    managerId: "1",
    optionId: "custom-unlisted",
    optionName: "Unlisted movie name",
    requestId: "original",
    at: new Date().toISOString(),
    needsReview: true,
  });
  await page.addInitScript(() => {
    localStorage.setItem(
      "boxThisLapManagerSession",
      JSON.stringify({
        managerId: "6",
        isAdmin: true,
        manager: { id: "6", displayName: "Wyatt", isAdmin: true },
        rankingAuth: {
          accessExpiresAt: "2099-01-01T00:00:00Z",
          accessToken: "admin-token",
        },
      }),
    );
  });
  await page.route(
    "https://box-this-lap-rankings.boxthislap.workers.dev/**",
    (route) =>
      route.fulfill({
        json: {
          ok: true,
          managers: participants.map((manager) => ({
            ...manager,
            active: true,
            name: manager.id === "6" ? "Wyatt" : manager.name,
            isAdmin: manager.id === "6",
          })),
          sheets: [],
          teams: [],
          matchIds: [],
        },
      }),
  );
  await page.route(
    "https://box-this-lap-league-drafts-dev.boxthislap.workers.dev/**",
    async (route) => {
      if (route.request().url().endsWith("/api/managers"))
        return route.fulfill({ json: { ok: true, managers: participants } });
      if (route.request().url().endsWith("/associate-pick")) {
        const body = route.request().postDataJSON();
        expect(body.pickNumber).toBe(1);
        expect(body.tmdbReference).toBe("42");
        state.picks[0].needsReview = false;
        state.picks[0].reviewedAt = new Date().toISOString();
        state.picks[0].sourceLinks = {
          ...body.links,
          tmdb: "https://www.themoviedb.org/movie/42",
        };
        state.options[0].id = state.picks[0].optionId;
        state.options[0].previousNames = [state.picks[0].optionName];
        state.revision += 1;
        return route.fulfill({ json: { ok: true, draft: state } });
      }
      return route.fulfill({ json: { ok: true, drafts: [state] } });
    },
  );
  await page.goto("/#fantasy-office-2027-manage", {
    waitUntil: "domcontentloaded",
  });
  const manage = page.locator('[data-page="fantasy-office-2027-manage"]');
  await manage.getByRole("button", { name: "Review", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Associate draft pick" });
  await dialog
    .getByRole("textbox", { name: "TMDB movie ID or link" })
    .fill("42");
  await dialog
    .getByRole("textbox", { name: "Letterboxd link" })
    .fill("https://letterboxd.com/film/test-movie/");
  await dialog.getByRole("button", { name: "Save association" }).click();
  await expect(
    manage.getByText("No unlisted picks need review."),
  ).toBeVisible();
  expect(state.picks[0].optionName).toBe("Unlisted movie name");
  await page.goto("/#fantasy-office-2027-active", {
    waitUntil: "domcontentloaded",
  });
  const active = page.locator('[data-page="fantasy-office-2027-active"]');
  await active.getByRole("tab", { name: "Resource", exact: true }).click();
  await expect(
    active
      .getByRole("rowheader", { name: /Test Movie 0/ })
      .locator("..")
      .getByRole("button", { name: "Taken", exact: true }),
  ).toBeDisabled();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(await page.evaluate(() => innerWidth));
});

test("a manager saves a movie once and drafts it directly from Fantasy Office Draft List", async ({
  page,
}) => {
  const state = fixture();
  /** @type {Array<{id:string,sheetId:string,name:string,dataUrl:string,releaseDate:string,rank:number}>} */
  const items = [];
  let revision = 0;
  let posts = 0;
  await page.addInitScript(() =>
    localStorage.setItem(
      "boxThisLapManagerSession",
      JSON.stringify({
        managerId: "1",
        manager: { id: "1", displayName: "Manager 1" },
        rankingAuth: {
          accessExpiresAt: "2099-01-01T00:00:00Z",
          accessToken: "test-token",
        },
      }),
    ),
  );
  await page.route(
    "https://box-this-lap-rankings.boxthislap.workers.dev/**",
    async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (
        path.endsWith("/fantasy-office/items") &&
        route.request().method() === "POST"
      ) {
        const body = route.request().postDataJSON();
        expect(body.name).toBe("Test Movie 0");
        expect(body.dataUrl).toBe("https://www.themoviedb.org/movie/1");
        expect(body.releaseDate).toBe("2027-06-01");
        posts++;
        const item = {
          ...body,
          id: "saved-movie",
          sheetId: "fantasy-office",
          rank: 1,
        };
        items.push(item);
        revision++;
        return route.fulfill({ json: { ok: true, item, revision } });
      }
      if (path.endsWith("/draft-lists"))
        return route.fulfill({
          json: {
            ok: true,
            sheets: [
              {
                id: "fantasy-critic",
                name: "Fantasy Critic",
                icon: "gamepad",
                position: 1,
                revision: 0,
              },
              {
                id: "fantasy-office",
                name: "Fantasy Office",
                icon: "film",
                position: 2,
                revision,
              },
            ],
            items,
          },
        });
      return route.fulfill({
        json: {
          ok: true,
          managers: participants.map((p) => ({ ...p, active: true })),
          sheets: [],
          teams: [],
          matchIds: [],
        },
      });
    },
  );
  await page.route(
    "https://box-this-lap-league-drafts-dev.boxthislap.workers.dev/**",
    async (route) => {
      if (route.request().url().endsWith("/picks")) {
        const body = route.request().postDataJSON();
        expect(body.optionId).toBe("movie-0");
        expect(body.requestId).toBeTruthy();
        state.picks.push({
          ...state.schedule[0],
          optionId: "movie-0",
          optionName: "Test Movie 0",
          requestId: body.requestId,
          at: new Date().toISOString(),
        });
        state.revision++;
        return route.fulfill({ json: { ok: true, draft: state } });
      }
      return route.fulfill({ json: { ok: true, drafts: [state] } });
    },
  );
  await page.goto("/#fantasy-office-2027-active", {
    waitUntil: "domcontentloaded",
  });
  const active = page.locator('[data-page="fantasy-office-2027-active"]');
  await active.getByRole("tab", { name: "Resource", exact: true }).click();
  await expect(
    active.getByRole("button", { name: "Save Test Movie 0 to Draft List" }),
  ).toHaveCount(0);
  await active.getByRole("button", { name: "Movie list options" }).click();
  await active.getByRole("checkbox", { name: "Save to Draft List" }).check();
  await active
    .getByRole("button", {
      name: "Save Test Movie 0 to Draft List",
      exact: true,
    })
    .click();
  await expect(
    active.getByRole("button", { name: "Saved Test Movie 0", exact: true }),
  ).toBeDisabled();
  expect(posts).toBe(1);
  await active
    .getByRole("link", { name: "Open Fantasy Office Draft List" })
    .click();
  const list = page.locator('[data-page="draft-list"]');
  await expect(list).toHaveClass(/is-active/);
  await expect(
    list.getByRole("heading", { name: "Test Movie 0", exact: true }),
  ).toBeVisible();
  await expect(list.getByText(/Movie rank #2/)).toBeVisible();
  await list
    .getByRole("button", { name: "Draft Test Movie 0", exact: true })
    .click();
  await page
    .getByRole("dialog", { name: "Confirm your selection" })
    .getByRole("button", { name: "Confirm pick", exact: true })
    .click();
  await expect(list.getByText(/Taken by Manager 1/)).toBeVisible();
  await expect(
    list.getByRole("button", { name: "Draft Test Movie 0", exact: true }),
  ).toBeDisabled();
  expect(state.picks).toHaveLength(1);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(await page.evaluate(() => innerWidth));
});

test("admin Hub draft summary stays compact with separated controls and unique collapsed alerts", async ({
  page,
}) => {
  const base = fixture();
  const turnBody = "Fantasy Office 2027: round 3, pick #5.";
  const state = {
    ...base,
    name: "Fantasy Office 2027",
    picks: base.schedule.slice(0, 4).map((pick, index) => ({
      ...pick,
      optionId: `movie-${index}`,
      optionName: `Test Movie ${index}`,
      requestId: `picked-${index}`,
      at: "2026-10-21T09:00:00Z",
    })),
    notifications: [
      {
        id: "start",
        title: "Draft started",
        body: "Fantasy Office 2027",
        createdAt: "2026-10-21T09:00:00Z",
      },
      {
        id: "turn-1",
        title: "Your turn to draft",
        body: turnBody,
        createdAt: "2026-10-21T09:01:00Z",
      },
      {
        id: "turn-2",
        title: "Your turn to draft",
        body: turnBody,
        createdAt: "2026-10-21T09:02:00Z",
      },
    ],
  };
  await page.addInitScript(() =>
    localStorage.setItem(
      "boxThisLapManagerSession",
      JSON.stringify({
        managerId: "6",
        isAdmin: true,
        manager: { id: "6", displayName: "Wyatt", isAdmin: true },
        rankingAuth: {
          accessExpiresAt: "2099-01-01T00:00:00Z",
          accessToken: "admin-token",
        },
      }),
    ),
  );
  await page.route(
    "https://box-this-lap-rankings.boxthislap.workers.dev/**",
    (route) =>
      route.fulfill({
        json: {
          ok: true,
          managers: participants.map((p) => ({
            ...p,
            name: p.id === "6" ? "Wyatt" : p.name,
            active: true,
          })),
          sheets: [],
          teams: [],
          matchIds: [],
        },
      }),
  );
  await page.route(
    "https://box-this-lap-league-drafts-dev.boxthislap.workers.dev/**",
    (route) => route.fulfill({ json: { ok: true, drafts: [state] } }),
  );
  await page.goto("/#manager-hub", { waitUntil: "domcontentloaded" });
  const hub = page.getByRole("region", { name: "League drafts", exact: true });
  const card = hub.locator("article").first();
  await expect(
    card.getByRole("heading", { name: "Fantasy Office 2027", exact: true }),
  ).toBeVisible();
  await expect(
    card.getByText("Your turn · pick #5", { exact: true }),
  ).toBeVisible();
  const open = card.getByRole("link", { name: "Open draft", exact: true });
  const alerts = card.getByRole("button", {
    name: "Enable device alerts",
    exact: true,
  });
  await expect(alerts).toBeEnabled();
  const a = await open.boundingBox(),
    b = await alerts.boundingBox();
  if (!a || !b) throw new Error("Draft controls must be visible.");
  expect(
    a.x + a.width <= b.x ||
      b.x + b.width <= a.x ||
      a.y + a.height <= b.y ||
      b.y + b.height <= a.y,
  ).toBe(true);
  expect(await heightOf(card)).toBeLessThan(220);
  await expect(card.locator("details")).toHaveCount(0);
  await expect(
    card.getByRole("img", { name: "Draft active", exact: true }),
  ).toBeVisible();
  await expect(card.getByText("active", { exact: true })).toHaveCount(0);
  await expect(
    card.getByText("Draft started: Fantasy Office 2027", { exact: true }),
  ).toHaveCount(0);
  const heading = await card.locator("header").boundingBox();
  if (!heading) throw new Error("Draft heading must be visible.");
  expect(heading.height).toBeLessThan(28);
  const screenshotStyle = await page.addStyleTag({
    content: ".site-header { visibility: hidden !important; }",
  });
  await hub.screenshot({ path: test.info().outputPath("compact-hub.png") });
  await screenshotStyle.evaluate((style) => {
    style.parentNode?.removeChild(style);
  });
  await expect(
    card.getByText(`Your turn to draft: ${turnBody}`, { exact: true }),
  ).toHaveCount(0);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(await page.evaluate(() => innerWidth));
});

test("Sean sees his first draft turn from Footy and can open the exact draft", async ({
  page,
}, testInfo) => {
  const state = fixture();
  state.name = "Fantasy Office 2027";
  state.participants[0] = { id: "5", name: "Sean" };
  state.schedule = state.schedule.map((turn) => ({
    ...turn,
    managerId: turn.managerId === "1" ? "5" : turn.managerId,
  }));
  await page.addInitScript(() =>
    localStorage.setItem(
      "boxThisLapManagerSession",
      JSON.stringify({
        managerId: "5",
        manager: { id: "5", displayName: "Sean" },
        rankingAuth: {
          accessExpiresAt: "2099-01-01T00:00:00Z",
          accessToken: "sean-test-token",
        },
      }),
    ),
  );
  await page.route(
    "https://box-this-lap-rankings.boxthislap.workers.dev/**",
    (route) =>
      route.fulfill({
        json: {
          ok: true,
          managers: state.participants.map((manager) => ({
            ...manager,
            active: true,
          })),
          sheets: [],
          teams: [],
          matchIds: [],
        },
      }),
  );
  await page.route(
    "https://box-this-lap-league-drafts-dev.boxthislap.workers.dev/**",
    (route) => route.fulfill({ json: { ok: true, drafts: [state] } }),
  );
  await page.goto("/#footy", { waitUntil: "domcontentloaded" });
  const notice = page.getByRole("region", { name: "Live league drafts" });
  await expect(notice.getByRole("status")).toContainText(
    "Fantasy Office 2027 has started",
  );
  await expect(notice.getByRole("status")).toContainText("Your turn · Pick #1");
  await expect(
    notice.getByRole("link", { name: "Make your pick" }),
  ).toHaveAttribute("href", "#fantasy-office-2027-active?draft=dev-test");
  for (const width of [320, 375, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(notice).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: testInfo.outputPath(`sean-footy-${width}.png`),
    });
  }
  await notice.getByRole("link", { name: "Make your pick" }).click();
  await expect(
    page.locator('[data-page="fantasy-office-2027-active"]'),
  ).toHaveClass(/is-active/);
  await expect(notice).toHaveCount(0);
});

test("completed 2027 Fantasy Office has live Draft Movies Results Awards and Manage pages", async ({
  page,
}, testInfo) => {
  const original = fixture();
  const schedule = original.schedule.map((turn) => ({
    ...turn,
    substitute: turn.round === 2,
  }));
  const state = {
    ...original,
    rounds: 1,
    schedule,
    picks: schedule.map((turn, index) => ({
      ...turn,
      optionId: `movie-${index}`,
      optionName: `Season Movie ${index + 1}`,
      at: "2027-01-01T00:00:00Z",
      requestId: `pick-${index}`,
    })),
    status: "completed",
    seasonReady: {
      year: 2027,
      source: "test-draft",
      preparedAt: "2027-01-01T00:00:00Z",
    },
  };
  const movies = original.schedule.map((pick, index) => ({
    id: `season-${index}`,
    movie: `Season Movie ${index + 1}`,
    manager:
      participants.find((manager) => manager.id === pick.managerId)?.name ||
      "Manager",
    draftNumber: pick.round === 2 ? "Sub" : "D1",
    active: pick.round !== 2,
    substitute: pick.round === 2,
    awardPoints: 0,
    domesticGross: null,
    letterboxdRating: null,
    tomatometer: null,
    numberOneWeekends: null,
    score: {
      points: 0,
      boxOfficePoints: 0,
      criticalPoints: 0,
      awardPoints: 0,
      provisional: true,
    },
    health: Object.fromEntries(
      [
        "domestic_gross",
        "letterboxd_rating",
        "tomatometer",
        "number_one_weekends",
      ].map((metric) => [
        metric,
        { status: "not_available", lastAttemptAt: "", lastSuccessAt: "" },
      ]),
    ),
  }));
  const season = {
    ok: true,
    season: { year: 2027, status: "active" },
    generatedAt: "2027-01-01T00:00:00Z",
    latestVerification: "",
    movies,
    runs: [],
    provisional: true,
    draft: participants.map((manager) => ({
      manager: manager.name,
      picks: movies
        .filter((movie) => movie.manager === manager.name)
        .map((movie) => ({
          id: movie.id,
          movie: movie.movie,
          pick: movie.draftNumber,
          active: movie.active,
          substitute: movie.substitute,
        })),
    })),
    standings: participants.map((manager) => ({
      manager: manager.name,
      rank: 1,
      points: 0,
      boxOfficePoints: 0,
      criticalPoints: 0,
      awardPoints: 0,
      provisional: true,
      movies: movies.filter(
        (movie) => movie.manager === manager.name && movie.active,
      ),
    })),
  };
  await page.addInitScript(() =>
    localStorage.setItem(
      "boxThisLapManagerSession",
      JSON.stringify({
        managerId: "6",
        isAdmin: true,
        manager: { id: "6", displayName: "Wyatt", isAdmin: true },
        rankingAuth: {
          accessExpiresAt: "2099-01-01T00:00:00Z",
          accessToken: "test-admin",
        },
      }),
    ),
  );
  await page.route(
    "https://box-this-lap-rankings.boxthislap.workers.dev/**",
    (route) =>
      route.fulfill({
        json: {
          ok: true,
          managers: participants.map((manager) => ({
            ...manager,
            active: true,
          })),
          sheets: [],
          teams: [],
          matchIds: [],
        },
      }),
  );
  await page.route(
    "https://box-this-lap-league-drafts-dev.boxthislap.workers.dev/**",
    (route) => route.fulfill({ json: { ok: true, drafts: [state] } }),
  );
  await page.route(
    "https://box-this-lap-fantasy-office.boxthislap.workers.dev/**",
    (route) =>
      route.fulfill({
        json: route.request().url().endsWith("/awards")
          ? { ok: true, year: 2027, catalog: [], entries: [], events: [] }
          : season,
      }),
  );
  for (const mode of ["draft", "movies", "results", "awards", "manage"]) {
    await page.goto(`/#fantasy-office-2027-${mode}`, {
      waitUntil: "domcontentloaded",
    });
    const active = page.locator(`[data-page="fantasy-office-2027-${mode}"]`);
    await expect(active).toHaveClass(/is-active/);
    if (mode === "manage")
      await expect(
        active.getByText("Movie diagnostics", { exact: true }),
      ).toBeVisible();
    else
      await expect(
        active.getByText(`2027 ${mode[0].toUpperCase() + mode.slice(1)}`, {
          exact: true,
        }),
      ).toBeVisible();
    const nav = page.locator('[data-nav-scope="fantasy-office-2027"]');
    for (const label of ["Draft", "Movies", "Results", "Awards", "Manage"])
      await expect(
        nav.getByRole("tab", { name: label, exact: true }),
      ).toHaveCount(1);
    for (const width of [320, 375, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await page.screenshot({
        path: testInfo.outputPath(`league-${mode}-${width}.png`),
      });
    }
  }
});
