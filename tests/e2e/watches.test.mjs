import { expect, test } from "@playwright/test";
const watch = {
  id: "watch",
  brand: "Example",
  name: "Automatic with a longer model name",
  reference: "Reference 12345",
  image: "https://cdn.thewatchpages.com/test/watch-front.jpg",
  url: "https://www.thewatchpages.com/watches/example-watch",
  price: 1234,
};
/** @param {import('@playwright/test').Page} page */
async function setup(page) {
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
  let galleryCalls = 0;
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/data/watches.json"))
      return route.fulfill({
        json: {
          count: 2,
          updatedAt: "2027-01-01",
          items: [
            watch,
            {
              ...watch,
              id: "second",
              name: "Classic",
              url: "https://www.thewatchpages.com/watches/second-watch",
            },
          ],
        },
      });
    if (url.pathname === "/api/watches/labels")
      return route.fulfill({
        json: {
          ok: true,
          labels: [
            {
              id: "label",
              name: "A longer label for watches to save for later",
            },
          ],
          entries: [],
        },
      });
    if (url.pathname.startsWith("/api/watches/gallery/")) {
      galleryCalls++;
      return route.fulfill({
        json: {
          ok: true,
          images: [
            watch.image,
            "https://cdn.thewatchpages.com/test/watch-back.jpg",
            "https://cdn.thewatchpages.com/test/watch-side.jpg",
          ],
        },
      });
    }
    if (url.hostname === "cdn.thewatchpages.com")
      return route.fulfill({
        contentType: "image/svg+xml",
        body: `<svg xmlns="http://www.w3.org/2000/svg" width="280" height="280" viewBox="0 0 280 280"><rect width="280" height="280" fill="#fff"/><rect x="110" y="8" width="60" height="264" rx="10" fill="#283d4c"/><circle cx="140" cy="140" r="66" fill="#b8bec3"/><circle cx="140" cy="140" r="58" fill="${url.pathname.includes("back") ? "#728892" : "#1b2936"}"/><path d="M140 96v44l30 15" fill="none" stroke="white" stroke-width="3"/></svg>`,
      });
    if (url.origin === "http://127.0.0.1:4173") return route.continue();
    if (url.hostname === "docs.google.com")
      return route.fulfill({
        contentType: "text/csv",
        body: "ID,Manager ID,Name,Display Name,IsActive,Is Admin\n6,6,Wyatt,Wyatt,TRUE,TRUE",
      });
    if (url.hostname === "script.google.com")
      return route.fulfill({ contentType: "text/javascript", body: "" });
    return route.fulfill({
      json: {
        ok: true,
        initialized: true,
        managers: [{ id: "6", name: "Wyatt", isAdmin: true }],
        items: [],
        sheets: [],
        records: [],
      },
    });
  });
  await page.goto("/#watches");
  await expect(
    page.getByRole("heading", { name: "Watches", exact: true }),
  ).toBeVisible();
  return () => galleryCalls;
}
for (const width of [320, 375, 1280]) {
  test(`watch feed gallery is swipeable and contained at ${width}px`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    const calls = await setup(page);
    const card = page
      .locator("article")
      .filter({
        has: page.getByRole("link", {
          name: `${watch.brand} ${watch.name}`,
          exact: true,
        }),
      })
      .first();
    await expect(card).toBeVisible();
    expect(calls()).toBe(0);
    const surface = card.getByLabel("Swipe or use arrow keys to browse photos");
    await surface.scrollIntoViewIfNeeded();
    const box = await surface.boundingBox();
    if (!box) throw new Error("Missing gallery");
    if (testInfo.project.name === "mobile-chrome" && width === 375) {
      const touch = await page.context().newCDPSession(page);
      await touch.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x: box.x + box.width * 0.8, y: box.y + 100 }],
      });
      for (let step = 1; step <= 8; step++)
        await touch.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: [
            { x: box.x + box.width * (0.8 - step * 0.075), y: box.y + 100 },
          ],
        });
      await touch.send("Input.dispatchTouchEvent", {
        type: "touchEnd",
        touchPoints: [],
      });
      await touch.detach();
    } else {
      await page.mouse.move(box.x + box.width * 0.8, box.y + 100);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width * 0.2, box.y + 100, { steps: 8 });
      await page.mouse.up();
    }
    await expect(card.getByText("2 / 3", { exact: true })).toBeVisible();
    await expect(card.getByRole("img")).toHaveAttribute("src", /watch-back/);
    await card.getByRole("button", { name: /^Next photo/ }).click();
    await expect(card.getByText("3 / 3", { exact: true })).toBeVisible();
    expect(calls()).toBe(1);
    expect(page.url()).toContain("#watches");
    await expect(card.getByRole("link")).toHaveAttribute("href", watch.url);
    await card.locator("summary").click();
    await expect(card.getByRole("checkbox")).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await page.screenshot({
      path: testInfo.outputPath(`watch-feed-${width}.png`),
      fullPage: true,
      scale: "css",
    });
  });
}
test("gallery errors preserve the watch card and allow retry", async ({
  page,
}) => {
  await setup(page);
  const card = page.locator("article").first();
  await page.route("**/api/watches/gallery/*", (route) =>
    route.fulfill({ status: 502, json: { ok: false, error: "Unavailable" } }),
  );
  await card.getByRole("button", { name: /^Next photo/ }).click();
  await expect(card.getByText("Photos unavailable.")).toBeVisible();
  await expect(card.getByRole("img")).toHaveAttribute("src", watch.image);
  await page.unroute("**/api/watches/gallery/*");
  await card.getByRole("button", { name: "Retry photos" }).click();
  await expect(card.getByText("2 / 3", { exact: true })).toBeVisible();
});
