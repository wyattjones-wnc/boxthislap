import { expect, test } from "@playwright/test";

const publicRoutes = ["footy", "next", "leagues", "formula-1-2026-results"];

test.beforeEach(async ({ page }) => {
  // Signed-in pages prefetch Next for offline use. The local preview origin
  // is not allowed by the live Worker, and feature tests must not depend on it.
  // Next-specific tests can override this default with a more recent route.
  await page.route(
    "https://box-this-lap-next.boxthislap.workers.dev/api/items",
    (route) => route.fulfill({ json: { ok: true, items: [] } }),
  );
  await page.route("https://visitor-badge.laobi.icu/**", (route) =>
    route.abort(),
  );
});

for (const route of publicRoutes) {
  test(`${route} renders without horizontal overflow`, async ({ page }) => {
    await page.goto(`/#${route}`, { waitUntil: "domcontentloaded" });

    await expect(page.locator(`[data-page="${route}"]`)).toHaveClass(
      /is-active/,
    );
    await expect(page.locator(".site-header")).toBeVisible();
    await expect(page.locator("main")).toBeVisible();

    const viewport = await page.evaluate(() => ({
      clientWidth: document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth,
    }));

    expect(viewport.scrollWidth).toBeLessThanOrEqual(viewport.clientWidth + 1);
  });
}

test("React shell exposes an accessible mobile navigation rail and foundation pages", async ({
  page,
}) => {
  await page.goto("/#footy", { waitUntil: "domcontentloaded" });

  const navigationRail = page.locator("[data-nav-scroll]:not([hidden])");
  await expect(navigationRail).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Open site navigation" }),
  ).toHaveCount(0);
  await navigationRail.getByRole("tab", { name: "Next" }).click();
  await expect(page.locator('[data-page="next"]')).toHaveClass(/is-active/);

  await page.goto("/#login", { waitUntil: "domcontentloaded" });
  await expect(
    page.getByRole("heading", { name: "Manager Login" }),
  ).toBeVisible();
  await expect(page.getByText("Manager access", { exact: true })).toBeVisible();
});

test("signed-out manager hub keeps private data closed", async ({ page }) => {
  await page.goto("/#manager-hub", { waitUntil: "domcontentloaded" });

  const managerHub = page.locator('[data-page="manager-hub"]');
  await expect(managerHub).toHaveClass(/is-active/);
  await expect(managerHub.getByText("Log in to load awards.")).toBeVisible();
  await expect(
    managerHub.getByText("Log in to load manager results."),
  ).toBeVisible();
});

test("admin Manager Hub cards load independently of slow portal sheets", async ({
  page,
}) => {
  /** @type {string[]} */
  const formulaOnePaths = [];
  /** @type {string[]} */
  const pageErrors = [];
  page.on("console", (message) => {
    if (message.type() === "error") pageErrors.push(message.text());
  });
  await page.addInitScript(() => {
    const nativeFetch = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const url = String(input instanceof Request ? input.url : input);
      if (
        url.includes("docs.google.com/") &&
        ["121360226", "1819817720"].includes(
          String(new URL(url).searchParams.get("gid") || ""),
        )
      ) {
        const stalledResponse = new Response("", { status: 200 });
        stalledResponse.text = () => new Promise(() => {});
        return Promise.resolve(stalledResponse);
      }
      return nativeFetch(input, init);
    };
    localStorage.setItem(
      "boxThisLapManagerSession",
      JSON.stringify({
        isAdmin: true,
        manager: { id: "6", displayName: "Wyatt", isAdmin: true },
        managerId: "6",
        rankingAuth: {
          accessExpiresAt: "2099-01-01T00:00:00.000Z",
          accessToken: "test-access-token",
        },
      }),
    );
    localStorage.setItem(
      "boxthislap-manager-hub-drafts",
      JSON.stringify({
        cachedAt: new Date().toISOString(),
        drafts: [
          {
            ID: "fantasy-critic-2025",
            "Is Completed": "TRUE",
            League: "Fantasy Critic",
            Name: "2025 Fantasy Critic",
            "Winner Manager ID": "6",
            Year: "2025",
          },
        ],
      }),
    );
  });
  await page.route("https://docs.google.com/**", (route) => {
    const url = route.request().url();
    const gid = new URL(url).searchParams.get("gid");
    const body =
      url.includes("2PACX-1vTQnBD") && gid === "0"
        ? "ID,Display Name,Is Admin\n6,Wyatt,TRUE"
        : "";
    return route.fulfill({ body, contentType: "text/csv", status: 200 });
  });
  await page.route("https://script.google.com/**", (route) =>
    route.fulfill({ body: "", contentType: "text/javascript", status: 200 }),
  );
  await page
    .context()
    .route("https://box-this-lap-rankings.boxthislap.workers.dev/**", (route) =>
      route.fulfill({
        body: JSON.stringify({ defaultTeamIds: [], ok: true, teams: [] }),
        contentType: "application/json",
        status: 200,
      }),
    );
  await page
    .context()
    .route(
      "https://box-this-lap-formula-one.boxthislap.workers.dev/**",
      (route) => {
        const request = route.request();
        const corsHeaders = {
          "access-control-allow-headers": "authorization,content-type",
          "access-control-allow-methods": "GET,OPTIONS",
          "access-control-allow-origin": "*",
        };
        if (request.method() === "OPTIONS") {
          return route.fulfill({ headers: corsHeaders, status: 204 });
        }
        const path = new URL(request.url()).pathname;
        formulaOnePaths.push(path);
        const body = path.endsWith("/api/admin/seasons/2026/weekly")
          ? {
              ok: true,
              rounds: [
                {
                  facts_complete: 0,
                  has_sprint: 0,
                  is_complete: 0,
                  name: "Australian Grand Prix",
                  race_date: "2020-03-08",
                  round: 1,
                },
              ],
              sessions: [],
              year: 2026,
            }
          : path.endsWith("/api/admin/seasons")
            ? { ok: true, seasons: [{ year: 2026 }] }
            : {
                entries: [],
                ok: true,
                roundDrivers: [],
                rounds: [],
                year: 2026,
              };
        return route.fulfill({
          body: JSON.stringify(body),
          contentType: "application/json",
          headers: corsHeaders,
          status: 200,
        });
      },
    );
  await page
    .context()
    .route(
      "https://box-this-lap-footy-notes.boxthislap.workers.dev/**",
      (route) =>
        route.fulfill({
          body: JSON.stringify({ notes: [], ok: true }),
          contentType: "application/json",
          status: 200,
        }),
    );

  await page.goto("/#fantasy-critic-2026", { waitUntil: "domcontentloaded" });
  await page.locator("#fantasy-critic-2026-content").evaluate((container) => {
    const fragment = document.createDocumentFragment();
    for (let index = 0; index < 5000; index += 1) {
      fragment.append(document.createElement("article"));
    }
    container.replaceChildren(fragment);
  });
  await page.locator("#profile-menu-button").click();
  await page
    .locator("#profile-dropdown")
    .getByText("Manager Hub", { exact: true })
    .click();
  const hub = page.locator('[data-page="manager-hub"]');
  await expect(hub).toHaveClass(/is-active/, { timeout: 1000 });
  await expect(page.locator("#profile-dropdown")).toBeHidden();
  await expect(
    hub.getByRole("heading", { name: "2025 Fantasy Critic Winner" }),
  ).toBeVisible();
  await hub.getByText("Notifications", { exact: true }).click();
  await expect
    .poll(() => formulaOnePaths)
    .toContain("/api/admin/seasons/2026/weekly");
  await expect
    .poll(() =>
      pageErrors.filter((message) =>
        message.includes("Manager Hub notifications source formula-one-admin"),
      ),
    )
    .toEqual([]);
  await expect(
    hub.getByRole("heading", {
      name: "2026 Australian Grand Prix data is incomplete",
    }),
  ).toBeVisible();
  await expect(
    hub.getByText("Checking remaining notifications..."),
  ).toBeVisible();
});

test("visible pointer targets meet the WCAG minimum size", async ({ page }) => {
  await page.goto("/#footy", { waitUntil: "domcontentloaded" });
  await expect(page.locator('[data-page="footy"]')).toHaveClass(/is-active/);

  const undersizedTargets = await page
    .locator("a, button, input, select, [role=button], [role=tab]")
    .evaluateAll((elements) =>
      elements
        .filter(
          (element) =>
            element instanceof HTMLElement && element.offsetParent !== null,
        )
        .map((element) => {
          const bounds = element.getBoundingClientRect();
          return {
            height: bounds.height,
            label:
              element.getAttribute("aria-label") ||
              element.textContent?.trim() ||
              element.tagName,
            width: bounds.width,
          };
        })
        .filter(
          ({ height, width }) =>
            height > 0 && width > 0 && (height < 24 || width < 24),
        ),
    );

  expect(undersizedTargets).toEqual([]);
});

test("Formula One navigation and calculator actions stay in their rows", async ({
  page,
}) => {
  await page.goto("/#formula-1-2026-results", {
    waitUntil: "domcontentloaded",
  });
  const navigation = page.locator(
    '.nav-links[data-nav-scope="formula-one-2026"]',
  );
  await expect(navigation).toBeVisible();
  await expect(
    navigation.getByRole("tab", { name: "Formula 1 points calculator" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: "Formula 1 points calculator" }),
  ).toBeVisible();
  const calculatorBox = await page
    .getByRole("link", { name: "Formula 1 points calculator" })
    .boundingBox();
  const loginActionsBox = await page.locator(".login-actions").boundingBox();
  expect(calculatorBox).not.toBeNull();
  expect(loginActionsBox).not.toBeNull();
  if (!calculatorBox || !loginActionsBox)
    throw new Error("Navigation row controls were not rendered.");
  expect(calculatorBox.x).toBeLessThan(loginActionsBox.x);
  expect(
    await navigation.evaluate(
      (element) => element.scrollWidth <= element.clientWidth + 1,
    ),
  ).toBe(true);
  const formulaTabFontSize = await navigation
    .getByRole("tab", { name: "Questions" })
    .evaluate((element) => getComputedStyle(element).fontSize);
  await page.locator(".brand").click();
  await expect(page).toHaveURL(/#footy$/);
  const homeTabFontSize = await page
    .locator('.nav-links[data-nav-scope="home"]')
    .getByRole("tab", { name: "Footy" })
    .evaluate((element) => getComputedStyle(element).fontSize);
  expect(formulaTabFontSize).toBe(homeTabFontSize);
  await expect(
    page.getByRole("link", { name: "Formula 1 points calculator" }),
  ).toHaveCount(0);
});

test("Footy filters and fixture expansion remain interactive", async ({
  page,
}) => {
  await prepareFootyFixture(page);
  await page.goto("/#footy", { waitUntil: "networkidle" });
  const fixture = page.locator("[data-footy-match-id][role=button]").first();
  await expect(fixture).toBeVisible();
  await expect(
    page
      .locator("#footy-schedule-list")
      .getByText("USMNT", { exact: true })
      .first(),
  ).toBeVisible();

  await page.locator("#footy-filter-toggle").click();
  await expect(page.locator("#footy-filters")).toBeVisible();
  await page.locator("#footy-search").fill("__no_such_footy_fixture__");
  await expect(
    page.getByText("No matches found for the current filters."),
  ).toBeVisible();

  await page.locator("#footy-search").fill("");
  const restoredFixture = page
    .locator("[data-footy-match-id][role=button]")
    .first();
  await expect(restoredFixture).toBeVisible();
  await restoredFixture.click();
  await expect(restoredFixture).toHaveAttribute("aria-expanded", "true");
  await expect(restoredFixture.locator(".footy-fixture-details")).toBeVisible();

  await page.locator("#footy-competition-toggle").click();
  await expect(
    page.locator('#footy-competition-select optgroup[label="Internationals"]'),
  ).toHaveCount(1);
  await expect(
    page.locator(
      '#footy-competition-select option[value="uefa nations league"]',
    ),
  ).toHaveText("UEFA Nations League (1)");
});

test("Match Notes dialog contains its populated mobile form", async ({
  page,
}) => {
  await page.goto("/#footy", { waitUntil: "domcontentloaded" });
  const dialog = page.locator("#footy-note-dialog");
  await dialog.evaluate((element) => {
    const matchId = element.querySelector("#footy-note-match-id");
    const title = element.querySelector("#footy-note-title");
    if (matchId)
      matchId.textContent = "MATCH ID FOOTY_COMP_FOOTBALL_DATA_ORG_564679";
    if (title) title.textContent = "RC Deportivo La Coruña v Sevilla FC";
    /** @type {HTMLDialogElement} */ (element).showModal();
  });

  const bounds = await dialog.boundingBox();
  const viewport = page.viewportSize();
  if (!bounds || !viewport)
    throw new Error("Match Notes dialog was not laid out");
  expect(bounds.x).toBeGreaterThanOrEqual(0);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(viewport.width);
  expect(
    await dialog.evaluate((element) => {
      const dialogBounds = element.getBoundingClientRect();
      return [
        ...element.querySelectorAll(
          "header, .footy-note-grid, label, details, input, textarea, footer, button",
        ),
      ]
        .filter((item) => {
          const itemBounds = item.getBoundingClientRect();
          return (
            itemBounds.left < dialogBounds.left - 1 ||
            itemBounds.right > dialogBounds.right + 1
          );
        })
        .map((item) => item.tagName);
    }),
  ).toEqual([]);
});

test("Missing Match Notes prepares once and toggles filters without rebuilding", async ({
  page,
}) => {
  await prepareAuthenticatedFollowedTeams(page);
  await page.route(
    "https://box-this-lap-footy-notes.boxthislap.workers.dev/**",
    (route) =>
      route.fulfill({
        body: JSON.stringify({ notes: [], ok: true }),
        contentType: "application/json",
        status: 200,
      }),
  );

  await page.goto("/#footy-missing-notes", { waitUntil: "domcontentloaded" });
  const list = page.locator("#footy-missing-notes-list");
  await expect(list).toHaveAttribute("aria-busy", "false");
  await list.evaluate((element) => {
    Reflect.set(element, "__renderedListNode", element.firstElementChild);
  });

  const filterToggle = page.locator("#footy-missing-notes-filter-toggle");
  await filterToggle.click();
  await expect(page.locator("#footy-missing-notes-filters")).toBeVisible();
  await expect(filterToggle).toHaveAttribute("aria-expanded", "true");
  expect(
    await list.evaluate(
      (element) =>
        Reflect.get(element, "__renderedListNode") ===
        element.firstElementChild,
    ),
  ).toBe(true);

  await filterToggle.click();
  await expect(page.locator("#footy-missing-notes-filters")).toBeHidden();
  await expect(filterToggle).toHaveAttribute("aria-expanded", "false");
  expect(
    await list.evaluate(
      (element) =>
        Reflect.get(element, "__renderedListNode") ===
        element.firstElementChild,
    ),
  ).toBe(true);
});

test("signed-in managers can find notification setup in unsupported browser contexts", async ({
  page,
}) => {
  await prepareAuthenticatedFollowedTeams(page);
  await page.addInitScript(() => {
    Reflect.deleteProperty(window, "Notification");
  });
  await page.goto("/#footy", { waitUntil: "networkidle" });

  const notificationToggle = page.locator("#footy-notification-toggle");
  await expect(notificationToggle).toBeVisible();
  await notificationToggle.click();
  await expect(page.locator("#footy-notification-status")).toContainText(
    "add Box This Lap to the Home Screen",
  );
});

test("Account Settings fits the viewport without horizontal scrolling", async ({
  page,
}) => {
  await prepareAuthenticatedFollowedTeams(page);
  await page.goto("/#account-settings", { waitUntil: "networkidle" });
  await expect(page.locator("#followed-teams-add")).toBeVisible();

  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    const dimensions = await page
      .locator("#account-settings")
      .evaluate((section) => ({
        width: section.clientWidth,
        scrollWidth: section.scrollWidth,
      }));
    expect(dimensions.scrollWidth).toBeLessThanOrEqual(dimensions.width + 1);
  }
});

test("followed-team picker loads on demand with a contained mobile scroll list", async ({
  page,
}) => {
  /** @type {string[]} */
  const dialogBundleRequests = [];
  page.on("request", (request) => {
    if (
      /\/followedTeamsDialog-[^/]+\.js$/.test(new URL(request.url()).pathname)
    ) {
      dialogBundleRequests.push(request.url());
    }
  });
  await prepareAuthenticatedFollowedTeams(page);
  await page.goto("/#account-settings", { waitUntil: "networkidle" });

  expect(dialogBundleRequests).toEqual([]);
  await expect(page.locator("#site-version")).toContainText("v2.5 · build ");
  const addTeams = page.locator("#followed-teams-add");
  await expect(addTeams).toBeVisible();
  await expect(addTeams).toBeEnabled();
  await addTeams.click();

  const dialog = page.getByRole("dialog", { name: "Add teams" });
  const search = dialog.getByRole("searchbox", { name: "Search teams" });
  await expect(dialog).toBeVisible();
  await expect(search).toBeFocused();
  expect(dialogBundleRequests).toHaveLength(1);
  expect(
    await search.evaluate((input) =>
      Number.parseFloat(getComputedStyle(input).fontSize),
    ),
  ).toBeGreaterThanOrEqual(16);
  expect(
    await search.evaluate((input) => input.getBoundingClientRect().height),
  ).toBeGreaterThanOrEqual(48);
  await expect(page.locator("body")).toHaveCSS("position", "fixed");
  const teamList = dialog.getByRole("region", { name: "Teams" });
  await expect(
    dialog.getByRole("navigation", { name: "Team picker pages" }),
  ).toHaveCount(0);
  await expect(dialog.getByRole("checkbox")).toHaveCount(26);
  expect(
    await teamList.evaluate(
      (list) => list.scrollHeight > list.clientHeight && list.clientHeight > 0,
    ),
  ).toBe(true);
  const boundaryTouchWasContained = await dialog
    .locator(".followed-teams-picker")
    .evaluate((scrollArea) => {
      const event = new Event("touchmove", {
        bubbles: true,
        cancelable: true,
      });
      Object.defineProperty(event, "touches", {
        value: [{ clientY: 100 }],
      });
      return !scrollArea.dispatchEvent(event);
    });
  expect(boundaryTouchWasContained).toBe(true);
  const pullRefreshWasSuppressed = await teamList.evaluate((scrollArea) => {
    /**
     * @param {string} type
     * @param {number} clientY
     */
    const dispatchTouch = (type, clientY) => {
      const event = new Event(type, {
        bubbles: true,
        cancelable: true,
      });
      Object.defineProperty(event, "touches", {
        value: type === "touchend" ? [] : [{ clientY }],
      });
      scrollArea.dispatchEvent(event);
    };
    scrollArea.scrollTop = scrollArea.scrollHeight;
    dispatchTouch("touchstart", 100);
    dispatchTouch("touchmove", 300);
    const wasPulling = document.body.classList.contains("is-pulling-refresh");
    dispatchTouch("touchend", 300);
    return {
      pullDistance: getComputedStyle(document.documentElement)
        .getPropertyValue("--pull-refresh-distance")
        .trim(),
      wasPulling,
    };
  });
  expect(pullRefreshWasSuppressed).toEqual({
    pullDistance: "0px",
    wasPulling: false,
  });
  expect(new URL(page.url()).searchParams.has("refresh")).toBe(false);
  const boundaryWheelWasContained = await teamList.evaluate((scrollArea) => {
    scrollArea.scrollTop = scrollArea.scrollHeight;
    const event = new WheelEvent("wheel", {
      bubbles: true,
      cancelable: true,
      deltaY: 100,
    });
    return !scrollArea.dispatchEvent(event);
  });
  expect(boundaryWheelWasContained).toBe(true);

  await search.fill("Barcelona");
  await expect(dialog.getByText("Barcelona", { exact: true })).toBeVisible();
  await expect(dialog.getByText("Arsenal", { exact: true })).toHaveCount(0);
  await search.fill("");
  await dialog.getByRole("checkbox", { name: /Barcelona/ }).check();
  await expect(
    dialog.getByRole("button", { name: "Save teams" }),
  ).toBeVisible();

  await dialog.getByRole("button", { name: "Close team picker" }).click();
  await expect(dialog).toBeHidden();
  await addTeams.click();
  await expect(
    dialog.getByRole("checkbox", { name: /Barcelona/ }),
  ).toBeChecked();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await addTeams.click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Close team picker" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator("html")).not.toHaveClass(/has-contained-dialog/);
});

for (const widePreview of [false, true]) {
  test(`Next item form loads as a contained React dialog and saves (${widePreview ? "desktop preview" : "mobile preview"})`, ({
    page,
    browserName,
  }) => checkNextItemForm({ page, browserName }, widePreview));
}

/**
 * @param {{page: import("@playwright/test").Page, browserName: string}} context
 * @param {boolean} widePreview
 */
async function checkNextItemForm({ page, browserName }, widePreview) {
  /** @type {string[]} */
  const dialogBundleRequests = [];
  page.on("request", (request) => {
    if (/\/nextItemDialog-[^/]+\.js$/.test(new URL(request.url()).pathname)) {
      dialogBundleRequests.push(request.url());
    }
  });
  await prepareAuthenticatedFollowedTeams(page);
  await page.addInitScript(() => {
    const originalFetch = window.fetch.bind(window);
    Reflect.set(window, "__nextDialogSavedItem", null);
    window.fetch = async (input, init = {}) => {
      const url = new URL(
        input instanceof Request ? input.url : String(input),
        window.location.href,
      );

      if (url.hostname !== "box-this-lap-next.boxthislap.workers.dev") {
        return originalFetch(input, init);
      }

      const method = String(init.method || "GET").toUpperCase();
      if (method === "GET") {
        return new Response(JSON.stringify({ items: [], ok: true }), {
          headers: { "content-type": "application/json" },
          status: 200,
        });
      }

      const item = JSON.parse(String(init.body || "{}"));
      Reflect.set(window, "__nextDialogSavedItem", item);
      return new Response(
        JSON.stringify({
          item: { ...item, id: "next-test-1", revision: 1 },
          ok: true,
        }),
        {
          headers: { "content-type": "application/json" },
          status: 200,
        },
      );
    };
  });
  await page.goto("/#next", { waitUntil: "networkidle" });

  const search = page.getByRole("searchbox", { name: "Search", exact: true });
  const searchLabel = search.locator("..").locator(".floating-label");
  await expect(searchLabel).toHaveCSS("top", "17px");
  await expect(search).toHaveAttribute("placeholder", " ");
  await search.focus();
  await expect(searchLabel).toHaveCSS("top", "5px");
  await search.fill("Floating label check");
  await search.blur();
  await expect(searchLabel).toHaveCSS("top", "5px");
  await search.clear();
  await search.blur();
  await expect(searchLabel).toHaveCSS("top", "17px");
  await page.getByRole("button", { name: "Show filters", exact: true }).click();
  const filterBounds = await page.locator("#next-filters").boundingBox();
  const searchBounds = await search.boundingBox();
  if (!filterBounds || !searchBounds)
    throw new Error("Next controls must be visible");
  expect(filterBounds.y + filterBounds.height).toBeLessThanOrEqual(
    searchBounds.y,
  );
  await page.locator("#next-filter-toggle").click();

  expect(dialogBundleRequests).toEqual([]);
  await page.getByRole("button", { name: "Add Next item" }).click();
  const dialog = page.getByRole("dialog", { name: "Add Next Item" });
  const thing = dialog.getByRole("textbox", { name: "Thing" });
  await expect(dialog).toBeVisible();
  await expect(thing).toBeFocused();
  await expect(
    dialog
      .getByRole("button", { name: "Close Next item dialog" })
      .locator(".lucide-x"),
  ).toHaveCount(1);
  await expect(dialog.getByRole("button", { name: "Cancel" })).toHaveClass(
    /secondary-action/,
  );
  const footerAlignment = await dialog.locator("footer").evaluate((footer) => {
    const save = footer.querySelector('button[type="submit"]');
    if (!save) throw new Error("Missing dialog save button");
    const footerRight = footer.getBoundingClientRect().right;
    const saveRight = save.getBoundingClientRect().right;
    return Math.abs(footerRight - saveRight);
  });
  expect(footerAlignment).toBeLessThanOrEqual(1);
  expect(dialogBundleRequests).toHaveLength(1);
  expect(
    await thing.evaluate((input) =>
      Number.parseFloat(getComputedStyle(input).fontSize),
    ),
  ).toBeGreaterThanOrEqual(16);
  expect(
    await thing.evaluate((input) => input.getBoundingClientRect().height),
  ).toBeGreaterThanOrEqual(48);
  await expect(page.locator("body")).toHaveCSS("position", "fixed");

  const compactHeight = await dialog.evaluate(
    (element) => element.getBoundingClientRect().height,
  );
  const date = await dialog.getByLabel("Date", { exact: true }).boundingBox();
  const endDate = await dialog.getByLabel("End Date").boundingBox();
  if (!date || !endDate) throw new Error("Date fields must be visible");
  expect(endDate.x - (date.x + date.width)).toBeGreaterThanOrEqual(15);
  const switches = dialog.getByRole("switch");
  expect(
    await switches.evaluateAll((elements) =>
      elements.map((element) => {
        const { width, height } = element.getBoundingClientRect();
        return { width, height };
      }),
    ),
  ).toEqual([
    { width: 40, height: 24 },
    { width: 40, height: 24 },
  ]);
  const completed = dialog.getByRole("switch", { name: "Completed" });
  await expect(dialog.locator(".toggle-state")).toHaveCount(0);
  await expect(completed).not.toBeChecked();
  await completed.check();
  await expect(completed).toBeChecked();
  await completed.uncheck();

  // Future fields must grow the dialog only up to the viewport, then scroll
  // inside its body while keeping the footer visible.
  const scrollArea = dialog.locator(".react-form-dialog-scroll");
  await scrollArea.evaluate((element) => {
    const extra = document.createElement("div");
    extra.dataset.testDialogContent = "";
    extra.style.height = "1000px";
    element.append(extra);
  });
  expect(
    await scrollArea.evaluate(
      (element) => element.scrollHeight > element.clientHeight,
    ),
  ).toBe(true);
  expect(
    await dialog.evaluate((element) => element.getBoundingClientRect().height),
  ).toBeLessThanOrEqual(await page.evaluate(() => window.innerHeight - 23));
  await expect(dialog.getByRole("button", { name: "Save" })).toBeInViewport();
  await dialog
    .locator("[data-test-dialog-content]")
    .evaluate((element) => element.remove());
  expect(
    await dialog.evaluate((element) => element.getBoundingClientRect().height),
  ).toBe(compactHeight);
  expect(
    await scrollArea.evaluate(
      (element) => element.scrollHeight <= element.clientHeight + 1,
    ),
  ).toBe(true);

  await dialog.getByRole("button", { name: "Time: No time" }).click();
  expect(
    await dialog.evaluate((element) => element.getBoundingClientRect().height),
  ).toBe(compactHeight);
  const popup = dialog.getByRole("group", { name: "Choose time" });
  const popupSize = await popup.boundingBox();
  if (!popupSize) throw new Error("Time popup must be visible");
  expect(popupSize.width).toBeLessThanOrEqual(220);
  expect(popupSize.height).toBeLessThanOrEqual(200);
  await dialog.getByLabel("Priority", { exact: true }).click();
  await expect(popup).toBeHidden();
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Time: No time" }).click();
  await page.keyboard.press("Escape");
  await expect(popup).toBeHidden();
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Time: No time" }).click();
  const hourWheel = dialog.getByRole("listbox", {
    name: "Hour",
    exact: true,
  });
  const minuteWheel = dialog.getByRole("listbox", {
    name: "Minute",
    exact: true,
  });
  const periodWheel = dialog.getByRole("listbox", {
    name: "AM/PM",
    exact: true,
  });
  await expect(minuteWheel.getByRole("option")).toHaveText([
    "00",
    "15",
    "30",
    "45",
  ]);
  const hourPosition = await hourWheel.evaluate((element) => element.scrollTop);
  const periodPosition = await periodWheel.evaluate(
    (element) => element.scrollTop,
  );
  const bodyPosition = await scrollArea.evaluate(
    (element) => element.scrollTop,
  );
  expect(
    await minuteWheel.evaluate((element) =>
      element.dispatchEvent(
        new WheelEvent("wheel", {
          bubbles: true,
          cancelable: true,
          deltaY: 44,
        }),
      ),
    ),
  ).toBe(true);
  expect(
    await minuteWheel.evaluate((element) => {
      /** @param {string} type @param {number} clientY */
      const dispatchTouch = (type, clientY) => {
        const event = new Event(type, { bubbles: true, cancelable: true });
        Object.defineProperty(event, "touches", { value: [{ clientY }] });
        return element.dispatchEvent(event);
      };
      dispatchTouch("touchstart", 100);
      return dispatchTouch("touchmove", 40);
    }),
  ).toBe(true);
  if (browserName === "webkit") {
    // Mobile WebKit has no mouse-wheel API; drive its real scroll position
    // after verifying above that the dialog allows the touch gesture.
    await minuteWheel.evaluate((element) => {
      element.scrollTop = 44;
    });
  } else {
    await minuteWheel.hover();
    await page.mouse.wheel(0, 44);
  }
  await expect(
    minuteWheel.getByRole("option", { name: "15", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  expect(await hourWheel.evaluate((element) => element.scrollTop)).toBe(
    hourPosition,
  );
  expect(await periodWheel.evaluate((element) => element.scrollTop)).toBe(
    periodPosition,
  );
  expect(await scrollArea.evaluate((element) => element.scrollTop)).toBe(
    bodyPosition,
  );
  await hourWheel.focus();
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowDown");
  await periodWheel.focus();
  await page.keyboard.press("End");
  await dialog.getByRole("button", { name: "Done", exact: true }).click();
  await expect(
    dialog.getByRole("button", { name: "Time: 2:15 PM" }),
  ).toBeVisible();

  if (widePreview) await page.setViewportSize({ width: 1280, height: 900 });
  await page.route("https://example.com/next.jpg", (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1200"><rect width="800" height="1200" fill="blue"/></svg>',
    }),
  );
  await dialog
    .getByLabel("Image URL", { exact: true })
    .fill("https://example.com/next.jpg");
  const horizontal = dialog.getByRole("slider", {
    name: /Horizontal position/,
  });
  const vertical = dialog.getByRole("slider", { name: /Vertical position/ });
  await vertical.scrollIntoViewIfNeeded();
  const sliderBounds = await vertical.boundingBox();
  if (!sliderBounds) throw new Error("Image position slider must be visible");
  await vertical.tap({
    position: { x: sliderBounds.width * 0.8, y: sliderBounds.height / 2 },
  });
  await expect
    .poll(async () => Number(await vertical.inputValue()))
    .toBeGreaterThan(60);
  await dialog.getByRole("button", { name: "Center image" }).click();
  // A horizontal slider gesture at the dialog's scroll boundary must remain
  // available to the native range control rather than the page-scroll guard.
  await dialog.locator(".react-form-dialog-scroll").evaluate((area) => {
    area.scrollTop = area.scrollHeight;
  });
  expect(
    await vertical.evaluate((input) => {
      /** @param {string} type @param {number} x */
      const dispatch = (type, x) => {
        const event = new Event(type, { bubbles: true, cancelable: true });
        Object.defineProperty(event, "touches", {
          value: [{ clientX: x, clientY: 100 }],
        });
        return input.dispatchEvent(event);
      };
      dispatch("touchstart", 100);
      return dispatch("touchmove", 150);
    }),
  ).toBe(true);
  await horizontal.scrollIntoViewIfNeeded();
  const horizontalBounds = await horizontal.boundingBox();
  if (!horizontalBounds)
    throw new Error("Horizontal position slider must be visible");
  await page.mouse.move(
    horizontalBounds.x + horizontalBounds.width / 2,
    horizontalBounds.y + horizontalBounds.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    horizontalBounds.x + horizontalBounds.width * 0.8,
    horizontalBounds.y + horizontalBounds.height / 2,
    { steps: 8 },
  );
  await page.mouse.up();
  await expect
    .poll(async () => Number(await horizontal.inputValue()))
    .toBeGreaterThan(60);
  await expect(dialog.getByAltText("Image position preview")).toHaveCSS(
    "object-position",
    `${await horizontal.inputValue()}% 50%`,
  );
  await dialog.getByRole("button", { name: "Center image" }).click();
  await expect(horizontal).toHaveValue("50");
  await horizontal.fill("20");
  await vertical.fill("80");
  await expect(dialog.getByAltText("Image position preview")).toHaveCSS(
    "object-position",
    "20% 80%",
  );
  await dialog.getByRole("button", { name: "Center image" }).click();
  await expect(vertical).toHaveValue("50");
  await horizontal.fill("20");
  await vertical.fill("80");
  await thing.fill("React migration check");
  await dialog.getByLabel("Date", { exact: true }).fill("2099-01-02");
  await dialog.getByLabel("Priority", { exact: true }).fill("8");
  const previewImage = dialog.getByAltText("Image position preview");
  const previewAspectRatio = await previewImage.evaluate((image) => {
    const bounds = image.getBoundingClientRect();
    return bounds.width / bounds.height;
  });
  const previewCanvasWidth = await dialog
    .locator(".next-image-position-canvas")
    .evaluate((canvas) => {
      if (!(canvas instanceof HTMLElement))
        throw new Error("Expected an HTML preview canvas");
      return canvas.offsetWidth;
    });
  const listWidth = (await page.locator("#next-list .next-list").count())
    ? await page
        .locator("#next-list .next-list")
        .evaluate((list) => list.getBoundingClientRect().width)
    : await page.locator("#next-list").evaluate((list) => {
        const style = getComputedStyle(list);
        return (
          list.clientWidth -
          parseFloat(style.paddingLeft) -
          parseFloat(style.paddingRight)
        );
      });
  expect(previewCanvasWidth).toBeCloseTo(listWidth, 0);
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  expect(
    await page.evaluate(() => Reflect.get(window, "__nextDialogSavedItem")),
  ).toMatchObject({
    date: "2099-01-02",
    priority: 8,
    thing: "React migration check",
    imagePositionX: 20,
    imagePositionY: 80,
    time: "2:15 PM",
  });
  await expect(
    page
      .locator("#next-list")
      .getByText("React migration check", { exact: true }),
  ).toBeVisible();
  await expect(page.locator("[data-next-card-image]")).toHaveCSS(
    "object-position",
    "20% 80%",
  );
  const savedAspectRatio = await page
    .locator("[data-next-card-image]")
    .evaluate((image) => {
      const bounds = image.getBoundingClientRect();
      return bounds.width / bounds.height;
    });
  expect(previewAspectRatio).toBeCloseTo(savedAspectRatio, 2);
  await expect(page.locator("html")).not.toHaveClass(/has-contained-dialog/);

  await page.getByRole("button", { name: "Add Next item" }).click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
}

test("To Do form uses the shared contained React dialog", async ({ page }) => {
  /** @type {string[]} */
  const dialogBundleRequests = [];
  const todoItems = [
    { id: "1", name: "Parent task", order: 1, revision: 1 },
    { id: "2", name: "Existing task", order: 2, revision: 1 },
  ];
  let todoPatchRequests = 0;
  page.on("request", (request) => {
    if (/\/todoItemDialog-[^/]+\.js$/.test(new URL(request.url()).pathname)) {
      dialogBundleRequests.push(request.url());
    }
  });
  await prepareAuthenticatedFollowedTeams(page);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "sendBeacon", {
      configurable: true,
      value: () => true,
    });
  });
  await page.route(
    "https://box-this-lap-next.boxthislap.workers.dev/api/todo-items**",
    async (route) => {
      const request = route.request();
      if (request.method() === "PATCH") {
        todoPatchRequests += 1;
        const id = new URL(request.url()).pathname.split("/").at(-1);
        const item = todoItems.find((entry) => entry.id === id);
        if (!item) throw new Error("Mock To Do item was not found.");
        if (todoPatchRequests === 1) {
          item.revision += 1;
          await route.fulfill({
            json: { error: "Stale To Do item", ok: false },
            status: 409,
          });
          return;
        }
        Object.assign(item, request.postDataJSON(), {
          revision: item.revision + 1,
        });
        await route.fulfill({ json: { item, ok: true }, status: 200 });
        return;
      }
      if (request.method() === "POST") {
        todoItems.push({ ...request.postDataJSON(), id: "3", revision: 1 });
        await route.fulfill({
          json: { item: todoItems.at(-1), ok: true },
          status: 201,
        });
        return;
      }
      if (request.method() === "PUT") {
        /** @type {{ itemIds: string[] }} */
        const { itemIds } = request.postDataJSON();
        itemIds.forEach((id, index) => {
          const item = todoItems.find((entry) => entry.id === id);
          if (item) item.order = index + 1;
        });
        await route.fulfill({
          json: { items: todoItems, ok: true },
          status: 200,
        });
        return;
      }
      await route.fulfill({
        json: { items: todoItems, ok: true },
        status: 200,
      });
    },
  );
  await page.goto("/#todo", { waitUntil: "domcontentloaded" });

  expect(dialogBundleRequests).toEqual([]);
  await page.getByRole("button", { name: "Add To Do item" }).click();
  const dialog = page.getByRole("dialog", { name: "Add To Do Item" });
  const name = dialog.getByRole("textbox", { name: "Name" });
  await expect(dialog).toBeVisible();
  await expect(name).toBeFocused();
  expect(dialogBundleRequests).toHaveLength(1);
  await expect(page.locator("body")).toHaveCSS("position", "fixed");
  expect(
    await name.evaluate((input) =>
      Number.parseFloat(getComputedStyle(input).fontSize),
    ),
  ).toBeGreaterThanOrEqual(16);

  await name.fill("React To Do check");
  const parent = dialog.getByRole("combobox", { name: "Parent" });
  await parent.fill("Parent");
  await dialog.getByRole("option", { name: /Parent task/ }).click();
  await expect(parent).toHaveValue("Parent task");
  await dialog.getByRole("checkbox", { name: "Started" }).check();
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  await expect(
    page.getByText("React To Do check", { exact: true }),
  ).toBeVisible();
  await expect(page.locator("html")).not.toHaveClass(/has-contained-dialog/);

  await page.getByRole("button", { name: "Show To Do filters" }).click();
  await page.getByRole("checkbox", { name: "Edit", exact: true }).check();
  await page.locator("#todo-filter-toggle").click();
  await page.evaluate(() => {
    window.dispatchEvent(
      new CustomEvent("boxthislap:todo-reorder", {
        detail: { itemIds: ["2", "1"] },
      }),
    );
  });
  await expect
    .poll(() => page.locator("[data-todo-id] h2").allTextContents())
    .toEqual(["Existing task", "Parent task"]);
  await page
    .locator("[data-todo-child-id]", { hasText: "React To Do check" })
    .getByRole("button", { name: "Edit" })
    .click();
  const editDialog = page.getByRole("dialog", { name: "Edit To Do Item" });
  await expect(editDialog).toBeVisible();
  await expect(editDialog.getByRole("textbox", { name: "Name" })).toHaveValue(
    "React To Do check",
  );
  await expect(
    editDialog.getByRole("combobox", { name: "Parent" }),
  ).toHaveValue("Parent task");
  await editDialog
    .getByRole("textbox", { name: "Name" })
    .fill("Updated To Do check");
  await editDialog.getByRole("button", { name: "Save" }).click();
  await expect.poll(() => todoPatchRequests).toBe(2);
  await expect(editDialog).toBeHidden();
  expect(todoPatchRequests).toBe(2);
  await expect(
    page.getByText("Updated To Do check", { exact: true }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Add To Do item" }).click();
  await expect(dialog).toBeVisible();
  await expect(name).toHaveValue("");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
});

test("Want form uses the shared contained React dialog", async ({ page }) => {
  /** @type {string[]} */
  const dialogBundleRequests = [];
  const wantItems = [
    {
      archived: false,
      completed: false,
      deleted: false,
      id: "1",
      imageUrl: "",
      name: "Existing want",
      order: 1,
      price: 15,
      revision: 1,
    },
  ];
  let wantPatchRequests = 0;
  let wantMoveConflictTriggered = false;
  let wantMoveRequests = 0;
  /** @type {string[]} */
  const wantMoveSequence = [];
  page.on("request", (request) => {
    if (/\/wantItemDialog-[^/]+\.js$/.test(new URL(request.url()).pathname)) {
      dialogBundleRequests.push(request.url());
    }
  });
  await prepareAuthenticatedFollowedTeams(page);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "sendBeacon", {
      configurable: true,
      value: () => true,
    });
  });
  await page.route("https://script.google.com/macros/s/**", async (route) => {
    const url = new URL(route.request().url());
    const callback = url.searchParams.get("callback");
    const callbackId = url.searchParams.get("callbackId");
    await route.fulfill({
      body: `${callback}(${JSON.stringify({
        callbackId,
        items: [],
        ok: true,
        source: "boxthislap-next-data",
      })});`,
      contentType: "application/javascript",
      status: 200,
    });
  });
  await page.route(
    "https://box-this-lap-next.boxthislap.workers.dev/api/want-items**",
    async (route) => {
      const request = route.request();
      if (request.url().endsWith("/move-to-todo")) {
        wantMoveRequests += 1;
        const item = wantItems.find((entry) => entry.id === "2");
        if (!item) throw new Error("Mock Want item was not created.");
        const body = request.postDataJSON();
        if (!wantMoveConflictTriggered) {
          wantMoveConflictTriggered = true;
          item.revision += 1;
          await route.fulfill({
            json: { error: "Stale Want item", ok: false },
            status: 409,
          });
          return;
        }
        if (body.revision !== item.revision)
          throw new Error("Move did not use the refreshed revision.");
        item.completed = true;
        item.revision += 1;
        wantMoveSequence.push("atomic-move");
        await route.fulfill({
          json: {
            ok: true,
            todoItem: { id: "10", name: item.name },
            wantItem: item,
          },
          status: 200,
        });
        return;
      }
      if (request.method() === "POST") {
        const body = request.postDataJSON();
        wantItems.push({ ...body, id: "2", revision: 1 });
        await route.fulfill({
          json: { item: wantItems.at(-1), ok: true },
          status: 201,
        });
        return;
      }
      if (request.method() === "PATCH") {
        wantPatchRequests += 1;
        const body = request.postDataJSON();
        const item = wantItems.find((entry) => entry.id === "2");
        if (!item) throw new Error("Mock Want item was not created.");
        if (wantPatchRequests === 1) {
          item.revision = 2;
          await route.fulfill({
            json: { error: "Stale Want item", ok: false },
            status: 409,
          });
          return;
        }
        Object.assign(item, body, { revision: 3 });
        await route.fulfill({ json: { item, ok: true }, status: 200 });
        return;
      }
      await route.fulfill({
        json: { items: wantItems, ok: true },
        status: 200,
      });
    },
  );
  await page.goto("/#want", { waitUntil: "networkidle" });

  expect(dialogBundleRequests).toEqual([]);
  await page.getByRole("button", { name: "Add Want item" }).click();
  const dialog = page.getByRole("dialog", { name: "Add Want Item" });
  const name = dialog.getByRole("textbox", { name: "Name" });
  await expect(dialog).toBeVisible();
  await expect(name).toBeFocused();
  expect(dialogBundleRequests).toHaveLength(1);
  await expect(page.locator("body")).toHaveCSS("position", "fixed");
  expect(
    await name.evaluate((input) =>
      Number.parseFloat(getComputedStyle(input).fontSize),
    ),
  ).toBeGreaterThanOrEqual(16);

  await name.fill("React Want check");
  await dialog.getByRole("spinbutton", { name: "Price" }).fill("24.99");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  await expect(
    page.getByText("React Want check", { exact: true }),
  ).toBeVisible();
  await expect(page.locator("html")).not.toHaveClass(/has-contained-dialog/);

  await page.getByRole("button", { name: "Show Want filters" }).click();
  await page.locator("#want-edit-toggle").check();
  const wantCard = page.locator("[data-want-id]", {
    hasText: "React Want check",
  });
  await wantCard.click();
  await expect(wantCard).toHaveClass(/is-actions-open/);
  await wantCard.getByRole("button", { name: "Edit" }).click();
  const editDialog = page.getByRole("dialog", { name: "Edit Want Item" });
  await expect(editDialog).toBeVisible();
  await expect(editDialog.getByRole("textbox", { name: "Name" })).toHaveValue(
    "React Want check",
  );
  await expect(
    editDialog.getByRole("spinbutton", { name: "Price" }),
  ).toHaveValue("24.99");
  await editDialog
    .getByRole("textbox", { name: "Name" })
    .fill("Updated Want check");
  await editDialog.getByRole("button", { name: "Save" }).click();
  await expect(editDialog).toBeHidden();
  await expect(
    page.getByText("Updated Want check", { exact: true }),
  ).toBeVisible();
  expect(wantPatchRequests).toBe(2);

  const updatedWantCard = page.locator("[data-want-id]", {
    hasText: "Updated Want check",
  });
  await updatedWantCard
    .getByRole("button", { name: "Move to To Do" })
    .evaluate((button) => /** @type {HTMLElement} */ (button).click());
  const moveDialog = page.locator("#want-move-dialog");
  await expect(moveDialog).toBeVisible();
  const moveConfirm = page.locator("#want-move-confirm");
  await moveConfirm.evaluate((button) => {
    /** @type {HTMLElement} */ (button).click();
    /** @type {HTMLElement} */ (button).click();
  });
  await expect(moveDialog).toBeHidden();
  expect(wantPatchRequests).toBe(2);
  expect(wantMoveRequests).toBe(2);
  expect(wantMoveSequence).toEqual(["atomic-move"]);
  await expect(updatedWantCard).toBeHidden();

  await page.getByRole("button", { name: "Add Want item" }).click();
  await expect(dialog).toBeVisible();
  await expect(name).toHaveValue("");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
});

test("Footy entry dialogs contain mobile scrolling", async ({ page }) => {
  await prepareAuthenticatedFollowedTeams(page);
  await page.route(
    "https://box-this-lap-footy-notes.boxthislap.workers.dev/**",
    async (route) => {
      await route.fulfill({
        body: JSON.stringify({
          ok: true,
          performances: [],
          seenMatches: [],
        }),
        contentType: "application/json",
        status: 200,
      });
    },
  );

  for (const entry of [
    {
      addName: "Add a 10 out of 10 performance",
      closeName: "Close 10 out of 10 performance editor",
      dialogName: "Add 10/10 Performance",
      pageName: "footy-perfect",
    },
    {
      addName: "Add a seen match",
      closeName: "Close seen match editor",
      dialogName: "Add Seen Match",
      pageName: "footy-seen",
    },
  ]) {
    await page.goto(`/#${entry.pageName}`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: entry.addName }).click();
    const dialog = page.getByRole("dialog", { name: entry.dialogName });
    const scrollArea = dialog.locator(".legacy-dialog-scroll");
    await expect(dialog).toBeVisible();
    await expect(page.locator("body")).toHaveCSS("position", "fixed");
    expect(
      await scrollArea.evaluate((element) => {
        const event = new Event("touchmove", {
          bubbles: true,
          cancelable: true,
        });
        Object.defineProperty(event, "touches", {
          value: [{ clientY: 100 }],
        });
        return !element.dispatchEvent(event);
      }),
    ).toBe(true);
    await dialog.getByRole("button", { name: entry.closeName }).click();
    await expect(dialog).toBeHidden();
    await expect(page.locator("html")).not.toHaveClass(/has-contained-dialog/);
  }
});

/** @param {import("@playwright/test").Page} page */
async function prepareFootyFixture(page) {
  await page.route("**/data/footy-schedule.json*", async (route) => {
    await route.fulfill({
      body: JSON.stringify({
        competitionSchedules: [
          {
            competition: {
              category: "international",
              code: "UNL",
              id: "4490",
              key: "uefa nations league",
              name: "UEFA Nations League",
              priority: 1,
              season: "2098",
              source: "TheSportsDB",
              type: "INTERNATIONAL_CUP",
            },
            fixtureCount: 1,
            fixtures: [
              {
                away: "Germany",
                date: "2099-01-03",
                home: "Netherlands",
                id: "test-nations-league-match",
                isCompetitionFixture: true,
                league: "UEFA Nations League",
                leagueId: "4490",
                matchId: "test-nations-league-match",
                source: "TheSportsDB",
                status: "NS",
                time: "18:45",
                timestamp: "2099-01-03T18:45:00.000Z",
              },
            ],
          },
        ],
        generatedAt: "2098-12-31T00:00:00.000Z",
        prioritySets: [{ priorities: ["1"], set: "1" }],
        schemaVersion: 4,
        teamCatalog: [
          {
            active: true,
            badge: "",
            id: "1",
            league: "Premier League",
            name: "Arsenal",
            prettyName: "Arsenal",
            priority: "1",
          },
          {
            active: true,
            badge: "",
            id: "4",
            league: "International",
            name: "USMNT",
            prettyName: "United States Men's National Team",
            priority: "4",
          },
        ],
        teamSchedules: [
          {
            fixtures: [
              {
                away: "Chelsea",
                date: "2099-01-01",
                home: "Arsenal",
                isHome: true,
                league: "Premier League",
                matchId: "test-footy-match",
                opponent: "Chelsea",
                priority: "1",
                teamId: "1",
                teamName: "Arsenal",
                time: "10:00",
                timestamp: "2099-01-01T15:00:00.000Z",
                venue: "Test Ground",
              },
            ],
            team: {
              badge: "",
              id: "1",
              league: "Premier League",
              name: "Arsenal",
              priority: "1",
            },
          },
          {
            fixtures: [
              {
                away: "Mexico",
                date: "2099-01-02",
                home: "USMNT",
                isHome: true,
                league: "International Friendly",
                matchId: "test-usmnt-match",
                opponent: "Mexico",
                priority: "4",
                teamId: "4",
                teamName: "USMNT",
                time: "20:00",
                timestamp: "2099-01-03T01:00:00.000Z",
                venue: "Test National Stadium",
              },
            ],
            team: {
              badge: "",
              id: "4",
              league: "International",
              name: "USMNT",
              priority: "4",
            },
          },
        ],
      }),
      contentType: "application/json",
      status: 200,
    });
  });
  await page.route(
    "https://box-this-lap-rankings.boxthislap.workers.dev/api/teams*",
    async (route) => {
      await route.fulfill({
        body: JSON.stringify({
          defaultTeamIds: ["1", "4"],
          leagues: [],
          ok: true,
          teams: [
            {
              active: true,
              badge: "",
              id: "1",
              name: "Arsenal",
              prettyName: "Arsenal",
            },
            {
              active: true,
              badge: "",
              id: "4",
              name: "USMNT",
              prettyName: "United States Men's National Team",
            },
          ],
        }),
        contentType: "application/json",
        status: 200,
      });
    },
  );
}

/** @param {import("@playwright/test").Page} page */
async function prepareAuthenticatedFollowedTeams(page) {
  await page.addInitScript(() => {
    localStorage.setItem(
      "boxThisLapManagerSession",
      JSON.stringify({
        isAdmin: true,
        manager: { id: "6", displayName: "Wyatt", isAdmin: true },
        managerId: "6",
        rankingAuth: {
          accessExpiresAt: "2099-01-01T00:00:00.000Z",
          accessToken: "test-access-token",
        },
      }),
    );
  });
  await page.route(
    "https://box-this-lap-rankings.boxthislap.workers.dev/**",
    async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const corsHeaders = {
        "access-control-allow-headers":
          "authorization,content-type,x-box-this-lap-channel",
        "access-control-allow-methods": "GET,PUT,OPTIONS",
        "access-control-allow-origin": "*",
      };
      if (request.method() === "OPTIONS") {
        return route.fulfill({ headers: corsHeaders, status: 204 });
      }
      if (url.pathname === "/api/teams") {
        const extraTeams = Array.from({ length: 24 }, (_, index) => ({
          active: true,
          id: String(index + 3),
          leagues: [{ id: "test-league", name: "Test League" }],
          name: `Test Team ${String(index + 1).padStart(2, "0")}`,
          prettyName: `Test Team ${String(index + 1).padStart(2, "0")}`,
        }));
        return route.fulfill({
          body: JSON.stringify({
            defaultTeamIds: ["1"],
            leagues: [],
            ok: true,
            teams: [
              {
                active: true,
                id: "1",
                leagues: [{ id: "premier-league", name: "Premier League" }],
                name: "Arsenal",
                prettyName: "Arsenal",
              },
              {
                active: true,
                id: "2",
                leagues: [{ id: "la-liga", name: "La Liga" }],
                name: "Barcelona",
                prettyName: "FC Barcelona",
              },
              ...extraTeams,
            ],
          }),
          contentType: "application/json",
          headers: corsHeaders,
          status: 200,
        });
      }

      const selectedIds = request.method() === "PUT" ? ["1", "2"] : ["1"];
      return route.fulfill({
        body: JSON.stringify({
          ok: true,
          revision: request.method() === "PUT" ? 2 : 1,
          teams: selectedIds.map((teamId, index) => ({
            notificationsEnabled: true,
            priority: index + 1,
            teamId,
          })),
          usingDefault: false,
        }),
        contentType: "application/json",
        headers: corsHeaders,
        status: 200,
      });
    },
  );
}

test("secondary admin bundles stay off public mobile routes", async ({
  page,
}) => {
  /** @type {string[]} */
  const secondaryBundleRequests = [];
  /** @type {string[]} */
  const formulaOnePublicRequests = [];
  await page.route(
    "https://box-this-lap-rankings.boxthislap.workers.dev/**",
    (route) =>
      route.fulfill({
        body: JSON.stringify({ teams: [] }),
        contentType: "application/json",
        status: 200,
      }),
  );
  page.on("request", (request) => {
    if (/\/formulaOnePublic-[^/]+\.js$/.test(new URL(request.url()).pathname)) {
      formulaOnePublicRequests.push(request.url());
    }
    if (
      /\/(?:collectibles|draftLists|formulaOneCalculator|formulaOneQualifying|guideData|guides|platinums|trophyLog|trophyStats|youtubeInbox)-[^/]+\.js$/.test(
        new URL(request.url()).pathname,
      )
    ) {
      secondaryBundleRequests.push(request.url());
    }
  });

  await page.goto("/#footy", { waitUntil: "networkidle" });
  await expect(page.locator('[data-page="footy"]')).toHaveClass(/is-active/);

  expect(secondaryBundleRequests).toEqual([]);
  expect(formulaOnePublicRequests).toEqual([]);

  await page.goto("/#formula-1-2026-results", { waitUntil: "networkidle" });
  await expect(
    page.locator('[data-page="formula-1-2026-results"]'),
  ).toHaveClass(/is-active/);

  expect(secondaryBundleRequests).toEqual([]);
  expect(formulaOnePublicRequests).toHaveLength(1);
});

test("2025 Formula One pages load while their deferred controller downloads", async ({
  page,
}) => {
  let controllerFinished = false;
  let dataStartedBeforeControllerFinished = false;
  const mainSheet = [
    ",,Wyatt,",
    "Question,Answer,Wyatt,Points",
    "Who wins the championship?,Oscar,Lando,10",
  ].join("\n");
  const weeklySheet = [
    "Person,P1,P2,P3,Wildcard,,Person,P1,P2,P3,Wildcard Qualifying,Wildcard Race,,Person,P1,P2,P3,Wildcard Qualifying,Wildcard Race,Total",
    "Wyatt,Lando,Oscar,George,Charles,,Wyatt,1,2,3,4,5,,Wyatt,25,18,15,10,8,76",
  ].join("\n");

  await page.route("**/formulaOnePublic-*.js", async (route) => {
    const response = await route.fetch();
    await new Promise((resolve) => setTimeout(resolve, 500));
    await route.fulfill({ response });
    controllerFinished = true;
  });
  await page.route("https://docs.google.com/**", async (route) => {
    const url = route.request().url();
    if (url.includes("2PACX-1vRrushAAc96VpAzSRiZsRK0198bbc")) {
      dataStartedBeforeControllerFinished ||= !controllerFinished;
      await route.fulfill({ body: mainSheet, contentType: "text/csv" });
      return;
    }
    if (url.includes("2PACX-1vR4JBp8m58prqFPqifgHB0xS7y")) {
      await route.fulfill({ body: weeklySheet, contentType: "text/csv" });
      return;
    }
    await route.fulfill({ body: "", contentType: "text/csv" });
  });
  await page.route(
    "https://box-this-lap-rankings.boxthislap.workers.dev/**",
    (route) =>
      route.fulfill({
        body: JSON.stringify({ teams: [] }),
        contentType: "application/json",
        status: 200,
      }),
  );

  await page.goto("/#formula-1-2025-questions", { waitUntil: "networkidle" });
  await expect(page.getByText("Who wins the championship?")).toBeVisible();
  expect(dataStartedBeforeControllerFinished).toBe(true);

  await page.evaluate(() => {
    window.location.hash = "formula-1-2025-weekly";
  });
  await expect(
    page.locator("#formula-one-2025-weekly-round-select"),
  ).toBeVisible();
  await expect(page.locator("#formula-one-2025-weekly-list")).not.toContainText(
    "Loading",
  );

  await page.evaluate(() => {
    window.location.hash = "formula-1-2025-results";
  });
  await expect(page.locator("#formula-one-2025-results-rows")).toContainText(
    "Wyatt",
  );
});

test("authenticated YouTube route loads its deferred controller", async ({
  page,
}) => {
  /** @type {string[]} */
  const controllerRequests = [];
  /** @type {string[]} */
  const pageErrors = [];
  page.on("request", (request) => {
    if (/\/youtubeInbox-[^/]+\.js$/.test(new URL(request.url()).pathname)) {
      controllerRequests.push(request.url());
    }
  });
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await prepareAuthenticatedSecondaryRoutes(page);

  await page.goto("/#youtube", { waitUntil: "networkidle" });

  await expect(page.locator('[data-page="youtube"]')).toHaveClass(/is-active/);
  await expect(page.locator(".youtube-toolbar")).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "All caught up" }),
  ).toBeVisible();
  await expect(page.locator("[data-youtube-priority]")).toHaveAttribute(
    "data-floating-control",
    "",
  );
  await expect(
    page.locator(".youtube-priority-filter > .floating-label"),
  ).toHaveText("Priority");
  expect(controllerRequests).toHaveLength(1);
  expect(pageErrors).toEqual([]);
});

test("authenticated Guides render in React and Draft List loads its deferred controller", async ({
  page,
}) => {
  await prepareAuthenticatedSecondaryRoutes(page);

  await page.goto("/#guides", { waitUntil: "networkidle" });
  await expect(page.locator('[data-page="guides"]')).toHaveClass(/is-active/);
  await expect(page.locator(".guides-grid")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Guides" })).toBeVisible();

  await page.goto("/#draft-list", { waitUntil: "networkidle" });
  await expect(page.locator('[data-page="draft-list"]')).toHaveClass(
    /is-active/,
  );
  await expect(page.getByRole("heading", { name: "Draft List" })).toBeVisible();
  await expect(page.locator("#draft-list-items")).toBeVisible();
});

test("Formula One admin loads its deferred calculation engine", async ({
  page,
}) => {
  /** @type {string[]} */
  const calculationBundleRequests = [];
  /** @type {string[]} */
  const pageErrors = [];
  page.on("request", (request) => {
    if (
      /\/formulaOneQualifying-[^/]+\.js$/.test(new URL(request.url()).pathname)
    ) {
      calculationBundleRequests.push(request.url());
    }
  });
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await prepareAuthenticatedSecondaryRoutes(page);
  await page.route(
    "https://box-this-lap-formula-one.boxthislap.workers.dev/**",
    async (route) => {
      const url = new URL(route.request().url());
      const body =
        url.pathname === "/api/admin/seasons"
          ? { seasons: [{ year: 2026 }] }
          : {
              drivers: [],
              picks: [],
              results: [],
              rounds: [],
              sessions: [],
              year: 2026,
            };
      await route.fulfill({
        body: JSON.stringify(body),
        contentType: "application/json",
        status: 200,
      });
    },
  );

  await page.goto("/#formula-1-2026-manage", { waitUntil: "networkidle" });

  await expect(page.locator('[data-page="formula-1-2026-manage"]')).toHaveClass(
    /is-active/,
  );
  expect(calculationBundleRequests).toHaveLength(1);
  expect(pageErrors).toEqual([]);
});

test("signed-in managers submit Formula One weekly choices on-site", async ({
  browserName,
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      "boxThisLapManagerSession",
      JSON.stringify({
        isAdmin: true,
        manager: { id: "6", displayName: "Wyatt", isAdmin: true },
        managerId: "6",
        rankingAuth: {
          accessExpiresAt: "2099-01-01T00:00:00.000Z",
          accessToken: "test-access-token",
        },
      }),
    );
  });
  /** @type {null | Record<string, string | number>} */
  let entry = null;
  let submissionReceived = false;
  const weeklyData = () => ({
    drivers: [
      {
        active: 1,
        constructor_name: "McLaren",
        display_name: "Lando Norris",
        driver_id: "norris",
      },
      {
        active: 1,
        constructor_name: "Mercedes",
        display_name: "George Russell",
        driver_id: "russell",
      },
      {
        active: 1,
        constructor_name: "Ferrari",
        display_name: "Charles Leclerc",
        driver_id: "leclerc",
      },
      {
        active: 1,
        constructor_name: "Williams",
        display_name: "Carlos Sainz",
        driver_id: "sainz",
      },
    ],
    entries: entry ? [entry] : [],
    pastEntries: [
      {
        entry_status: "submitted",
        manager_id: "2",
        p1_driver_id: "norris",
        p2_driver_id: "russell",
        p3_driver_id: "leclerc",
        round: 3,
        wildcard_driver_id: "sainz",
        year: 2026,
      },
      {
        entry_status: "submitted",
        manager_id: "3",
        p1_driver_id: "russell",
        p2_driver_id: "norris",
        p3_driver_id: "sainz",
        round: 3,
        wildcard_driver_id: "leclerc",
        year: 2026,
      },
    ],
    pastResults: [
      {
        id: 3,
        name: "Bahrain Grand Prix",
        optimal: {
          picks: {
            p1: "Lando Norris",
            p2: "George Russell",
            p3: "Charles Leclerc",
            wildcard: "Carlos Sainz",
          },
          positions: {
            p1: 1,
            p2: 2,
            p3: 3,
            wildcardQualifying: 6,
            wildcardRace: 5,
          },
          points: {
            p1: 60,
            p2: 50,
            p3: 50,
            wildcardQualifying: 115,
            wildcardRace: 135,
          },
          total: 410,
        },
        entries: [
          {
            managerId: "2",
            picks: {
              p1: "Lando Norris",
              p2: "George Russell",
              p3: "Charles Leclerc",
              wildcard: "Carlos Sainz",
            },
            positions: {
              p1: 1,
              p2: 2,
              p3: 3,
              wildcardQualifying: 6,
              wildcardRace: 5,
            },
            points: {
              p1: 60,
              p2: 50,
              p3: 50,
              wildcardQualifying: 115,
              wildcardRace: 135,
            },
            total: 410,
          },
          {
            managerId: "3",
            picks: {
              p1: "George Russell",
              p2: "Lando Norris",
              p3: "Carlos Sainz",
              wildcard: "Charles Leclerc",
            },
            positions: {
              p1: 2,
              p2: 1,
              p3: 5,
              wildcardQualifying: 3,
              wildcardRace: 3,
            },
            points: {
              p1: 25,
              p2: 25,
              p3: 0,
              wildcardQualifying: 180,
              wildcardRace: 180,
            },
            total: 410,
          },
        ],
      },
    ],
    ok: true,
    roundDrivers: [],
    rounds: [
      {
        deadline_at: "2099-04-01T05:00:00.000Z",
        is_open: 1,
        name: "Japanese Grand Prix",
        round: 1,
        year: 2026,
      },
      {
        deadline_at: "2099-03-07T05:00:00.000Z",
        is_open: 1,
        name: "Australian Grand Prix",
        round: 2,
        year: 2026,
      },
      {
        deadline_at: "2026-03-01T05:00:00.000Z",
        is_open: 0,
        name: "Bahrain Grand Prix",
        round: 3,
        year: 2026,
      },
    ],
    year: 2026,
  });
  await page.route("https://docs.google.com/**", (route) =>
    route.fulfill({ body: "", contentType: "text/csv", status: 200 }),
  );
  await page.route(
    "https://box-this-lap-rankings.boxthislap.workers.dev/**",
    (route) =>
      route.fulfill({
        body: JSON.stringify({ ok: true, teams: [] }),
        contentType: "application/json",
        status: 200,
      }),
  );
  await page.route(
    "https://box-this-lap-formula-one.boxthislap.workers.dev/**",
    async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const corsHeaders = {
        "access-control-allow-headers": "authorization,content-type",
        "access-control-allow-methods": "GET,POST,PUT,OPTIONS",
        "access-control-allow-origin": "*",
      };
      if (request.method() === "OPTIONS") {
        return route.fulfill({ headers: corsHeaders, status: 204 });
      }
      if (
        request.method() === "POST" &&
        url.pathname.endsWith("/drivers/refresh")
      ) {
        return route.fulfill({
          body: JSON.stringify({ drivers: [], ok: true }),
          contentType: "application/json",
          headers: corsHeaders,
          status: 200,
        });
      }
      if (request.method() === "PUT" && /\/picks\/\d+$/.test(url.pathname)) {
        submissionReceived = true;
        entry = {
          entry_status: "submitted",
          manager_id: "6",
          p1_driver_id: "norris",
          p2_driver_id: "russell",
          p3_driver_id: "leclerc",
          round: 2,
          submitted_at: "2099-03-01T12:00:00.000Z",
          wildcard_driver_id: "sainz",
          year: 2026,
        };
        return route.fulfill({
          body: JSON.stringify({ entry, ok: true }),
          contentType: "application/json",
          headers: corsHeaders,
          status: 200,
        });
      }
      const isWeeklyRead = url.pathname.endsWith("/weekly/me");
      const isAdminWeeklyRead = url.pathname.endsWith(
        "/api/admin/seasons/2026/weekly",
      );
      const managerData = weeklyData();
      const body = isWeeklyRead
        ? managerData
        : isAdminWeeklyRead
          ? {
              ...managerData,
              entries: [
                { entry_status: "draft", round: 2, year: 2026 },
                ...managerData.pastEntries,
                ...(entry ? [entry] : []),
              ],
              scores: [],
            }
          : { drivers: [], ok: true };
      return route.fulfill({
        body: JSON.stringify(body),
        contentType: "application/json",
        headers: corsHeaders,
        status: 200,
      });
    },
  );

  await page.goto("/#manager-hub", { waitUntil: "domcontentloaded" });
  await page.getByText("Notifications", { exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Australian Grand Prix weekly choices" }),
  ).toBeVisible();

  await page.goto("/#formula-1-2026-weekly", { waitUntil: "domcontentloaded" });
  const form = page.locator("[data-formula-one-manager-picks]");
  await expect(form).toBeVisible();
  await expect(form.locator("[data-formula-one-manager-round]")).toHaveValue(
    "2",
  );
  await form.getByRole("button", { name: "Edit all manager choices" }).click();
  const roundEditor = page.locator(".formula-one-manager-round-editor");
  await expect(
    roundEditor.getByRole("heading", { name: "Manager Choices" }),
  ).toBeVisible();
  await expect(
    roundEditor.locator("[data-formula-one-admin-picks]"),
  ).toHaveCount(6);
  await expect(roundEditor.getByText("Manager", { exact: true })).toHaveCount(
    0,
  );
  await form.getByRole("button", { name: "Stop editing round" }).click();
  await expect(form.getByText("Deadline", { exact: true })).toBeVisible();
  await expect(form.getByText(/Eastern Time/i)).toHaveCount(0);
  await expect(form.locator(".formula-one-manager-deadline strong")).toHaveText(
    /E[DS]T$/,
  );
  await expect(
    form.locator('select[name="wildcardDriverId"] option'),
  ).toHaveText(["Choose driver", "Carlos Sainz"]);
  await form.locator("[data-formula-one-manager-round]").selectOption("3");
  const pastChoices = page.locator(".formula-one-manager-past-choices");
  await expect(
    pastChoices.getByRole("heading", { name: "Manager Results" }),
  ).toBeVisible();
  await expect(
    pastChoices.getByRole("heading", { name: "Best Picks" }),
  ).toBeVisible();
  await expect(pastChoices.locator("article")).toHaveCount(2);
  await expect(pastChoices).toContainText("Lando Norris");
  await expect(pastChoices).toContainText("George Russell");
  await expect(pastChoices).toContainText("410 points");
  await expect(pastChoices).toContainText("250 pts");
  await form.getByRole("button", { name: "Edit all manager choices" }).click();
  await expect(
    roundEditor.locator('select[name="p1DriverId"]').first(),
  ).toBeEnabled();
  await form.getByRole("button", { name: "Stop editing round" }).click();
  await form.locator("[data-formula-one-manager-round]").selectOption("2");
  // Playwright WebKit cannot fulfill this cross-origin PUT reliably, but it
  // still verifies the complete mobile entry UI and wildcard filter above.
  if (browserName === "webkit") return;
  await expect(
    form.getByRole("button", { name: "Edit all manager choices" }),
  ).toBeVisible();
  await form.getByRole("button", { name: "Edit all manager choices" }).click();
  const adminEntry = roundEditor.locator(
    '[data-formula-one-admin-picks]:has(input[name="managerId"][value="6"])',
  );
  await adminEntry.locator('select[name="p1DriverId"]').selectOption("norris");
  await adminEntry.locator('select[name="p2DriverId"]').selectOption("russell");
  await adminEntry.locator('select[name="p3DriverId"]').selectOption("leclerc");
  await adminEntry
    .locator('select[name="wildcardDriverId"]')
    .selectOption("sainz");
  await adminEntry.getByRole("button", { name: "Submit choices" }).click();

  await expect(form.getByText("Manager choices saved.")).toBeVisible();
  await expect(
    form.getByRole("button", { name: "Stop editing round" }),
  ).toBeVisible();
  expect(submissionReceived).toBe(true);
});

test("Formula One calculator loads its complete deferred controller", async ({
  page,
}) => {
  /** @type {string[]} */
  const controllerRequests = [];
  /** @type {string[]} */
  const pageErrors = [];
  page.on("request", (request) => {
    if (
      /\/formulaOneCalculator-[^/]+\.js$/.test(new URL(request.url()).pathname)
    ) {
      controllerRequests.push(request.url());
    }
  });
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.route(
    "https://box-this-lap-formula-one.boxthislap.workers.dev/api/seasons/2026/calculator",
    async (route) => {
      await route.fulfill({
        body: JSON.stringify({
          currentTotals: { "Alex A": 150, "Blake B": 75, "Casey C": 49 },
          driversToWatch: ["Alex A", "Blake B", "Casey C"],
          raceOptions: [
            { position: "1", points: 25 },
            { position: "2", points: 18 },
            { position: "<10", points: 0 },
          ],
          rounds: [
            {
              id: 1,
              name: "Round 1",
              complete: true,
              pointsByDriver: { "Alex A": 150, "Blake B": 75, "Casey C": 49 },
            },
            { id: 2, name: "Round 2", complete: false, pointsByDriver: {} },
          ],
          sprintOptions: [
            { position: "1", points: 8 },
            { position: "2", points: 7 },
            { position: "<8", points: 0 },
          ],
          sprintRounds: [
            { id: 2, name: "Round 2", complete: false, pointsByDriver: {} },
          ],
        }),
        contentType: "application/json",
        status: 200,
      });
    },
  );
  await page.route(
    "https://box-this-lap-rankings.boxthislap.workers.dev/**",
    (route) =>
      route.fulfill({
        body: JSON.stringify({ teams: [] }),
        contentType: "application/json",
        status: 200,
      }),
  );

  await page.goto("/#formula-1-2026-calculator", { waitUntil: "networkidle" });
  await expect(
    page.locator('[data-page="formula-1-2026-calculator"]'),
  ).toHaveClass(/is-active/);
  await expect(
    page.getByRole("heading", { name: "Points calculator" }),
  ).toBeVisible();
  const tableWrap = page.locator(".formula-one-calculator-table-wrap");
  expect(
    await tableWrap.evaluate(
      (element) => element.scrollHeight <= element.clientHeight + 1,
    ),
  ).toBe(true);
  const resetButton = page.getByRole("button", { name: "Reset" });
  const filterButton = page.getByRole("button", {
    name: "Show driver filters",
  });
  const [resetBounds, filterBounds] = await Promise.all([
    resetButton.boundingBox(),
    filterButton.boundingBox(),
  ]);
  expect(Math.abs((resetBounds?.y ?? 0) - (filterBounds?.y ?? 0))).toBeLessThan(
    2,
  );
  expect(resetBounds?.x ?? 0).toBeLessThan(filterBounds?.x ?? 0);
  const firstDriver = page
    .locator(".formula-one-calculator-table tbody tr")
    .first()
    .locator("th");
  await page.getByRole("button", { name: /Current/ }).click();
  await expect(firstDriver).toContainText("Casey C");
  await page.getByRole("button", { name: /Projected/ }).click();
  await expect(firstDriver).toContainText("Alex A");
  await page.getByRole("button", { name: "Expanded" }).click();
  const position = page
    .locator('[data-formula-one-calculator-position][data-event-type="race"]')
    .first();
  await position.selectOption("1");
  await expect(
    page.locator(".formula-one-calculator-projected").first(),
  ).toContainText("175");
  await page.getByRole("button", { name: "Simple" }).click();
  await page.getByRole("button", { name: "Expanded" }).click();
  await expect(
    page
      .locator('[data-formula-one-calculator-position][data-event-type="race"]')
      .first(),
  ).toHaveValue("1");
  const storedState = await page.evaluate(() =>
    localStorage.getItem("boxthislap-formula-one-calculator-2026"),
  );
  expect(storedState).toContain('"race:2:Alex A":"1"');
  await page.getByRole("button", { name: "Show driver filters" }).click();
  await page.getByRole("button", { name: "Only Protagonists" }).click();
  await expect(
    page.locator("[data-formula-one-calculator-filter]:checked"),
  ).toHaveCount(2);
  await expect(
    page.locator('[data-formula-one-calculator-filter][data-driver="Casey C"]'),
  ).not.toBeChecked();
  await page.getByRole("button", { name: "Reset" }).click();
  await expect(page.getByRole("button", { name: "Simple" })).toHaveClass(
    /is-active/,
  );
  await expect(
    page.locator("[data-formula-one-calculator-filter]:checked"),
  ).toHaveCount(3);
  expect(
    await page.evaluate(() =>
      localStorage.getItem("boxthislap-formula-one-calculator-2026"),
    ),
  ).toBeNull();
  expect(controllerRequests).toHaveLength(1);
  expect(pageErrors).toEqual([]);
});

/** @param {import("@playwright/test").Page} page */
async function prepareAuthenticatedSecondaryRoutes(page) {
  await page.addInitScript(() => {
    localStorage.setItem(
      "boxThisLapManagerSession",
      JSON.stringify({
        isAdmin: true,
        manager: { id: "6", displayName: "Wyatt", isAdmin: true },
        managerId: "6",
        rankingAuth: {
          accessExpiresAt: "2099-01-01T00:00:00.000Z",
          accessToken: "test-access-token",
        },
      }),
    );
    localStorage.setItem("boxThisLapYouTubeSession", "test-token");
  });
  await page.route("https://docs.google.com/**", async (route) => {
    await route.fulfill({
      body: [
        "ID,Display Name,YouTube Channel ID,Priority,IsRemoved",
        "1,Test Channel,test-channel,1,FALSE",
        "Priority,Description,Filter,,",
        "1,Priority 1,,1,",
      ].join("\n"),
      contentType: "text/csv",
      status: 200,
    });
  });
  await page.route(
    "https://box-this-lap-youtube.boxthislap.workers.dev/**",
    async (route) => {
      const url = new URL(route.request().url());
      const body = url.pathname.includes("playlists")
        ? { playlists: [] }
        : { lastSyncAt: "", videos: [] };
      await route.fulfill({
        body: JSON.stringify(body),
        contentType: "application/json",
        status: 200,
      });
    },
  );
  await page.route(
    "https://box-this-lap-rankings.boxthislap.workers.dev/**",
    async (route) => {
      await route.fulfill({
        body: JSON.stringify({ items: [], ok: true, sheets: [], teams: [] }),
        contentType: "application/json",
        status: 200,
      });
    },
  );
  await page.route(
    "https://box-this-lap-guides.boxthislap.workers.dev/**",
    async (route) => {
      await route.fulfill({
        body: JSON.stringify({ ok: true, progress: [] }),
        contentType: "application/json",
        status: 200,
      });
    },
  );
}

test("Formula 1 Questions owns In Progress filtering and individual selections in React", async ({
  page,
}) => {
  const rows = [
    ["", "", "Jonathan", ""],
    ["Question", "Answer", "Bet", "Points"],
    ["Who will be World Drivers Champion?", "", "Lando Norris", "0"],
    [
      "Which drivers will finish on the podium this season?",
      "",
      "Lando Norris",
      "0",
    ],
    ...Array.from({ length: 7 }, (_, index) => [
      `Question ${index + 3}`,
      "",
      "",
      "0",
    ]),
    ["What will the final championship order be?", "", "", "0"],
  ];
  const csv = rows
    .map((row) =>
      row.map((value) => `"${value.replaceAll('"', '""')}"`).join(","),
    )
    .join("\n");
  await page.route(
    "https://docs.google.com/spreadsheets/d/e/2PACX-1vSB*/pub*",
    (route) => route.fulfill({ contentType: "text/csv", body: csv }),
  );
  await page.route("**/api/seasons/2026/questions", (route) =>
    route.fulfill({
      json: {
        ok: true,
        questions: rows.slice(2).map((row, index) => ({
          id: `question-${index + 1}`,
          number: index + 1,
          question: row[0],
          answer: row[1],
          bets: [{ manager: "Jonathan", bet: row[2], points: Number(row[3]) }],
        })),
        standings: [],
      },
    }),
  );
  await page.route("**/api/seasons/2026/questions/progress", (route) =>
    route.fulfill({
      json: {
        ok: true,
        completedRounds: 1,
        counts: { podiums: { "Lando Norris": 1 } },
        drivers: [
          {
            id: "norris",
            name: "Lando Norris",
            rank: 1,
            points: 25,
            starting: true,
            laps: 50,
          },
        ],
        constructors: [],
        rounds: [],
        teammatePairs: [],
      },
    }),
  );
  await page.goto("/#formula-1-2026-questions", {
    waitUntil: "domcontentloaded",
  });
  const questions = page.locator('[data-page="formula-1-2026-questions"]');
  const select = questions.getByRole("combobox", { name: "Question" });
  await expect(select).toHaveValue("in-progress");
  await expect(
    questions.getByRole("heading", {
      name: "Who will be World Drivers Champion?",
    }),
  ).toBeVisible();
  await expect(
    questions.getByRole("heading", {
      name: "What will the final championship order be?",
    }),
  ).toHaveCount(0);
  await expect(
    questions.getByText(
      "Season to date · approved session results and recorded awards.",
    ),
  ).toHaveCount(0);
  await questions.getByRole("searchbox", { name: "Filter" }).fill("podium");
  await expect(
    questions.getByRole("heading", {
      name: "Which drivers will finish on the podium this season?",
    }),
  ).toBeVisible();
  await expect(
    questions.getByRole("heading", {
      name: "Who will be World Drivers Champion?",
    }),
  ).toHaveCount(0);
  await select.selectOption("question-10");
  await expect(questions.getByRole("searchbox")).toHaveValue("");
  await expect(
    questions.getByRole("heading", {
      name: "What will the final championship order be?",
    }),
  ).toBeVisible();
  await select.selectOption("");
  await expect(
    questions.locator("#formula-one-2026-question-list article"),
  ).toHaveCount(10);
  const viewport = await page.evaluate(() => ({
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }));
  expect(viewport.scrollWidth).toBeLessThanOrEqual(viewport.clientWidth + 1);
});
