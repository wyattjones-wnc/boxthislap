import { expect, test } from "@playwright/test";
import { DATASETS } from "../../modules/cloudUsage.js";
function fixture({ unavailable = false, stale = false } = {}) {
  const snapshot = {
    version: 1,
    sampledAt: new Date(Date.now() - (stale ? 86400000 : 0)).toISOString(),
    periods: {},
    datasets:
      /** @type {Record<string, import("../../modules/cloudUsage.js").UsageDataset>} */ ({}),
    inventories:
      /** @type {Record<string, {status: string; resources: {id: string; name: string}[]}>} */ ({}),
    repository: {
      resources: [
        {
          kind: "worker",
          name: "box-this-lap-footy-push",
          config: "workers/footy-push/wrangler.toml",
          scheduled: true,
        },
      ],
      workflows: [{ name: "update-cloud-usage.yml", scheduled: false }],
    },
  };
  for (const period of ["today", "month"])
    for (const [id, definition] of Object.entries(DATASETS)) {
      if (definition.storage && period === "month") continue;
      snapshot.datasets[`${period}.${id}`] = {
        status:
          unavailable && period === "today" && id === "kv"
            ? "unavailable"
            : "ok",
        storage: Boolean(definition.storage),
        rows: [
          {
            dimensions: {
              resource:
                "A very long resource name to verify readable responsive cloud metrics",
              actionType: id === "r2" ? "GetObject" : "read",
            },
            sum: definition.storage
              ? undefined
              : {
                  requests: period === "today" ? 1000 : 5000,
                  errors: 0,
                  cpuTimeUs: 12000,
                  rowsRead: 4000,
                  rowsWritten: 20,
                  duration: 0.5,
                  storageReadUnits: 0,
                  storageWriteUnits: 0,
                },
            max: definition.storage
              ? {
                  payloadSize: 200000000,
                  databaseSizeBytes: 5000000,
                  byteCount: 1000,
                  storedBytes: 10000,
                }
              : undefined,
          },
        ],
        ...(unavailable && id === "kv"
          ? { error: "Permission unavailable" }
          : {}),
      };
    }
  for (const kind of ["workers", "d1", "r2", "kv", "durableObjects"])
    snapshot.inventories[kind] = {
      status: "ok",
      resources: [{ id: kind, name: `${kind} resource` }],
    };
  return {
    ok: true,
    snapshot,
    imageBudget: {
      status: "ok",
      value: {
        storage: 200000000,
        reads: 2000,
        writes: 50,
        daily: 2000,
        config: {
          enabled: true,
          initialized: true,
          storageLimit: 512000000,
          readLimit: 100000,
          writeLimit: 2500,
        },
      },
    },
  };
}
/** @param {import('@playwright/test').Page} page */
async function setup(
  page,
  { admin = true, unavailable = false, stale = false, failure = false } = {},
) {
  await page.addInitScript((isAdmin) => {
    localStorage.setItem(
      "boxThisLapManagerSession",
      JSON.stringify({
        isAdmin,
        manager: {
          id: isAdmin ? "6" : "8",
          displayName: isAdmin ? "Wyatt" : "Viewer",
          isAdmin,
        },
        managerId: isAdmin ? "6" : "8",
        rankingAuth: {
          accessExpiresAt: "2099-01-01T00:00:00Z",
          accessToken: "test",
        },
      }),
    );
    /** @type {Window & {boxThisLapGetManagerAccessToken?: () => Promise<string>}} */ (
      window
    ).boxThisLapGetManagerAccessToken = async () => "test";
  }, admin);
  const counts = { get: 0, post: 0, otherCloud: 0 };
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin === "http://127.0.0.1:4173") return route.continue();
    if (url.pathname === "/api/cloud-usage") {
      if (route.request().method() === "POST") {
        counts.post++;
        return route.fulfill({
          status: 202,
          json: {
            ok: true,
            queued: true,
            nextRefreshAt: new Date(Date.now() + 900000).toISOString(),
          },
        });
      }
      counts.get++;
      return failure
        ? route.fulfill({
            status: 503,
            json: { error: "Usage snapshot unavailable" },
          })
        : route.fulfill({ json: fixture({ unavailable, stale }) });
    }
    if (url.pathname.startsWith("/api/images/")) counts.otherCloud++;
    if (url.pathname === "/api/images/budget")
      return route.fulfill({ json: fixture().imageBudget.value });
    return route.fulfill({
      json: {
        ok: true,
        items: [],
        games: [],
        managers: [],
        notes: [],
        rosters: [],
        presets: [],
        files: [],
        contents: [],
        content: [],
      },
    });
  });
  return counts;
}
test("admin home opens account usage with all service coverage and no editor API work", async ({
  page,
}, testInfo) => {
  const calls = await setup(page);
  await page.goto("/#the-monster-maniac");
  await page.getByRole("link", { name: /^Cloud usage/ }).click();
  await expect(page).toHaveURL(/#image-editor\?usage=1$/);
  await expect(
    page.getByRole("heading", { name: "Cloud usage", exact: true }),
  ).toBeVisible();
  for (const name of [
    "Workers",
    "D1",
    "R2",
    "KV",
    "Durable Objects",
    "Shared image guard",
  ])
    await expect(
      page.getByRole("heading", { name, exact: true }),
    ).toBeVisible();
  await expect(
    page.getByText("Within configured image caps", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Legacy daily operations", { exact: true }),
  ).toHaveCount(0);
  const workers = page
    .getByRole("heading", { name: "Workers", exact: true })
    .locator("..");
  await expect(workers.locator("dd").first()).toContainText("1,000");
  await page.getByLabel("Period", { exact: true }).selectOption("month");
  await expect(workers.locator("dd").first()).toHaveText("5,000");
  expect(calls.get).toBe(1);
  expect(calls.otherCloud).toBe(0);
  for (const width of [320, 375, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.screenshot({
      path: testInfo.outputPath(`cloud-usage-${width}.png`),
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
  await page.getByText("Coverage & resources", { exact: true }).click();
  await expect(page.getByText("today.workers", { exact: true })).toBeVisible();
  await expect(
    page.getByText("workers resource", { exact: true }),
  ).toBeVisible();
  await page.getByText("Operations by resource", { exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Workers · workers", exact: true }),
  ).toBeVisible();
});
test("unavailable and stale metrics remain explicit instead of showing zero usage", async ({
  page,
}) => {
  await setup(page, { unavailable: true, stale: true });
  await page.goto("/#image-editor?usage=1");
  await expect(page.getByText(/Stale snapshot ·/)).toBeVisible();
  const kv = page
    .getByRole("heading", { name: "KV", exact: true })
    .locator("..");
  await expect(kv.locator("dd").first()).toHaveText("Unavailable");
  await expect(page.getByText(/Coverage gaps:/i)).toBeVisible();
});
test("snapshot failures have a recovery action without automatic retry", async ({
  page,
}) => {
  const calls = await setup(page, { failure: true });
  await page.goto("/#image-editor?usage=1");
  await expect(page.getByRole("alert")).toHaveText(
    "Usage snapshot unavailable",
  );
  expect(calls.get).toBe(1);
  await page
    .getByRole("button", { name: "Reload snapshot", exact: true })
    .click();
  await expect.poll(() => calls.get).toBe(2);
});
test("manual refresh makes one dispatch and one delayed snapshot read with no continuing polling", async ({
  page,
}) => {
  const calls = await setup(page);
  await page.clock.install();
  await page.goto("/#image-editor?usage=1");
  await expect(
    page.getByRole("heading", { name: "Workers", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Update metrics", exact: true })
    .click();
  await expect(
    page.getByText("Update requested. Reload the snapshot shortly.", {
      exact: true,
    }),
  ).toBeVisible();
  expect(calls.post).toBe(1);
  expect(calls.get).toBe(1);
  await page.clock.fastForward(61000);
  await expect.poll(() => calls.get).toBe(2);
  await page.clock.fastForward(300000);
  expect(calls.get).toBe(2);
});
test("non-admin sessions never request account usage", async ({ page }) => {
  const calls = await setup(page, { admin: false });
  await page.goto("/#image-editor?usage=1");
  await page.waitForLoadState("networkidle");
  await expect(
    page.getByRole("heading", { name: "Cloud usage", exact: true }),
  ).toHaveCount(0);
  expect(calls.get).toBe(0);
  expect(calls.post).toBe(0);
});

test("opening usage preserves an existing local image project", async ({
  page,
}) => {
  await setup(page);
  await page.goto("/#image-editor");
  const editor = page.locator("[data-image-editor]");
  await expect(editor).toBeVisible();
  await editor.getByText("Canvas size & background", { exact: true }).click();
  await editor.getByLabel("Canvas width", { exact: true }).fill("80");
  await editor
    .getByRole("button", { name: "Resize canvas", exact: true })
    .click();
  await page.getByText("Cloud usage and hard stops", { exact: true }).click();
  await page
    .getByRole("link", { name: "Account-wide Cloudflare usage", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Cloud usage", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("link", { name: "Manage image limits", exact: true })
    .click();
  await expect(editor).toBeVisible();
  await expect(editor.getByLabel("Canvas width", { exact: true })).toHaveValue(
    "80",
  );
});
